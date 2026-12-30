import fs from "node:fs";
import path from "node:path";
import { angolaIso, buildDepartureIso, normalizeText, parseTimeLabel } from "../src/format.ts";
import {
  DEFAULT_MAX_DETOUR_MIN,
  DETOUR_MIN_OPTIONS,
  ID_PREFIXES,
  MAX_DETOUR_KM,
  MIN_RIDE_PRICE_KZ,
  PRICE_ROUNDING_STEP_KZ,
  areBoardingPointsOnRouteInOrder,
  calculatePassengerPrice,
  canAccessThread,
  canBookRide,
  canPublishRide,
  isThreadForBooking,
  validateModel,
} from "../src/domain/carpooling.ts";
import { waypointsHash } from "./geo.mjs";
import { computeDetour, effectiveMaxDetour, routeWaypoints } from "./matching.mjs";
import { createAuth } from "./auth.mjs";
import { reviewVerification } from "./admin.mjs";
import { inTransaction } from "./db.mjs";
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  payloadTooLarge,
  unauthorized,
  unprocessable,
} from "./errors.mjs";
import {
  absUrl,
  bookingFromRow,
  effectiveVerificationStatus,
  expireStaleRides,
  getRideDeviceLocations,
  getRideDomain,
  getVehicleRow,
  id,
  isProfileComplete,
  messageFromRow,
  nowIso,
  offerFromRow,
  publicProfileFromRow,
  requestFromRow,
  routeFromRow,
  threadFromRow,
  userToDomain,
  vehicleToDomain,
  verificationFromRow,
} from "./model.mjs";
import { buildState } from "./state.mjs";

const cleanText = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const SUPPORTED_WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function parseDetourMinutes(value, fallback = DEFAULT_MAX_DETOUR_MIN) {
  if (value === undefined || value === null || value === "") return fallback;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || !DETOUR_MIN_OPTIONS.includes(minutes)) {
    throw unprocessable("O desvio adicional máximo tem de ser 0, 5 ou 10 minutos.", "invalid_detour");
  }
  return minutes;
}

function parseVisibility(value, fallback = "private") {
  if (value === undefined || value === null || value === "") return fallback;
  if (value === "public" || value === "private") return value;
  throw unprocessable("A visibilidade da rota tem de ser privada ou pública.", "invalid_visibility");
}

function parseWeekdays(value, recurring) {
  if (!recurring) return [];
  if (value === undefined || value === null) return ["mon", "tue", "wed", "thu", "fri"];
  if (!Array.isArray(value)) throw unprocessable("Os dias da semana da rota são inválidos.", "invalid_weekdays");
  const days = [...new Set(value.map((item) => String(item)))];
  if (days.some((day) => !SUPPORTED_WEEKDAYS.includes(day))) {
    throw unprocessable("Os dias da semana da rota são inválidos.", "invalid_weekdays");
  }
  return days;
}

function parseStopNames(body, { includeLegacy = false } = {}) {
  if (body.stops !== undefined && body.stops !== null && !Array.isArray(body.stops)) {
    throw unprocessable("As paragens têm de ser enviadas como uma lista.", "invalid_stops");
  }
  const names = [];
  if (includeLegacy) {
    const legacy = cleanText(body.stop_name);
    if (legacy) names.push(legacy);
  }
  for (const stop of Array.isArray(body.stops) ? body.stops : []) {
    const name = typeof stop === "string" ? cleanText(stop) : cleanText(stop?.name);
    if (!name) throw unprocessable("Cada paragem precisa de um nome válido.", "invalid_stops");
    names.push(name);
  }
  if (names.length > 10) throw unprocessable("Uma rota pode ter no máximo 10 paragens.", "invalid_stops");
  return names;
}

function validatePlaceNames(originName, destinationName, stopNames) {
  if (!originName || !destinationName) {
    throw unprocessable("Indica a origem e o destino da rota.", "invalid_places");
  }
  const all = [originName, ...stopNames, destinationName];
  if (all.some((name) => name.length > 80)) {
    throw unprocessable("Os nomes dos locais não podem ter mais de 80 caracteres.", "invalid_places");
  }
  const normalized = all.map((name) => normalizeText(name));
  if (normalized[0] === normalized[normalized.length - 1]) {
    throw unprocessable("A origem e o destino têm de ser diferentes.", "invalid_places");
  }
  if (new Set(normalized).size !== normalized.length) {
    throw unprocessable("As paragens têm de ser diferentes entre si, da origem e do destino.", "invalid_places");
  }
}

async function readJsonBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw payloadTooLarge("O pedido é demasiado grande.");
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const text = Buffer.concat(chunks).toString("utf8");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest("Dados inválidos no pedido.", "invalid_json");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("Dados inválidos no pedido.", "invalid_json");
  }
  return parsed;
}

