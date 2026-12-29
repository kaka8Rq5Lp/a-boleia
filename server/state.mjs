import {
  bookingFromRow,
  expireStaleRides,
  getRideDeviceLocations,
  getRideDomain,
  getVehicleRow,
  messageFromRow,
  nowIso,
  paymentFromRow,
  publicProfileFromRow,
  ratingFromRow,
  routeFromRow,
  threadFromRow,
  userToDomain,
  vehicleToDomain,
  verificationFromRow,
} from "./model.mjs";

/** Builds the full synchronised snapshot for a signed-in, complete user. */
export function buildState(db, userRow, baseUrl) {
  expireStaleRides(db);

  const meRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userRow.user_id);
  if (!meRow) return null;

  const rideRows = db
    .prepare(
      `SELECT * FROM rides
       WHERE status IN ('active', 'full')
          OR driver_id = ?
          OR ride_id IN (SELECT ride_id FROM bookings WHERE passenger_id = ?)
       ORDER BY departure_at ASC`,
    )
    .all(meRow.user_id, meRow.user_id);

  const rides = [];
  const routeIds = new Set();
  for (const row of rideRows) {
    const ride = getRideDomain(db, row.ride_id, baseUrl);
    if (ride) {
      rides.push(ride);
      routeIds.add(ride.route_id);
    }
  }

  const routes = [];
  for (const routeId of routeIds) {
    const routeRow = db.prepare("SELECT * FROM routes WHERE route_id = ?").get(routeId);
    if (routeRow) routes.push(routeFromRow(routeRow));
  }

  const bookingRows = db
    .prepare(
      `SELECT * FROM bookings
       WHERE passenger_id = ? OR ride_id IN (SELECT ride_id FROM rides WHERE driver_id = ?)
       ORDER BY created_at DESC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const bookings = bookingRows.map(bookingFromRow);

  // Live GPS fixes shared by the driver and confirmed passengers (active rides only).
  const passengerRideIds = new Set(
    bookingRows
      .filter((row) => row.passenger_id === meRow.user_id && (row.status === "confirmed" || row.status === "completed"))
      .map((row) => row.ride_id),
  );
  const device_locations = [];
  const seenLocationIds = new Set();
  for (const ride of rides) {
    if (ride.status !== "active" && ride.status !== "full") continue;
    if (ride.driver_id !== meRow.user_id && !passengerRideIds.has(ride.ride_id)) continue;
    const rideRow = db.prepare("SELECT * FROM rides WHERE ride_id = ?").get(ride.ride_id);
    if (!rideRow) continue;
    for (const location of getRideDeviceLocations(db, rideRow, meRow.user_id)) {
      if (seenLocationIds.has(location.location_id)) continue;
      seenLocationIds.add(location.location_id);
      device_locations.push(location);
    }
  }

  const paymentRows = db
    .prepare(
      `SELECT p.* FROM payments p JOIN bookings b ON b.booking_id = p.booking_id
       WHERE b.passenger_id = ? OR b.ride_id IN (SELECT ride_id FROM rides WHERE driver_id = ?)
       ORDER BY p.created_at DESC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const payments = paymentRows.map(paymentFromRow);

  const threadRows = db
    .prepare("SELECT * FROM threads WHERE driver_id = ? OR passenger_id = ? ORDER BY created_at DESC")
    .all(meRow.user_id, meRow.user_id);
  const threads = threadRows.map(threadFromRow);

  const messageRows = db
    .prepare(
      `SELECT m.* FROM messages m JOIN threads t ON t.thread_id = m.thread_id
       WHERE t.driver_id = ? OR t.passenger_id = ?
       ORDER BY m.sent_at ASC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const messages = messageRows.map(messageFromRow);

  const ratingRows = db
    .prepare("SELECT * FROM ratings WHERE rater_id = ? OR ratee_id = ? ORDER BY created_at DESC")
    .all(meRow.user_id, meRow.user_id);
  const ratings = ratingRows.map(ratingFromRow);

  // Collect every user shown publicly in this snapshot (no private fields leave the server).
  const profileIds = new Set();
  for (const ride of rides) {
    profileIds.add(ride.driver_id);
    for (const passenger of ride.passengers_public) profileIds.add(passenger.user_id);
  }
  for (const thread of threads) {
    profileIds.add(thread.driver_id);
    profileIds.add(thread.passenger_id);
  }
  profileIds.add(meRow.user_id);
  const profiles = {};
  for (const userId of profileIds) {
    const row = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
    if (row) profiles[userId] = publicProfileFromRow(row, baseUrl);
  }

  // Popular routes computed from real active rides.
  const groups = new Map();
  for (const ride of rides) {
    if (ride.status !== "active" && ride.status !== "full") continue;
    const route = routes.find((item) => item.route_id === ride.route_id);
    if (!route) continue;
    const key = `${route.origin.name}\u0000${route.destination.name}`;
    const current = groups.get(key) ?? {
      origin: route.origin.name,
      destination: route.destination.name,
      from_kz: ride.price_full_route_kz,
      count: 0,
    };
    current.count += 1;
    current.from_kz = Math.min(current.from_kz, ride.price_full_route_kz);
    groups.set(key, current);
  }
  const popular_routes = [...groups.values()]
    .sort((a, b) => b.count - a.count || a.from_kz - b.from_kz || a.origin.localeCompare(b.origin))
    .slice(0, 5)
    .map(({ origin, destination, from_kz }) => ({ origin, destination, from_kz }));

  let pending_verifications = [];
  if (meRow.is_admin) {
    const rows = db
      .prepare(
        `SELECT v.*, u.full_name, u.phone FROM verifications v
         JOIN users u ON u.user_id = v.user_id
         WHERE v.status = 'pending' ORDER BY v.submitted_at ASC`,
      )
      .all();
    pending_verifications = rows.map((row) => verificationFromRow(row, baseUrl));
  }

  return {
    server_time: nowIso(),
    me: userToDomain(meRow, baseUrl),
    vehicle: vehicleToDomain(getVehicleRow(db, meRow.user_id), baseUrl),
    is_admin: Boolean(meRow.is_admin),
    rides,
    routes,
    profiles,
    bookings,
    payments,
    threads,
    messages,
    ratings,
    popular_routes,
    pending_verifications,
    device_locations,
  };
}
