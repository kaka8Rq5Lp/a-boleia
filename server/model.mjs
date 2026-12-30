import crypto from "node:crypto";
import { angolaIso } from "../src/format.ts";

export const RIDE_EXPIRY_AFTER_DEPARTURE_MS = 3 * 60 * 60 * 1000;

export const nowIso = () => angolaIso();

export function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export function absUrl(baseUrl, url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return `${String(baseUrl).replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function isProfileComplete(row) {
  return Boolean(row && row.full_name && row.full_name.trim() && row.phone && row.photo_url && row.gender);
}

export function effectiveVerificationStatus(row) {
  if (
    row.verification_status === "approved" &&
    (!row.verification_expires_at || Date.parse(row.verification_expires_at) <= Date.now())
  ) {
    return "expired";
  }
  return row.verification_status || "not_submitted";
}

export function ratingAvg(row) {
  return row.rating_count > 0 ? Math.round((row.rating_sum / row.rating_count) * 10) / 10 : 0;
}

export function userToDomain(row, baseUrl) {
  return {
    user_id: row.user_id,
    full_name: row.full_name,
    phone: row.phone ?? "",
    phone_verified: Boolean(row.phone_verified),
    email: row.email ?? "",
    email_verified: Boolean(row.email_verified),
    photo_url: absUrl(baseUrl, row.photo_url),
    gender: row.gender,
    role: row.role,
    rating_avg: ratingAvg(row),
    rating_count: row.rating_count,
    trips_completed: row.trips_completed,
    verification: {
      status: effectiveVerificationStatus(row),
      level: row.verification_level,
      bi_verified: Boolean(row.bi_verified),
      selfie_verified: Boolean(row.selfie_verified),
      license_verified: Boolean(row.license_verified),
      vehicle_doc_verified: Boolean(row.vehicle_doc_verified),
      submitted_at: row.verification_submitted_at ?? null,
      approved_at: row.verification_approved_at ?? null,
      expires_at: row.verification_expires_at ?? null,
      rejection_reason: row.verification_rejection_reason ?? null,
    },
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isVerifiedRow(row) {
  const status = effectiveVerificationStatus(row);
  if (status !== "approved") return false;
  if (!(row.phone_verified || row.email_verified) || !row.photo_url) return false;
  if (!row.bi_verified || !row.selfie_verified) return false;
  if (row.verification_level === "driver") {
    return Boolean(row.license_verified && row.vehicle_doc_verified);
  }
  return true;
}

export function publicProfileFromRow(row, baseUrl) {
  return {
    user_id: row.user_id,
    photo_url: absUrl(baseUrl, row.photo_url),
    rating_avg: ratingAvg(row),
    trips_completed: row.trips_completed,
    is_verified: isVerifiedRow(row),
  };
}

export function vehicleToDomain(row, baseUrl) {
  if (!row) return null;
  return {
    vehicle_id: row.vehicle_id,
    owner_id: row.owner_id,
    type: row.type,
    brand: row.brand,
    model: row.model,
    year: row.year,
    color: row.color,
    plate: row.plate,
    seats_total: row.seats_total,
    has_ac: Boolean(row.has_ac),
    photo_url: absUrl(baseUrl, row.photo_url),
  };
}

export function routeFromRow(row) {
  return {
    route_id: row.route_id,
    driver_id: row.driver_id,
    version: row.version,
    origin: JSON.parse(row.origin_json),
    destination: JSON.parse(row.destination_json),
    stops: JSON.parse(row.stops_json),
    distance_km: row.distance_km,
    duration_min: row.duration_min,
    max_detour_min: row.max_detour_min,
    polyline: row.polyline,
    is_recurring: Boolean(row.is_recurring),
    weekdays: JSON.parse(row.weekdays_json),
    departure_time: row.departure_time,
    return_time: row.return_time ?? null,
    kind: row.kind === "official" ? "official" : "driver",
    visibility: row.visibility === "public" ? "public" : "private",
    provider: row.provider || "osrm",
    waypoints_hash: row.waypoints_hash || "",
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function bookingFromRow(row) {
  return {
    booking_id: row.booking_id,
    ride_id: row.ride_id,
    passenger_id: row.passenger_id,
    seats_booked: row.seats_booked,
    pickup_name: row.pickup_name,
    pickup_lat: row.pickup_lat,
    pickup_lng: row.pickup_lng,
    dropoff_name: row.dropoff_name,
    dropoff_lat: row.dropoff_lat,
    dropoff_lng: row.dropoff_lng,
    distance_km: row.distance_km,
    total_price_kz: row.total_price_kz,
    status: row.status,
    request_id: row.request_id ?? null,
    offer_id: row.offer_id ?? null,
    created_at: row.created_at,
  };
}

/**
 * Converts a trip request row. The exact pickup point is hidden from drivers until one of
 * their offers is accepted (or they are the requesting passenger).
 */
export function requestFromRow(row, { includeExact = false } = {}) {
  const hasExact =
    row.exact_pickup_name && Number.isFinite(row.exact_pickup_lat) && Number.isFinite(row.exact_pickup_lng);
  return {
    request_id: row.request_id,
    passenger_id: row.passenger_id,
    origin: { name: row.origin_name, lat: row.origin_lat, lng: row.origin_lng },
    exact_pickup:
      includeExact && hasExact
        ? { name: row.exact_pickup_name, lat: row.exact_pickup_lat, lng: row.exact_pickup_lng }
        : null,
    destination: { name: row.destination_name, lat: row.destination_lat, lng: row.destination_lng },
    departure_at: row.departure_at,
    seats: row.seats,
    offered_price_kz: row.offered_price_kz,
    max_detour_min: row.max_detour_min,
    status: row.status,
    notes: row.notes || "",
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function offerFromRow(row) {
  return {
    offer_id: row.offer_id,
    request_id: row.request_id,
    driver_id: row.driver_id,
    ride_id: row.ride_id,
    price_kz: row.price_kz,
    pickup: { name: row.pickup_name, lat: row.pickup_lat, lng: row.pickup_lng },
    detour_min: row.detour_min,
    detour_km: row.detour_km,
    route_duration_min: row.route_duration_min,
    route_distance_km: row.route_distance_km,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Marks open passenger requests past their departure time as expired. */
export function expireStaleRequests(db, nowMs = Date.now()) {
  const rows = db.prepare("SELECT request_id, departure_at FROM trip_requests WHERE status = 'open'").all();
  const expired = rows.filter((row) => Date.parse(row.departure_at) <= nowMs);
  for (const row of expired) {
    const stamp = nowIso();
    db.prepare("UPDATE trip_requests SET status = 'expired', updated_at = ? WHERE request_id = ?").run(
      stamp,
      row.request_id,
    );
    db.prepare(
      "UPDATE request_offers SET status = 'expired', updated_at = ? WHERE request_id = ? AND status = 'pending'",
    ).run(stamp, row.request_id);
  }
  return expired.length;
}

export function paymentFromRow(row) {
  return {
    payment_id: row.payment_id,
    booking_id: row.booking_id,
    payer_id: row.payer_id,
    amount_kz: row.amount_kz,
    method: row.method,
    status: row.status,
    paid_at: row.paid_at ?? null,
  };
}

export function threadFromRow(row) {
  return {
    thread_id: row.thread_id,
    ride_id: row.ride_id,
    booking_id: row.booking_id,
    driver_id: row.driver_id,
    passenger_id: row.passenger_id,
    status: row.status,
    created_at: row.created_at,
  };
}

export function messageFromRow(row) {
  return {
    message_id: row.message_id,
    thread_id: row.thread_id,
    sender_id: row.sender_id,
    sender_role: row.sender_role,
    type: row.type,
    body: row.body,
    sent_at: row.sent_at,
    read_at: row.read_at ?? null,
  };
}

export function ratingFromRow(row) {
  return {
    rating_id: row.rating_id,
    ride_id: row.ride_id,
    rater_id: row.rater_id,
    ratee_id: row.ratee_id,
    stars: row.stars,
    comment: row.comment,
    created_at: row.created_at,
  };
}

export function locationFromRow(row) {
  return {
    location_id: row.location_id,
    ride_id: row.ride_id,
    user_id: row.user_id,
    role: row.role,
    lat: row.lat,
    lng: row.lng,
    accuracy_m: row.accuracy_m ?? null,
    altitude_m: row.altitude_m ?? null,
    heading_deg: row.heading_deg ?? null,
    speed_mps: row.speed_mps ?? null,
    recorded_at: row.recorded_at,
    created_at: row.created_at,
  };
}

/**
 * Latest shared device location per participant of a ride, filtered by privacy:
 * the driver sees every confirmed passenger's fix; a passenger sees only the
 * driver's fix (and their own). Rows from cancelled bookings are excluded.
 */
export function getRideDeviceLocations(db, ride, viewerId) {
  const isDriver = ride.driver_id === viewerId;
  const passengerRows = db
    .prepare("SELECT passenger_id FROM bookings WHERE ride_id = ? AND status IN ('confirmed', 'completed')")
    .all(ride.ride_id);
  const visibleUsers = new Set();
  if (isDriver) {
    visibleUsers.add(ride.driver_id);
    for (const row of passengerRows) visibleUsers.add(row.passenger_id);
  } else {
    visibleUsers.add(viewerId);
    visibleUsers.add(ride.driver_id);
  }
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT dl.*, ROW_NUMBER() OVER (
           PARTITION BY dl.user_id ORDER BY dl.recorded_at DESC, dl.created_at DESC
         ) AS rn
         FROM device_locations dl
         WHERE dl.ride_id = ?
       ) WHERE rn = 1`,
    )
    .all(ride.ride_id);
  return rows
    .filter((row) => visibleUsers.has(row.user_id))
    .sort((a, b) => (a.role === b.role ? a.user_id.localeCompare(b.user_id) : a.role === "driver" ? -1 : 1))
    .map(locationFromRow);
}

