import { AppError, unprocessable, upstreamError } from "./errors.mjs";
import { normalizeText } from "../src/format.ts";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Real geocoding (OpenStreetMap Nominatim, Angola) and driving routes (OSRM), cached in SQLite.
 * Nominatim's usage policy requires a descriptive User-Agent and max 1 request/second.
 */
export function createOsmGeo({ db, userAgent, fetchImpl = fetch, minIntervalMs = 1100 }) {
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

  return {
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

    /** Returns the real driving route through the ordered points. */
    async route(points) {
      if (!Array.isArray(points) || points.length < 2) throw new AppError(422, "Rota inválida.", "route_invalid");
      const coords = points.map((point) => `${point.lng},${point.lat}`).join(";");
      const url = `${OSRM_URL}/${coords}?overview=full&geometries=polyline&steps=false&alternatives=false`;
      let response;
      try {
        response = await throttled(() =>
          fetchImpl(url, {
            headers: { "User-Agent": userAgent, Accept: "application/json" },
            signal: AbortSignal.timeout(15_000),
          }),
        );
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
      return {
        distance_km: Math.max(0.1, Math.round(best.distance / 100) / 10),
        duration_min: Math.max(1, Math.round(best.duration / 60)),
        polyline: String(best.geometry),
      };
    },
  };
}
