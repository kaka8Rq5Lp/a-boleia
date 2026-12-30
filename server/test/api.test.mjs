import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp } from "../app.mjs";
import { openDb } from "../db.mjs";
import { AppError } from "../errors.mjs";
import { createOsmGeo, waypointsHash } from "../geo.mjs";
import { createUploads } from "../uploads.mjs";
import { angolaDateInput, angolaIso } from "../../src/format.ts";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=";

const PLACES = {
  viana: { lat: -8.903, lng: 13.374 },
  estalagem: { lat: -8.885, lng: 13.335 },
  mutamba: { lat: -8.814, lng: 13.23 },
  cazenga: { lat: -8.827, lng: 13.295 },
  talatona: { lat: -8.915, lng: 13.185 },
};

function createStubGeo() {
  return {
    async geocode(rawName) {
      const name = String(rawName).trim();
      const point = PLACES[name.toLowerCase()];
      if (!point) {
        throw new AppError(422, `Não encontrámos "${name}" em Angola.`, "place_not_found");
      }
      return { name, lat: point.lat, lng: point.lng };
    },
    async route(points) {
      return {
        distance_km: 18.5 + (points.length - 2) * 2,
        duration_min: 42,
        polyline: "stub_osrm_polyline",
      };
    },
  };
}

function futureDateLabel(daysAhead) {
  const [year, month, day] = angolaDateInput(daysAhead).split("-");
  return `${day}/${month}/${year}`;
}

