import { canPublishRide } from "../src/domain/carpooling.ts";
import {
  bookingFromRow,
  expireStaleRequests,
  expireStaleRides,
  getRideDeviceLocations,
  getRideDomain,
  getVehicleRow,
  messageFromRow,
  nowIso,
  offerFromRow,
  paymentFromRow,
  publicProfileFromRow,
  ratingFromRow,
  requestFromRow,
  routeFromRow,
  threadFromRow,
  userToDomain,
  vehicleToDomain,
  verificationFromRow,
} from "./model.mjs";

/** Builds the full synchronised snapshot for a signed-in, complete user. */
export function buildState(db, userRow, baseUrl) {
  expireStaleRides(db);
  expireStaleRequests(db);

  const meRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userRow.user_id);
  if (!meRow) return null;
  const meDomain = userToDomain(meRow, baseUrl);
  const canDrive = canPublishRide(meDomain);
  const isAdmin = Boolean(meRow.is_admin);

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
  const rideRouteIds = new Set();
  for (const row of rideRows) {
    const ride = getRideDomain(db, row.ride_id, baseUrl);
    if (ride) {
      rides.push(ride);
      rideRouteIds.add(ride.route_id);
    }
  }

  // Routes visible to this user: routes of visible rides, own routes, public routes,
  // official routes and routes attached to requests they made offers on.
  const offerRouteIds = new Set(
    db
      .prepare(
        `SELECT DISTINCT r.route_id FROM request_offers o
         JOIN rides r ON r.ride_id = o.ride_id
         WHERE o.driver_id = ?`,
      )
      .all(meRow.user_id)
      .map((row) => row.route_id),
  );
  const allRouteRows = db.prepare("SELECT * FROM routes WHERE active = 1 ORDER BY created_at DESC").all();
  const routes = [];
  const seenRouteIds = new Set();
  for (const row of allRouteRows) {
    const visible =
      rideRouteIds.has(row.route_id) ||
      offerRouteIds.has(row.route_id) ||
      row.driver_id === meRow.user_id ||
      row.visibility === "public" ||
      row.kind === "official";
    if (!visible) continue;
    seenRouteIds.add(row.route_id);
    routes.push(routeFromRow(row));
  }
  const admin_routes = isAdmin ? allRouteRows.map(routeFromRow) : [];

  const bookingRows = db
    .prepare(
      `SELECT * FROM bookings
       WHERE passenger_id = ? OR ride_id IN (SELECT ride_id FROM rides WHERE driver_id = ?)
       ORDER BY created_at DESC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const bookings = bookingRows.map(bookingFromRow);

  // Trip requests and driver offers.
  const offerRows = db
    .prepare(
      `SELECT * FROM request_offers
       WHERE driver_id = ?
          OR request_id IN (SELECT request_id FROM trip_requests WHERE passenger_id = ?)
       ORDER BY created_at DESC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const myOfferRequestIds = new Set(
    offerRows.filter((row) => row.driver_id === meRow.user_id).map((row) => row.request_id),
  );
  const requestRows = db
    .prepare(
      `SELECT DISTINCT tr.* FROM trip_requests tr
       WHERE tr.passenger_id = ?
          OR tr.status = 'open'
          OR tr.request_id IN (SELECT request_id FROM request_offers WHERE driver_id = ?)
       ORDER BY tr.departure_at ASC`,
    )
    .all(meRow.user_id, meRow.user_id);
  const acceptedOfferByRequest = new Map();
  for (const row of db
    .prepare("SELECT * FROM request_offers WHERE status = 'accepted' ORDER BY updated_at DESC")
    .all()) {
    if (!acceptedOfferByRequest.has(row.request_id)) acceptedOfferByRequest.set(row.request_id, row);
  }
  const requests = [];
  for (const row of requestRows) {
    const isOwner = row.passenger_id === meRow.user_id;
    const acceptedDriverId = acceptedOfferByRequest.get(row.request_id)?.driver_id;
    const isAcceptedDriver = acceptedDriverId === meRow.user_id;
    if (!isOwner && !isAcceptedDriver) {
      // Open requests are only shown to verified drivers (or drivers that already offered).
      if (row.status !== "open") continue;
      if (!canDrive && !myOfferRequestIds.has(row.request_id)) continue;
    }
    const request = requestFromRow(row, { includeExact: isOwner || isAcceptedDriver });
    const passengerRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(row.passenger_id);
    if (passengerRow) request.passenger_public = publicProfileFromRow(passengerRow, baseUrl);
    requests.push(request);
  }
  const visibleRequestIds = new Set(requests.map((item) => item.request_id));
  const offers = offerRows
    .filter((row) => visibleRequestIds.has(row.request_id))
    .map((row) => {
      const offer = offerFromRow(row);
      const driverRow = db.prepare("SELECT * FROM users WHERE user_id = ?").get(row.driver_id);
      if (driverRow) offer.driver_public = publicProfileFromRow(driverRow, baseUrl);
      return offer;
    });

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
  for (const offer of offers) profileIds.add(offer.driver_id);
  for (const request of requests) profileIds.add(request.passenger_id);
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
  if (isAdmin) {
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
    me: meDomain,
    vehicle: vehicleToDomain(getVehicleRow(db, meRow.user_id), baseUrl),
    is_admin: isAdmin,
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
    requests,
    offers,
    admin_routes,
  };
}