export function verificationFromRow(row, baseUrl) {
  return {
    verification_id: row.verification_id,
    user_id: row.user_id,
    full_name: row.full_name ?? "",
    phone: row.phone ?? "",
    level: row.level,
    status: row.status,
    rejection_reason: row.rejection_reason ?? null,
    bi_document_url: absUrl(baseUrl, row.bi_document_url),
    selfie_url: absUrl(baseUrl, row.selfie_url),
    license_url: row.license_url ? absUrl(baseUrl, row.license_url) : null,
    vehicle_document_url: row.vehicle_document_url ? absUrl(baseUrl, row.vehicle_document_url) : null,
    submitted_at: row.submitted_at,
    reviewed_at: row.reviewed_at ?? null,
    expires_at: row.expires_at ?? null,
  };
}

export function getVehicleRow(db, ownerId) {
  return db.prepare("SELECT * FROM vehicles WHERE owner_id = ?").get(ownerId) ?? null;
}

/** Builds the full Ride domain object (with public driver/passenger profiles) from the database. */
export function getRideDomain(db, rideId, baseUrl) {
  const row = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(rideId);
  if (!row) return null;
  const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(row.route_id);
  if (!routeRow) return null;
  const driverRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(row.driver_id);
  if (!driverRow) return null;

  const passengerRows = db
    .prepare(
      `SELECT b.booking_id, b.pickup_name,
              COALESCE(tr.origin_name, b.pickup_name) AS public_pickup_name,
              b.seats_booked, u.*
       FROM bookings b
       JOIN users u ON u.user_id = b.passenger_id
       LEFT JOIN trip_requests tr ON tr.request_id = b.request_id
       WHERE b.ride_id = ? AND b.status IN ('confirmed', 'completed')
       ORDER BY b.created_at ASC`,
    )
    .all(rideId);

  const passengers = passengerRows.map((p) => ({
    ...publicProfileFromRow(p, baseUrl),
    pickup_zone: p.public_pickup_name || p.pickup_name,
    seats_booked: p.seats_booked,
  }));
  const occupied = passengers.reduce((sum, p) => sum + p.seats_booked, 0);
  const available = Math.max(0, row.seats_total - occupied);
  let status = row.status;
  if (status === "active" || status === "full") status = available > 0 ? "active" : "full";

  return {
    ride_id: row.ride_id,
    route_id: row.route_id,
    route_version: row.route_version,
    driver_id: row.driver_id,
    vehicle_id: row.vehicle_id,
    departure_at: row.departure_at,
    seats_total: row.seats_total,
    seats_occupied: occupied,
    seats_available: available,
    price_full_route_kz: row.price_full_route_kz,
    allows_luggage: Boolean(row.allows_luggage),
    allows_pets: Boolean(row.allows_pets),
    women_only: Boolean(row.women_only),
    status,
    completed_at: row.completed_at ?? null,
    notes: row.notes,
    driver_public: publicProfileFromRow(driverRow, baseUrl),
    passengers_public: passengers,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Marks rides that passed their departure window without completion as expired. */
export function expireStaleRides(db, nowMs = Date.now()) {
  const rows = db
    .prepare("SELECT ride_id, departure_at FROM rides WHERE status IN ('active', 'full')")
    .all();
  const cutoff = nowMs - RIDE_EXPIRY_AFTER_DEPARTURE_MS;
  const expired = rows.filter((row) => Date.parse(row.departure_at) < cutoff);
  for (const row of expired) {
    const stamp = nowIso();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE rides SET status = 'expired', updated_at = ? WHERE ride_id = ?").run(stamp, row.ride_id);
      db.prepare(
        "UPDATE bookings SET status = 'no_show' WHERE ride_id = ? AND status = 'confirmed'",
      ).run(row.ride_id);
      db.prepare(
        `UPDATE payments SET status = 'failed', updated_at = ?
         WHERE status = 'pending' AND booking_id IN (SELECT booking_id FROM bookings WHERE ride_id = ?)`,
      ).run(stamp, row.ride_id);
      db.prepare("UPDATE threads SET status = 'closed' WHERE ride_id = ? AND status = 'active'").run(row.ride_id);
      db.prepare(
        "UPDATE request_offers SET status = 'declined', updated_at = ? WHERE ride_id = ? AND status = 'pending'",
      ).run(stamp, row.ride_id);
      const acceptedOffers = db
        .prepare("SELECT * FROM request_offers WHERE ride_id = ? AND status = 'accepted'")
        .all(row.ride_id);
      for (const offer of acceptedOffers) {
        db.prepare("UPDATE request_offers SET status = 'withdrawn', updated_at = ? WHERE offer_id = ?").run(
          stamp,
          offer.offer_id,
        );
        const requestRow = db.prepare("SELECT * FROM trip_requests WHERE request_id = ?").get(offer.request_id);
        if (requestRow && requestRow.status === "accepted") {
          const nextStatus = Date.parse(requestRow.departure_at) > nowMs ? "open" : "expired";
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
        .all(row.ride_id);
      for (const requestRow of linkedRequests) {
        const nextStatus = Date.parse(requestRow.departure_at) > nowMs ? "open" : "expired";
        db.prepare("UPDATE trip_requests SET status = ?, updated_at = ? WHERE request_id = ?").run(
          nextStatus,
          stamp,
          requestRow.request_id,
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore
      }
      throw error;
    }
  }
  return expired.length;
}
