/** Domain models and rules for the shared-ride app. All timestamps use ISO 8601. */

export const DEFAULT_MAX_DETOUR_MIN = 10;
export const MAX_DETOUR_MIN = DEFAULT_MAX_DETOUR_MIN;
export const MAX_DETOUR_KM = 5;
export const DETOUR_MIN_OPTIONS = [0, 5, 10] as const;
export type DetourMinOption = (typeof DETOUR_MIN_OPTIONS)[number];
export const MIN_RIDE_PRICE_KZ = 300;
export const PRICE_ROUNDING_STEP_KZ = 50;
export const CHAT_CLOSE_AFTER_COMPLETION_MS = 2 * 60 * 60 * 1000;
export const ID_PREFIXES = {
  user: "usr",
  vehicle: "veh",
  route: "route",
  ride: "ride",
  booking: "book",
  payment: "pay",
  thread: "thread",
  message: "msg",
  location: "loc",
  request: "req",
  offer: "offer",
} as const;

export type Gender = "male" | "female";
export type UserRole = "passenger" | "driver" | "both";
export type VerificationStatus = "not_submitted" | "pending" | "approved" | "rejected" | "expired";
export type VerificationLevel = "passenger" | "driver";
export type RejectionReason = "bi_photo_blurry" | "selfie_mismatch" | "license_expired" | "vehicle_doc_invalid" | "name_mismatch" | null;
export type VehicleType = "car" | "motorcycle";
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type RideStatus = "active" | "full" | "cancelled" | "completed" | "expired";
export type BookingStatus = "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
export type PaymentMethod = "cash" | "transfer";
export type PaymentStatus = "pending" | "paid" | "refunded" | "failed";
export type ThreadStatus = "active" | "closed";
export type SenderRole = "driver" | "passenger";
export type MessageType = "text" | "location" | "system";
export type RouteKind = "official" | "driver";
export type RouteVisibility = "private" | "public";
export type TripRequestStatus = "open" | "accepted" | "cancelled" | "expired";
export type OfferStatus = "pending" | "accepted" | "declined" | "withdrawn" | "expired";

export interface Verification {
  status: VerificationStatus;
  level: VerificationLevel;
  bi_verified: boolean;
  selfie_verified: boolean;
  license_verified: boolean;
  vehicle_doc_verified: boolean;
  submitted_at: string | null;
  approved_at: string | null;
  expires_at: string | null;
  rejection_reason: RejectionReason;
}

export interface User {
  user_id: string;
  full_name: string;
  phone: string;
  phone_verified: boolean;
  email: string;
  email_verified: boolean;
  photo_url: string;
  gender: Gender;
  role: UserRole;
  rating_avg: number;
  rating_count: number;
  trips_completed: number;
  verification: Verification;
  created_at: string;
  updated_at: string;
}

export interface Vehicle {
  vehicle_id: string;
  owner_id: string;
  type: VehicleType;
  brand: string;
  model: string;
  year: number;
  color: string;
  plate: string;
  seats_total: number;
  has_ac: boolean;
  photo_url: string;
}

export interface Location { name: string; lat: number; lng: number }
export interface RouteStop extends Location { order: number }

export type LocationRole = "driver" | "passenger";

/** Device GPS fix shared by a ride participant (driver or confirmed passenger). */
export interface DeviceLocation {
  location_id: string;
  ride_id: string;
  user_id: string;
  role: LocationRole;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  altitude_m: number | null;
  heading_deg: number | null;
  speed_mps: number | null;
  recorded_at: string;
  created_at: string;
}

export interface Route {
  route_id: string;
  driver_id: string;
  version: number;
  origin: Location;
  destination: Location;
  stops: RouteStop[];
  distance_km: number;
  duration_min: number;
  max_detour_min: number;
  polyline: string;
  is_recurring: boolean;
  weekdays: Weekday[];
  departure_time: string;
  return_time: string | null;
  kind: RouteKind;
  visibility: RouteVisibility;
  provider: string;
  waypoints_hash: string;
  created_at: string;
  updated_at: string;
}

