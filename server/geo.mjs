import crypto from "node:crypto";
import { AppError, unprocessable, upstreamError } from "./errors.mjs";
import { normalizeText } from "../src/format.ts";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const ORS_URL = "https://api.openrouteservice.org/v2/directions/driving-car";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stable hash of the ordered waypoints sent to the routing provider. */
export function waypointsHash(points) {
  const text = (Array.isArray(points) ? points : [])
    .map((point) => `${Number(point.lat).toFixed(6)},${Number(point.lng).toFixed(6)}`)
    .join("|");
  return crypto.createHash("sha256").update(text).digest("hex");
}

function normalizeRouteResult({ distanceMeters, durationSeconds, polyline, provider, hash }) {
  return {
    distance_km: Math.max(0.1, Math.round(Number(distanceMeters) / 100) / 10),
    duration_min: Math.max(1, Math.round(Number(durationSeconds) / 60)),
    polyline: String(polyline),
    provider,
    waypoints_hash: hash,
  };
}

/**
 * Real geocoding (OpenStreetMap Nominatim, Angola) and driving routes.
 * Routing uses OpenRouteService when ORS_API_KEY is configured and falls back to the
 * public OSRM demo server, always sending every ordered waypoint (origin -> stops -> destination).
 * The app never calls routing providers directly: geometry is generated and cached here.
 */
export function createOsmGeo({
  db,
  userAgent,
  fetchImpl = fetch,
  minIntervalMs = 1100,
  orsApiKey = "",
  orsUrl = ORS_URL,
}) {
  let lastCallAt = 0;
  let chain = Promise.resolve();

  function throttled(task) {
    const run = chain.then(async () => {
      const wait = lastCallAt + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastCallAt = Date.now();
      return task();
    });
    chain = run.catch(() => {});
    return run;
  }

  async function nominatim(query) {
    const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&countrycodes=ao&q=${encodeURIComponent(query)}`;
    let response;
    try {
      response = await throttled(() =>
        fetchImpl(url, {
          headers: { "User-Agent": userAgent, Accept: "application/json" },
          signal: AbortSignal.timeout(12_000),
        }),
      );
    } catch (error) {
      throw upstreamError("Não foi possível contactar o serviço de mapas. Tenta novamente.", "geocoder_unreachable");
    }
    if (!response.ok) {
      throw upstreamError("O serviço de mapas não respondeu corretamente. Tenta novamente.", "geocoder_error");
    }
    return response.json();
  }

  async function routeWithOrs(points, hash) {
    const url = `${orsUrl}?geometry_format=encodedpolyline`;
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: orsApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          coordinates: points.map((point) => [Number(point.lng), Number(point.lat)]),
          instructions: false,
          geometry: true,
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Error("ors_unreachable");
    }
    if (!response.ok) throw new Error(`ors_http_${response.status}`);
    const data = await response.json();
    const best = data?.routes?.[0];
    const distance = best?.summary?.distance ?? best?.distance;
    const duration = best?.summary?.duration ?? best?.duration;
    const geometry = best?.geometry;
    if (!best || !Number.isFinite(distance) || !Number.isFinite(duration) || typeof geometry !== "string" || !geometry) {
      throw new Error("ors_invalid_response");
    }
    return normalizeRouteResult({
      distanceMeters: distance,
      durationSeconds: duration,
      polyline: geometry,
      provider: "ors",
      hash,
    });
  }

  async function routeWithOsrm(points, hash) {
    const coords = points.map((point) => `${point.lng},${point.lat}`).join(";");
    const url = `${OSRM_URL}/${coords}?overview=full&geometries=polyline&steps=false&alternatives=false`;
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { "User-Agent": userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw upstreamError("Não foi possível calcular a rota agora. Tenta novamente.", "router_unreachable");
    }
    if (!response.ok) {
      throw upstreamError("O serviço de rotas não respondeu corretamente. Tenta novamente.", "router_error");
    }
    const data = await response.json();
    const best = data?.routes?.[0];
    if (!best || !Number.isFinite(best.distance) || !Number.isFinite(best.duration) || !best.geometry) {
      throw unprocessable("Não foi possível calcular uma rota de condução entre esses locais.", "route_not_found");
    }
    return normalizeRouteResult({
      distanceMeters: best.distance,
      durationSeconds: best.duration,
      polyline: best.geometry,
      provider: "osrm",
      hash,
    });
  }

  return {
    provider: orsApiKey ? "ors" : "osrm",
    orsConfigured: Boolean(orsApiKey),

    /** Resolves a place name to coordinates, preferring Luanda then the rest of Angola. */
    async geocode(rawName) {
      const name = String(rawName ?? "").trim().replace(/\s+/g, " ");
      if (name.length < 2) throw unprocessable("Indica um nome de local com pelo menos 2 letras.", "place_invalid");
      const queryKey = `${normalizeText(name)}|luanda`;
      const cached = db.prepare("SELECT * FROM locations WHERE query_key = ?").get(queryKey);
      if (cached) return { name: cached.name, lat: cached.lat, lng: cached.lng };

      for (const query of [`${name}, Luanda, Angola`, `${name}, Angola`]) {
        const results = await nominatim(query);
        const first = Array.isArray(results) ? results[0] : null;
        const lat = Number(first?.lat);
        const lng = Number(first?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const location = { name, lat, lng };
          db.prepare(
            `INSERT INTO locations (query_key, name, display_name, lat, lng, fetched_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(query_key) DO UPDATE SET name = excluded.name, lat = excluded.lat, lng = excluded.lng,
               display_name = excluded.display_name, fetched_at = excluded.fetched_at`,
          ).run(queryKey, name, String(first.display_name ?? name), lat, lng, new Date().toISOString());
          return location;
        }
      }
      throw unprocessable(
        `Não encontrámos "${name}" em Angola. Escreve o nome da zona, município ou localidade.`,
        "place_not_found",
      );
    },

    /** Returns the real driving route through every ordered point (ORS first, OSRM fallback). */
    async route(points) {
      if (!Array.isArray(points) || points.length < 2) throw new AppError(422, "Rota inválida.", "route_invalid");
      for (const point of points) {
        if (!Number.isFinite(Number(point?.lat)) || !Number.isFinite(Number(point?.lng))) {
          throw new AppError(422, "Rota inválida.", "route_invalid");
        }
      }
      const hash = waypointsHash(points);
      const cached = db
        ? db.prepare("SELECT * FROM route_cache WHERE waypoints_hash = ?").get(hash)
        : null;
      if (cached) {
        return {
          distance_km: cached.distance_km,
          duration_min: cached.duration_min,
          polyline: cached.polyline,
          provider: cached.provider,
          waypoints_hash: cached.waypoints_hash,
        };
      }

      let result = null;
      if (orsApiKey) {
        try {
          result = await routeWithOrs(points, hash);
        } catch {
          // ORS unavailable/rate-limited: fall back to the public OSRM demo server.
        }
      }
      if (!result) {
        result = await routeWithOsrm(points, hash);
      }

      if (db) {
        db.prepare(
          `INSERT INTO route_cache (waypoints_hash, provider, distance_km, duration_min, polyline, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(waypoints_hash) DO UPDATE SET
             provider = excluded.provider, distance_km = excluded.distance_km,
             duration_min = excluded.duration_min, polyline = excluded.polyline, created_at = excluded.created_at`,
        ).run(
          result.waypoints_hash,
          result.provider,
          result.distance_km,
          result.duration_min,
          result.polyline,
          new Date().toISOString(),
        );
      }
      return result;
    },
  };
}
