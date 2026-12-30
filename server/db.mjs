import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  gender TEXT,
  role TEXT NOT NULL DEFAULT 'passenger',
  phone_verified INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  trips_completed INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'not_submitted',
  verification_level TEXT NOT NULL DEFAULT 'passenger',
  bi_verified INTEGER NOT NULL DEFAULT 0,
  selfie_verified INTEGER NOT NULL DEFAULT 0,
  license_verified INTEGER NOT NULL DEFAULT 0,
  vehicle_doc_verified INTEGER NOT NULL DEFAULT 0,
  verification_submitted_at TEXT,
  verification_approved_at TEXT,
  verification_expires_at TEXT,
  verification_rejection_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL,
  color TEXT NOT NULL,
  plate TEXT NOT NULL,
  seats_total INTEGER NOT NULL,
  has_ac INTEGER NOT NULL,
  photo_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verifications (
  verification_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  level TEXT NOT NULL,
  bi_document_url TEXT NOT NULL,
  selfie_url TEXT NOT NULL,
  license_url TEXT,
  vehicle_document_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  rejection_reason TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_verifications_status ON verifications (status, submitted_at);

CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_sent_at TEXT NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 1,
  window_started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_otp_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_sent_at TEXT NOT NULL,
  send_count INTEGER NOT NULL DEFAULT 1,
  window_started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS locations (
  query_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routes (
  route_id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  origin_json TEXT NOT NULL,
  destination_json TEXT NOT NULL,
  stops_json TEXT NOT NULL,
  distance_km REAL NOT NULL,
  duration_min INTEGER NOT NULL,
  max_detour_min INTEGER NOT NULL DEFAULT 10,
  polyline TEXT NOT NULL,
  is_recurring INTEGER NOT NULL DEFAULT 0,
  weekdays_json TEXT NOT NULL DEFAULT '[]',
  departure_time TEXT NOT NULL,
  return_time TEXT,
  kind TEXT NOT NULL DEFAULT 'driver',
  visibility TEXT NOT NULL DEFAULT 'private',
  provider TEXT NOT NULL DEFAULT 'osrm',
  waypoints_hash TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_routes_owner ON routes (driver_id, active);
CREATE INDEX IF NOT EXISTS idx_routes_library ON routes (kind, visibility, active);

CREATE TABLE IF NOT EXISTS route_cache (
  waypoints_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  distance_km REAL NOT NULL,
  duration_min INTEGER NOT NULL,
  polyline TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rides (
  ride_id TEXT PRIMARY KEY,
  route_id TEXT NOT NULL,
  route_version INTEGER NOT NULL DEFAULT 1,
  driver_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  departure_at TEXT NOT NULL,
  seats_total INTEGER NOT NULL,
  price_full_route_kz INTEGER NOT NULL,
  allows_luggage INTEGER NOT NULL DEFAULT 0,
  allows_pets INTEGER NOT NULL DEFAULT 0,
  women_only INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  completed_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rides_status_departure ON rides (status, departure_at);
CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides (driver_id);

CREATE TABLE IF NOT EXISTS bookings (
  booking_id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL,
  passenger_id TEXT NOT NULL,
  seats_booked INTEGER NOT NULL DEFAULT 1,
  pickup_name TEXT NOT NULL,
  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  dropoff_name TEXT NOT NULL,
  dropoff_lat REAL NOT NULL,
  dropoff_lng REAL NOT NULL,
  distance_km REAL NOT NULL,
  total_price_kz INTEGER NOT NULL,
  status TEXT NOT NULL,
  request_id TEXT,
  offer_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_ride ON bookings (ride_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_passenger ON bookings (passenger_id);

CREATE TABLE IF NOT EXISTS trip_requests (
  request_id TEXT PRIMARY KEY,
  passenger_id TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  origin_lat REAL NOT NULL,
  origin_lng REAL NOT NULL,
  exact_pickup_name TEXT,
  exact_pickup_lat REAL,
  exact_pickup_lng REAL,
  destination_name TEXT NOT NULL,
  destination_lat REAL NOT NULL,
  destination_lng REAL NOT NULL,
  departure_at TEXT NOT NULL,
  seats INTEGER NOT NULL DEFAULT 1,
  offered_price_kz INTEGER NOT NULL,
  max_detour_min INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'open',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trip_requests_status ON trip_requests (status, departure_at);
CREATE INDEX IF NOT EXISTS idx_trip_requests_passenger ON trip_requests (passenger_id);

CREATE TABLE IF NOT EXISTS request_offers (
  offer_id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  ride_id TEXT NOT NULL,
  price_kz INTEGER NOT NULL,
  pickup_name TEXT NOT NULL,
  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  detour_min INTEGER NOT NULL DEFAULT 0,
  detour_km REAL NOT NULL DEFAULT 0,
  route_duration_min INTEGER NOT NULL DEFAULT 0,
  route_distance_km REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_offers_request ON request_offers (request_id, status);
CREATE INDEX IF NOT EXISTS idx_request_offers_driver ON request_offers (driver_id, status);

CREATE TABLE IF NOT EXISTS payments (
  payment_id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  amount_kz INTEGER NOT NULL,
  method TEXT NOT NULL,
  status TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_id);

CREATE TABLE IF NOT EXISTS threads (
  thread_id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL,
  booking_id TEXT NOT NULL UNIQUE,
  driver_id TEXT NOT NULL,
  passenger_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_threads_driver ON threads (driver_id);
CREATE INDEX IF NOT EXISTS idx_threads_passenger ON threads (passenger_id);

CREATE TABLE IF NOT EXISTS messages (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  type TEXT NOT NULL,
  body TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages (thread_id, sent_at);

CREATE TABLE IF NOT EXISTS ratings (
  rating_id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL,
  rater_id TEXT NOT NULL,
  ratee_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (ride_id, rater_id, ratee_id)
);
CREATE INDEX IF NOT EXISTS idx_ratings_ratee ON ratings (ratee_id);

CREATE TABLE IF NOT EXISTS device_locations (
  location_id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy_m REAL,
  altitude_m REAL,
  heading_deg REAL,
  speed_mps REAL,
  recorded_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_locations_ride_user ON device_locations (ride_id, user_id, recorded_at);
`;

/** Opens (and initialises) the SQLite database used by the API. */
export function openDb(dbPath) {
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  // Existing databases used a mandatory phone number. Rebuild users once so
  // email-first accounts can add their phone during profile setup.
  const userColumns = db.prepare("PRAGMA table_info(users)").all();
  const phoneColumn = userColumns.find((column) => column.name === "phone");
  if (phoneColumn?.notnull) {
    db.exec(`
      ALTER TABLE users RENAME TO users_phone_required;
      CREATE TABLE users (
        user_id TEXT PRIMARY KEY,
        phone TEXT UNIQUE,
        email TEXT UNIQUE,
        full_name TEXT NOT NULL DEFAULT '', photo_url TEXT NOT NULL DEFAULT '', gender TEXT,
        role TEXT NOT NULL DEFAULT 'passenger', phone_verified INTEGER NOT NULL DEFAULT 0,
        email_verified INTEGER NOT NULL DEFAULT 0, rating_sum INTEGER NOT NULL DEFAULT 0,
        rating_count INTEGER NOT NULL DEFAULT 0, trips_completed INTEGER NOT NULL DEFAULT 0,
        is_admin INTEGER NOT NULL DEFAULT 0, verification_status TEXT NOT NULL DEFAULT 'not_submitted',
        verification_level TEXT NOT NULL DEFAULT 'passenger', bi_verified INTEGER NOT NULL DEFAULT 0,
        selfie_verified INTEGER NOT NULL DEFAULT 0, license_verified INTEGER NOT NULL DEFAULT 0,
        vehicle_doc_verified INTEGER NOT NULL DEFAULT 0, verification_submitted_at TEXT,
        verification_approved_at TEXT, verification_expires_at TEXT, verification_rejection_reason TEXT,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      INSERT INTO users (user_id, phone, full_name, photo_url, gender, role, phone_verified,
        rating_sum, rating_count, trips_completed, is_admin, verification_status, verification_level,
        bi_verified, selfie_verified, license_verified, vehicle_doc_verified, verification_submitted_at,
        verification_approved_at, verification_expires_at, verification_rejection_reason, created_at, updated_at)
      SELECT user_id, phone, full_name, photo_url, gender, role, phone_verified, rating_sum, rating_count,
        trips_completed, is_admin, verification_status, verification_level, bi_verified, selfie_verified,
        license_verified, vehicle_doc_verified, verification_submitted_at, verification_approved_at,
        verification_expires_at, verification_rejection_reason, created_at, updated_at
      FROM users_phone_required;
      DROP TABLE users_phone_required;
    `);
  } else if (!userColumns.some((column) => column.name === "email")) {
    db.exec("ALTER TABLE users ADD COLUMN email TEXT;");
  }
  const migratedColumns = db.prepare("PRAGMA table_info(users)").all();
  if (!migratedColumns.some((column) => column.name === "email_verified")) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;");
  }

  // Incremental migrations for databases created before the marketplace milestone.
  const ensureColumn = (table, column, definition) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((item) => item.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  ensureColumn("routes", "kind", "TEXT NOT NULL DEFAULT 'driver'");
  ensureColumn("routes", "visibility", "TEXT NOT NULL DEFAULT 'private'");
  ensureColumn("routes", "provider", "TEXT NOT NULL DEFAULT 'osrm'");
  ensureColumn("routes", "waypoints_hash", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("routes", "active", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("bookings", "request_id", "TEXT");
  ensureColumn("bookings", "offer_id", "TEXT");
  return db;
}

/** Runs `fn` inside a SQLite write transaction, rolling back on error. */
export function inTransaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw error;
  }
}