function compilePattern(pattern) {
  const keys = [];
  const regexSource = pattern
    .split("/")
    .map((part) => {
      if (part.startsWith(":")) {
        keys.push(part.slice(1));
        return "([^/]+)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { regex: new RegExp(`^${regexSource}$`), keys };
}

/** Builds the HTTP request handler with all API routes. */
export function createApp({ db, geo, sms, email = { async sendOtp(to, code) { console.log(`[EMAIL] gateway não configurado — código OTP para ${to}: ${code}`); } }, uploads, authSecret, corsOrigin = "*", publicBaseUrl = "", logger = console }) {
  const auth = createAuth({ db, sms, email, secret: authSecret });
  const routes = [];
  // rideId -> Set<{ userId, res }> for live Server-Sent Events location streams.
  const locationStreams = new Map();

  function route(method, pattern, handler, opts = {}) {
    const { regex, keys } = compilePattern(pattern);
    routes.push({ method, regex, keys, handler, opts });
  }

  const getUserRow = (userId) => {
    const row = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
    if (!row) throw unauthorized();
    return row;
  };

  // Accepts either the relative `/uploads/...` path or an absolute URL pointing at this server's upload.
  const normalizeUpload = (value) => {
    if (typeof value !== "string") return null;
    let pathname = value;
    if (/^https?:\/\//i.test(value)) {
      try {
        pathname = new URL(value).pathname;
      } catch {
        return null;
      }
    }
    return uploads.exists(pathname) ? pathname : null;
  };

  const assertUpload = (value, label) => {
    const normalized = normalizeUpload(value);
    if (!normalized) {
      throw unprocessable(
        `Falta ${label}, ou a imagem já não está disponível. Escolhe e envia a fotografia novamente.`,
        "upload_required",
      );
    }
    return normalized;
  };

  function insertRouteRow(record) {
    db.prepare(
      `INSERT INTO routes (route_id, driver_id, version, origin_json, destination_json, stops_json, distance_km,
         duration_min, max_detour_min, polyline, is_recurring, weekdays_json, departure_time, return_time,
         kind, visibility, provider, waypoints_hash, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(
      record.route_id,
      record.driver_id,
      record.version,
      JSON.stringify(record.origin),
      JSON.stringify(record.destination),
      JSON.stringify(record.stops),
      record.distance_km,
      record.duration_min,
      record.max_detour_min,
      record.polyline,
      record.is_recurring ? 1 : 0,
      JSON.stringify(record.weekdays),
      record.departure_time,
      record.return_time,
      record.kind,
      record.visibility,
      record.provider,
      record.waypoints_hash,
      record.created_at,
      record.updated_at,
    );
  }

  async function buildRouteRecord({
    ownerId,
    originName,
    destinationName,
    stopNames,
    maxDetourMin,
    visibility,
    kind,
    timeLabel,
    recurring,
    weekdays,
    returnTime = null,
  }) {
    validatePlaceNames(originName, destinationName, stopNames);
    const origin = await geo.geocode(originName);
    const stops = [];
    for (let index = 0; index < stopNames.length; index += 1) {
      const location = await geo.geocode(stopNames[index]);
      stops.push({ ...location, order: index + 1 });
    }
    const destination = await geo.geocode(destinationName);
    const waypoints = [origin, ...stops, destination];
    const routed = await geo.route(waypoints);
    const provider = routed.provider || (typeof geo.provider === "string" && geo.provider) || "osrm";
    const stamp = nowIso();
    const record = {
      route_id: id(ID_PREFIXES.route),
      driver_id: ownerId,
      version: 1,
      origin,
      destination,
      stops,
      distance_km: routed.distance_km,
      duration_min: routed.duration_min,
      max_detour_min: maxDetourMin,
      polyline: routed.polyline,
      is_recurring: recurring,
      weekdays,
      departure_time: timeLabel,
      return_time: returnTime,
      kind,
      visibility,
      provider,
      waypoints_hash: routed.waypoints_hash || waypointsHash(waypoints),
      created_at: stamp,
      updated_at: stamp,
    };
    const issues = validateModel("route", record);
    if (issues.length > 0) {
      throw unprocessable(
        `Não foi possível validar a rota: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
        "invalid_route",
      );
    }
    return record;
  }

  async function routeRecordFromBody(ownerId, body, { kind = "driver", forcedVisibility = null } = {}) {
    const originName = cleanText(body.origin_name);
    const destinationName = cleanText(body.destination_name);
    const stopNames = parseStopNames(body, { includeLegacy: true });
    validatePlaceNames(originName, destinationName, stopNames);
    const maxDetourMin = parseDetourMinutes(body.max_detour_min, DEFAULT_MAX_DETOUR_MIN);
    const visibility =
      forcedVisibility ?? parseVisibility(body.visibility ?? body.route_visibility, kind === "official" ? "public" : "private");
    const recurring = Boolean(body.recurring ?? body.is_recurring);
    const weekdays = parseWeekdays(body.weekdays, recurring);
    const rawTime = cleanText(body.departure_time ?? body.time);
    const timeLabel = rawTime ? parseTimeLabel(rawTime) : "07:00";
    if (!timeLabel) throw unprocessable("Hora de partida inválida. Usa HH:MM.", "invalid_departure");
    const rawReturn = cleanText(body.return_time);
    let returnTime = null;
    if (rawReturn) {
      returnTime = parseTimeLabel(rawReturn);
      if (!returnTime) throw unprocessable("Hora de regresso inválida. Usa HH:MM.", "invalid_departure");
    }
    return buildRouteRecord({
      ownerId,
      originName,
      destinationName,
      stopNames,
      maxDetourMin,
      visibility,
      kind,
      timeLabel,
      recurring,
      weekdays,
      returnTime,
    });
  }

  function requestWithProfile(row, includeExact, baseUrl) {
    const request = requestFromRow(row, { includeExact });
    const passengerRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(row.passenger_id);
    if (passengerRow) request.passenger_public = publicProfileFromRow(passengerRow, baseUrl);
    return request;
  }

  function reopenRequestAfterBookingCancel(booking, stamp) {
    if (booking.request_id) {
      const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(booking.request_id);
      if (requestRow && requestRow.status === "accepted") {
        const nextStatus = Date.parse(requestRow.departure_at) > Date.now() ? "open" : "expired";
        db.prepare("UPDATE trip_requests SET status = ?, updated_at = ? WHERE request_id = ?").run(
          nextStatus,
          stamp,
          requestRow.request_id,
        );
      }
    }
    if (booking.offer_id) {
      db.prepare(
        "UPDATE request_offers SET status = 'withdrawn', updated_at = ? WHERE offer_id = ? AND status = 'accepted'",
      ).run(stamp, booking.offer_id);
    }
  }

  function releaseRideRequestState(rideId, stamp) {
    const pendingOffers = db
      .prepare("SELECT offer_id FROM request_offers WHERE ride_id = ? AND status = 'pending'")
      .all(rideId);
    for (const offer of pendingOffers) {
      db.prepare("UPDATE request_offers SET status = 'declined', updated_at = ? WHERE offer_id = ?").run(
        stamp,
        offer.offer_id,
      );
    }
    const acceptedOffers = db
      .prepare("SELECT * FROM request_offers WHERE ride_id = ? AND status = 'accepted'")
      .all(rideId);
    for (const offer of acceptedOffers) {
      db.prepare("UPDATE request_offers SET status = 'withdrawn', updated_at = ? WHERE offer_id = ?").run(
        stamp,
        offer.offer_id,
      );
      const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(offer.request_id);
      if (requestRow && requestRow.status === "accepted") {
        const nextStatus = Date.parse(requestRow.departure_at) > Date.now() ? "open" : "expired";
        db.prepare("UPDATE trip_requests SET status = ?, updated_at = ? WHERE request_id = ?").run(
          nextStatus,
          stamp,
          requestRow.request_id,
        );
      }
    }
    const linkedRequests = db
      .prepare(
        `SELECT DISTINCT tr.request_id, tr.departure_at FROM trip_requests tr
         JOIN bookings b ON b.request_id = tr.request_id
         WHERE b.ride_id = ? AND tr.status = 'accepted'`,
      )
      .all(rideId);
    for (const requestRow of linkedRequests) {
      const nextStatus = Date.parse(requestRow.departure_at) > Date.now() ? "open" : "expired";
      db.prepare("UPDATE trip_requests SET status = ?, updated_at = ? WHERE request_id = ?").run(
        nextStatus,
        stamp,
        requestRow.request_id,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------
  route("GET", "/health", () => ({ ok: true, time: nowIso() }));

  // ---------------------------------------------------------------------------
  // Authentication (phone + OTP)
  // ---------------------------------------------------------------------------
  route("POST", "/api/auth/request-otp", ({ body }) => auth.requestOtp(body.phone));

  route("POST", "/api/auth/request-email-otp", ({ body }) => auth.requestEmailOtp(body.email));

  route("POST", "/api/auth/verify-email-otp", ({ body, baseUrl }) => {
    const { user_id } = auth.verifyEmailOtp(body.email, body.code);
    const row = getUserRow(user_id);
    const token = auth.createSession(user_id);
    return { token, user: userToDomain(row, baseUrl), profile_complete: isProfileComplete(row) };
  });

  route("POST", "/api/auth/verify-otp", ({ body, baseUrl }) => {
    const { user_id } = auth.verifyOtp(body.phone, body.code);
    const row = getUserRow(user_id);
    const token = auth.createSession(user_id);
    return { token, user: userToDomain(row, baseUrl), profile_complete: isProfileComplete(row) };
  });

  route(
    "POST",
    "/api/auth/logout",
    ({ token }) => {
      auth.revokeSession(token);
      return { ok: true };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------------------
  // Own profile, avatar uploads
  // ---------------------------------------------------------------------------
  route(
    "GET",
    "/api/me",
    ({ userRow, baseUrl }) => {
      const row = getUserRow(userRow.user_id);
      return {
        user: userToDomain(row, baseUrl),
        profile_complete: isProfileComplete(row),
        vehicle: vehicleToDomain(getVehicleRow(db, row.user_id), baseUrl),
      };
    },
    { auth: true },
  );

  route(
    "PATCH",
    "/api/me",
    ({ body, userRow, baseUrl }) => {
      const current = getUserRow(userRow.user_id);
      const phoneInput = body.phone === undefined ? current.phone : body.phone;
      const phone = auth.normalizePhone(phoneInput);
      if (!phone) {
        throw unprocessable("Indica um número angolano válido de 9 dígitos, por exemplo 923 000 001.", "invalid_phone");
      }
      const phoneOwner = db.prepare("SELECT user_id FROM users WHERE phone = ? AND user_id <> ?").get(phone, current.user_id);
      if (phoneOwner) throw conflict("Este número já está associado a outra conta.", "phone_in_use");
      const fullName = body.full_name === undefined ? current.full_name : cleanText(body.full_name);
      if (fullName.length < 2 || fullName.length > 80) {
        throw unprocessable("Indica o teu nome completo (entre 2 e 80 caracteres).", "invalid_name");
      }
      const gender = body.gender === undefined ? current.gender : body.gender;
      if (gender !== "male" && gender !== "female") {
        throw unprocessable("Seleciona o género: masculino ou feminino.", "invalid_gender");
      }
      const role = body.role === undefined ? current.role : body.role;
      if (!["passenger", "driver", "both"].includes(role)) {
        throw unprocessable("Seleciona o tipo de conta: passageiro ou motorista.", "invalid_role");
      }
      const profileWasComplete = isProfileComplete(current);
      if (!profileWasComplete) {
        if (role === "both") {
          throw unprocessable("Na primeira entrada escolhe apenas passageiro ou motorista.", "invalid_role");
        }
      } else if (role !== current.role) {
        throw unprocessable(
          "O tipo de conta escolhido no primeiro acesso não pode ser alterado. Para usares a app com outro tipo de conta, cria uma nova conta.",
          "role_locked",
        );
      }
      let photoUrl = current.photo_url;
      if (body.photo_url !== undefined) {
        const normalizedPhoto = normalizeUpload(body.photo_url);
        if (!normalizedPhoto) {
          throw unprocessable("A foto de perfil não é válida. Escolhe e envia a fotografia novamente.", "invalid_photo");
        }
        photoUrl = normalizedPhoto;
      }
      if (!photoUrl) {
        throw unprocessable("Adiciona uma foto de perfil para concluíres o teu perfil.", "photo_required");
      }

      const stamp = nowIso();
      const updatedRow = { ...current, phone, full_name: fullName, gender, role, photo_url: photoUrl, updated_at: stamp };
      const domain = userToDomain(updatedRow, baseUrl);
      const issues = validateModel("user", domain);
      if (issues.length > 0) {
        throw unprocessable(`Não foi possível guardar o perfil: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`);
      }
      db.prepare("UPDATE users SET phone = ?, full_name = ?, gender = ?, role = ?, photo_url = ?, updated_at = ? WHERE user_id = ?").run(
        phone,
        fullName,
        gender,
        role,
        photoUrl,
        stamp,
        current.user_id,
      );
      return {
        user: domain,
        profile_complete: isProfileComplete(updatedRow),
        vehicle: vehicleToDomain(getVehicleRow(db, current.user_id), baseUrl),
      };
    },
    { auth: true },
  );

  route("POST", "/api/uploads", ({ body }) => uploads.saveBase64(body.data_base64, body.mime_type), {
    auth: true,
    bodyLimit: 8 * 1024 * 1024,
    status: 201,
  });

  // ---------------------------------------------------------------------------
  // Synchronised state snapshot
  // ---------------------------------------------------------------------------
  route("GET", "/api/state", ({ userRow, baseUrl }) => buildState(db, userRow, baseUrl), {
    auth: true,
    complete: true,
  });

  // ---------------------------------------------------------------------------
  // Route library (official, public and private driver routes)
  // ---------------------------------------------------------------------------
  route(
    "POST",
    "/api/routes",
    async ({ body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      if (!canPublishRide(userToDomain(me, baseUrl))) {
        throw forbidden(
          "A tua conta precisa de verificação de motorista aprovada para criar rotas.",
          "driver_not_verified",
        );
      }
      const record = await routeRecordFromBody(me.user_id, body, { kind: "driver" });
      insertRouteRow(record);
      const stored = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(record.route_id);
      return { route_id: record.route_id, route: routeFromRow(stored) };
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "GET",
    "/api/routes",
    ({ userRow }) => {
      const rows = db.prepare("SELECT * FROM routes ORDER BY created_at DESC").all();
      const visible = rows.filter(
        (row) =>
          row.driver_id === userRow.user_id ||
          (row.active && (row.kind === "official" || row.visibility === "public")),
      );
      return { routes: visible.map(routeFromRow) };
    },
    { auth: true, complete: true },
  );

  route(
    "PATCH",
    "/api/routes/:routeId",
    ({ params, body, userRow }) => {
      const me = getUserRow(userRow.user_id);
      const row = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(params.routeId);
      if (!row) throw notFound("Rota não encontrada.", "route_not_found");
      const isAdmin = Boolean(me.is_admin);
      if (!isAdmin && row.driver_id !== me.user_id) {
        throw forbidden("Só o dono da rota pode alterá-la.", "route_forbidden");
      }
      if (row.kind === "official" && !isAdmin) {
        throw forbidden("As rotas oficiais só podem ser alteradas por administradores.", "official_route_admin_only");
      }
      const updates = [];
      const values = [];
      if (body.visibility !== undefined) {
        updates.push("visibility = ?");
        values.push(parseVisibility(body.visibility, row.visibility));
      }
      if (body.route_visibility !== undefined && body.visibility === undefined) {
        updates.push("visibility = ?");
        values.push(parseVisibility(body.route_visibility, row.visibility));
      }
      if (body.max_detour_min !== undefined) {
        updates.push("max_detour_min = ?");
        values.push(parseDetourMinutes(body.max_detour_min, row.max_detour_min));
      }
      if (body.active !== undefined) {
        if (typeof body.active !== "boolean") {
          throw unprocessable("O estado ativo da rota tem de ser verdadeiro ou falso.", "invalid_active");
        }
        updates.push("active = ?");
        values.push(body.active ? 1 : 0);
      }
      if (updates.length > 0) {
        updates.push("updated_at = ?");
        values.push(nowIso(), row.route_id);
        db.prepare(`UPDATE routes SET ${updates.join(", ")} WHERE route_id = ?`).run(...values);
      }
      const stored = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(row.route_id);
      return { route_id: row.route_id, route: routeFromRow(stored) };
    },
    { auth: true, complete: true },
  );

  route(
    "GET",
    "/api/admin/routes",
    () => {
      const rows = db.prepare("SELECT * FROM routes ORDER BY created_at DESC").all();
      return { routes: rows.map(routeFromRow) };
    },
    { auth: true, admin: true },
  );

  route(
    "POST",
    "/api/admin/routes/official",
    async ({ body, userRow }) => {
      const me = getUserRow(userRow.user_id);
      const record = await routeRecordFromBody(me.user_id, body, {
        kind: "official",
        forcedVisibility: "public",
      });
      record.kind = "official";
      record.visibility = "public";
      insertRouteRow(record);
      const stored = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(record.route_id);
      return { route_id: record.route_id, route: routeFromRow(stored) };
    },
    { auth: true, admin: true, status: 201 },
  );

  route(
    "POST",
    "/api/admin/routes/:routeId/promote",
    ({ params }) => {
      const row = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(params.routeId);
      if (!row) throw notFound("Rota não encontrada.", "route_not_found");
      db.prepare(
        "UPDATE routes SET kind = 'official', visibility = 'public', active = 1, updated_at = ? WHERE route_id = ?",
      ).run(nowIso(), row.route_id);
      const stored = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(row.route_id);
      return { route_id: row.route_id, route: routeFromRow(stored) };
    },
    { auth: true, admin: true },
  );

  route(
    "POST",
    "/api/admin/routes/:routeId/demote",
    ({ params, body }) => {
      const row = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(params.routeId);
      if (!row) throw notFound("Rota não encontrada.", "route_not_found");
      const visibility = body.visibility === undefined ? "private" : parseVisibility(body.visibility, "private");
      db.prepare("UPDATE routes SET kind = 'driver', visibility = ?, updated_at = ? WHERE route_id = ?").run(
        visibility,
        nowIso(),
        row.route_id,
      );
      const stored = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(row.route_id);
      return { route_id: row.route_id, route: routeFromRow(stored) };
    },
    { auth: true, admin: true },
  );

  // ---------------------------------------------------------------------------
  // Rides
  // ---------------------------------------------------------------------------
  route(
    "POST",
    "/api/rides",
    async ({ body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      const meDomain = userToDomain(me, baseUrl);
      if (!canPublishRide(meDomain)) {
        throw forbidden("A tua conta precisa de verificação de motorista aprovada para publicar.", "driver_not_verified");
      }
      const vehicleRow = getVehicleRow(db, me.user_id);
      if (!vehicleRow) {
        throw unprocessable("Regista primeiro o teu veículo na verificação de motorista.", "vehicle_required");
      }

      const seats = Number(body.seats);
      if (!Number.isInteger(seats) || seats < 1 || seats > vehicleRow.seats_total) {
        throw unprocessable(`Podes oferecer entre 1 e ${vehicleRow.seats_total} lugares (capacidade do teu veículo).`, "invalid_seats");
      }
      const price = Number(body.price_kz);
      if (!Number.isInteger(price) || price < MIN_RIDE_PRICE_KZ) {
        throw unprocessable(`O preço da rota completa tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`, "invalid_price");
      }
      if (price % PRICE_ROUNDING_STEP_KZ !== 0) {
        throw unprocessable(`O preço da rota completa tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`, "invalid_price");
      }

      const departureAt = buildDepartureIso(String(body.date ?? ""), String(body.time ?? ""));
      if (!departureAt) throw unprocessable("Data ou hora inválida. Usa DD/MM/AAAA e HH:MM.", "invalid_departure");
      if (Date.parse(departureAt) <= Date.now()) {
        throw unprocessable("A hora de partida tem de estar no futuro.", "invalid_departure");
      }
      const timeLabel = parseTimeLabel(String(body.time ?? "")) ?? "07:00";
      const recurring = Boolean(body.recurring);
      const notesText =
        typeof body.notes === "string" && body.notes.trim()
          ? body.notes.trim().slice(0, 280)
          : "Combina a subida pelo chat privado da reserva.";

      const stamp = nowIso();
      const existingRouteId = cleanText(body.route_id);
      let routeObject = null;
      let routeId = null;

      if (existingRouteId) {
        const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(existingRouteId);
        if (!routeRow) throw notFound("Rota não encontrada.", "route_not_found");
        const canUse =
          routeRow.driver_id === me.user_id ||
          routeRow.visibility === "public" ||
          routeRow.kind === "official";
        if (!canUse) throw forbidden("Não tens acesso a esta rota.", "route_forbidden");
        if (!routeRow.active) throw conflict("Esta rota já não está ativa.", "route_inactive");
        const baseRoute = routeFromRow(routeRow);
        const requestedMax = parseDetourMinutes(body.max_detour_min, baseRoute.max_detour_min);
        if (requestedMax !== baseRoute.max_detour_min) {
          const cloneId = id(ID_PREFIXES.route);
          const weekdays = parseWeekdays(body.weekdays, recurring);
          routeObject = {
            ...baseRoute,
            route_id: cloneId,
            driver_id: me.user_id,
            version: 1,
            max_detour_min: requestedMax,
            kind: "driver",
            visibility: "private",
            is_recurring: recurring,
            weekdays,
            departure_time: timeLabel,
            return_time: null,
            created_at: stamp,
            updated_at: stamp,
          };
          const issues = validateModel("route", routeObject);
          if (issues.length > 0) {
            throw unprocessable(
              `Não foi possível validar a rota: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
              "invalid_route",
            );
          }
          routeId = cloneId;
        } else {
          routeId = baseRoute.route_id;
        }
      } else {
        routeObject = await routeRecordFromBody(me.user_id, body, { kind: "driver" });
        routeId = routeObject.route_id;
      }

      const rideId = id(ID_PREFIXES.ride);
      const rideObject = {
        ride_id: rideId,
        route_id: routeId,
        route_version: 1,
        driver_id: me.user_id,
        vehicle_id: vehicleRow.vehicle_id,
        departure_at: departureAt,
        seats_total: seats,
        seats_occupied: 0,
        seats_available: seats,
        price_full_route_kz: price,
        allows_luggage: Boolean(body.allows_luggage),
        allows_pets: false,
        women_only: Boolean(body.women_only),
        status: "active",
        completed_at: null,
        notes: notesText,
        driver_public: publicProfileFromRow(me, baseUrl),
        passengers_public: [],
        created_at: stamp,
        updated_at: stamp,
      };
      const rideIssues = validateModel("ride", rideObject);
      if (rideIssues.length > 0) {
        throw unprocessable(
          `Não foi possível validar a boleia: ${rideIssues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          "invalid_ride",
        );
      }

      inTransaction(db, () => {
        if (routeObject) insertRouteRow(routeObject);
        db.prepare(
          `INSERT INTO rides (ride_id, route_id, route_version, driver_id, vehicle_id, departure_at, seats_total,
             price_full_route_kz, allows_luggage, allows_pets, women_only, status, completed_at, notes, created_at, updated_at)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 0, ?, 'active', NULL, ?, ?, ?)`,
        ).run(
          rideId,
          routeId,
          me.user_id,
          vehicleRow.vehicle_id,
          departureAt,
          seats,
          price,
          rideObject.allows_luggage ? 1 : 0,
          rideObject.women_only ? 1 : 0,
          notesText,
          stamp,
          stamp,
        );
      });

      return { ride_id: rideId, route_id: routeId };
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "POST",
    "/api/rides/:rideId/book",
    ({ params, body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      const method = String(body.payment_method ?? "");
      if (!["cash", "transfer"].includes(method)) {
        throw unprocessable(
          "Escolhe a forma de pagamento: dinheiro ao motorista ou transferência bancária.",
          "invalid_payment_method",
        );
      }

      return inTransaction(db, () => {
        const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(params.rideId);
        if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
        if (ride.driver_id === me.user_id) throw conflict("Não podes reservar a tua própria boleia.", "own_ride");
        const meDomain = userToDomain(me, baseUrl);
        if (!canBookRide(meDomain)) {
          throw forbidden(
            "A tua conta ainda não está verificada para reservar. Submete a verificação no teu perfil.",
            "passenger_not_verified",
          );
        }
        if (ride.status !== "active" && ride.status !== "full") {
          throw conflict("Esta boleia já não está disponível.", "ride_unavailable");
        }
        if (Date.parse(ride.departure_at) <= Date.now()) {
          throw conflict("Esta boleia já partiu. Escolhe outra boleia disponível.", "ride_departed");
        }
        const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(ride.route_id);
        if (!routeRow) throw notFound("Rota da boleia não encontrada.", "route_not_found");
        const route = routeFromRow(routeRow);

        const confirmed = db
          .prepare("SELECT * FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
          .all(ride.ride_id);
        const occupied = confirmed.reduce((sum, item) => sum + item.seats_booked, 0);
        const available = ride.seats_total - occupied;
        if (available < 1) throw conflict("Esta boleia já não tem lugares livres.", "ride_full");

        const duplicate = db
          .prepare("SELECT 1 FROM bookings WHERE ride_id = ? AND passenger_id = ? AND status = 'confirmed'")
          .get(ride.ride_id, me.user_id);
        if (duplicate) throw conflict("Já tens uma reserva confirmada nesta boleia.", "duplicate_booking");

        if (!areBoardingPointsOnRouteInOrder(route, route.origin, route.destination)) {
          throw unprocessable("Não é possível reservar a viagem completa nesta rota.", "route_invalid");
        }

        const stamp = nowIso();
        const routeDistance = Math.max(1, Number(route.distance_km.toFixed(1)));
        const totalPrice = calculatePassengerPrice(routeDistance, ride.price_full_route_kz, routeDistance);

        const booking = {
          booking_id: id(ID_PREFIXES.booking),
          ride_id: ride.ride_id,
          passenger_id: me.user_id,
          seats_booked: 1,
          pickup_name: route.origin.name,
          pickup_lat: route.origin.lat,
          pickup_lng: route.origin.lng,
          dropoff_name: route.destination.name,
          dropoff_lat: route.destination.lat,
          dropoff_lng: route.destination.lng,
          distance_km: routeDistance,
          total_price_kz: totalPrice,
          status: "confirmed",
          created_at: stamp,
        };
        const bookingIssues = validateModel("booking", booking);
        if (bookingIssues.length > 0) {
          throw unprocessable(
            `Não foi possível criar a reserva: ${bookingIssues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          );
        }

        const payment = {
          payment_id: id(ID_PREFIXES.payment),
          booking_id: booking.booking_id,
          payer_id: me.user_id,
          amount_kz: totalPrice,
          method,
          status: "pending",
          paid_at: null,
        };
        const paymentIssues = validateModel("payment", payment);
        if (paymentIssues.length > 0) {
          throw unprocessable(
            `Não foi possível registar o pagamento: ${paymentIssues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          );
        }

        const thread = {
          thread_id: id(ID_PREFIXES.thread),
          ride_id: ride.ride_id,
          booking_id: booking.booking_id,
          driver_id: ride.driver_id,
          passenger_id: me.user_id,
          status: "active",
          created_at: stamp,
        };
        const threadIssues = validateModel("thread", thread);
        if (threadIssues.length > 0) {
          throw unprocessable(
            `Não foi possível abrir a conversa privada: ${threadIssues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          );
        }

        const systemMessage = {
          message_id: id(ID_PREFIXES.message),
          thread_id: thread.thread_id,
          sender_id: ride.driver_id,
          sender_role: "driver",
          type: "system",
          body: "Reserva confirmada. Conversa privada criada.",
          sent_at: stamp,
          read_at: null,
        };
        const messageIssues = validateModel("message", systemMessage);
        if (messageIssues.length > 0) {
          throw unprocessable(
            `Não foi possível preparar a conversa privada: ${messageIssues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          );
        }

        db.prepare(
          `INSERT INTO bookings (booking_id, ride_id, passenger_id, seats_booked, pickup_name, pickup_lat, pickup_lng,
             dropoff_name, dropoff_lat, dropoff_lng, distance_km, total_price_kz, status, created_at)
           VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
        ).run(
          booking.booking_id,
          booking.ride_id,
          booking.passenger_id,
          booking.pickup_name,
          booking.pickup_lat,
          booking.pickup_lng,
          booking.dropoff_name,
          booking.dropoff_lat,
          booking.dropoff_lng,
          booking.distance_km,
          booking.total_price_kz,
          stamp,
        );
        db.prepare(
          `INSERT INTO payments (payment_id, booking_id, payer_id, amount_kz, method, status, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
        ).run(payment.payment_id, payment.booking_id, payment.payer_id, payment.amount_kz, payment.method, stamp, stamp);
        db.prepare(
          `INSERT INTO threads (thread_id, ride_id, booking_id, driver_id, passenger_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        ).run(thread.thread_id, thread.ride_id, thread.booking_id, thread.driver_id, thread.passenger_id, stamp);
        db.prepare(
          `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
           VALUES (?, ?, ?, 'driver', 'system', ?, ?, NULL)`,
        ).run(systemMessage.message_id, systemMessage.thread_id, systemMessage.sender_id, systemMessage.body, stamp);

        const nextStatus = available - 1 > 0 ? "active" : "full";
        db.prepare("UPDATE rides SET status = ?, updated_at = ? WHERE ride_id = ?").run(nextStatus, stamp, ride.ride_id);

        return { booking_id: booking.booking_id, thread_id: thread.thread_id, total_price_kz: totalPrice };
      });
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "POST",
    "/api/bookings/:bookingId/cancel",
    ({ params, userRow }) => {
      const booking = db.prepare("SELECT * FROM bookings WHERE booking_id = ?").get(params.bookingId);
      if (!booking) throw notFound("Reserva não encontrada.", "booking_not_found");
      if (booking.passenger_id !== userRow.user_id) {
        throw forbidden("Só o passageiro pode cancelar esta reserva.", "booking_forbidden");
      }
      if (booking.status !== "confirmed") throw conflict("Esta reserva já não pode ser cancelada.", "booking_not_cancellable");
      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(booking.ride_id);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.status === "completed") throw conflict("Não é possível cancelar uma viagem já concluída.", "ride_completed");

      const stamp = nowIso();
      inTransaction(db, () => {
        db.prepare("UPDATE bookings SET status = 'cancelled' WHERE booking_id = ?").run(booking.booking_id);
        db.prepare(
          `UPDATE payments SET status = CASE WHEN status = 'paid' THEN 'refunded' ELSE 'failed' END,
             updated_at = ? WHERE booking_id = ? AND status IN ('pending', 'paid')`,
        ).run(stamp, booking.booking_id);
        const thread = db.prepare("SELECT * FROM threads WHERE booking_id = ?").get(booking.booking_id);
        if (thread) {
          db.prepare("UPDATE threads SET status = 'closed' WHERE thread_id = ?").run(thread.thread_id);
          db.prepare(
            `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
             VALUES (?, ?, ?, 'passenger', 'system', 'Reserva cancelada.', ?, NULL)`,
          ).run(id(ID_PREFIXES.message), thread.thread_id, userRow.user_id, stamp);
        }
        reopenRequestAfterBookingCancel(booking, stamp);
        if (ride.status === "active" || ride.status === "full") {
          const occupied = db
            .prepare("SELECT COALESCE(SUM(seats_booked), 0) AS total FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
            .get(ride.ride_id).total;
          const nextStatus = ride.seats_total - occupied > 0 ? "active" : "full";
          db.prepare("UPDATE rides SET status = ?, updated_at = ? WHERE ride_id = ?").run(nextStatus, stamp, ride.ride_id);
        }
      });
      return { ok: true };
    },
    { auth: true },
  );

  route(
    "POST",
    "/api/rides/:rideId/cancel",
    ({ params, userRow }) => {
      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(params.rideId);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.driver_id !== userRow.user_id) throw forbidden("Só o motorista pode cancelar esta boleia.", "ride_forbidden");
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("Esta boleia já não pode ser cancelada.", "ride_not_cancellable");
      }
      const stamp = nowIso();
      inTransaction(db, () => {
        db.prepare("UPDATE rides SET status = 'cancelled', updated_at = ? WHERE ride_id = ?").run(stamp, ride.ride_id);
        const confirmed = db
          .prepare("SELECT * FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
          .all(ride.ride_id);
        for (const booking of confirmed) {
          db.prepare("UPDATE bookings SET status = 'cancelled' WHERE booking_id = ?").run(booking.booking_id);
          db.prepare(
            `UPDATE payments SET status = CASE WHEN status = 'paid' THEN 'refunded' ELSE 'failed' END,
               updated_at = ? WHERE booking_id = ? AND status IN ('pending', 'paid')`,
          ).run(stamp, booking.booking_id);
        }
        const threads = db.prepare("SELECT * FROM threads WHERE ride_id = ? AND status = 'active'").all(ride.ride_id);
        for (const thread of threads) {
          db.prepare("UPDATE threads SET status = 'closed' WHERE thread_id = ?").run(thread.thread_id);
          db.prepare(
            `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
             VALUES (?, ?, ?, 'driver', 'system', 'Boleia cancelada pelo motorista.', ?, NULL)`,
          ).run(id(ID_PREFIXES.message), thread.thread_id, ride.driver_id, stamp);
        }
        releaseRideRequestState(ride.ride_id, stamp);
      });
      return { ok: true };
    },
    { auth: true },
  );

  route(
    "POST",
    "/api/rides/:rideId/complete",
    ({ params, userRow }) => {
      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(params.rideId);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.driver_id !== userRow.user_id) throw forbidden("Só o motorista pode concluir esta boleia.", "ride_forbidden");
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("Só é possível concluir uma boleia ativa.", "ride_not_completable");
      }
      if (Date.now() < Date.parse(ride.departure_at)) {
        throw conflict("Só podes concluir a boleia depois da hora de partida.", "ride_not_departed");
      }
      const stamp = nowIso();
      inTransaction(db, () => {
        db.prepare("UPDATE rides SET status = 'completed', completed_at = ?, updated_at = ? WHERE ride_id = ?").run(
          stamp,
          stamp,
          ride.ride_id,
        );
        const confirmed = db
          .prepare("SELECT * FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
          .all(ride.ride_id);
        const passengerIds = new Set();
        for (const booking of confirmed) {
          db.prepare("UPDATE bookings SET status = 'completed' WHERE booking_id = ?").run(booking.booking_id);
          passengerIds.add(booking.passenger_id);
        }
        db.prepare("UPDATE users SET trips_completed = trips_completed + 1, updated_at = ? WHERE user_id = ?").run(
          stamp,
          ride.driver_id,
        );
        for (const passengerId of passengerIds) {
          db.prepare("UPDATE users SET trips_completed = trips_completed + 1, updated_at = ? WHERE user_id = ?").run(
            stamp,
            passengerId,
          );
        }
        const threads = db.prepare("SELECT * FROM threads WHERE ride_id = ? AND status = 'active'").all(ride.ride_id);
        for (const thread of threads) {
          db.prepare(
            `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
             VALUES (?, ?, ?, 'driver', 'system', 'Viagem concluída. Já podes avaliar a viagem.', ?, NULL)`,
          ).run(id(ID_PREFIXES.message), thread.thread_id, ride.driver_id, stamp);
        }
      });
      return { ok: true };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------------------
  // Passenger trip requests, matching and driver offers
  // ---------------------------------------------------------------------------
  route(
    "POST",
    "/api/requests",
    async ({ body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      if (!canBookRide(userToDomain(me, baseUrl))) {
        throw forbidden(
          "A tua conta precisa de verificação de passageiro aprovada para publicar pedidos.",
          "passenger_not_verified",
        );
      }
      const originName = cleanText(body.origin_name);
      const destinationName = cleanText(body.destination_name);
      const exactPickupName = cleanText(body.exact_pickup_name);
      if (!originName || !destinationName) {
        throw unprocessable("Indica a zona aproximada de origem e o destino do pedido.", "invalid_places");
      }
      if ([originName, destinationName, exactPickupName].some((name) => name.length > 80)) {
        throw unprocessable("Os nomes dos locais não podem ter mais de 80 caracteres.", "invalid_places");
      }
      if (normalizeText(originName) === normalizeText(destinationName)) {
        throw unprocessable("A origem e o destino têm de ser diferentes.", "invalid_places");
      }

      const seats = Number(body.seats ?? 1);
      if (!Number.isInteger(seats) || seats < 1 || seats > 8) {
        throw unprocessable("O pedido pode ser para entre 1 e 8 lugares.", "invalid_seats");
      }
      const price = Number(body.offered_price_kz ?? body.price_kz);
      if (!Number.isInteger(price) || price < MIN_RIDE_PRICE_KZ) {
        throw unprocessable(
          `O valor oferecido tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`,
          "invalid_price",
        );
      }
      if (price % PRICE_ROUNDING_STEP_KZ !== 0) {
        throw unprocessable(
          `O valor oferecido tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`,
          "invalid_price",
        );
      }
      const maxDetourMin = parseDetourMinutes(body.max_detour_min, DEFAULT_MAX_DETOUR_MIN);
      const departureAt = buildDepartureIso(String(body.date ?? ""), String(body.time ?? ""));
      if (!departureAt) throw unprocessable("Data ou hora inválida. Usa DD/MM/AAAA e HH:MM.", "invalid_departure");
      if (Date.parse(departureAt) <= Date.now()) {
        throw unprocessable("A hora de partida tem de estar no futuro.", "invalid_departure");
      }
      const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 280) : "";

      const origin = await geo.geocode(originName);
      const destination = await geo.geocode(destinationName);
      const exactPickup = exactPickupName ? await geo.geocode(exactPickupName) : null;
      const stamp = nowIso();
      const requestId = id(ID_PREFIXES.request);
      const requestObject = {
        request_id: requestId,
        passenger_id: me.user_id,
        origin,
        exact_pickup: exactPickup,
        destination,
        departure_at: departureAt,
        seats,
        offered_price_kz: price,
        max_detour_min: maxDetourMin,
        status: "open",
        notes,
        created_at: stamp,
        updated_at: stamp,
      };
      const issues = validateModel("trip_request", requestObject);
      if (issues.length > 0) {
        throw unprocessable(
          `Não foi possível validar o pedido: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
          "invalid_request",
        );
      }
      db.prepare(
        `INSERT INTO trip_requests (request_id, passenger_id, origin_name, origin_lat, origin_lng,
           exact_pickup_name, exact_pickup_lat, exact_pickup_lng, destination_name, destination_lat, destination_lng,
           departure_at, seats, offered_price_kz, max_detour_min, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      ).run(
        requestId,
        me.user_id,
        origin.name,
        origin.lat,
        origin.lng,
        exactPickup?.name ?? null,
        exactPickup?.lat ?? null,
        exactPickup?.lng ?? null,
        destination.name,
        destination.lat,
        destination.lng,
        departureAt,
        seats,
        price,
        maxDetourMin,
        notes,
        stamp,
        stamp,
      );
      const stored = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(requestId);
      return { request_id: requestId, request: requestWithProfile(stored, true, baseUrl) };
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "GET",
    "/api/requests",
    ({ userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      const canDrive = canPublishRide(userToDomain(me, baseUrl));
      const rows = db
        .prepare(
          `SELECT DISTINCT tr.* FROM trip_requests tr
           WHERE tr.passenger_id = ?
              OR tr.status = 'open'
              OR tr.request_id IN (SELECT request_id FROM request_offers WHERE driver_id = ?)
           ORDER BY tr.departure_at ASC`,
        )
        .all(me.user_id, me.user_id);
      const acceptedOfferByRequest = new Map();
      for (const row of db
        .prepare("SELECT * FROM request_offers WHERE status = 'accepted' ORDER BY updated_at DESC")
        .all()) {
        if (!acceptedOfferByRequest.has(row.request_id)) acceptedOfferByRequest.set(row.request_id, row);
      }
      const requests = [];
      for (const row of rows) {
        const isOwner = row.passenger_id === me.user_id;
        const acceptedDriverId = acceptedOfferByRequest.get(row.request_id)?.driver_id;
        const isAcceptedDriver = acceptedDriverId === me.user_id;
        if (!isOwner && !isAcceptedDriver) {
          if (row.status !== "open") continue;
          if (!canDrive) continue;
        }
        requests.push(requestWithProfile(row, isOwner || isAcceptedDriver, baseUrl));
      }
      return { requests };
    },
    { auth: true, complete: true },
  );

  route(
    "GET",
    "/api/requests/matches",
    async ({ userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      if (!canPublishRide(userToDomain(me, baseUrl))) {
        throw forbidden(
          "A tua conta precisa de verificação de motorista aprovada para ver compatibilidades.",
          "driver_not_verified",
        );
      }
      const now = Date.now();
      const rideRows = db
        .prepare(
          `SELECT r.*,
             COALESCE((SELECT SUM(b.seats_booked) FROM bookings b
                       WHERE b.ride_id = r.ride_id AND b.status = 'confirmed'), 0) AS occupied
           FROM rides r
           WHERE r.driver_id = ? AND r.status IN ('active', 'full')
           ORDER BY r.departure_at ASC`,
        )
        .all(me.user_id);
      const activeRides = [];
      for (const ride of rideRows) {
        if (Date.parse(ride.departure_at) <= now) continue;
        const available = ride.seats_total - Number(ride.occupied ?? 0);
        if (available < 1) continue;
        const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(ride.route_id);
        if (!routeRow) continue;
        activeRides.push({ ride, route: routeFromRow(routeRow), available });
      }
      if (activeRides.length === 0) return { matches: [] };

      const requestRows = db
        .prepare("SELECT * FROM trip_requests WHERE status = 'open' AND passenger_id <> ? ORDER BY departure_at ASC")
        .all(me.user_id)
        .filter((row) => Date.parse(row.departure_at) > now);

      const matches = [];
      for (const { ride, route, available } of activeRides) {
        for (const requestRow of requestRows) {
          if (available < requestRow.seats) continue;
          const request = requestFromRow(requestRow);
          const maxDetour = effectiveMaxDetour(route.max_detour_min, request.max_detour_min);
          try {
            const detour = await computeDetour(geo, route, request.origin, request.destination, maxDetour);
            matches.push({
              request_id: requestRow.request_id,
              ride_id: ride.ride_id,
              route_id: ride.route_id,
              departure_at: ride.departure_at,
              detour_min: detour.detour_min,
              detour_km: detour.detour_km,
              max_detour_min: maxDetour,
              compatible: detour.compatible,
              reason: detour.reason,
            });
          } catch (error) {
            logger.error("[api] falha ao calcular compatibilidade:", error);
            matches.push({
              request_id: requestRow.request_id,
              ride_id: ride.ride_id,
              route_id: ride.route_id,
              departure_at: ride.departure_at,
              detour_min: 0,
              detour_km: 0,
              max_detour_min: maxDetour,
              compatible: false,
              reason: "routing_error",
            });
          }
        }
      }
      matches.sort(
        (a, b) =>
          Number(b.compatible) - Number(a.compatible) ||
          a.detour_min - b.detour_min ||
          a.detour_km - b.detour_km ||
          Date.parse(a.departure_at) - Date.parse(b.departure_at),
      );
      return { matches };
    },
    { auth: true, complete: true },
  );

  route(
    "PATCH",
    "/api/requests/:requestId/pickup",
    async ({ params, body, userRow, baseUrl }) => {
      const row = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(params.requestId);
      if (!row) throw notFound("Pedido não encontrado.", "request_not_found");
      if (row.passenger_id !== userRow.user_id) {
        throw forbidden("Só o passageiro pode confirmar o ponto de recolha deste pedido.", "request_forbidden");
      }
      if (row.status !== "open") throw conflict("Este pedido já não está aberto.", "request_not_open");
      const exactName = cleanText(body.exact_pickup_name ?? body.pickup_name);
      if (!exactName) throw unprocessable("Indica o ponto exato de recolha.", "invalid_pickup");
      if (exactName.length > 80) {
        throw unprocessable("O nome do ponto de recolha não pode ter mais de 80 caracteres.", "invalid_pickup");
      }
      const exactPickup = await geo.geocode(exactName);
      const stamp = nowIso();
      db.prepare(
        `UPDATE trip_requests
         SET exact_pickup_name = ?, exact_pickup_lat = ?, exact_pickup_lng = ?, updated_at = ?
         WHERE request_id = ?`,
      ).run(exactPickup.name, exactPickup.lat, exactPickup.lng, stamp, row.request_id);
      const stored = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(row.request_id);
      return { request: requestWithProfile(stored, true, baseUrl) };
    },
    { auth: true, complete: true },
  );

  route(
    "POST",
    "/api/requests/:requestId/cancel",
    ({ params, userRow }) => {
      const row = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(params.requestId);
      if (!row) throw notFound("Pedido não encontrado.", "request_not_found");
      if (row.passenger_id !== userRow.user_id) {
        throw forbidden("Só o passageiro pode cancelar este pedido.", "request_forbidden");
      }
      if (row.status !== "open") throw conflict("Este pedido já não pode ser cancelado.", "request_not_cancellable");
      const stamp = nowIso();
      inTransaction(db, () => {
        db.prepare("UPDATE trip_requests SET status = 'cancelled', updated_at = ? WHERE request_id = ?").run(
          stamp,
          row.request_id,
        );
        db.prepare(
          `UPDATE request_offers SET status = 'declined', updated_at = ?
           WHERE request_id = ? AND status = 'pending'`,
        ).run(stamp, row.request_id);
      });
      return { ok: true };
    },
    { auth: true },
  );

  route(
    "POST",
    "/api/requests/:requestId/offers",
    async ({ params, body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      if (!canPublishRide(userToDomain(me, baseUrl))) {
        throw forbidden(
          "A tua conta precisa de verificação de motorista aprovada para responder a pedidos.",
          "driver_not_verified",
        );
      }
      const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(params.requestId);
      if (!requestRow) throw notFound("Pedido não encontrado.", "request_not_found");
      if (requestRow.passenger_id === me.user_id) {
        throw conflict("Não podes responder ao teu próprio pedido.", "own_request");
      }
      if (requestRow.status !== "open") throw conflict("Este pedido já não está aberto.", "request_not_open");
      if (Date.parse(requestRow.departure_at) <= Date.now()) {
        throw conflict("Este pedido já passou da hora de partida.", "request_departed");
      }

      const rideId = cleanText(body.ride_id);
      if (!rideId) throw unprocessable("Escolhe a boleia que vais usar para este pedido.", "ride_required");
      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(rideId);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.driver_id !== me.user_id) {
        throw forbidden("Só podes oferecer boleias publicadas por ti.", "ride_forbidden");
      }
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("Esta boleia já não está disponível.", "ride_unavailable");
      }
      if (Date.parse(ride.departure_at) <= Date.now()) {
        throw conflict("Esta boleia já partiu.", "ride_departed");
      }
      const occupied = db
        .prepare("SELECT seats_booked FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
        .all(ride.ride_id)
        .reduce((sum, item) => sum + item.seats_booked, 0);
      if (ride.seats_total - occupied < requestRow.seats) {
        throw conflict("A boleia não tem lugares suficientes para este pedido.", "not_enough_seats");
      }

      const price =
        body.price_kz === undefined || body.price_kz === null || body.price_kz === ""
          ? Number(requestRow.offered_price_kz)
          : Number(body.price_kz);
      if (!Number.isInteger(price) || price < MIN_RIDE_PRICE_KZ) {
        throw unprocessable(
          `O valor da oferta tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`,
          "invalid_price",
        );
      }
      if (price % PRICE_ROUNDING_STEP_KZ !== 0) {
        throw unprocessable(`O valor da oferta tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`, "invalid_price");
      }

      const pickupName = cleanText(body.pickup_name ?? body.pickup_zone);
      if (pickupName.length > 80) {
        throw unprocessable("O nome do ponto de recolha não pode ter mais de 80 caracteres.", "invalid_pickup");
      }
      const pickup = pickupName
        ? await geo.geocode(pickupName)
        : { name: requestRow.origin_name, lat: requestRow.origin_lat, lng: requestRow.origin_lng };
      const dropoff = {
        name: requestRow.destination_name,
        lat: requestRow.destination_lat,
        lng: requestRow.destination_lng,
      };
      const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(ride.route_id);
      if (!routeRow) throw notFound("Rota da boleia não encontrada.", "route_not_found");
      const route = routeFromRow(routeRow);
      const maxDetour = effectiveMaxDetour(route.max_detour_min, requestRow.max_detour_min);
      const detour = await computeDetour(geo, route, pickup, dropoff, maxDetour);
      if (!detour.compatible) {
        if (detour.reason === "order") {
          throw unprocessable("O ponto de recolha e o destino não seguem a ordem da rota desta boleia.", "route_order");
        }
        throw unprocessable(
          `O desvio adicional (${detour.detour_min} min e ${detour.detour_km} km) excede o limite permitido (${maxDetour} min e ${MAX_DETOUR_KM} km).`,
          "detour_exceeded",
        );
      }

      const stamp = nowIso();
      const offerId = id(ID_PREFIXES.offer);
      return inTransaction(db, () => {
        const freshRequest = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(requestRow.request_id);
        if (!freshRequest || freshRequest.status !== "open") {
          throw conflict("Este pedido já não está aberto.", "request_not_open");
        }
        const freshRide = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(ride.ride_id);
        if (!freshRide || (freshRide.status !== "active" && freshRide.status !== "full")) {
          throw conflict("Esta boleia já não está disponível.", "ride_unavailable");
        }
        const freshOccupied = db
          .prepare("SELECT seats_booked FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
          .all(freshRide.ride_id)
          .reduce((sum, item) => sum + item.seats_booked, 0);
        if (freshRide.seats_total - freshOccupied < freshRequest.seats) {
          throw conflict("A boleia não tem lugares suficientes para este pedido.", "not_enough_seats");
        }
        db.prepare(
          `UPDATE request_offers SET status = 'withdrawn', updated_at = ?
           WHERE request_id = ? AND driver_id = ? AND status = 'pending'`,
        ).run(stamp, freshRequest.request_id, me.user_id);
        const offerObject = {
          offer_id: offerId,
          request_id: freshRequest.request_id,
          driver_id: me.user_id,
          ride_id: freshRide.ride_id,
          price_kz: price,
          pickup,
          detour_min: detour.detour_min,
          detour_km: detour.detour_km,
          route_duration_min: detour.route_duration_min,
          route_distance_km: detour.route_distance_km,
          status: "pending",
          created_at: stamp,
          updated_at: stamp,
        };
        const issues = validateModel("request_offer", offerObject);
        if (issues.length > 0) {
          throw unprocessable(
            `Não foi possível validar a oferta: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
            "invalid_offer",
          );
        }
        db.prepare(
          `INSERT INTO request_offers (offer_id, request_id, driver_id, ride_id, price_kz,
             pickup_name, pickup_lat, pickup_lng, detour_min, detour_km, route_duration_min,
             route_distance_km, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        ).run(
          offerId,
          offerObject.request_id,
          offerObject.driver_id,
          offerObject.ride_id,
          offerObject.price_kz,
          pickup.name,
          pickup.lat,
          pickup.lng,
          offerObject.detour_min,
          offerObject.detour_km,
          offerObject.route_duration_min,
          offerObject.route_distance_km,
          stamp,
          stamp,
        );
        const stored = db.prepare("SELECT * FROM request_offers WHERE offer_id = ?").get(offerId);
        const offer = offerFromRow(stored);
        offer.driver_public = publicProfileFromRow(me, baseUrl);
        return { offer_id: offerId, offer };
      });
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "POST",
    "/api/offers/:offerId/decline",
    ({ params, userRow }) => {
      const offer = db.prepare("SELECT * FROM request_offers WHERE offer_id = ?").get(params.offerId);
      if (!offer) throw notFound("Oferta não encontrada.", "offer_not_found");
      const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(offer.request_id);
      if (!requestRow) throw notFound("Pedido não encontrado.", "request_not_found");
      if (requestRow.passenger_id !== userRow.user_id) {
        throw forbidden("Só o passageiro deste pedido pode recusar ofertas.", "offer_forbidden");
      }
      if (offer.status !== "pending") throw conflict("Esta oferta já não está pendente.", "offer_not_pending");
      db.prepare("UPDATE request_offers SET status = 'declined', updated_at = ? WHERE offer_id = ?").run(
        nowIso(),
        offer.offer_id,
      );
      return { ok: true };
    },
    { auth: true },
  );

  route(
    "POST",
    "/api/offers/:offerId/withdraw",
    ({ params, userRow }) => {
      const offer = db.prepare("SELECT * FROM request_offers WHERE offer_id = ?").get(params.offerId);
      if (!offer) throw notFound("Oferta não encontrada.", "offer_not_found");
      if (offer.driver_id !== userRow.user_id) {
        throw forbidden("Só o motorista que fez a oferta pode retirá-la.", "offer_forbidden");
      }
      if (offer.status !== "pending") throw conflict("Esta oferta já não está pendente.", "offer_not_pending");
      db.prepare("UPDATE request_offers SET status = 'withdrawn', updated_at = ? WHERE offer_id = ?").run(
        nowIso(),
        offer.offer_id,
      );
      return { ok: true };
    },
    { auth: true },
  );

  route(
    "POST",
    "/api/offers/:offerId/accept",
    async ({ params, body, userRow, baseUrl }) => {
      const me = getUserRow(userRow.user_id);
      const method = String(body.payment_method ?? "");
      if (!["cash", "transfer"].includes(method)) {
        throw unprocessable(
          "Escolhe a forma de pagamento: dinheiro ao motorista ou transferência bancária.",
          "invalid_payment_method",
        );
      }
      const offer = db.prepare("SELECT * FROM request_offers WHERE offer_id = ?").get(params.offerId);
      if (!offer) throw notFound("Oferta não encontrada.", "offer_not_found");
      const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(offer.request_id);
      if (!requestRow) throw notFound("Pedido não encontrado.", "request_not_found");
      if (requestRow.passenger_id !== me.user_id) {
        throw forbidden("Só o passageiro deste pedido pode aceitar ofertas.", "offer_forbidden");
      }
      if (offer.status !== "pending") throw conflict("Esta oferta já não está pendente.", "offer_not_pending");
      if (requestRow.status !== "open") throw conflict("Este pedido já não está aberto.", "request_not_open");

      const requestExact =
        requestRow.exact_pickup_name &&
        Number.isFinite(requestRow.exact_pickup_lat) &&
        Number.isFinite(requestRow.exact_pickup_lng)
          ? { name: requestRow.exact_pickup_name, lat: requestRow.exact_pickup_lat, lng: requestRow.exact_pickup_lng }
          : null;
      const exactInput = cleanText(body.exact_pickup_name ?? body.pickup_name);
      let exactPickup = requestExact;
      if (exactInput) {
        if (exactInput.length > 80) {
          throw unprocessable("O nome do ponto de recolha não pode ter mais de 80 caracteres.", "invalid_pickup");
        }
        exactPickup = await geo.geocode(exactInput);
      }
      if (!exactPickup) {
        throw unprocessable(
          "Confirma o ponto exato de recolha antes de aceitar a oferta.",
          "exact_pickup_required",
        );
      }

      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(offer.ride_id);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.driver_id !== offer.driver_id) {
        throw conflict("A oferta não corresponde a esta boleia.", "offer_invalid");
      }
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("Esta boleia já não está disponível.", "ride_unavailable");
      }
      if (Date.parse(ride.departure_at) <= Date.now()) {
        throw conflict("Esta boleia já partiu.", "ride_departed");
      }
      const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(ride.route_id);
      if (!routeRow) throw notFound("Rota da boleia não encontrada.", "route_not_found");
      const route = routeFromRow(routeRow);
      const dropoff = {
        name: requestRow.destination_name,
        lat: requestRow.destination_lat,
        lng: requestRow.destination_lng,
      };
      const maxDetour = effectiveMaxDetour(route.max_detour_min, requestRow.max_detour_min);
      const detour = await computeDetour(geo, route, exactPickup, dropoff, maxDetour);
      if (!detour.compatible) {
        if (detour.reason === "order") {
          throw unprocessable(
            "O ponto exato de recolha e o destino não seguem a ordem da rota desta boleia.",
            "route_order",
          );
        }
        throw unprocessable(
          `Com o ponto exato confirmado, o desvio adicional (${detour.detour_min} min e ${detour.detour_km} km) excede o limite permitido (${maxDetour} min e ${MAX_DETOUR_KM} km).`,
          "detour_exceeded",
        );
      }
      const price = Number(offer.price_kz);
      if (!Number.isInteger(price) || price < MIN_RIDE_PRICE_KZ || price % PRICE_ROUNDING_STEP_KZ !== 0) {
        throw unprocessable(
          `O valor acordado tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz e pelo menos ${MIN_RIDE_PRICE_KZ} Kz.`,
          "invalid_price",
        );
      }
      const stamp = nowIso();
      return inTransaction(db, () => {
        const freshOffer = db.prepare("SELECT * FROM request_offers WHERE offer_id = ?").get(offer.offer_id);
        if (!freshOffer || freshOffer.status !== "pending") {
          throw conflict("Esta oferta já não está pendente.", "offer_not_pending");
        }
        const freshRequest = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(offer.request_id);
        if (!freshRequest || freshRequest.status !== "open") {
          throw conflict("Este pedido já não está aberto.", "request_not_open");
        }
        const freshRide = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(offer.ride_id);
        if (!freshRide || (freshRide.status !== "active" && freshRide.status !== "full")) {
          throw conflict("Esta boleia já não está disponível.", "ride_unavailable");
        }
        const occupied = db
          .prepare("SELECT seats_booked FROM bookings WHERE ride_id = ? AND status = 'confirmed'")
          .all(freshRide.ride_id)
          .reduce((sum, item) => sum + item.seats_booked, 0);
        const available = freshRide.seats_total - occupied;
        if (available < freshRequest.seats) {
          throw conflict("A boleia já não tem lugares suficientes para este pedido.", "not_enough_seats");
        }
        const duplicate = db
          .prepare("SELECT 1 FROM bookings WHERE ride_id = ? AND passenger_id = ? AND status = 'confirmed'")
          .get(freshRide.ride_id, me.user_id);
        if (duplicate) throw conflict("Já tens uma reserva confirmada nesta boleia.", "duplicate_booking");

        const distanceKm = Math.max(
          0.1,
          Number(Number(detour.route_distance_km ?? route.distance_km).toFixed(1)),
        );
        const booking = {
          booking_id: id(ID_PREFIXES.booking),
          ride_id: freshRide.ride_id,
          passenger_id: me.user_id,
          seats_booked: freshRequest.seats,
          pickup_name: exactPickup.name,
          pickup_lat: exactPickup.lat,
          pickup_lng: exactPickup.lng,
          dropoff_name: dropoff.name,
          dropoff_lat: dropoff.lat,
          dropoff_lng: dropoff.lng,
          distance_km: distanceKm,
          total_price_kz: price,
          status: "confirmed",
          request_id: freshRequest.request_id,
          offer_id: freshOffer.offer_id,
          created_at: stamp,
        };
        const bookingIssues = validateModel("booking", booking);
        if (bookingIssues.length > 0) {
          throw unprocessable(
            `Não foi possível criar a reserva: ${bookingIssues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
            "invalid_booking",
          );
        }
        const payment = {
          payment_id: id(ID_PREFIXES.payment),
          booking_id: booking.booking_id,
          payer_id: me.user_id,
          amount_kz: price,
          method,
          status: "pending",
          paid_at: null,
        };
        const paymentIssues = validateModel("payment", payment);
        if (paymentIssues.length > 0) {
          throw unprocessable(
            `Não foi possível registar o pagamento: ${paymentIssues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
            "invalid_payment",
          );
        }
        const thread = {
          thread_id: id(ID_PREFIXES.thread),
          ride_id: freshRide.ride_id,
          booking_id: booking.booking_id,
          driver_id: freshRide.driver_id,
          passenger_id: me.user_id,
          status: "active",
          created_at: stamp,
        };
        const threadIssues = validateModel("thread", thread);
        if (threadIssues.length > 0) {
          throw unprocessable(
            `Não foi possível abrir a conversa privada: ${threadIssues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
            "invalid_thread",
          );
        }
        const systemMessage = {
          message_id: id(ID_PREFIXES.message),
          thread_id: thread.thread_id,
          sender_id: freshRide.driver_id,
          sender_role: "driver",
          type: "system",
          body: `Pedido aceite. Ponto de recolha: ${exactPickup.name}.`,
          sent_at: stamp,
          read_at: null,
        };
        const messageIssues = validateModel("message", systemMessage);
        if (messageIssues.length > 0) {
          throw unprocessable(
            `Não foi possível preparar a conversa privada: ${messageIssues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`,
            "invalid_message",
          );
        }

        db.prepare(
          `INSERT INTO bookings (booking_id, ride_id, passenger_id, seats_booked, pickup_name, pickup_lat, pickup_lng,
             dropoff_name, dropoff_lat, dropoff_lng, distance_km, total_price_kz, status, request_id, offer_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?)`,
        ).run(
          booking.booking_id,
          booking.ride_id,
          booking.passenger_id,
          booking.seats_booked,
          booking.pickup_name,
          booking.pickup_lat,
          booking.pickup_lng,
          booking.dropoff_name,
          booking.dropoff_lat,
          booking.dropoff_lng,
          booking.distance_km,
          booking.total_price_kz,
          booking.request_id,
          booking.offer_id,
          stamp,
        );
        db.prepare(
          `INSERT INTO payments (payment_id, booking_id, payer_id, amount_kz, method, status, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
        ).run(payment.payment_id, payment.booking_id, payment.payer_id, payment.amount_kz, payment.method, stamp, stamp);
        db.prepare(
          `INSERT INTO threads (thread_id, ride_id, booking_id, driver_id, passenger_id, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        ).run(thread.thread_id, thread.ride_id, thread.booking_id, thread.driver_id, thread.passenger_id, stamp);
        db.prepare(
          `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
           VALUES (?, ?, ?, 'driver', 'system', ?, ?, NULL)`,
        ).run(systemMessage.message_id, systemMessage.thread_id, systemMessage.sender_id, systemMessage.body, stamp);

        db.prepare(
          `UPDATE trip_requests
           SET status = 'accepted', exact_pickup_name = ?, exact_pickup_lat = ?, exact_pickup_lng = ?, updated_at = ?
           WHERE request_id = ?`,
        ).run(exactPickup.name, exactPickup.lat, exactPickup.lng, stamp, freshRequest.request_id);
        db.prepare("UPDATE request_offers SET status = 'accepted', updated_at = ? WHERE offer_id = ?").run(
          stamp,
          freshOffer.offer_id,
        );
        db.prepare(
          `UPDATE request_offers SET status = 'declined', updated_at = ?
           WHERE request_id = ? AND offer_id <> ? AND status = 'pending'`,
        ).run(stamp, freshRequest.request_id, freshOffer.offer_id);
        const nextStatus = available - freshRequest.seats > 0 ? "active" : "full";
        db.prepare("UPDATE rides SET status = ?, updated_at = ? WHERE ride_id = ?").run(
          nextStatus,
          stamp,
          freshRide.ride_id,
        );
        return {
          booking_id: booking.booking_id,
          thread_id: thread.thread_id,
          request_id: freshRequest.request_id,
          offer_id: freshOffer.offer_id,
          total_price_kz: price,
        };
      });
    },
    { auth: true, complete: true, status: 201 },
  );

  // ---------------------------------------------------------------------------
  // Live device location (driver <-> confirmed passengers of a ride)
  // ---------------------------------------------------------------------------
  function loadLocationContext(rideId, userId) {
    const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(rideId);
    if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
    const isDriver = ride.driver_id === userId;
    const booking = isDriver
      ? null
      : db
          .prepare("SELECT 1 FROM bookings WHERE ride_id = ? AND passenger_id = ? AND status IN ('confirmed', 'completed')")
          .get(rideId, userId);
    if (!isDriver && !booking) {
      throw forbidden(
        "Só o motorista e passageiros confirmados podem partilhar localização nesta boleia.",
        "location_forbidden",
      );
    }
    return { ride, isDriver };
  }

  function optionalGpsMetric(value, label, { min = -Infinity, max = Infinity } = {}) {
    if (value === undefined || value === null || value === "") return null;
    const metric = Number(value);
    if (!Number.isFinite(metric) || metric < min || metric > max) {
      throw unprocessable(`Métrica GPS inválida: ${label}.`, "invalid_location");
    }
    return metric;
  }

  /** Pushes a personalised (privacy-filtered) snapshot to every live stream watcher of a ride. */
  function broadcastRideLocations(rideId) {
    const subscribers = locationStreams.get(rideId);
    if (!subscribers || subscribers.size === 0) return;
    const rideRow = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(rideId);
    if (!rideRow) return;
    for (const subscriber of [...subscribers]) {
      const { res, userId } = subscriber;
      if (res.writableEnded || res.destroyed) {
        subscribers.delete(subscriber);
        continue;
      }
      try {
        const payload = {
          locations: getRideDeviceLocations(db, rideRow, userId),
          server_time: nowIso(),
        };
        res.write(`event: locations\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (error) {
        logger.error("[api] falha ao enviar localização em direto:", error);
      }
    }
    if (subscribers.size === 0) locationStreams.delete(rideId);
  }

  route(
    "POST",
    "/api/rides/:rideId/locations",
    ({ params, body, userRow }) => {
      const { ride, isDriver } = loadLocationContext(params.rideId, userRow.user_id);
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("A localização só pode ser partilhada enquanto a boleia estiver ativa.", "ride_not_active");
      }
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        throw unprocessable("Coordenadas GPS inválidas.", "invalid_location");
      }
      const accuracy_m = optionalGpsMetric(body.accuracy_m, "accuracy_m", { min: 0, max: 100000 });
      const altitude_m = optionalGpsMetric(body.altitude_m, "altitude_m", { min: -1000, max: 100000 });
      const heading_deg = optionalGpsMetric(body.heading_deg, "heading_deg", { min: 0, max: 360 });
      const speed_mps = optionalGpsMetric(body.speed_mps, "speed_mps", { min: 0, max: 400 });

      const now = Date.now();
      let recordedMs = now;
      if (body.recorded_at !== undefined && body.recorded_at !== null && body.recorded_at !== "") {
        const raw = String(body.recorded_at);
        const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
        recordedMs = iso.test(raw) ? Date.parse(raw) : NaN;
        if (!Number.isFinite(recordedMs)) {
          throw unprocessable("Data da localização inválida.", "invalid_location");
        }
      }
      // A device clock far ahead of the server is ignored in favour of server time.
      if (recordedMs > now + 5 * 60 * 1000) recordedMs = now;

      const stamp = angolaIso(new Date(now));
      const location = {
        location_id: id(ID_PREFIXES.location),
        ride_id: ride.ride_id,
        user_id: userRow.user_id,
        role: isDriver ? "driver" : "passenger",
        lat,
        lng,
        accuracy_m,
        altitude_m,
        heading_deg,
        speed_mps,
        recorded_at: angolaIso(new Date(recordedMs)),
        created_at: stamp,
      };
      const issues = validateModel("device_location", location);
      if (issues.length > 0) {
        throw unprocessable(
          `Não foi possível validar a localização: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
          "invalid_location",
        );
      }
      db.prepare(
        `INSERT INTO device_locations (location_id, ride_id, user_id, role, lat, lng, accuracy_m, altitude_m,
           heading_deg, speed_mps, recorded_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        location.location_id,
        location.ride_id,
        location.user_id,
        location.role,
        location.lat,
        location.lng,
        location.accuracy_m,
        location.altitude_m,
        location.heading_deg,
        location.speed_mps,
        location.recorded_at,
        location.created_at,
      );
      // Keep a bounded GPS trail per participant (latest 120 fixes) as base metrics/history.
      db.prepare(
        `DELETE FROM device_locations
         WHERE ride_id = ? AND user_id = ? AND location_id NOT IN (
           SELECT location_id FROM device_locations
           WHERE ride_id = ? AND user_id = ?
           ORDER BY recorded_at DESC, created_at DESC
           LIMIT 120
         )`,
      ).run(ride.ride_id, userRow.user_id, ride.ride_id, userRow.user_id);
      broadcastRideLocations(ride.ride_id);
      return { location };
    },
    { auth: true, complete: true, status: 201 },
  );

  route(
    "GET",
    "/api/rides/:rideId/locations",
    ({ params, userRow }) => {
      const { ride } = loadLocationContext(params.rideId, userRow.user_id);
      return { locations: getRideDeviceLocations(db, ride, userRow.user_id) };
    },
    { auth: true, complete: true },
  );

  // Server-Sent Events: real-time location updates for the ride participants.
  // Each subscriber only receives the fixes they are allowed to see.
  route(
    "GET",
    "/api/rides/:rideId/locations/stream",
    ({ req, res, params, userRow }) => {
      const { ride } = loadLocationContext(params.rideId, userRow.user_id);
      if (ride.status !== "active" && ride.status !== "full") {
        throw conflict("A localização em direto só está disponível enquanto a boleia estiver ativa.", "ride_not_active");
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      if (typeof res.flushHeaders === "function") res.flushHeaders();

      const subscriber = { userId: userRow.user_id, res };
      let subscribers = locationStreams.get(ride.ride_id);
      if (!subscribers) {
        subscribers = new Set();
        locationStreams.set(ride.ride_id, subscribers);
      }
      subscribers.add(subscriber);

      const initial = {
        locations: getRideDeviceLocations(db, ride, userRow.user_id),
        server_time: nowIso(),
      };
      res.write(`retry: 3000\nevent: locations\ndata: ${JSON.stringify(initial)}\n\n`);

      const heartbeat = setInterval(() => {
        if (res.writableEnded || res.destroyed) return;
        res.write(": ping\n\n");
      }, 20_000);
      heartbeat.unref?.();

      return new Promise((resolve) => {
        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          clearInterval(heartbeat);
          const current = locationStreams.get(ride.ride_id);
          if (current) {
            current.delete(subscriber);
            if (current.size === 0) locationStreams.delete(ride.ride_id);
          }
          resolve();
        };
        req.once("close", cleanup);
        req.once("aborted", cleanup);
        res.once("close", cleanup);
        res.once("finish", cleanup);
      });
    },
    { auth: true, complete: true },
  );

  route(
    "POST",
    "/api/payments/:paymentId/mark-paid",
    ({ params, userRow }) => {
      const row = db
        .prepare(
          `SELECT p.*, b.status AS booking_status, r.driver_id AS driver_id
           FROM payments p
           JOIN bookings b ON b.booking_id = p.booking_id
           JOIN rides r ON r.ride_id = b.ride_id
           WHERE p.payment_id = ?`,
        )
        .get(params.paymentId);
      if (!row) throw notFound("Pagamento não encontrado.", "payment_not_found");
      if (row.driver_id !== userRow.user_id) {
        throw forbidden("Só o motorista da boleia pode confirmar o recebimento.", "payment_forbidden");
      }
      if (row.status !== "pending") throw conflict("Este pagamento já não está pendente.", "payment_not_pending");
      if (row.booking_status !== "confirmed" && row.booking_status !== "completed") {
        throw conflict("A reserva associada já não está ativa.", "booking_not_confirmed");
      }
      const stamp = nowIso();
      db.prepare("UPDATE payments SET status = 'paid', paid_at = ?, updated_at = ? WHERE payment_id = ?").run(
        stamp,
        stamp,
        row.payment_id,
      );
      return { ok: true };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------------------
  // Private chat
  // ---------------------------------------------------------------------------
  function loadThreadContext(threadId, userId) {
    const thread = db.prepare("SELECT * FROM threads WHERE thread_id = ?").get(threadId);
    if (!thread) throw notFound("Conversa não encontrada.", "thread_not_found");
    if (thread.driver_id !== userId && thread.passenger_id !== userId) {
      throw forbidden("Não tens acesso a esta conversa.", "thread_forbidden");
    }
    const booking = db.prepare("SELECT * FROM bookings WHERE booking_id = ?").get(thread.booking_id);
    const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(thread.ride_id);
    if (!booking || !ride) throw notFound("Conversa indisponível.", "thread_unavailable");
    const threadDomain = threadFromRow(thread);
    const bookingDomain = bookingFromRow(booking);
    if (!isThreadForBooking(threadDomain, bookingDomain, { ride_id: ride.ride_id, driver_id: ride.driver_id })) {
      throw forbidden("Conversa inválida.", "thread_forbidden");
    }
    return { threadDomain, bookingDomain, ride };
  }

  route(
    "POST",
    "/api/threads/:threadId/messages",
    ({ params, body, userRow }) => {
      const { threadDomain, bookingDomain, ride } = loadThreadContext(params.threadId, userRow.user_id);
      if (
        !canAccessThread(threadDomain, userRow.user_id, "write", bookingDomain.status, {
          status: ride.status,
          completed_at: ride.completed_at,
        })
      ) {
        throw forbidden(
          "A conversa está fechada ou não tens permissão para enviar mensagens.",
          "thread_closed",
        );
      }
      const text = typeof body.body === "string" ? body.body.trim() : "";
      if (!text) throw unprocessable("Escreve uma mensagem antes de enviar.", "empty_message");
      if (text.length > 1000) {
        throw unprocessable("A mensagem é demasiado longa (máximo 1000 caracteres).", "message_too_long");
      }
      const message = {
        message_id: id(ID_PREFIXES.message),
        thread_id: threadDomain.thread_id,
        sender_id: userRow.user_id,
        sender_role: threadDomain.driver_id === userRow.user_id ? "driver" : "passenger",
        type: "text",
        body: text,
        sent_at: nowIso(),
        read_at: null,
      };
      const issues = validateModel("message", message);
      if (issues.length > 0) {
        throw unprocessable(`Não foi possível enviar a mensagem: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`);
      }
      db.prepare(
        `INSERT INTO messages (message_id, thread_id, sender_id, sender_role, type, body, sent_at, read_at)
         VALUES (?, ?, ?, ?, 'text', ?, ?, NULL)`,
      ).run(message.message_id, message.thread_id, message.sender_id, message.sender_role, message.body, message.sent_at);
      return { message_id: message.message_id };
    },
    { auth: true, status: 201 },
  );

  route(
    "POST",
    "/api/threads/:threadId/read",
    ({ params, userRow }) => {
      const { threadDomain, bookingDomain, ride } = loadThreadContext(params.threadId, userRow.user_id);
      if (
        !canAccessThread(threadDomain, userRow.user_id, "read", bookingDomain.status, {
          status: ride.status,
          completed_at: ride.completed_at,
        })
      ) {
        throw forbidden("Não tens acesso a esta conversa.", "thread_closed");
      }
      const stamp = nowIso();
      db.prepare(
        "UPDATE messages SET read_at = ? WHERE thread_id = ? AND sender_id <> ? AND read_at IS NULL",
      ).run(stamp, threadDomain.thread_id, userRow.user_id);
      return { ok: true };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------------------
  // Ratings (after a completed ride)
  // ---------------------------------------------------------------------------
  route(
    "POST",
    "/api/ratings",
    ({ body, userRow }) => {
      const rideId = String(body.ride_id ?? "");
      const rateeId = String(body.ratee_id ?? "");
      const ride = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(rideId);
      if (!ride) throw notFound("Boleia não encontrada.", "ride_not_found");
      if (ride.status !== "completed") {
        throw conflict("Só é possível avaliar depois de a viagem ser concluída.", "ride_not_completed");
      }
      const stars = Number(body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
        throw unprocessable("Escolhe uma classificação de 1 a 5 estrelas.", "invalid_stars");
      }
      const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 500) : "";

      let valid = false;
      if (ride.driver_id === userRow.user_id) {
        const booking = db
          .prepare("SELECT 1 FROM bookings WHERE ride_id = ? AND passenger_id = ? AND status = 'completed'")
          .get(rideId, rateeId);
        valid = Boolean(booking);
      } else {
        const booking = db
          .prepare("SELECT 1 FROM bookings WHERE ride_id = ? AND passenger_id = ? AND status = 'completed'")
          .get(rideId, userRow.user_id);
        valid = Boolean(booking) && rateeId === ride.driver_id;
      }
      if (rateeId === userRow.user_id) valid = false;
      if (!valid) throw forbidden("Não podes avaliar este utilizador nesta viagem.", "rating_forbidden");

      const existing = db
        .prepare("SELECT 1 FROM ratings WHERE ride_id = ? AND rater_id = ? AND ratee_id = ?")
        .get(rideId, userRow.user_id, rateeId);
      if (existing) throw conflict("Já avaliaste esta viagem.", "already_rated");

      const ratingId = id("rat");
      const stamp = nowIso();
      inTransaction(db, () => {
        db.prepare(
          `INSERT INTO ratings (rating_id, ride_id, rater_id, ratee_id, stars, comment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(ratingId, rideId, userRow.user_id, rateeId, stars, comment, stamp);
        db.prepare(
          `UPDATE users SET rating_sum = rating_sum + ?, rating_count = rating_count + 1, updated_at = ?
           WHERE user_id = ?`,
        ).run(stars, stamp, rateeId);
      });
      return { ok: true, rating_id: ratingId };
    },
    { auth: true, status: 201 },
  );

  // ---------------------------------------------------------------------------
  // Verification submission (manual review by an admin)
  // ---------------------------------------------------------------------------
  route(
    "POST",
    "/api/verification",
    ({ body, userRow }) => {
      const me = getUserRow(userRow.user_id);
      const currentStatus = effectiveVerificationStatus(me);
      if (currentStatus === "pending") {
        throw conflict("Já tens uma verificação em análise. Aguarda a decisão.", "verification_pending");
      }
      const level = body.level === "driver" ? "driver" : body.level === "passenger" ? "passenger" : null;
      if (!level) throw unprocessable("Seleciona o tipo de verificação: passageiro ou motorista.", "invalid_level");
      if ((me.role === "passenger" && level !== "passenger") || (me.role === "driver" && level !== "driver")) {
        throw unprocessable(
          me.role === "passenger"
            ? "A tua conta é de passageiro e o tipo de conta não pode ser alterado. Para pedires verificação de motorista, cria uma nova conta de motorista."
            : "A tua conta é de motorista e o tipo de conta não pode ser alterado. Para pedires verificação de passageiro, cria uma nova conta de passageiro.",
          "role_locked",
        );
      }
      const isUpgradeToDriver = currentStatus === "approved" && me.verification_level === "passenger" && level === "driver";
      if (currentStatus === "approved" && !isUpgradeToDriver) {
        throw conflict("A tua verificação já está aprovada.", "verification_approved");
      }

      const biUrl = assertUpload(body.bi_document_url, "a foto do Bilhete de Identidade");
      const selfieUrl = assertUpload(body.selfie_url, "a selfie");
      let licenseUrl = null;
      let vehicleDocUrl = null;
      let vehicleRecord = null;

      if (level === "driver") {
        licenseUrl = assertUpload(body.license_url, "a foto da carta de condução");
        vehicleDocUrl = assertUpload(body.vehicle_document_url, "a foto do documento do veículo");
        const vehicle = body.vehicle ?? {};
        const type = vehicle.type === "motorcycle" ? "motorcycle" : "car";
        const brand = cleanText(vehicle.brand);
        const model = cleanText(vehicle.model);
        const color = cleanText(vehicle.color);
        const plate = cleanText(vehicle.plate).toUpperCase();
        const year = Number(vehicle.year);
        const seatsTotal = Number(vehicle.seats_total);
        if (!brand || !model || !color || !plate) {
          throw unprocessable("Preenche a marca, o modelo, a cor e a matrícula do veículo.", "invalid_vehicle");
        }
        if (!Number.isInteger(year) || year < 1980 || year > new Date().getFullYear() + 1) {
          throw unprocessable("Indica um ano válido para o veículo.", "invalid_vehicle");
        }
        if (!Number.isInteger(seatsTotal) || seatsTotal < 1 || seatsTotal > 8) {
          throw unprocessable("Indica o número de lugares do veículo (entre 1 e 8).", "invalid_vehicle");
        }
        const vehiclePhotoUrl = assertUpload(vehicle.photo_url, "a foto do veículo");
        const existing = getVehicleRow(db, me.user_id);
        const vehicleId = existing?.vehicle_id ?? id(ID_PREFIXES.vehicle);
        const candidate = {
          vehicle_id: vehicleId,
          owner_id: me.user_id,
          type,
          brand,
          model,
          year,
          color,
          plate,
          seats_total: seatsTotal,
          has_ac: Boolean(vehicle.has_ac),
          photo_url: vehiclePhotoUrl,
        };
        const issues = validateModel("vehicle", candidate);
        if (issues.length > 0) {
          throw unprocessable(
            `Dados do veículo inválidos: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`,
            "invalid_vehicle",
          );
        }
        vehicleRecord = candidate;
      }

      const stamp = nowIso();
      const verificationId = id("ver");
      inTransaction(db, () => {
        if (vehicleRecord) {
          db.prepare(
            `INSERT INTO vehicles (vehicle_id, owner_id, type, brand, model, year, color, plate, seats_total, has_ac, photo_url, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(owner_id) DO UPDATE SET
               type = excluded.type, brand = excluded.brand, model = excluded.model, year = excluded.year,
               color = excluded.color, plate = excluded.plate, seats_total = excluded.seats_total,
               has_ac = excluded.has_ac, photo_url = excluded.photo_url, updated_at = excluded.updated_at`,
          ).run(
            vehicleRecord.vehicle_id,
            me.user_id,
            vehicleRecord.type,
            vehicleRecord.brand,
            vehicleRecord.model,
            vehicleRecord.year,
            vehicleRecord.color,
            vehicleRecord.plate,
            vehicleRecord.seats_total,
            vehicleRecord.has_ac ? 1 : 0,
            vehicleRecord.photo_url,
            stamp,
            stamp,
          );
        }
        db.prepare(
          `INSERT INTO verifications (verification_id, user_id, level, bi_document_url, selfie_url, license_url,
             vehicle_document_url, status, rejection_reason, submitted_at, reviewed_at, reviewed_by, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL, NULL, NULL)`,
        ).run(verificationId, me.user_id, level, biUrl, selfieUrl, licenseUrl, vehicleDocUrl, stamp);
        db.prepare(
          `UPDATE users SET verification_status = 'pending', verification_level = ?, bi_verified = 0,
             selfie_verified = 0, license_verified = 0, vehicle_doc_verified = 0,
             verification_submitted_at = ?, verification_approved_at = NULL, verification_expires_at = NULL,
             verification_rejection_reason = NULL, updated_at = ? WHERE user_id = ?`,
        ).run(level, stamp, stamp, me.user_id);
      });
      return { verification_id: verificationId };
    },
    { auth: true, complete: true, status: 201 },
  );

  // ---------------------------------------------------------------------------
  // Admin: verification review
  // ---------------------------------------------------------------------------
  route(
    "GET",
    "/api/admin/verifications",
    ({ baseUrl }) => {
      const rows = db
        .prepare(
          `SELECT v.*, u.full_name, u.phone FROM verifications v
           JOIN users u ON u.user_id = v.user_id
           WHERE v.status = 'pending' ORDER BY v.submitted_at ASC`,
        )
        .all();
      return { verifications: rows.map((row) => verificationFromRow(row, baseUrl)) };
    },
    { auth: true, admin: true },
  );

  route(
    "POST",
    "/api/admin/verifications/:verificationId/review",
    ({ params, body, userRow }) => {
      return reviewVerification(db, {
        verificationId: params.verificationId,
        action: body.action,
        reason: body.reason ?? null,
        reviewerId: userRow.user_id,
      });
    },
    { auth: true, admin: true },
  );

  // ---------------------------------------------------------------------------
  // HTTP dispatcher
  // ---------------------------------------------------------------------------
  function serveUpload(filename, res) {
    const file = uploads.resolveFile(filename);
    if (!file) throw notFound("Ficheiro não encontrado.", "file_not_found");
    const data = fs.readFileSync(file);
    res.writeHead(200, {
      "Content-Type": uploads.contentTypeFor(filename),
      "Content-Length": data.length,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  }

  // ---------------------------------------------------------------------------
  // Static web app (dist/) served by this same server — one URL for app + API
  // ---------------------------------------------------------------------------
  const distDir = path.resolve(import.meta.dirname, "..", "dist");
  const STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".map": "application/json",
    ".txt": "text/plain; charset=utf-8",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };

  function serveDist(pathname, res) {
    if (!fs.existsSync(distDir)) return false;
    let rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "").split("?")[0];
    if (!rel || rel.includes("..") || rel.includes("\0")) return false;
    let file = path.join(distDir, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(distDir, "index.html"); // SPA fallback
    }
    if (!fs.existsSync(file)) return false;
    const data = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      "Content-Type": STATIC_TYPES[ext] ?? "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": rel === "index.html" || rel === "sw.js" ? "no-store" : "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
    return true;
  }

  return async function handler(req, res) {
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    const baseUrl =
      publicBaseUrl ||
      `${String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim()}://${req.headers.host || "localhost"}`;
    res.setHeader("Access-Control-Allow-Origin", corsOrigin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    res.setHeader("Vary", "Origin");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const method = req.method === "HEAD" ? "GET" : req.method;
      if (method === "GET" && url.pathname === "/download/android") {
        res.writeHead(302, {
          Location: "https://github.com/kaka8Rq5Lp/a-boleia/releases/latest/download/A-Boleia.apk",
          "Cache-Control": "no-store",
        });
        res.end();
        return;
      }
      if (method === "GET" && url.pathname.startsWith("/uploads/")) {
        serveUpload(decodeURIComponent(url.pathname.slice("/uploads/".length)), res);
        return;
      }
      if (method === "GET" && !url.pathname.startsWith("/api/") && url.pathname !== "/health") {
        if (serveDist(url.pathname, res)) return;
      }

      let matched = null;
      for (const candidate of routes) {
        if (candidate.method !== method) continue;
        const match = candidate.regex.exec(url.pathname);
        if (match) {
          const params = {};
          candidate.keys.forEach((key, index) => {
            params[key] = decodeURIComponent(match[index + 1]);
          });
          matched = { route: candidate, params };
          break;
        }
      }
      if (!matched) throw notFound("Rota não encontrada.", "route_not_found");

      const { route: selected, params } = matched;
      let userRow = null;
      let token = null;
      const authHeader = req.headers.authorization || "";
      if (authHeader.startsWith("Bearer ")) {
        token = authHeader.slice(7).trim();
        userRow = auth.getUserByToken(token);
      }
      if (selected.opts.auth && !userRow) throw unauthorized();
      if (selected.opts.complete && !isProfileComplete(userRow)) {
        throw conflict("Completa o teu perfil antes de continuares.", "profile_incomplete");
      }
      if (selected.opts.admin && !userRow.is_admin) {
        throw forbidden("Apenas administradores podem fazer isto.", "admin_required");
      }

      let body = {};
      if (method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE") {
        body = await readJsonBody(req, selected.opts.bodyLimit ?? 1024 * 1024);
      }
      const query = Object.fromEntries(url.searchParams.entries());
      const result = await selected.handler({
        req,
        res,
        params,
        query,
        body,
        baseUrl,
        userRow,
        token,
        db,
        geo,
        auth,
        uploads,
      });

      if (res.writableEnded || res.destroyed || res.headersSent) return;
      const payload = JSON.stringify(result ?? { ok: true });
      res.writeHead(selected.opts.status ?? 200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(payload),
        "Cache-Control": "no-store",
      });
      res.end(payload);
    } catch (error) {
      if (res.writableEnded || res.destroyed || res.headersSent) return;
      if (error instanceof AppError) {
        const payload = JSON.stringify({ error: error.message, ...(error.code ? { code: error.code } : {}) });
        res.writeHead(error.status, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(payload),
          "Cache-Control": "no-store",
        });
        res.end(payload);
        return;
      }
      logger.error("[api] erro inesperado:", error);
      const payload = JSON.stringify({ error: "Erro interno do servidor. Tenta novamente.", code: "internal_error" });
      res.writeHead(500, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(payload),
      });
      res.end(payload);
    }
  };
}