/** Passenger trip request: only the approximate zone is public until a driver is accepted. */
export interface TripRequest {
  request_id: string;
  passenger_id: string;
  passenger_public?: PublicProfile;
  origin: Location;
  exact_pickup: Location | null;
  destination: Location;
  departure_at: string;
  seats: number;
  offered_price_kz: number;
  max_detour_min: number;
  status: TripRequestStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

/** Driver response to a trip request: accept the fixed price or counter-propose value + pickup point. */
export interface RequestOffer {
  offer_id: string;
  request_id: string;
  driver_id: string;
  driver_public?: PublicProfile;
  ride_id: string;
  price_kz: number;
  pickup: Location;
  detour_min: number;
  detour_km: number;
  route_duration_min: number;
  route_distance_km: number;
  status: OfferStatus;
  created_at: string;
  updated_at: string;
}

export interface RequestMatch {
  request_id: string;
  ride_id: string;
  route_id: string;
  departure_at: string;
  detour_min: number;
  detour_km: number;
  max_detour_min: number;
  compatible: boolean;
  reason: string;
}

export interface PublicProfile {
  user_id: string;
  photo_url: string;
  rating_avg: number;
  trips_completed: number;
  is_verified: boolean;
}
export interface PublicPassenger extends PublicProfile { pickup_zone: string; seats_booked: number }

export interface Ride {
  ride_id: string;
  route_id: string;
  route_version: number;
  driver_id: string;
  vehicle_id: string;
  departure_at: string;
  seats_total: number;
  seats_occupied: number;
  seats_available: number;
  price_full_route_kz: number;
  allows_luggage: boolean;
  allows_pets: boolean;
  women_only: boolean;
  status: RideStatus;
  completed_at: string | null;
  notes: string;
  driver_public: PublicProfile;
  passengers_public: PublicPassenger[];
  created_at: string;
  updated_at: string;
}

export interface Booking {
  booking_id: string;
  ride_id: string;
  passenger_id: string;
  seats_booked: number;
  pickup_name: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_name: string;
  dropoff_lat: number;
  dropoff_lng: number;
  distance_km: number;
  total_price_kz: number;
  status: BookingStatus;
  request_id?: string | null;
  offer_id?: string | null;
  created_at: string;
}

export interface Payment {
  payment_id: string;
  booking_id: string;
  payer_id: string;
  amount_kz: number;
  method: PaymentMethod;
  status: PaymentStatus;
  paid_at: string | null;
}

export interface ChatThread {
  thread_id: string;
  ride_id: string;
  booking_id: string;
  driver_id: string;
  passenger_id: string;
  status: ThreadStatus;
  created_at: string;
}
export interface ChatMessage {
  message_id: string;
  thread_id: string;
  sender_id: string;
  sender_role: SenderRole;
  type: MessageType;
  body: string;
  sent_at: string;
  read_at: string | null;
}

export interface Rating {
  rating_id: string;
  ride_id: string;
  rater_id: string;
  ratee_id: string;
  stars: number;
  comment: string;
  created_at: string;
}

export interface PopularRoute {
  origin: string;
  destination: string;
  from_kz: number;
}

export interface PendingVerification {
  verification_id: string;
  user_id: string;
  full_name: string;
  phone: string;
  level: VerificationLevel;
  status: "pending" | "approved" | "rejected";
  rejection_reason: RejectionReason;
  bi_document_url: string;
  selfie_url: string;
  license_url: string | null;
  vehicle_document_url: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  expires_at: string | null;
}

/** Complete synchronised snapshot returned by GET /api/state. */
export interface AppState {
  server_time: string;
  me: User;
  vehicle: Vehicle | null;
  is_admin: boolean;
  rides: Ride[];
  routes: Route[];
  profiles: Record<string, PublicProfile>;
  bookings: Booking[];
  payments: Payment[];
  threads: ChatThread[];
  messages: ChatMessage[];
  ratings: Rating[];
  popular_routes: PopularRoute[];
  pending_verifications: PendingVerification[];
  device_locations: DeviceLocation[];
  requests: TripRequest[];
  offers: RequestOffer[];
  admin_routes: Route[];
}

export interface AuthSessionResponse {
  token: string;
  user: User;
  profile_complete: boolean;
}

export interface MeResponse {
  user: User;
  profile_complete: boolean;
  vehicle: Vehicle | null;
}

/** Distance-based fare calculation for a passenger's route segment. */
export interface Pricing {
  distance_km: number;
  full_route_distance_km: number;
  price_full_route_kz: number;
  price_per_km_kz: number;
  total_price_kz: number;
  min_price_kz: number;
  rounding_step_kz: number;
}

export type ModelName = "user" | "vehicle" | "route" | "ride" | "booking" | "payment" | "thread" | "message" | "pricing" | "device_location" | "trip_request" | "request_offer";
export type ValidationIssue = { path: string; message: string };
const enumValues = {
  gender: ["male", "female"], role: ["passenger", "driver", "both"],
  verificationStatus: ["not_submitted", "pending", "approved", "rejected", "expired"],
  verificationLevel: ["passenger", "driver"],
  rejectionReason: ["bi_photo_blurry", "selfie_mismatch", "license_expired", "vehicle_doc_invalid", "name_mismatch", null],
  vehicleType: ["car", "motorcycle"], weekday: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  rideStatus: ["active", "full", "cancelled", "completed", "expired"],
  bookingStatus: ["pending", "confirmed", "cancelled", "completed", "no_show"],
  paymentMethod: ["cash", "transfer"], paymentStatus: ["pending", "paid", "refunded", "failed"],
  threadStatus: ["active", "closed"], senderRole: ["driver", "passenger"], messageType: ["text", "location", "system"],
  locationRole: ["driver", "passenger"],
  routeKind: ["official", "driver"], routeVisibility: ["private", "public"],
  requestStatus: ["open", "accepted", "cancelled", "expired"],
  offerStatus: ["pending", "accepted", "declined", "withdrawn", "expired"],
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isIso = (v: unknown): v is string => isString(v) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?\+01:00$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v: unknown): v is string => isString(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const hasPrefix = (v: unknown, prefix: string): boolean => isString(v) && new RegExp(`^${prefix}_[A-Za-z0-9]+$`).test(v);

/** Returns every missing/invalid required field and enum value for a model. */
export function validateModel(model: ModelName, value: unknown): ValidationIssue[] {
  const errors: ValidationIssue[] = [];
  const obj = isRecord(value) ? value : {};
  if (!isRecord(value)) return [{ path: "$", message: "must be an object" }];
  const req = (key: string, check: (v: unknown) => boolean, message = "is required or invalid") => { if (!check(obj[key])) errors.push({ path: key, message }); };
  const en = (key: string, values: readonly unknown[]) => req(key, v => values.includes(v), "must be a supported enum value");
  const str = (key: string) => req(key, v => isString(v) && v.length > 0);
  const bool = (key: string) => req(key, isBool);
  const num = (key: string, min = -Infinity) => req(key, v => isNum(v) && v >= min);
  const integer = (key: string, min = 0) => req(key, v => isInt(v) && v >= min);
  const iso = (key: string, nullable = false) => req(key, v => (nullable && v === null) || isIso(v), "must be an ISO 8601 timestamp with timezone");
  const id = (key: string, prefix: string) => req(key, v => hasPrefix(v, prefix), `must use the ${prefix}_ ID prefix`);
  const loc = (v: unknown, path: string) => {
    if (!isRecord(v)) { errors.push({ path, message: "must include name, lat, and lng" }); return; }
    if (!isString(v.name) || !v.name) errors.push({ path: `${path}.name`, message: "is required" });
    if (!isNum(v.lat) || v.lat < -90 || v.lat > 90) errors.push({ path: `${path}.lat`, message: "must be a valid latitude" });
    if (!isNum(v.lng) || v.lng < -180 || v.lng > 180) errors.push({ path: `${path}.lng`, message: "must be a valid longitude" });
  };
  const profile = (v: unknown, path: string, passenger: boolean) => {
    if (!isRecord(v)) { errors.push({ path, message: "must be an object" }); return; }
    if (!hasPrefix(v.user_id, "usr")) errors.push({ path: `${path}.user_id`, message: "must use the usr_ ID prefix" });
    if (!isString(v.photo_url) || !v.photo_url) errors.push({ path: `${path}.photo_url`, message: "verified profile photo is required" });
    if (!isNum(v.rating_avg) || v.rating_avg < 0 || v.rating_avg > 5) errors.push({ path: `${path}.rating_avg`, message: "must be between 0 and 5" });
    if (!isInt(v.trips_completed) || v.trips_completed < 0) errors.push({ path: `${path}.trips_completed`, message: "must be a non-negative integer" });
    if (v.is_verified !== true) errors.push({ path: `${path}.is_verified`, message: "public profiles must be verified" });
    if (passenger && (!isString(v.pickup_zone) || !v.pickup_zone)) errors.push({ path: `${path}.pickup_zone`, message: "is required" });
    if (passenger && (!isInt(v.seats_booked) || v.seats_booked < 1)) errors.push({ path: `${path}.seats_booked`, message: "must be a positive integer" });
  };

  switch (model) {
    case "user": {
      id("user_id", "usr"); str("full_name");
      req("phone", v => isString(v) && (!v || /^\+2449\d{8}$/.test(v)), "must be empty or use +2449 followed by 8 digits");
      bool("phone_verified");
      if (!isString(obj.email) || (obj.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(obj.email))) {
        errors.push({ path: "email", message: "must be empty or a valid email address" });
      }
      bool("email_verified"); str("photo_url"); en("gender", enumValues.gender); en("role", enumValues.role);
      req("rating_avg", v => isNum(v) && v >= 0 && v <= 5); integer("rating_count"); integer("trips_completed");
      iso("created_at"); iso("updated_at");
      if (!isRecord(obj.verification)) errors.push({ path: "verification", message: "is required" });
      else {
        const v = obj.verification;
        for (const [key, values] of [["status", enumValues.verificationStatus], ["level", enumValues.verificationLevel], ["rejection_reason", enumValues.rejectionReason]] as const)
          if (!values.includes(v[key] as never)) errors.push({ path: `verification.${key}`, message: "must be a supported enum value" });
        for (const k of ["bi_verified", "selfie_verified", "license_verified", "vehicle_doc_verified"]) if (!isBool(v[k])) errors.push({ path: `verification.${k}`, message: "is required" });
        for (const k of ["submitted_at", "approved_at", "expires_at"]) if (v[k] !== null && !isIso(v[k])) errors.push({ path: `verification.${k}`, message: "must be null or ISO 8601 with timezone" });
      }
      break;
    }
    case "vehicle":
      id("vehicle_id", "veh"); id("owner_id", "usr"); en("type", enumValues.vehicleType); str("brand"); str("model");
      integer("year", 1900); str("color"); str("plate"); integer("seats_total", 1); bool("has_ac"); str("photo_url"); break;
    case "route": {
      id("route_id", "route"); id("driver_id", "usr"); integer("version", 1);
      loc(obj.origin, "origin"); loc(obj.destination, "destination");
      if (!Array.isArray(obj.stops)) errors.push({ path: "stops", message: "must be an array" });
      else obj.stops.forEach((s, i) => { if (!isRecord(s)) errors.push({ path: `stops[${i}]`, message: "must be an object" }); else { loc(s, `stops[${i}]`); if (!isInt(s.order) || s.order < 1) errors.push({ path: `stops[${i}].order`, message: "must be a positive integer" }); } });
      if (Array.isArray(obj.stops) && obj.stops.every(isRecord)) { const orders = obj.stops.map(s => s.order); if (new Set(orders).size !== orders.length || orders.some((n, i) => n !== i + 1)) errors.push({ path: "stops", message: "orders must be unique and sequential from 1" }); }
      num("distance_km", 0); num("duration_min", 0); req("max_detour_min", v => (DETOUR_MIN_OPTIONS as readonly unknown[]).includes(v), `must be one of ${DETOUR_MIN_OPTIONS.join(", ")}`); str("polyline"); bool("is_recurring");
      if (!Array.isArray(obj.weekdays) || obj.weekdays.some(d => !enumValues.weekday.includes(d as never))) errors.push({ path: "weekdays", message: "must contain supported weekday enum values" });
      if (obj.kind !== undefined) en("kind", enumValues.routeKind);
      if (obj.visibility !== undefined) en("visibility", enumValues.routeVisibility);
      if (obj.provider !== undefined) str("provider");
      if (obj.waypoints_hash !== undefined) req("waypoints_hash", isString, "must be a string");
      req("departure_time", isTime, "must use HH:mm"); req("return_time", v => v === null || isTime(v), "must be null or HH:mm"); iso("created_at"); iso("updated_at"); break;
    }
    case "ride":
      id("ride_id", "ride"); id("route_id", "route"); integer("route_version", 1); id("driver_id", "usr"); id("vehicle_id", "veh"); iso("departure_at");
      integer("seats_total", 1); integer("seats_occupied"); integer("seats_available");
      if (isInt(obj.seats_total) && isInt(obj.seats_occupied) && isInt(obj.seats_available) && obj.seats_total !== obj.seats_occupied + obj.seats_available) errors.push({ path: "seats_available", message: "must equal seats_total minus seats_occupied" });
      integer("price_full_route_kz", 1); bool("allows_luggage"); bool("allows_pets"); bool("women_only"); en("status", enumValues.rideStatus);
      iso("completed_at", true);
      if (obj.status === "completed" && !isIso(obj.completed_at)) errors.push({ path: "completed_at", message: "must be an ISO 8601 timestamp with timezone when status is completed" });
      req("notes", isString);
      profile(obj.driver_public, "driver_public", false);
      if (!Array.isArray(obj.passengers_public)) errors.push({ path: "passengers_public", message: "must be an array" }); else obj.passengers_public.forEach((p, i) => profile(p, `passengers_public[${i}]`, true));
      iso("created_at"); iso("updated_at"); break;
    case "booking":
      id("booking_id", "book"); id("ride_id", "ride"); id("passenger_id", "usr"); integer("seats_booked", 1); str("pickup_name");
      req("pickup_lat", v => isNum(v) && v >= -90 && v <= 90); req("pickup_lng", v => isNum(v) && v >= -180 && v <= 180); str("dropoff_name");
      req("dropoff_lat", v => isNum(v) && v >= -90 && v <= 90); req("dropoff_lng", v => isNum(v) && v >= -180 && v <= 180);
      num("distance_km", 0);
      req("total_price_kz", v => isInt(v) && v >= MIN_RIDE_PRICE_KZ && v % PRICE_ROUNDING_STEP_KZ === 0, `must be a multiple of ${PRICE_ROUNDING_STEP_KZ} Kz and at least ${MIN_RIDE_PRICE_KZ} Kz`);
      en("status", enumValues.bookingStatus); iso("created_at"); break;
    case "payment":
      id("payment_id", "pay"); id("booking_id", "book"); id("payer_id", "usr");
      req("amount_kz", v => isInt(v) && v >= MIN_RIDE_PRICE_KZ && v % PRICE_ROUNDING_STEP_KZ === 0, `must be a multiple of ${PRICE_ROUNDING_STEP_KZ} Kz and at least ${MIN_RIDE_PRICE_KZ} Kz`);
      en("method", enumValues.paymentMethod); en("status", enumValues.paymentStatus); iso("paid_at", true); break;
    case "thread":
      id("thread_id", "thread"); id("ride_id", "ride"); id("booking_id", "book"); id("driver_id", "usr"); id("passenger_id", "usr"); en("status", enumValues.threadStatus); iso("created_at");
      if (isString(obj.driver_id) && isString(obj.passenger_id) && obj.driver_id === obj.passenger_id) errors.push({ path: "passenger_id", message: "must be different from driver_id; group or self chat is not allowed" });
      break;
    case "message":
      id("message_id", "msg"); id("thread_id", "thread"); id("sender_id", "usr"); en("sender_role", enumValues.senderRole); en("type", enumValues.messageType); str("body"); iso("sent_at"); iso("read_at", true); break;
    case "pricing":
      num("distance_km", 0);
      req("full_route_distance_km", v => isNum(v) && v > 0, "must be greater than zero");
      integer("price_full_route_kz", 0); num("price_per_km_kz", 0);
      req("total_price_kz", v => isInt(v) && v >= MIN_RIDE_PRICE_KZ && v % PRICE_ROUNDING_STEP_KZ === 0, `must be a multiple of ${PRICE_ROUNDING_STEP_KZ} Kz and at least ${MIN_RIDE_PRICE_KZ} Kz`);
      req("min_price_kz", v => v === MIN_RIDE_PRICE_KZ, `must be ${MIN_RIDE_PRICE_KZ}`);
      req("rounding_step_kz", v => v === PRICE_ROUNDING_STEP_KZ, `must be ${PRICE_ROUNDING_STEP_KZ}`);
      break;
    case "device_location":
      id("location_id", "loc"); id("ride_id", "ride"); id("user_id", "usr"); en("role", enumValues.locationRole);
      req("lat", v => isNum(v) && v >= -90 && v <= 90); req("lng", v => isNum(v) && v >= -180 && v <= 180);
      req("accuracy_m", v => v === null || (isNum(v) && v >= 0));
      req("altitude_m", v => v === null || isNum(v));
      req("heading_deg", v => v === null || (isNum(v) && v >= 0 && v <= 360));
      req("speed_mps", v => v === null || (isNum(v) && v >= 0));
      iso("recorded_at"); iso("created_at");
      break;
    case "trip_request":
      id("request_id", "req"); id("passenger_id", "usr"); loc(obj.origin, "origin"); loc(obj.destination, "destination");
      req("exact_pickup", v => v === null || isRecord(v)); iso("departure_at"); integer("seats", 1);
      req("offered_price_kz", v => isInt(v) && v >= MIN_RIDE_PRICE_KZ && v % PRICE_ROUNDING_STEP_KZ === 0, `must be a multiple of ${PRICE_ROUNDING_STEP_KZ} Kz and at least ${MIN_RIDE_PRICE_KZ} Kz`);
      req("max_detour_min", v => (DETOUR_MIN_OPTIONS as readonly unknown[]).includes(v));
      en("status", enumValues.requestStatus); req("notes", isString); iso("created_at"); iso("updated_at"); break;
    case "request_offer":
      id("offer_id", "offer"); id("request_id", "req"); id("driver_id", "usr"); id("ride_id", "ride");
      req("price_kz", v => isInt(v) && v >= MIN_RIDE_PRICE_KZ && v % PRICE_ROUNDING_STEP_KZ === 0, `must be a multiple of ${PRICE_ROUNDING_STEP_KZ} Kz and at least ${MIN_RIDE_PRICE_KZ} Kz`);
      loc(obj.pickup, "pickup"); num("detour_min", 0); num("detour_km", 0); num("route_duration_min", 0); num("route_distance_km", 0);
      en("status", enumValues.offerStatus); iso("created_at"); iso("updated_at"); break;
  }
  return errors;
}

/** Extra detour is allowed only while both limits hold (what happens first wins). */
export function isWithinDetourLimits(detourMin: number, detourKm: number, maxDetourMin: number): boolean {
  return Number.isFinite(detourMin) && Number.isFinite(detourKm) && detourMin <= maxDetourMin && detourKm <= MAX_DETOUR_KM;
}

function hasApprovedVerification(user: User): boolean {
  const v = user.verification;
  const current = v.status === "approved" && !!v.expires_at && Date.parse(v.expires_at) > Date.now();
  return (user.phone_verified || user.email_verified) && !!user.photo_url && current && v.bi_verified && v.selfie_verified &&
    (v.level === "passenger" || (v.license_verified && v.vehicle_doc_verified));
}
export function canPublishRide(user: User): boolean {
  return (user.role === "driver" || user.role === "both") && user.verification.level === "driver" && hasApprovedVerification(user);
}
export function canBookRide(user: User): boolean {
  return (user.role === "passenger" || user.role === "both") && hasApprovedVerification(user);
}

/**
 * Distance-based pricing: the driver sets the full-route price, the app derives the
 * price per km, rounds the passenger's segment to the nearest 50 Kz and enforces 300 Kz minimum.
 */
export function calculatePricing(distanceKm: number, fullRoutePriceKz: number, fullRouteDistanceKm: number): Pricing {
  if (![distanceKm, fullRoutePriceKz, fullRouteDistanceKm].every(Number.isFinite) || distanceKm < 0 || fullRoutePriceKz < 0 || fullRouteDistanceKm <= 0)
    throw new RangeError("Distances and price must be valid non-negative numbers; route distance must be greater than zero.");
  const pricePerKmKz = fullRoutePriceKz / fullRouteDistanceKm;
  const roundedKz = Math.round((distanceKm * pricePerKmKz) / PRICE_ROUNDING_STEP_KZ) * PRICE_ROUNDING_STEP_KZ;
  return {
    distance_km: distanceKm,
    full_route_distance_km: fullRouteDistanceKm,
    price_full_route_kz: fullRoutePriceKz,
    price_per_km_kz: pricePerKmKz,
    total_price_kz: Math.max(MIN_RIDE_PRICE_KZ, roundedKz),
    min_price_kz: MIN_RIDE_PRICE_KZ,
    rounding_step_kz: PRICE_ROUNDING_STEP_KZ,
  };
}

/** Rounds to the nearest 50 Kz and applies the 300 Kz minimum. */
export function calculatePassengerPrice(distanceKm: number, fullRoutePriceKz: number, fullRouteDistanceKm: number): number {
  return calculatePricing(distanceKm, fullRoutePriceKz, fullRouteDistanceKm).total_price_kz;
}

/** Safe public projection: this shape cannot contain a person's name, phone, or BI. */
export interface PublicRideView {
  ride_id: string; departure_at: string; seats_total: number; seats_occupied: number; seats_available: number;
  price_full_route_kz: number; status: RideStatus; driver: PublicProfile; passengers: PublicPassenger[];
}
export function toPublicRide(ride: Ride): PublicRideView {
  const cleanProfile = (p: PublicProfile): PublicProfile => ({ user_id: p.user_id, photo_url: p.photo_url, rating_avg: p.rating_avg, trips_completed: p.trips_completed, is_verified: p.is_verified });
  return {
    ride_id: ride.ride_id, departure_at: ride.departure_at, seats_total: ride.seats_total,
    seats_occupied: ride.seats_occupied, seats_available: ride.seats_available,
    price_full_route_kz: ride.price_full_route_kz, status: ride.status,
    driver: cleanProfile(ride.driver_public),
    passengers: ride.passengers_public.map(p => ({ ...cleanProfile(p), pickup_zone: p.pickup_zone, seats_booked: p.seats_booked })),
  };
}

function toTimestamp(now: string | number | Date): number {
  if (typeof now === "number") return now;
  if (now instanceof Date) return now.getTime();
  return Date.parse(now);
}

/**
 * Private chat permission: only the thread's driver and its booking passenger can read/write,
 * so there is no passenger-to-passenger or group chat.
 * The thread opens after the booking is confirmed and closes 2 hours after the ride is completed.
 */
export function canAccessThread(
  thread: ChatThread,
  userId: string,
  action: "read" | "write",
  bookingStatus: BookingStatus,
  ride?: Pick<Ride, "status" | "completed_at"> | null,
  now: string | number | Date = Date.now(),
): boolean {
  if (action !== "read" && action !== "write") return false;
  if (thread.status !== "active") return false;
  if (userId !== thread.driver_id && userId !== thread.passenger_id) return false;
  if (bookingStatus !== "confirmed" && bookingStatus !== "completed") return false;
  if (!ride) return bookingStatus === "confirmed";
  if (ride.status === "cancelled" || ride.status === "expired") return false;
  const rideCompleted = ride.status === "completed" || bookingStatus === "completed";
  if (rideCompleted) {
    const completedAtMs = ride.completed_at ? Date.parse(ride.completed_at) : NaN;
    if (!Number.isFinite(completedAtMs)) return false;
    return toTimestamp(now) < completedAtMs + CHAT_CLOSE_AFTER_COMPLETION_MS;
  }
  return true;
}

/** A thread must belong to the given booking and ride, linking only that ride's driver and the booking's passenger. */
export function isThreadForBooking(thread: ChatThread, booking: Booking, ride: Pick<Ride, "ride_id" | "driver_id">): boolean {
  return thread.ride_id === booking.ride_id &&
    thread.ride_id === ride.ride_id &&
    thread.booking_id === booking.booking_id &&
    thread.passenger_id === booking.passenger_id &&
    thread.driver_id === ride.driver_id &&
    thread.driver_id !== thread.passenger_id;
}

/** Full chat permission check tied to the booking: driver + booking passenger only, after confirmation, until 2h after the ride is completed. */
export function canAccessBookingThread(
  thread: ChatThread,
  booking: Booking,
  ride: Pick<Ride, "ride_id" | "driver_id" | "status" | "completed_at">,
  userId: string,
  action: "read" | "write",
  now: string | number | Date = Date.now(),
): boolean {
  if (!isThreadForBooking(thread, booking, ride)) return false;
  return canAccessThread(thread, userId, action, booking.status, ride, now);
}

export interface RouteEditOptions {
  scope: "today" | "all_following_days";
  editor_id: string;
}
export interface RouteEditImpact {
  route: Route;
  scope: RouteEditOptions["scope"];
  notify_passenger_ids: string[];
  free_cancel_passenger_ids: string[];
  reason_by_passenger: Record<string, string[]>;
}
type RoutePoint = Pick<Location, "name" | "lat" | "lng">;
const samePoint = (a: RoutePoint, b: RoutePoint) => a.name === b.name && a.lat === b.lat && a.lng === b.lng;
function routePointOrder(route: Route, point: RoutePoint): number | undefined {
  if (samePoint(route.origin, point)) return 0;
  const stop = route.stops.find(s => samePoint(s, point));
  if (stop) return stop.order;
  if (samePoint(route.destination, point)) return route.stops.reduce((max, s) => Math.max(max, s.order), 0) + 1;
  return undefined;
}

/** Only the driver who owns the route can edit it. */
export function canEditRoute(route: Route, userId: string): boolean {
  return userId === route.driver_id;
}

/** A passenger can only board when pickup and dropoff are on the route and pickup comes before dropoff. */
export function areBoardingPointsOnRouteInOrder(route: Route, pickup: RoutePoint, dropoff: RoutePoint): boolean {
  const pickupOrder = routePointOrder(route, pickup);
  const dropoffOrder = routePointOrder(route, dropoff);
  return pickupOrder !== undefined && dropoffOrder !== undefined && pickupOrder < dropoffOrder;
}

/** Validates a booking's pickup/dropoff against the ordered route. */
export function validateBookingOnRoute(booking: Booking, route: Route): ValidationIssue[] {
  const pickup: RoutePoint = { name: booking.pickup_name, lat: booking.pickup_lat, lng: booking.pickup_lng };
  const dropoff: RoutePoint = { name: booking.dropoff_name, lat: booking.dropoff_lat, lng: booking.dropoff_lng };
  return areBoardingPointsOnRouteInOrder(route, pickup, dropoff)
    ? []
    : [{ path: "$", message: "pickup and dropoff must both be on the route, with pickup before dropoff" }];
}

function timeMinutes(time: string): number { const [hours, minutes] = time.split(":").map(Number); return hours * 60 + minutes; }
function angolaNow(): string { return new Date(Date.now() + 60 * 60 * 1000).toISOString().replace("Z", "+01:00"); }

/**
 * The driver is the only one who can edit a route; every edit increments `version`.
 * `scope` is "today" (só hoje) or "all_following_days" (todos os dias seguintes).
 * Confirmed bookings whose time/stop/destination/order is affected are notified and may cancel free.
 */
export function applyRouteEdit(previous: Route, proposed: Route, confirmedBookings: Booking[], options: RouteEditOptions): RouteEditImpact {
  if (!canEditRoute(previous, options.editor_id)) throw new Error("Only the route driver can edit this route.");
  if (options.scope !== "today" && options.scope !== "all_following_days") throw new Error("Unsupported route edit scope.");
  const route: Route = {
    ...proposed,
    route_id: previous.route_id,
    driver_id: previous.driver_id,
    version: previous.version + 1,
    max_detour_min: proposed.max_detour_min ?? previous.max_detour_min,
    created_at: previous.created_at,
    updated_at: angolaNow(),
  };
  const routeIssues = validateModel("route", route);
  if (routeIssues.length) throw new Error(`Invalid route edit: ${routeIssues.map(issue => `${issue.path} ${issue.message}`).join("; ")}`);
  const oldDeparture = timeMinutes(previous.departure_time), newDeparture = timeMinutes(route.departure_time);
  const rawDelta = Math.abs(newDeparture - oldDeparture);
  const timeDelta = Math.min(rawDelta, 1440 - rawDelta);
  const largeTimeChange = timeDelta > 15;
  const destinationChanged = !samePoint(previous.destination, route.destination);
  const lostStops = previous.stops.filter(s => !route.stops.some(n => samePoint(n, s)));
  const reasons: Record<string, string[]> = {};
  const notify = new Set<string>(), free = new Set<string>();
  for (const booking of confirmedBookings.filter(b => b.status === "confirmed")) {
    const why: string[] = [];
    const pickup: RoutePoint = { name: booking.pickup_name, lat: booking.pickup_lat, lng: booking.pickup_lng };
    const dropoff: RoutePoint = { name: booking.dropoff_name, lat: booking.dropoff_lat, lng: booking.dropoff_lng };
    const affectedByStopRemoval = lostStops.some(s => samePoint(s, pickup) || samePoint(s, dropoff));
    const affectedByDestination = destinationChanged && samePoint(previous.destination, dropoff);
    if (largeTimeChange) why.push("departure_time_changed_over_15_minutes");
    else if (timeDelta > 0) why.push("departure_time_changed");
    if (affectedByStopRemoval) why.push("booked_stop_removed");
    if (affectedByDestination) why.push("destination_changed");
    // A booking endpoint no longer on the ordered route is also affected.
    const endpointsRemain = areBoardingPointsOnRouteInOrder(route, pickup, dropoff);
    if (!endpointsRemain && !why.includes("booked_stop_removed") && !why.includes("destination_changed")) why.push("booking_endpoint_no_longer_on_route_or_order_changed");
    if (why.length) { notify.add(booking.passenger_id); reasons[booking.passenger_id] = why; }
    if (largeTimeChange || affectedByStopRemoval || affectedByDestination || !endpointsRemain) free.add(booking.passenger_id);
  }
  return { route, scope: options.scope, notify_passenger_ids: [...notify], free_cancel_passenger_ids: [...free], reason_by_passenger: reasons };
}