async function startServer(options = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "boleia-test-"));
  const db = openDb(":memory:");
  const uploads = createUploads({ dir: path.join(tmp, "uploads") });
  const sms = {
    sent: [],
    async sendOtp(phone, code) {
      sms.sent.push({ phone, code });
    },
    lastCode(phone) {
      const entry = [...sms.sent].reverse().find((item) => item.phone === phone);
      if (!entry) throw new Error(`No OTP sent to ${phone}`);
      return entry.code;
    },
  };
  const email = {
    sent: [],
    async sendOtp(address, code) {
      email.sent.push({ address, code });
    },
    lastCode(address) {
      const entry = [...email.sent].reverse().find((item) => item.address === address.toLowerCase());
      if (!entry) throw new Error(`No email OTP sent to ${address}`);
      return entry.code;
    },
  };
  const app = createApp({
    db,
    geo: options.geo ?? createStubGeo(),
    sms,
    email,
    uploads,
    authSecret: "test-secret",
    logger: { error: (...args) => console.error(...args) },
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, pathname, { token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(base + pathname, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: response.status, data };
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  return { db, uploads, sms, email, base, call, close };
}

test("A Boleia API — fluxo real completo", async (t) => {
  const ctx = await startServer();
  t.after(() => ctx.close());
  const { call, db, sms, email } = ctx;

  async function register({ phone, name, role, gender = "female" }) {
    const otpRequest = await call("POST", "/api/auth/request-otp", { body: { phone } });
    assert.equal(otpRequest.status, 200, JSON.stringify(otpRequest.data));
    const normalized = `+244${phone.replace(/\D/g, "").slice(-9)}`;
    const code = sms.lastCode(normalized);
    const verify = await call("POST", "/api/auth/verify-otp", { body: { phone, code } });
    assert.equal(verify.status, 200, JSON.stringify(verify.data));
    assert.equal(verify.data.profile_complete, false);
    const token = verify.data.token;
    const upload = await call("POST", "/api/uploads", {
      token,
      body: { data_base64: PNG_BASE64, mime_type: "image/png" },
    });
    assert.equal(upload.status, 201, JSON.stringify(upload.data));
    const patched = await call("PATCH", "/api/me", {
      token,
      body: { full_name: name, gender, role, photo_url: upload.data.url },
    });
    assert.equal(patched.status, 200, JSON.stringify(patched.data));
    assert.equal(patched.data.profile_complete, true);
    return { token, userId: verify.data.user.user_id, photoUrl: upload.data.url };
  }

  async function submitVerification(token, payload) {
    const upload = async (mime = "image/png") => {
      const response = await call("POST", "/api/uploads", {
        token,
        body: { data_base64: PNG_BASE64, mime_type: mime },
      });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      return response.data.url;
    };
    const body = {
      level: payload.level,
      bi_document_url: await upload("image/png"),
      selfie_url: await upload("image/jpeg"),
    };
    if (payload.level === "driver") {
      body.license_url = await upload("image/png");
      body.vehicle_document_url = await upload("image/jpeg");
      body.vehicle = {
        type: "car",
        brand: "Toyota",
        model: "Corolla",
        year: 2018,
        color: "Prata",
        plate: "LD-45-67-BB",
        seats_total: 4,
        has_ac: true,
        photo_url: await upload("image/png"),
      };
    }
    return call("POST", "/api/verification", { token, body });
  }

  await t.test("autenticação por OTP, perfil e privacidade do estado", async () => {
    const bad = await call("POST", "/api/auth/request-otp", { body: { phone: "123" } });
    assert.equal(bad.status, 400);

    const first = await call("POST", "/api/auth/request-otp", { body: { phone: "923 000 001" } });
    assert.equal(first.status, 200);
    assert.ok(first.data.expires_in_seconds > 0);
    // cooldown
    const again = await call("POST", "/api/auth/request-otp", { body: { phone: "923000001" } });
    assert.equal(again.status, 429);

    const wrong = await call("POST", "/api/auth/verify-otp", { body: { phone: "923000001", code: "000000" } });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.data.code === "otp_invalid" || wrong.data.code === "otp_locked", true);

    const code = sms.lastCode("+244923000001");
    const verify = await call("POST", "/api/auth/verify-otp", { body: { phone: "923000001", code } });
    assert.equal(verify.status, 200);
    const token = verify.data.token;
    assert.ok(token);
    assert.equal(verify.data.profile_complete, false);
    assert.equal(verify.data.user.phone, "+244923000001");

    // code is single-use
    const replay = await call("POST", "/api/auth/verify-otp", { body: { phone: "923000001", code } });
    assert.equal(replay.status, 400);

    // incomplete profile cannot access state
    const blocked = await call("GET", "/api/state", { token });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, "profile_incomplete");

    // invalid patch cases
    assert.equal((await call("PATCH", "/api/me", { token, body: { full_name: "Ana", gender: "female", role: "both" } })).status, 422);
    const badMime = await call("POST", "/api/uploads", { token, body: { data_base64: PNG_BASE64, mime_type: "text/plain" } });
    assert.equal(badMime.status, 415);
    const fakePng = await call("POST", "/api/uploads", {
      token,
      body: { data_base64: Buffer.from("not really an image................").toString("base64"), mime_type: "image/png" },
    });
    assert.equal(fakePng.status, 415);

    const upload = await call("POST", "/api/uploads", { token, body: { data_base64: PNG_BASE64, mime_type: "image/png" } });
    assert.equal(upload.status, 201);
    assert.match(upload.data.url, /^\/uploads\/[a-f0-9]{32}\.png$/);

    const patched = await call("PATCH", "/api/me", {
      token,
      body: { full_name: "Ana Silva", gender: "female", role: "passenger", photo_url: upload.data.url },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.profile_complete, true);
    assert.equal(patched.data.user.full_name, "Ana Silva");
    assert.ok(patched.data.user.photo_url.startsWith("http://127.0.0.1:"));

    // uploaded file is served
    const served = await fetch(ctx.base + upload.data.url);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/png");

    const state = await call("GET", "/api/state", { token });
    assert.equal(state.status, 200);
    assert.equal(state.data.me.user_id, verify.data.user.user_id);
    for (const profile of Object.values(state.data.profiles)) {
      assert.equal("phone" in profile, false);
      assert.equal("full_name" in profile, false);
    }
    assert.deepEqual(state.data.rides, []);
    assert.deepEqual(state.data.popular_routes, []);
  });

  await t.test("login por email OTP e telemóvel no perfil", async () => {
    const invalid = await call("POST", "/api/auth/request-email-otp", { body: { email: "sem-email" } });
    assert.equal(invalid.status, 400);

    const request = await call("POST", "/api/auth/request-email-otp", { body: { email: "Novo.Utilizador@example.com" } });
    assert.equal(request.status, 200, JSON.stringify(request.data));
    const wrong = await call("POST", "/api/auth/verify-email-otp", {
      body: { email: "novo.utilizador@example.com", code: "xxxxxx" },
    });
    assert.equal(wrong.status, 400);

    const code = email.lastCode("novo.utilizador@example.com");
    const verified = await call("POST", "/api/auth/verify-email-otp", {
      body: { email: "novo.utilizador@example.com", code },
    });
    assert.equal(verified.status, 200, JSON.stringify(verified.data));
    assert.equal(verified.data.user.email, "novo.utilizador@example.com");
    assert.equal(verified.data.user.email_verified, true);
    assert.equal(verified.data.user.phone, "");
    assert.equal(verified.data.profile_complete, false);

    const upload = await call("POST", "/api/uploads", {
      token: verified.data.token,
      body: { data_base64: PNG_BASE64, mime_type: "image/png" },
    });
    assert.equal(upload.status, 201, JSON.stringify(upload.data));
    const bothOnboarding = await call("PATCH", "/api/me", {
      token: verified.data.token,
      body: {
        phone: "923 000 010",
        full_name: "Novo Utilizador",
        gender: "male",
        role: "both",
        photo_url: upload.data.url,
      },
    });
    assert.equal(bothOnboarding.status, 422, JSON.stringify(bothOnboarding.data));
    assert.equal(bothOnboarding.data.code, "invalid_role");
    const completed = await call("PATCH", "/api/me", {
      token: verified.data.token,
      body: {
        phone: "923 000 010",
        full_name: "Novo Utilizador",
        gender: "male",
        role: "passenger",
        photo_url: upload.data.url,
      },
    });
    assert.equal(completed.status, 200, JSON.stringify(completed.data));
    assert.equal(completed.data.profile_complete, true);
    assert.equal(completed.data.user.phone, "+244923000010");
    assert.equal(completed.data.user.email_verified, true);
    const lockedRole = await call("PATCH", "/api/me", {
      token: verified.data.token,
      body: { role: "driver" },
    });
    assert.equal(lockedRole.status, 422, JSON.stringify(lockedRole.data));
    assert.equal(lockedRole.data.code, "role_locked");
    const lockedBoth = await call("PATCH", "/api/me", {
      token: verified.data.token,
      body: { role: "both" },
    });
    assert.equal(lockedBoth.status, 422, JSON.stringify(lockedBoth.data));
    assert.equal(lockedBoth.data.code, "role_locked");
  });

  // Main actors
  const driver = await register({ phone: "923 100 001", name: "Carlos Motorista", role: "driver" });
  const passenger = await register({ phone: "923 100 002", name: "Beatriz Passageira", role: "passenger" });
  const admin = await register({ phone: "923 100 003", name: "Administradora", role: "passenger" });
  db.prepare("UPDATE users SET is_admin = 1 WHERE user_id = ?").run(admin.userId);

  await t.test("verificação de documentos e aprovação por administrador", async () => {
    // driver submits driver verification
    const v1 = await submitVerification(driver.token, { level: "driver" });
    assert.equal(v1.status, 201, JSON.stringify(v1.data));

    // cannot submit twice while pending
    const duplicate = await submitVerification(driver.token, { level: "driver" });
    assert.equal(duplicate.status, 409);

    const mePending = await call("GET", "/api/me", { token: driver.token });
    assert.equal(mePending.data.user.verification.status, "pending");
    assert.equal(mePending.data.vehicle.brand, "Toyota");

    // passenger submits passenger verification
    const v2 = await submitVerification(passenger.token, { level: "passenger" });
    assert.equal(v2.status, 201, JSON.stringify(v2.data));

    // non-admin cannot review
    const forbidden = await call("POST", `/api/admin/verifications/${v1.data.verification_id}/review`, {
      token: passenger.token,
      body: { action: "approve" },
    });
    assert.equal(forbidden.status, 403);

    // admin sees pending and approves both
    const adminState = await call("GET", "/api/state", { token: admin.token });
    assert.equal(adminState.data.pending_verifications.length, 2);

    const approve1 = await call("POST", `/api/admin/verifications/${v1.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "approve" },
    });
    assert.equal(approve1.status, 200);
    const approve2 = await call("POST", `/api/admin/verifications/${v2.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "approve" },
    });
    assert.equal(approve2.status, 200);

    // reviewing twice conflicts
    const again = await call("POST", `/api/admin/verifications/${v2.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "approve" },
    });
    assert.equal(again.status, 409);

    const driverMe = await call("GET", "/api/me", { token: driver.token });
    assert.equal(driverMe.data.user.verification.status, "approved");
    assert.equal(driverMe.data.user.verification.license_verified, true);
    assert.equal(driverMe.data.user.verification.vehicle_doc_verified, true);
    const passengerMe = await call("GET", "/api/me", { token: passenger.token });
    assert.equal(passengerMe.data.user.verification.status, "approved");
  });

  let rideId = "";
  let threadId = "";

  await t.test("publicar boleia com geocodificação e rota reais", async () => {
    const publish = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Viana",
        destination_name: "Mutamba",
        stop_name: "Estalagem",
        date: futureDateLabel(1),
        time: "07:00",
        seats: 2,
        price_kz: 1000,
        allows_luggage: true,
        women_only: false,
        recurring: true,
        notes: "Saio pontual de Viana.",
      },
    });
    assert.equal(publish.status, 201, JSON.stringify(publish.data));
    rideId = publish.data.ride_id;

    // validation: non-multiple of 50, unknown place, past departure
    const badPrice = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Viana",
        destination_name: "Mutamba",
        date: futureDateLabel(1),
        time: "07:00",
        seats: 1,
        price_kz: 1033,
      },
    });
    assert.equal(badPrice.status, 422);

    const badPlace = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Lugar Inexistente",
        destination_name: "Mutamba",
        date: futureDateLabel(1),
        time: "07:00",
        seats: 1,
        price_kz: 1000,
      },
    });
    assert.equal(badPlace.status, 422);
    assert.equal(badPlace.data.code, "place_not_found");

    const past = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Viana",
        destination_name: "Mutamba",
        date: futureDateLabel(-1),
        time: "07:00",
        seats: 1,
        price_kz: 1000,
      },
    });
    assert.equal(past.status, 422);

    // unverified passenger cannot publish
    const forbidden = await call("POST", "/api/rides", {
      token: passenger.token,
      body: {
        origin_name: "Viana",
        destination_name: "Mutamba",
        date: futureDateLabel(1),
        time: "07:00",
        seats: 1,
        price_kz: 1000,
      },
    });
    assert.equal(forbidden.status, 403);

    const state = await call("GET", "/api/state", { token: passenger.token });
    assert.equal(state.data.rides.length, 1);
    const ride = state.data.rides[0];
    assert.equal(ride.ride_id, rideId);
    assert.equal(ride.seats_available, 2);
    assert.equal(ride.price_full_route_kz, 1000);
    assert.equal(ride.driver_id, driver.userId);
    const route = state.data.routes.find((item) => item.route_id === ride.route_id);
    assert.equal(route.origin.name, "Viana");
    assert.equal(route.origin.lat, PLACES.viana.lat);
    assert.equal(route.stops.length, 1);
    assert.equal(route.distance_km, 20.5); // stub adds 2 km per extra waypoint
    assert.equal(route.polyline, "stub_osrm_polyline");
    assert.deepEqual(state.data.popular_routes, [{ origin: "Viana", destination: "Mutamba", from_kz: 1000 }]);
  });

  await t.test("reservas, lugares, pagamentos e chat privado", async () => {
    // driver cannot book own ride
    const own = await call("POST", `/api/rides/${rideId}/book`, {
      token: driver.token,
      body: { payment_method: "cash" },
    });
    assert.equal(own.status, 409);

    const book = await call("POST", `/api/rides/${rideId}/book`, {
      token: passenger.token,
      body: { payment_method: "cash" },
    });
    assert.equal(book.status, 201, JSON.stringify(book.data));
    assert.equal(book.data.total_price_kz, 1000);
    threadId = book.data.thread_id;

    // duplicate booking
    const duplicate = await call("POST", `/api/rides/${rideId}/book`, {
      token: passenger.token,
      body: { payment_method: "cash" },
    });
    assert.equal(duplicate.status, 409);

    let passengerState = await call("GET", "/api/state", { token: passenger.token });
    let ride = passengerState.data.rides.find((item) => item.ride_id === rideId);
    assert.equal(ride.seats_available, 1);
    assert.equal(ride.seats_occupied, 1);
    assert.equal(passengerState.data.bookings.length, 1);
    assert.equal(passengerState.data.bookings[0].status, "confirmed");
    assert.equal(passengerState.data.payments.length, 1);
    assert.equal(passengerState.data.payments[0].status, "pending");
    assert.equal(passengerState.data.payments[0].method, "cash");
    assert.equal(passengerState.data.threads.length, 1);
    const systemMessage = passengerState.data.messages.find((m) => m.thread_id === threadId);
    assert.equal(systemMessage.type, "system");

    // driver sees passenger public profile on the ride
    const driverState = await call("GET", "/api/state", { token: driver.token });
    const driverRide = driverState.data.rides.find((item) => item.ride_id === rideId);
    assert.equal(driverRide.passengers_public.length, 1);
    assert.equal(driverRide.passengers_public[0].user_id, passenger.userId);
    assert.equal(driverRide.passengers_public[0].pickup_zone, "Viana");

    // another user is not verified yet -> cannot book
    const unverified = await register({ phone: "923 100 004", name: "Daniel Sem Verificação", role: "passenger" });
    const denied = await call("POST", `/api/rides/${rideId}/book`, {
      token: unverified.token,
      body: { payment_method: "cash" },
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.data.code, "passenger_not_verified");

    // chat: passenger sends, driver replies
    const emptyMessage = await call("POST", `/api/threads/${threadId}/messages`, {
      token: passenger.token,
      body: { body: "   " },
    });
    assert.equal(emptyMessage.status, 422);

    const sent = await call("POST", `/api/threads/${threadId}/messages`, {
      token: passenger.token,
      body: { body: "Olá, confirmo a subida em Viana às 07:00." },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));

    // unrelated user cannot read or post in the thread
    const outsider = await call("POST", `/api/threads/${threadId}/messages`, {
      token: unverified.token,
      body: { body: "Intruso" },
    });
    assert.equal(outsider.status, 403);

    const reply = await call("POST", `/api/threads/${threadId}/messages`, {
      token: driver.token,
      body: { body: "Combinado, até amanhã." },
    });
    assert.equal(reply.status, 201);

    // passenger marks thread as read -> driver's reply gets read_at
    const read = await call("POST", `/api/threads/${threadId}/read`, { token: passenger.token });
    assert.equal(read.status, 200);
    passengerState = await call("GET", "/api/state", { token: passenger.token });
    const messages = passengerState.data.messages.filter((m) => m.thread_id === threadId);
    assert.equal(messages.length, 3);
    const driverReply = messages.find((m) => m.body === "Combinado, até amanhã.");
    assert.ok(driverReply.read_at);
    assert.equal(driverReply.sender_role, "driver");

    // payment confirmation: only the driver of the ride can mark it paid
    const paymentId = passengerState.data.payments[0].payment_id;
    const passengerAttempt = await call("POST", `/api/payments/${paymentId}/mark-paid`, { token: passenger.token });
    assert.equal(passengerAttempt.status, 403);
    const paid = await call("POST", `/api/payments/${paymentId}/mark-paid`, { token: driver.token });
    assert.equal(paid.status, 200);
    passengerState = await call("GET", "/api/state", { token: passenger.token });
    assert.equal(passengerState.data.payments[0].status, "paid");
    assert.ok(passengerState.data.payments[0].paid_at);
  });

  await t.test("localização GPS por dispositivo e privacidade da boleia", async () => {
    async function openSse(pathname, token) {
      const controller = new AbortController();
      const response = await fetch(ctx.base + pathname, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (!response.ok) {
        let data = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }
        return { status: response.status, data, close() {} };
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const events = [];
      const waiters = [];
      let buffer = "";
      const notify = () => {
        for (let index = waiters.length - 1; index >= 0; index -= 1) {
          const waiter = waiters[index];
          const found = events.find(waiter.predicate);
          if (found) {
            waiters.splice(index, 1);
            clearTimeout(waiter.timer);
            waiter.resolve(found);
          }
        }
      };
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let boundary;
            while ((boundary = buffer.indexOf("\n\n")) >= 0) {
              const raw = buffer.slice(0, boundary);
              buffer = buffer.slice(boundary + 2);
              let eventName = "message";
              const dataLines = [];
              for (const line of raw.split("\n")) {
                if (line.startsWith("event:")) eventName = line.slice(6).trim();
                else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
              }
              if (dataLines.length > 0) {
                events.push({ event: eventName, data: JSON.parse(dataLines.join("\n")) });
              }
            }
            notify();
          }
        } catch {
          // Stream aborted by the test.
        }
      })();
      return {
        status: response.status,
        events,
        nextEvent(predicate, timeoutMs = 4000) {
          const found = events.find(predicate);
          if (found) return Promise.resolve(found);
          return new Promise((resolve, reject) => {
            const waiter = { predicate, resolve, timer: null };
            waiter.timer = setTimeout(() => {
              const index = waiters.indexOf(waiter);
              if (index >= 0) waiters.splice(index, 1);
              reject(new Error("Tempo esgotado à espera de um evento SSE."));
            }, timeoutMs);
            waiters.push(waiter);
          });
        },
        close() {
          controller.abort();
        },
      };
    }

    const firstFix = {
      lat: -8.9031,
      lng: 13.3742,
      accuracy_m: 12.5,
      altitude_m: 74.2,
      heading_deg: 120,
      speed_mps: 2.4,
      recorded_at: new Date().toISOString(),
    };
    const posted = await call("POST", `/api/rides/${rideId}/locations`, {
      token: passenger.token,
      body: firstFix,
    });
    assert.equal(posted.status, 201, JSON.stringify(posted.data));
    assert.equal(posted.data.location.role, "passenger");
    assert.equal(posted.data.location.user_id, passenger.userId);
    assert.equal(posted.data.location.ride_id, rideId);
    assert.equal(posted.data.location.accuracy_m, 12.5);
    assert.equal(posted.data.location.heading_deg, 120);
    assert.equal(posted.data.location.speed_mps, 2.4);

    // Driver shares their own device location too.
    const driverFix = await call("POST", `/api/rides/${rideId}/locations`, {
      token: driver.token,
      body: { lat: -8.9015, lng: 13.372, accuracy_m: 8, heading_deg: 45, speed_mps: 7.5 },
    });
    assert.equal(driverFix.status, 201, JSON.stringify(driverFix.data));
    assert.equal(driverFix.data.location.role, "driver");

    // Newer passenger fix replaces the previous one in the "latest" queries.
    const newerFix = await call("POST", `/api/rides/${rideId}/locations`, {
      token: passenger.token,
      body: { lat: -8.904, lng: 13.375, accuracy_m: 6, recorded_at: new Date(Date.now() + 1000).toISOString() },
    });
    assert.equal(newerFix.status, 201, JSON.stringify(newerFix.data));

    const driverLocations = await call("GET", `/api/rides/${rideId}/locations`, { token: driver.token });
    assert.equal(driverLocations.status, 200, JSON.stringify(driverLocations.data));
    assert.equal(driverLocations.data.locations.length, 2);
    const driverSeesPassenger = driverLocations.data.locations.find((loc) => loc.user_id === passenger.userId);
    assert.equal(driverSeesPassenger.lat, -8.904);
    assert.equal(driverSeesPassenger.accuracy_m, 6);

    const passengerLocations = await call("GET", `/api/rides/${rideId}/locations`, { token: passenger.token });
    assert.equal(passengerLocations.status, 200);
    assert.deepEqual(
      passengerLocations.data.locations.map((loc) => loc.user_id).sort(),
      [driver.userId, passenger.userId].sort(),
    );

    // Real-time SSE stream: initial snapshot, then a pushed update as soon as a fix arrives.
    const stream = await openSse(`/api/rides/${rideId}/locations/stream`, passenger.token);
    assert.equal(stream.status, 200);
    const initialEvent = await stream.nextEvent((event) => event.event === "locations");
    assert.deepEqual(
      initialEvent.data.locations.map((loc) => loc.user_id).sort(),
      [driver.userId, passenger.userId].sort(),
    );
    const pushedFix = await call("POST", `/api/rides/${rideId}/locations`, {
      token: driver.token,
      body: { lat: -8.9025, lng: 13.3725, accuracy_m: 5 },
    });
    assert.equal(pushedFix.status, 201, JSON.stringify(pushedFix.data));
    const pushedEvent = await stream.nextEvent(
      (event) =>
        event.event === "locations" &&
        event.data.locations.some((loc) => loc.user_id === driver.userId && loc.lat === -8.9025),
    );
    assert.ok(pushedEvent);
    assert.equal(pushedEvent.data.locations.length, 2);
    stream.close();

    const outsiderStream = await call("GET", `/api/rides/${rideId}/locations/stream`, { token: admin.token });
    assert.equal(outsiderStream.status, 403);
    assert.equal(outsiderStream.data.code, "location_forbidden");

    // Snapshot exposes live locations only to ride participants (never to outsiders).
    const driverState = await call("GET", "/api/state", { token: driver.token });
    const driverSnapshotLocations = driverState.data.device_locations.filter((loc) => loc.ride_id === rideId);
    assert.equal(driverSnapshotLocations.length, 2);
    assert.equal(
      driverSnapshotLocations.find((loc) => loc.user_id === passenger.userId).lat,
      -8.904,
    );
    const adminState = await call("GET", "/api/state", { token: admin.token });
    assert.equal(adminState.data.device_locations.some((loc) => loc.ride_id === rideId), false);

    // Non-participants cannot post or read a ride's location.
    const outsiderPost = await call("POST", `/api/rides/${rideId}/locations`, {
      token: admin.token,
      body: { lat: -8.9, lng: 13.3 },
    });
    assert.equal(outsiderPost.status, 403);
    assert.equal(outsiderPost.data.code, "location_forbidden");
    const outsiderGet = await call("GET", `/api/rides/${rideId}/locations`, { token: admin.token });
    assert.equal(outsiderGet.status, 403);

    // Invalid GPS metrics are rejected.
    const invalidCoords = await call("POST", `/api/rides/${rideId}/locations`, {
      token: passenger.token,
      body: { lat: 123, lng: 13.3 },
    });
    assert.equal(invalidCoords.status, 422);
    assert.equal(invalidCoords.data.code, "invalid_location");
    const invalidMetric = await call("POST", `/api/rides/${rideId}/locations`, {
      token: passenger.token,
      body: { lat: -8.9, lng: 13.3, speed_mps: -5 },
    });
    assert.equal(invalidMetric.status, 422);
    assert.equal(invalidMetric.data.code, "invalid_location");

    const missingRide = await call("POST", "/api/rides/ride_inexistente/locations", {
      token: passenger.token,
      body: { lat: -8.9, lng: 13.3 },
    });
    assert.equal(missingRide.status, 404);
  });

  await t.test("conclusão da viagem, avaliações e fecho do chat 2h depois", async () => {
    const early = await call("POST", `/api/rides/${rideId}/complete`, { token: driver.token });
    assert.equal(early.status, 409);
    assert.equal(early.data.code, "ride_not_departed");

    // time travel in the test database: departure was one hour ago
    db.prepare("UPDATE rides SET departure_at = ? WHERE ride_id = ?").run(
      angolaIso(new Date(Date.now() - 3600_000)),
      rideId,
    );

    const nonDriver = await call("POST", `/api/rides/${rideId}/complete`, { token: passenger.token });
    assert.equal(nonDriver.status, 403);

    const complete = await call("POST", `/api/rides/${rideId}/complete`, { token: driver.token });
    assert.equal(complete.status, 200);

    // Location sharing closes when the ride is completed.
    const lateLocation = await call("POST", `/api/rides/${rideId}/locations`, {
      token: passenger.token,
      body: { lat: -8.905, lng: 13.376 },
    });
    assert.equal(lateLocation.status, 409);
    assert.equal(lateLocation.data.code, "ride_not_active");
    const lateStream = await call("GET", `/api/rides/${rideId}/locations/stream`, { token: passenger.token });
    assert.equal(lateStream.status, 409);
    assert.equal(lateStream.data.code, "ride_not_active");

    const passengerState = await call("GET", "/api/state", { token: passenger.token });
    const ride = passengerState.data.rides.find((item) => item.ride_id === rideId);
    assert.equal(ride.status, "completed");
    assert.ok(ride.completed_at);
    assert.equal(passengerState.data.device_locations.some((loc) => loc.ride_id === rideId), false);
    assert.equal(passengerState.data.bookings[0].status, "completed");
    assert.equal(passengerState.data.me.trips_completed, 1);

    // ratings: passenger rates driver
    const badStars = await call("POST", "/api/ratings", {
      token: passenger.token,
      body: { ride_id: rideId, ratee_id: driver.userId, stars: 9 },
    });
    assert.equal(badStars.status, 422);

    const rateDriver = await call("POST", "/api/ratings", {
      token: passenger.token,
      body: { ride_id: rideId, ratee_id: driver.userId, stars: 5, comment: "Excelente viagem" },
    });
    assert.equal(rateDriver.status, 201);
    const rateAgain = await call("POST", "/api/ratings", {
      token: passenger.token,
      body: { ride_id: rideId, ratee_id: driver.userId, stars: 4 },
    });
    assert.equal(rateAgain.status, 409);

    // driver rates passenger; cannot rate outsider
    const ratePassenger = await call("POST", "/api/ratings", {
      token: driver.token,
      body: { ride_id: rideId, ratee_id: passenger.userId, stars: 4 },
    });
    assert.equal(ratePassenger.status, 201);
    const rateOutsider = await call("POST", "/api/ratings", {
      token: driver.token,
      body: { ride_id: rideId, ratee_id: admin.userId, stars: 5 },
    });
    assert.equal(rateOutsider.status, 403);

    const driverState = await call("GET", "/api/state", { token: driver.token });
    assert.equal(driverState.data.profiles[driver.userId].rating_avg, 5);
    assert.equal(driverState.data.profiles[driver.userId].trips_completed, 1);
    assert.equal(driverState.data.profiles[passenger.userId].rating_avg, 4);

    // chat still works within 2h after completion, closes after that
    const withinWindow = await call("POST", `/api/threads/${threadId}/messages`, {
      token: passenger.token,
      body: { body: "Obrigada pela viagem!" },
    });
    assert.equal(withinWindow.status, 201);

    db.prepare("UPDATE rides SET completed_at = ? WHERE ride_id = ?").run(
      angolaIso(new Date(Date.now() - 3 * 3600_000)),
      rideId,
    );
    const closed = await call("POST", `/api/threads/${threadId}/messages`, {
      token: passenger.token,
      body: { body: "Já passou o prazo" },
    });
    assert.equal(closed.status, 403);
    assert.equal(closed.data.code, "thread_closed");
  });

  await t.test("cancelamentos libertam lugares, fecham chat e atualizam pagamentos", async () => {
    async function publishSimple(daysAhead) {
      const response = await call("POST", "/api/rides", {
        token: driver.token,
        body: {
          origin_name: "Cazenga",
          destination_name: "Talatona",
          date: futureDateLabel(daysAhead),
          time: "06:45",
          seats: 1,
          price_kz: 1200,
          allows_luggage: true,
          women_only: false,
          recurring: false,
        },
      });
      assert.equal(response.status, 201, JSON.stringify(response.data));
      return response.data.ride_id;
    }

    // Passenger cancels
    const rideA = await publishSimple(2);
    const bookingA = await call("POST", `/api/rides/${rideA}/book`, {
      token: passenger.token,
      body: { payment_method: "transfer" },
    });
    assert.equal(bookingA.status, 201);

    // ride is full now
    const other = await register({ phone: "923 100 005", name: "Eva Passageira", role: "passenger" });
    const v = await submitVerification(other.token, { level: "passenger" });
    await call("POST", `/api/admin/verifications/${v.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "approve" },
    });
    const full = await call("POST", `/api/rides/${rideA}/book`, {
      token: other.token,
      body: { payment_method: "cash" },
    });
    assert.equal(full.status, 409);
    assert.equal(full.data.code, "ride_full");

    const cancel = await call("POST", `/api/bookings/${bookingA.data.booking_id}/cancel`, { token: passenger.token });
    assert.equal(cancel.status, 200);
    let state = await call("GET", "/api/state", { token: passenger.token });
    const rideAfter = state.data.rides.find((item) => item.ride_id === rideA);
    assert.equal(rideAfter.status, "active");
    assert.equal(rideAfter.seats_available, 1);
    const cancelledBooking = state.data.bookings.find((item) => item.booking_id === bookingA.data.booking_id);
    assert.equal(cancelledBooking.status, "cancelled");
    const failedPayment = state.data.payments.find((item) => item.booking_id === bookingA.data.booking_id);
    assert.equal(failedPayment.status, "failed");
    const closedThread = state.data.threads.find((item) => item.thread_id === bookingA.data.thread_id);
    assert.equal(closedThread.status, "closed");

    const chatAfterCancel = await call("POST", `/api/threads/${bookingA.data.thread_id}/messages`, {
      token: passenger.token,
      body: { body: "Ainda dá?" },
    });
    assert.equal(chatAfterCancel.status, 403);

    // Driver cancels ride with a paid booking -> refunded + booking cancelled
    const rideB = await publishSimple(3);
    const bookingB = await call("POST", `/api/rides/${rideB}/book`, {
      token: passenger.token,
      body: { payment_method: "cash" },
    });
    assert.equal(bookingB.status, 201);
    state = await call("GET", "/api/state", { token: passenger.token });
    const paymentB = state.data.payments.find((item) => item.booking_id === bookingB.data.booking_id);
    await call("POST", `/api/payments/${paymentB.payment_id}/mark-paid`, { token: driver.token });

    const nonDriverCancel = await call("POST", `/api/rides/${rideB}/cancel`, { token: passenger.token });
    assert.equal(nonDriverCancel.status, 403);
    const driverCancel = await call("POST", `/api/rides/${rideB}/cancel`, { token: driver.token });
    assert.equal(driverCancel.status, 200);

    state = await call("GET", "/api/state", { token: passenger.token });
    const rideBCancelled = state.data.rides.find((item) => item.ride_id === rideB);
    assert.equal(rideBCancelled.status, "cancelled");
    const bookingBCancelled = state.data.bookings.find((item) => item.booking_id === bookingB.data.booking_id);
    assert.equal(bookingBCancelled.status, "cancelled");
    const paymentBRefunded = state.data.payments.find((item) => item.booking_id === bookingB.data.booking_id);
    assert.equal(paymentBRefunded.status, "refunded");
    assert.equal(state.data.threads.find((item) => item.thread_id === bookingB.data.thread_id).status, "closed");

    // cancelled ride no longer appears for other users' search
    const otherState = await call("GET", "/api/state", { token: other.token });
    assert.equal(otherState.data.rides.some((item) => item.ride_id === rideB), false);
  });

  await t.test("rejeição de verificação e nova submissão", async () => {
    const user = await register({ phone: "923 100 006", name: "Filipe", role: "passenger" });
    const first = await submitVerification(user.token, { level: "passenger" });
    assert.equal(first.status, 201);
    const reject = await call("POST", `/api/admin/verifications/${first.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "reject", reason: "bi_photo_blurry" },
    });
    assert.equal(reject.status, 200);
    let me = await call("GET", "/api/me", { token: user.token });
    assert.equal(me.data.user.verification.status, "rejected");
    assert.equal(me.data.user.verification.rejection_reason, "bi_photo_blurry");

    // rejected user can resubmit
    const second = await submitVerification(user.token, { level: "passenger" });
    assert.equal(second.status, 201);
    me = await call("GET", "/api/me", { token: user.token });
    assert.equal(me.data.user.verification.status, "pending");
  });

  await t.test("boleia já partida não aceita reservas; pagamento confirmável após conclusão; tipo de conta bloqueado", async () => {
    const late = await register({ phone: "923 100 008", name: "Gina Passageira", role: "passenger" });
    const verification = await submitVerification(late.token, { level: "passenger" });
    await call("POST", `/api/admin/verifications/${verification.data.verification_id}/review`, {
      token: admin.token,
      body: { action: "approve" },
    });

    // A ride whose departure time has passed (but still not expired) rejects new bookings.
    const departed = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Talatona",
        destination_name: "Mutamba",
        date: futureDateLabel(4),
        time: "08:00",
        seats: 1,
        price_kz: 1000,
      },
    });
    assert.equal(departed.status, 201, JSON.stringify(departed.data));
    const departedRideId = departed.data.ride_id;
    db.prepare("UPDATE rides SET departure_at = ? WHERE ride_id = ?").run(
      angolaIso(new Date(Date.now() - 60 * 60 * 1000)),
      departedRideId,
    );
    const lateBooking = await call("POST", `/api/rides/${departedRideId}/book`, {
      token: late.token,
      body: { payment_method: "cash" },
    });
    assert.equal(lateBooking.status, 409);
    assert.equal(lateBooking.data.code, "ride_departed");

    // A payment can still be confirmed by the driver after the ride is completed.
    const ride = await call("POST", "/api/rides", {
      token: driver.token,
      body: {
        origin_name: "Talatona",
        destination_name: "Mutamba",
        date: futureDateLabel(4),
        time: "09:00",
        seats: 1,
        price_kz: 1200,
      },
    });
    assert.equal(ride.status, 201, JSON.stringify(ride.data));
    const booking = await call("POST", `/api/rides/${ride.data.ride_id}/book`, {
      token: late.token,
      body: { payment_method: "transfer" },
    });
    assert.equal(booking.status, 201, JSON.stringify(booking.data));
    db.prepare("UPDATE rides SET departure_at = ? WHERE ride_id = ?").run(
      angolaIso(new Date(Date.now() - 60 * 60 * 1000)),
      ride.data.ride_id,
    );
    const completed = await call("POST", `/api/rides/${ride.data.ride_id}/complete`, { token: driver.token });
    assert.equal(completed.status, 200, JSON.stringify(completed.data));
    let state = await call("GET", "/api/state", { token: driver.token });
    const payment = state.data.payments.find((item) => item.booking_id === booking.data.booking_id);
    assert.equal(payment.status, "pending");
    const paid = await call("POST", `/api/payments/${payment.payment_id}/mark-paid`, { token: driver.token });
    assert.equal(paid.status, 200, JSON.stringify(paid.data));
    state = await call("GET", "/api/state", { token: driver.token });
    assert.equal(state.data.payments.find((item) => item.payment_id === payment.payment_id).status, "paid");

    // An approved passenger cannot resubmit passenger verification...
    const redundant = await submitVerification(passenger.token, { level: "passenger" });
    assert.equal(redundant.status, 409);
    // ...nor request driver verification: the account type is locked.
    const upgrade = await submitVerification(passenger.token, { level: "driver" });
    assert.equal(upgrade.status, 422, JSON.stringify(upgrade.data));
    assert.equal(upgrade.data.code, "role_locked");
    // Publishing remains blocked for a passenger.
    const publishDenied = await call("POST", "/api/rides", {
      token: passenger.token,
      body: {
        origin_name: "Talatona",
        destination_name: "Mutamba",
        date: futureDateLabel(4),
        time: "10:00",
        seats: 1,
        price_kz: 1000,
      },
    });
    assert.equal(publishDenied.status, 403);
    // A passenger can never change role, not even to "both".
    for (const nextRole of ["driver", "both"]) {
      const attempt = await call("PATCH", "/api/me", { token: passenger.token, body: { role: nextRole } });
      assert.equal(attempt.status, 422, JSON.stringify(attempt.data));
      assert.equal(attempt.data.code, "role_locked");
    }
    // A driver cannot switch to passenger or "both", nor request passenger verification.
    for (const nextRole of ["passenger", "both"]) {
      const attempt = await call("PATCH", "/api/me", { token: driver.token, body: { role: nextRole } });
      assert.equal(attempt.status, 422, JSON.stringify(attempt.data));
      assert.equal(attempt.data.code, "role_locked");
    }
    const passengerVerification = await submitVerification(driver.token, { level: "passenger" });
    assert.equal(passengerVerification.status, 422, JSON.stringify(passengerVerification.data));
    assert.equal(passengerVerification.data.code, "role_locked");
  });

  await t.test("logout revoga a sessão", async () => {
    const temp = await register({ phone: "923 100 007", name: "Temp User", role: "passenger" });
    assert.equal((await call("GET", "/api/me", { token: temp.token })).status, 200);
    const logout = await call("POST", "/api/auth/logout", { token: temp.token });
    assert.equal(logout.status, 200);
    const after = await call("GET", "/api/me", { token: temp.token });
    assert.equal(after.status, 401);
  });
});

async function registerActor(call, sms, { phone, name, role, gender = "female" }) {
  const otpRequest = await call("POST", "/api/auth/request-otp", { body: { phone } });
  assert.equal(otpRequest.status, 200, JSON.stringify(otpRequest.data));
  const normalized = `+244${phone.replace(/\D/g, "").slice(-9)}`;
  const code = sms.lastCode(normalized);
  const verify = await call("POST", "/api/auth/verify-otp", { body: { phone, code } });
  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  const token = verify.data.token;
  const upload = await call("POST", "/api/uploads", {
    token,
    body: { data_base64: PNG_BASE64, mime_type: "image/png" },
  });
  assert.equal(upload.status, 201, JSON.stringify(upload.data));
  const patched = await call("PATCH", "/api/me", {
    token,
    body: { full_name: name, gender, role, photo_url: upload.data.url },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  return { token, userId: verify.data.user.user_id, photoUrl: upload.data.url };
}

async function submitAndApproveVerification(call, adminToken, token, level) {
  const upload = async (mime = "image/png") => {
    const response = await call("POST", "/api/uploads", {
      token,
      body: { data_base64: PNG_BASE64, mime_type: mime },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data.url;
  };
  const body = {
    level,
    bi_document_url: await upload("image/png"),
    selfie_url: await upload("image/jpeg"),
  };
  if (level === "driver") {
    body.license_url = await upload("image/png");
    body.vehicle_document_url = await upload("image/jpeg");
    body.vehicle = {
      type: "car",
      brand: "Toyota",
      model: "Corolla",
      year: 2019,
      color: "Branco",
      plate: "LD-77-88-BB",
      seats_total: 4,
      has_ac: true,
      photo_url: await upload("image/png"),
    };
  }
  const submit = await call("POST", "/api/verification", { token, body });
  assert.equal(submit.status, 201, JSON.stringify(submit.data));
  const approve = await call("POST", `/api/admin/verifications/${submit.data.verification_id}/review`, {
    token: adminToken,
    body: { action: "approve" },
  });
  assert.equal(approve.status, 200, JSON.stringify(approve.data));
}

test("Motor de rotas: ORS com waypoints obrigatórios, cache e fallback OSRM", async () => {
  const db = openDb(":memory:");
  try {
    const points = [
      { name: "Viana", lat: -8.903, lng: 13.374 },
      { name: "Cazenga", lat: -8.827, lng: 13.295 },
      { name: "Mutamba", lat: -8.814, lng: 13.23 },
    ];
    const calls = [];
    const fakeFetch = async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url).includes("openrouteservice")) {
        return {
          ok: true,
          async json() {
            return { routes: [{ summary: { distance: 12345, duration: 900 }, geometry: "ors_polyline" }] };
          },
        };
      }
      throw new Error(`Chamada inesperada: ${url}`);
    };
    const geo = createOsmGeo({
      db,
      userAgent: "test-agent",
      fetchImpl: fakeFetch,
      minIntervalMs: 0,
      orsApiKey: "secret-ors",
    });
    assert.equal(geo.provider, "ors");
    assert.equal(geo.orsConfigured, true);

    const first = await geo.route(points);
    assert.equal(first.provider, "ors");
    assert.equal(first.distance_km, 12.3);
    assert.equal(first.duration_min, 15);
    assert.equal(first.polyline, "ors_polyline");
    assert.equal(first.waypoints_hash, waypointsHash(points));
    const orsCall = calls.find((item) => item.url.includes("openrouteservice"));
    assert.ok(orsCall);
    assert.equal(orsCall.options.method, "POST");
    assert.equal(orsCall.options.headers.Authorization, "secret-ors");
    const sentBody = JSON.parse(orsCall.options.body);
    assert.deepEqual(
      sentBody.coordinates,
      points.map((point) => [point.lng, point.lat]),
    );
    assert.equal(calls.length, 1);

    // Same ordered waypoints are served from the SQLite cache.
    const cached = await geo.route(points);
    assert.deepEqual(cached, first);
    assert.equal(calls.length, 1);

    const points2 = [
      { name: "Talatona", lat: -8.915, lng: 13.185 },
      { name: "Mutamba", lat: -8.814, lng: 13.23 },
    ];
    let orsAttempts = 0;
    let osrmCalls = 0;
    const fallbackFetch = async (url) => {
      if (String(url).includes("openrouteservice")) {
        orsAttempts += 1;
        return { ok: false, status: 503, async json() { return {}; } };
      }
      if (String(url).includes("router.project-osrm.org")) {
        osrmCalls += 1;
        const coords = String(url).split("/route/v1/driving/")[1].split("?")[0].split(";");
        assert.deepEqual(
          coords,
          points2.map((point) => `${point.lng},${point.lat}`),
        );
        return {
          ok: true,
          async json() {
            return { routes: [{ distance: 16000, duration: 1200, geometry: "osrm_polyline" }] };
          },
        };
      }
      throw new Error(`Chamada inesperada: ${url}`);
    };
    const geoFallback = createOsmGeo({
      db,
      userAgent: "test-agent",
      fetchImpl: fallbackFetch,
      minIntervalMs: 0,
      orsApiKey: "secret-ors",
    });
    const fallback = await geoFallback.route(points2);
    assert.equal(orsAttempts, 1);
    assert.equal(osrmCalls, 1);
    assert.equal(fallback.provider, "osrm");
    assert.equal(fallback.distance_km, 16);
    assert.equal(fallback.duration_min, 20);
    assert.equal(fallback.polyline, "osrm_polyline");
    assert.equal(fallback.waypoints_hash, waypointsHash(points2));

    // Fallback results are cached too.
    const fallbackCached = await geoFallback.route(points2);
    assert.deepEqual(fallbackCached, fallback);
    assert.equal(osrmCalls, 1);
  } finally {
    db.close();
  }
});

function createMarketGeo() {
  const places = {
    viana: { lat: -8.903, lng: 13.374 },
    estalagem: { lat: -8.885, lng: 13.335 },
    mutamba: { lat: -8.814, lng: 13.23 },
    cazenga: { lat: -8.827, lng: 13.295 },
    talatona: { lat: -8.915, lng: 13.185 },
    longe: { lat: -8.895, lng: 13.385 },
  };
  return {
    provider: "ors",
    iterable: true,
    async geocode(rawName) {
      const name = String(rawName).trim();
      const point = places[name.toLowerCase()];
      if (!point) throw new AppError(422, `Não encontrámos "${name}" em Angola.`, "place_not_found");
      return { name, lat: point.lat, lng: point.lng };
    },
    async route(points) {
      const names = points.map((point) => String(point.name ?? "").toLowerCase());
      let distance = 20;
      let duration = 40;
      if (names.includes("estalagem")) {
        distance += 3;
        duration += 7;
      }
      if (names.includes("longe")) {
        distance += 8;
        duration += 15;
      }
      return {
        distance_km: distance,
        duration_min: duration,
        polyline: "stub_market_polyline",
        provider: "ors",
        waypoints_hash: waypointsHash(points),
      };
    },
  };
}

test("Marketplace: rotas, pedidos, matching, ofertas, reserva e cancelamentos", async (t) => {
  const ctx = await startServer({ geo: createMarketGeo() });
  t.after(() => ctx.close());
  const { call, db, sms } = ctx;

  const driver = await registerActor(call, sms, {
    phone: "923 200 001",
    name: "Motorista Mercado",
    role: "driver",
  });
  const passenger = await registerActor(call, sms, {
    phone: "923 200 002",
    name: "Passageira Mercado",
    role: "passenger",
  });
  const admin = await registerActor(call, sms, {
    phone: "923 200 003",
    name: "Administrador Mercado",
    role: "passenger",
  });
  db.prepare("UPDATE users SET is_admin = 1 WHERE user_id = ?").run(admin.userId);
  await submitAndApproveVerification(call, admin.token, driver.token, "driver");
  await submitAndApproveVerification(call, admin.token, passenger.token, "passenger");

  // --- Route library: driver private -> public, admin official/promote/demote ---
  const deniedRoute = await call("POST", "/api/routes", {
    token: passenger.token,
    body: { origin_name: "Viana", destination_name: "Mutamba" },
  });
  assert.equal(deniedRoute.status, 403);
  assert.equal(deniedRoute.data.code, "driver_not_verified");

  const badDetourRoute = await call("POST", "/api/routes", {
    token: driver.token,
    body: { origin_name: "Viana", destination_name: "Mutamba", max_detour_min: 7 },
  });
  assert.equal(badDetourRoute.status, 422);
  assert.equal(badDetourRoute.data.code, "invalid_detour");

  const routeCreated = await call("POST", "/api/routes", {
    token: driver.token,
    body: {
      origin_name: "Viana",
      destination_name: "Mutamba",
      stops: ["Cazenga"],
      max_detour_min: 5,
      departure_time: "07:30",
      recurring: true,
    },
  });
  assert.equal(routeCreated.status, 201, JSON.stringify(routeCreated.data));
  const driverRouteId = routeCreated.data.route_id;
  const createdRoute = routeCreated.data.route;
  assert.equal(createdRoute.kind, "driver");
  assert.equal(createdRoute.visibility, "private");
  assert.equal(createdRoute.max_detour_min, 5);
  assert.equal(createdRoute.provider, "ors");
  assert.equal(createdRoute.waypoints_hash, waypointsHash([
    { lat: -8.903, lng: 13.374 },
    { lat: -8.827, lng: 13.295 },
    { lat: -8.814, lng: 13.23 },
  ]));
  assert.deepEqual(createdRoute.stops.map((stop) => [stop.name, stop.order]), [["Cazenga", 1]]);
  assert.equal(createdRoute.distance_km, 20);
  assert.equal(createdRoute.duration_min, 40);
  assert.deepEqual(createdRoute.weekdays, ["mon", "tue", "wed", "thu", "fri"]);

  const passengerPrivateRoutes = await call("GET", "/api/routes", { token: passenger.token });
  assert.equal(passengerPrivateRoutes.data.routes.some((route) => route.route_id === driverRouteId), false);
  const driverRoutesBefore = await call("GET", "/api/routes", { token: driver.token });
  assert.equal(driverRoutesBefore.data.routes.some((route) => route.route_id === driverRouteId), true);

  const forbiddenPatch = await call("PATCH", `/api/routes/${driverRouteId}`, {
    token: passenger.token,
    body: { visibility: "public" },
  });
  assert.equal(forbiddenPatch.status, 403);
  const publishedRoute = await call("PATCH", `/api/routes/${driverRouteId}`, {
    token: driver.token,
    body: { visibility: "public" },
  });
  assert.equal(publishedRoute.status, 200, JSON.stringify(publishedRoute.data));
  assert.equal(publishedRoute.data.route.visibility, "public");
  const passengerPublicRoutes = await call("GET", "/api/routes", { token: passenger.token });
  assert.equal(passengerPublicRoutes.data.routes.some((route) => route.route_id === driverRouteId), true);

  const nonAdminOfficial = await call("POST", "/api/admin/routes/official", {
    token: driver.token,
    body: { origin_name: "Viana", destination_name: "Mutamba" },
  });
  assert.equal(nonAdminOfficial.status, 403);

  const officialCreated = await call("POST", "/api/admin/routes/official", {
    token: admin.token,
    body: { origin_name: "Viana", destination_name: "Mutamba", stops: ["Cazenga"], max_detour_min: 10 },
  });
  assert.equal(officialCreated.status, 201, JSON.stringify(officialCreated.data));
  const officialRouteId = officialCreated.data.route_id;
  assert.equal(officialCreated.data.route.kind, "official");
  assert.equal(officialCreated.data.route.visibility, "public");
  assert.equal(officialCreated.data.route.max_detour_min, 10);

  const promoted = await call("POST", `/api/admin/routes/${driverRouteId}/promote`, { token: admin.token });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.data));
  assert.equal(promoted.data.route.kind, "official");
  assert.equal(promoted.data.route.visibility, "public");
  const adminRoutes = await call("GET", "/api/admin/routes", { token: admin.token });
  assert.equal(adminRoutes.data.routes.some((route) => route.route_id === driverRouteId), true);
  assert.equal((await call("GET", "/api/admin/routes", { token: driver.token })).status, 403);

  const demoted = await call("POST", `/api/admin/routes/${driverRouteId}/demote`, { token: admin.token });
  assert.equal(demoted.status, 200, JSON.stringify(demoted.data));
  assert.equal(demoted.data.route.kind, "driver");
  assert.equal(demoted.data.route.visibility, "private");

  // --- Rides using a stored route, cloning when max detour differs ---
  const rideOfficial = await call("POST", "/api/rides", {
    token: driver.token,
    body: {
      route_id: officialRouteId,
      date: futureDateLabel(2),
      time: "08:00",
      seats: 2,
      price_kz: 1200,
    },
  });
  assert.equal(rideOfficial.status, 201, JSON.stringify(rideOfficial.data));
  assert.equal(rideOfficial.data.route_id, officialRouteId);
  const officialRideId = rideOfficial.data.ride_id;

  const rideClone = await call("POST", "/api/rides", {
    token: driver.token,
    body: {
      route_id: officialRouteId,
      max_detour_min: 5,
      date: futureDateLabel(2),
      time: "09:00",
      seats: 2,
      price_kz: 1200,
    },
  });
  assert.equal(rideClone.status, 201, JSON.stringify(rideClone.data));
  assert.notEqual(rideClone.data.route_id, officialRouteId);
  const cloneRideId = rideClone.data.ride_id;
  const cloneRouteId = rideClone.data.route_id;
  const driverRoutesWithClone = await call("GET", "/api/routes", { token: driver.token });
  const cloned = driverRoutesWithClone.data.routes.find((route) => route.route_id === cloneRouteId);
  assert.ok(cloned);
  assert.equal(cloned.kind, "driver");
  assert.equal(cloned.visibility, "private");
  assert.equal(cloned.max_detour_min, 5);
  assert.equal(cloned.origin.name, "Viana");
  assert.equal(cloned.destination.name, "Mutamba");
  assert.deepEqual(cloned.stops.map((stop) => stop.name), ["Cazenga"]);
  assert.equal(cloned.provider, "ors");
  assert.ok(cloned.waypoints_hash);
  const officialAfterClone = driverRoutesWithClone.data.routes.find((route) => route.route_id === officialRouteId);
  assert.equal(officialAfterClone.max_detour_min, 10);

  // --- Passenger request: approximate zone only until exact pickup is confirmed ---
  const driverRequestDenied = await call("POST", "/api/requests", {
    token: driver.token,
    body: {
      origin_name: "Estalagem",
      destination_name: "Mutamba",
      date: futureDateLabel(2),
      time: "08:30",
      seats: 1,
      offered_price_kz: 1200,
    },
  });
  assert.equal(driverRequestDenied.status, 403);
  assert.equal(driverRequestDenied.data.code, "passenger_not_verified");

  const requestCreated = await call("POST", "/api/requests", {
    token: passenger.token,
    body: {
      origin_name: "Estalagem",
      destination_name: "Mutamba",
      date: futureDateLabel(2),
      time: "08:30",
      seats: 1,
      offered_price_kz: 1200,
      max_detour_min: 10,
      notes: "Tenho uma mala pequena.",
    },
  });
  assert.equal(requestCreated.status, 201, JSON.stringify(requestCreated.data));
  const requestId = requestCreated.data.request_id;
  assert.equal(requestCreated.data.request.origin.name, "Estalagem");
  assert.equal(requestCreated.data.request.exact_pickup, null);
  assert.equal(requestCreated.data.request.status, "open");

  const driverStateBeforeExact = await call("GET", "/api/state", { token: driver.token });
  const driverRequestBeforeExact = driverStateBeforeExact.data.requests.find((item) => item.request_id === requestId);
  assert.ok(driverRequestBeforeExact);
  assert.equal(driverRequestBeforeExact.exact_pickup, null);
  assert.equal(driverRequestBeforeExact.passenger_public.full_name, undefined);
  assert.equal(driverRequestBeforeExact.passenger_public.phone, undefined);

  const driverRequestsList = await call("GET", "/api/requests", { token: driver.token });
  const listedRequest = driverRequestsList.data.requests.find((item) => item.request_id === requestId);
  assert.ok(listedRequest);
  assert.equal(listedRequest.exact_pickup, null);
  const adminRequestsList = await call("GET", "/api/requests", { token: admin.token });
  assert.equal(adminRequestsList.data.requests.some((item) => item.request_id === requestId), false);

  const forbiddenPickup = await call("PATCH", `/api/requests/${requestId}/pickup`, {
    token: driver.token,
    body: { exact_pickup_name: "Cazenga" },
  });
  assert.equal(forbiddenPickup.status, 403);
  const exactSet = await call("PATCH", `/api/requests/${requestId}/pickup`, {
    token: passenger.token,
    body: { exact_pickup_name: "Longe" },
  });
  assert.equal(exactSet.status, 200, JSON.stringify(exactSet.data));
  assert.equal(exactSet.data.request.exact_pickup.name, "Longe");

  // Drivers never see the exact pickup point before accepting an offer.
  const driverStateAfterExact = await call("GET", "/api/state", { token: driver.token });
  assert.equal(
    driverStateAfterExact.data.requests.find((item) => item.request_id === requestId).exact_pickup,
    null,
  );
  const passengerStateAfterExact = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(
    passengerStateAfterExact.data.requests.find((item) => item.request_id === requestId).exact_pickup.name,
    "Longe",
  );

  // --- Matching: compatible official route vs. stricter cloned route ---
  const passengerMatches = await call("GET", "/api/requests/matches", { token: passenger.token });
  assert.equal(passengerMatches.status, 403);
  assert.equal(passengerMatches.data.code, "driver_not_verified");

  const matches = await call("GET", "/api/requests/matches", { token: driver.token });
  assert.equal(matches.status, 200, JSON.stringify(matches.data));
  const officialMatch = matches.data.matches.find(
    (match) => match.request_id === requestId && match.ride_id === officialRideId,
  );
  assert.ok(officialMatch);
  assert.equal(officialMatch.compatible, true);
  assert.equal(officialMatch.detour_min, 7);
  assert.equal(officialMatch.detour_km, 3);
  assert.equal(officialMatch.max_detour_min, 10);
  const cloneMatch = matches.data.matches.find(
    (match) => match.request_id === requestId && match.ride_id === cloneRideId,
  );
  assert.ok(cloneMatch);
  assert.equal(cloneMatch.compatible, false);
  assert.equal(cloneMatch.reason, "detour_time");
  assert.equal(cloneMatch.max_detour_min, 5);
  assert.equal(matches.data.matches[0].compatible, true);

  // --- Offers: detour limit, fixed value, counter-proposal, withdraw/decline ---
  const offerTooFar = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: cloneRideId },
  });
  assert.equal(offerTooFar.status, 422);
  assert.equal(offerTooFar.data.code, "detour_exceeded");

  const firstOffer = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId },
  });
  assert.equal(firstOffer.status, 201, JSON.stringify(firstOffer.data));
  assert.equal(firstOffer.data.offer.price_kz, 1200);
  assert.equal(firstOffer.data.offer.pickup.name, "Estalagem");
  assert.equal(firstOffer.data.offer.detour_min, 7);
  assert.equal(firstOffer.data.offer.detour_km, 3);
  const firstOfferId = firstOffer.data.offer_id;

  const counterOffer = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId, pickup_name: "Estalagem", price_kz: 1450 },
  });
  assert.equal(counterOffer.status, 201, JSON.stringify(counterOffer.data));
  const counterOfferId = counterOffer.data.offer_id;
  assert.equal(counterOffer.data.offer.price_kz, 1450);
  assert.equal(counterOffer.data.offer.pickup.name, "Estalagem");

  let passengerState = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(passengerState.data.offers.find((offer) => offer.offer_id === firstOfferId).status, "withdrawn");
  assert.equal(passengerState.data.offers.find((offer) => offer.offer_id === counterOfferId).status, "pending");

  // Accepting requires an exact pickup point and recalculates the detour before booking.
  const acceptNoExact = await call("POST", `/api/offers/${counterOfferId}/accept`, {
    token: passenger.token,
    body: { payment_method: "cash" },
  });
  // The persisted exact point is "Longe", which busts the detour limit.
  assert.equal(acceptNoExact.status, 422);
  assert.equal(acceptNoExact.data.code, "detour_exceeded");

  const acceptWrongUser = await call("POST", `/api/offers/${counterOfferId}/accept`, {
    token: driver.token,
    body: { payment_method: "cash", exact_pickup_name: "Cazenga" },
  });
  assert.equal(acceptWrongUser.status, 403);

  const accept = await call("POST", `/api/offers/${counterOfferId}/accept`, {
    token: passenger.token,
    body: { payment_method: "cash", exact_pickup_name: "Cazenga" },
  });
  assert.equal(accept.status, 201, JSON.stringify(accept.data));
  assert.equal(accept.data.total_price_kz, 1450);
  assert.equal(accept.data.request_id, requestId);
  assert.equal(accept.data.offer_id, counterOfferId);
  const bookingId = accept.data.booking_id;
  const threadId = accept.data.thread_id;

  passengerState = await call("GET", "/api/state", { token: passenger.token });
  const acceptedRequest = passengerState.data.requests.find((item) => item.request_id === requestId);
  assert.equal(acceptedRequest.status, "accepted");
  assert.equal(acceptedRequest.exact_pickup.name, "Cazenga");
  const acceptedOffer = passengerState.data.offers.find((offer) => offer.offer_id === counterOfferId);
  assert.equal(acceptedOffer.status, "accepted");
  const booking = passengerState.data.bookings.find((item) => item.booking_id === bookingId);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.seats_booked, 1);
  assert.equal(booking.total_price_kz, 1450);
  assert.equal(booking.request_id, requestId);
  assert.equal(booking.offer_id, counterOfferId);
  assert.equal(booking.pickup_name, "Cazenga");
  const payment = passengerState.data.payments.find((item) => item.booking_id === bookingId);
  assert.equal(payment.amount_kz, 1450);
  assert.equal(payment.method, "cash");
  assert.equal(payment.status, "pending");
  const thread = passengerState.data.threads.find((item) => item.thread_id === threadId);
  assert.equal(thread.status, "active");
  const systemMessage = passengerState.data.messages.find((message) => message.thread_id === threadId);
  assert.equal(systemMessage.type, "system");
  assert.match(systemMessage.body, /Cazenga/);
  const officialRideAfterAccept = passengerState.data.rides.find((ride) => ride.ride_id === officialRideId);
  assert.equal(officialRideAfterAccept.status, "active");
  assert.equal(officialRideAfterAccept.seats_available, 1);
  // Public ride view keeps only the approximate zone, never the exact pickup address.
  assert.equal(officialRideAfterAccept.passengers_public[0].pickup_zone, "Estalagem");

  const driverStateAfterAccept = await call("GET", "/api/state", { token: driver.token });
  const acceptedDriverRequest = driverStateAfterAccept.data.requests.find((item) => item.request_id === requestId);
  assert.equal(acceptedDriverRequest.exact_pickup.name, "Cazenga");
  assert.equal(
    driverStateAfterAccept.data.rides.find((ride) => ride.ride_id === officialRideId).passengers_public[0].pickup_zone,
    "Estalagem",
  );

  // --- Booking cancel restores the request and withdraws the accepted offer ---
  const cancelBooking = await call("POST", `/api/bookings/${bookingId}/cancel`, { token: passenger.token });
  assert.equal(cancelBooking.status, 200, JSON.stringify(cancelBooking.data));
  passengerState = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(passengerState.data.requests.find((item) => item.request_id === requestId).status, "open");
  assert.equal(passengerState.data.offers.find((offer) => offer.offer_id === counterOfferId).status, "withdrawn");
  assert.equal(passengerState.data.rides.find((ride) => ride.ride_id === officialRideId).seats_available, 2);

  // --- Decline and withdraw offer endpoints ---
  const offerForDecline = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId, pickup_name: "Estalagem", price_kz: 1250 },
  });
  assert.equal(offerForDecline.status, 201, JSON.stringify(offerForDecline.data));
  const decline = await call("POST", `/api/offers/${offerForDecline.data.offer_id}/decline`, {
    token: passenger.token,
  });
  assert.equal(decline.status, 200, JSON.stringify(decline.data));
  const offerForWithdraw = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId, pickup_name: "Estalagem", price_kz: 1250 },
  });
  assert.equal(offerForWithdraw.status, 201, JSON.stringify(offerForWithdraw.data));
  const withdraw = await call("POST", `/api/offers/${offerForWithdraw.data.offer_id}/withdraw`, {
    token: driver.token,
  });
  assert.equal(withdraw.status, 200, JSON.stringify(withdraw.data));
  passengerState = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(
    passengerState.data.offers.find((offer) => offer.offer_id === offerForDecline.data.offer_id).status,
    "declined",
  );
  assert.equal(
    passengerState.data.offers.find((offer) => offer.offer_id === offerForWithdraw.data.offer_id).status,
    "withdrawn",
  );

  // --- Accept again, add a second request/offer, then driver cancels the ride ---
  const secondAcceptOffer = await call("POST", `/api/requests/${requestId}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId, pickup_name: "Estalagem", price_kz: 1400 },
  });
  assert.equal(secondAcceptOffer.status, 201, JSON.stringify(secondAcceptOffer.data));
  const secondAccept = await call("POST", `/api/offers/${secondAcceptOffer.data.offer_id}/accept`, {
    token: passenger.token,
    body: { payment_method: "transfer" },
  });
  assert.equal(secondAccept.status, 201, JSON.stringify(secondAccept.data));
  const secondBookingId = secondAccept.data.booking_id;

  const requestB = await call("POST", "/api/requests", {
    token: passenger.token,
    body: {
      origin_name: "Estalagem",
      destination_name: "Mutamba",
      date: futureDateLabel(2),
      time: "08:45",
      seats: 1,
      offered_price_kz: 1000,
    },
  });
  assert.equal(requestB.status, 201, JSON.stringify(requestB.data));
  const offerOnB = await call("POST", `/api/requests/${requestB.data.request_id}/offers`, {
    token: driver.token,
    body: { ride_id: officialRideId, pickup_name: "Estalagem", price_kz: 1100 },
  });
  assert.equal(offerOnB.status, 201, JSON.stringify(offerOnB.data));

  const cancelRide = await call("POST", `/api/rides/${officialRideId}/cancel`, { token: driver.token });
  assert.equal(cancelRide.status, 200, JSON.stringify(cancelRide.data));
  passengerState = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(passengerState.data.rides.find((ride) => ride.ride_id === officialRideId).status, "cancelled");
  assert.equal(passengerState.data.bookings.find((item) => item.booking_id === secondBookingId).status, "cancelled");
  assert.equal(passengerState.data.requests.find((item) => item.request_id === requestId).status, "open");
  assert.equal(passengerState.data.requests.find((item) => item.request_id === requestB.data.request_id).status, "open");
  assert.equal(
    passengerState.data.offers.find((offer) => offer.offer_id === secondAcceptOffer.data.offer_id).status,
    "withdrawn",
  );
  assert.equal(
    passengerState.data.offers.find((offer) => offer.offer_id === offerOnB.data.offer_id).status,
    "declined",
  );

  // --- Passenger cancels an open request and declines its pending offers ---
  const requestC = await call("POST", "/api/requests", {
    token: passenger.token,
    body: {
      origin_name: "Estalagem",
      destination_name: "Mutamba",
      date: futureDateLabel(2),
      time: "09:30",
      seats: 1,
      offered_price_kz: 1000,
    },
  });
  assert.equal(requestC.status, 201, JSON.stringify(requestC.data));
  const offerOnC = await call("POST", `/api/requests/${requestC.data.request_id}/offers`, {
    token: driver.token,
    body: { ride_id: cloneRideId, pickup_name: "Estalagem" },
  });
  // clone route max detour is 5 -> 7 min detour is rejected.
  assert.equal(offerOnC.status, 422);
  assert.equal(offerOnC.data.code, "detour_exceeded");
  const cancelRequest = await call("POST", `/api/requests/${requestC.data.request_id}/cancel`, {
    token: passenger.token,
  });
  assert.equal(cancelRequest.status, 200, JSON.stringify(cancelRequest.data));
  passengerState = await call("GET", "/api/state", { token: passenger.token });
  assert.equal(passengerState.data.requests.find((item) => item.request_id === requestC.data.request_id).status, "cancelled");

  // --- Inline multi-stop route with public visibility ---
  const inlineRide = await call("POST", "/api/rides", {
    token: driver.token,
    body: {
      origin_name: "Viana",
      destination_name: "Mutamba",
      stops: ["Cazenga", "Estalagem"],
      route_visibility: "public",
      max_detour_min: 5,
      date: futureDateLabel(3),
      time: "11:00",
      seats: 1,
      price_kz: 1000,
    },
  });
  assert.equal(inlineRide.status, 201, JSON.stringify(inlineRide.data));
  const routesAfterInline = await call("GET", "/api/routes", { token: driver.token });
  const inlineRoute = routesAfterInline.data.routes.find((route) => route.route_id === inlineRide.data.route_id);
  assert.ok(inlineRoute);
  assert.equal(inlineRoute.kind, "driver");
  assert.equal(inlineRoute.visibility, "public");
  assert.equal(inlineRoute.max_detour_min, 5);
  assert.deepEqual(
    inlineRoute.stops.map((stop) => [stop.name, stop.order]),
    [["Cazenga", 1], ["Estalagem", 2]],
  );
  assert.equal(inlineRoute.provider, "ors");
  assert.ok(inlineRoute.waypoints_hash);
});
