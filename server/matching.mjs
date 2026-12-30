import { DEFAULT_MAX_DETOUR_MIN, MAX_DETOUR_KM, isWithinDetourLimits } from "../src/domain/carpooling.ts";

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Decodes an encoded polyline into validated [lat, lng] pairs. */
export function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== "string") return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    const point = { lat: lat / 1e5, lng: lng / 1e5 };
    if (Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) points.push(point);
  }
  return points;
}

/** Ordered waypoints of a route: origin -> stops by order -> destination. */
export function routeWaypoints(route) {
  const stops = [...(route.stops ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return [
    { name: route.origin.name, lat: route.origin.lat, lng: route.origin.lng },
    ...stops.map((stop) => ({ name: stop.name, lat: stop.lat, lng: stop.lng })),
    { name: route.destination.name, lat: route.destination.lat, lng: route.destination.lng },
  ];
}

function cumulativeDistances(points) {
  const cumulative = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(cumulative[index - 1] + haversineKm(points[index - 1], points[index]));
  }
  return cumulative;
}

function nearestVertexProgress(point, vertices, cumulative) {
  let bestIndex = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < vertices.length; index += 1) {
    const distance = haversineKm(point, vertices[index]);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return { cumulative: cumulative[bestIndex], distance: bestDistance };
}

function polylineProgress(point, polyline, base) {
  if (polyline.length < 2) return null;
  const first = polyline[0];
  const last = polyline[polyline.length - 1];
  // Guard against placeholder or unrelated polylines: the geometry must connect origin and destination.
  if (haversineKm(first, base[0]) > 3 || haversineKm(last, base[base.length - 1]) > 3) return null;
  const polyCum = cumulativeDistances(polyline);
  const total = polyCum[polyCum.length - 1];
  if (!(total > 0.05)) return null;
  const baseCum = base.map((waypoint) => nearestVertexProgress(waypoint, polyline, polyCum).cumulative);
  for (let index = 1; index < baseCum.length; index += 1) {
    if (baseCum[index] + 0.001 < baseCum[index - 1]) return null;
  }
  const pointCum = nearestVertexProgress(point, polyline, polyCum).cumulative;
  const clamped = Math.max(0, Math.min(total, pointCum));
  for (let index = 0; index < base.length - 1; index += 1) {
    const start = baseCum[index];
    const end = baseCum[index + 1];
    if (clamped <= end || index === base.length - 2) {
      const span = end - start;
      const fraction = span > 0.0001 ? Math.max(0, Math.min(1, (clamped - start) / span)) : 0;
      return index + fraction;
    }
  }
  return base.length - 1;
}

/** Fallback projection onto the straight segments between ordered route waypoints. */
function straightProgress(point, base) {
  const baseCum = cumulativeDistances(base);
  const toXY = (p) => {
    const latRad = (base[0].lat * Math.PI) / 180;
    return { x: (p.lng - base[0].lng) * Math.cos(latRad) * 111.32, y: (p.lat - base[0].lat) * 110.57 };
  };
  const p = toXY(point);
  let best = { progress: 0, distance: Infinity };
  for (let index = 0; index < base.length - 1; index += 1) {
    const a = toXY(base[index]);
    const b = toXY(base[index + 1]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq)) : 0;
    const qx = a.x + t * dx;
    const qy = a.y + t * dy;
    const distance = Math.hypot(p.x - qx, p.y - qy);
    if (distance < best.distance) {
      const span = baseCum[index + 1] - baseCum[index];
      const fraction = span > 0.0001 ? (t * span) / span : 0;
      best = { progress: index + fraction, distance };
    }
  }
  return best.progress;
}

function progressOf(point, base, route) {
  const polyline = decodePolyline(route.polyline);
  const maxProgress = Math.max(0, base.length - 1 - 0.01);
  const viaPolyline = polylineProgress(point, polyline, base);
  if (viaPolyline !== null) return Math.max(0, Math.min(maxProgress, viaPolyline));
  return Math.max(0, Math.min(maxProgress, straightProgress(point, base)));
}

/** Inserts pickup/dropoff into the ordered route while keeping origin first and destination last. */
export function buildDetourWaypoints(route, pickup, dropoff) {
  const base = routeWaypoints(route);
  const pickupProgress = progressOf(pickup, base, route);
  const dropoffProgress = progressOf(dropoff, base, route);
  if (!(dropoffProgress > pickupProgress + 0.001)) {
    return { valid: false, reason: "order", waypoints: null, pickupProgress, dropoffProgress };
  }
  const insertions = [
    { point: pickup, progress: pickupProgress },
    { point: dropoff, progress: dropoffProgress },
  ].sort((a, b) => a.progress - b.progress);
  const waypoints = [base[0]];
  let nextInsertion = 0;
  for (let segment = 0; segment < base.length - 1; segment += 1) {
    while (
      nextInsertion < insertions.length &&
      insertions[nextInsertion].progress < segment + 1 - 0.001 &&
      insertions[nextInsertion].progress >= segment - 0.001
    ) {
      const point = insertions[nextInsertion].point;
      const previous = waypoints[waypoints.length - 1];
      if (haversineKm(previous, point) > 0.005) waypoints.push(point);
      nextInsertion += 1;
    }
    const target = base[segment + 1];
    const previous = waypoints[waypoints.length - 1];
    if (haversineKm(previous, target) > 0.005) waypoints.push(target);
  }
  while (nextInsertion < insertions.length) {
    const point = insertions[nextInsertion].point;
    const previous = waypoints[waypoints.length - 1];
    if (haversineKm(previous, point) > 0.005) waypoints.push(point);
    nextInsertion += 1;
  }
  return { valid: true, reason: "ok", waypoints, pickupProgress, dropoffProgress };
}

/**
 * Calls the routing provider with all original waypoints plus pickup/dropoff inserted in
 * route order, then computes extra time/distance against the stored route.
 */
export async function computeDetour(geo, route, pickup, dropoff, maxDetourMin) {
  const built = buildDetourWaypoints(route, pickup, dropoff);
  if (!built.valid) {
    return {
      compatible: false,
      reason: "order",
      detour_min: 0,
      detour_km: 0,
      route_duration_min: route.duration_min,
      route_distance_km: route.distance_km,
      max_detour_min: maxDetourMin,
      waypoints: [],
    };
  }
  const routed = await geo.route(built.waypoints);
  const detourMin = Math.max(0, Math.round(Number(routed.duration_min) - Number(route.duration_min)));
  const detourKm = Math.max(0, Math.round((Number(routed.distance_km) - Number(route.distance_km)) * 10) / 10);
  const limit = Number.isFinite(maxDetourMin) ? maxDetourMin : DEFAULT_MAX_DETOUR_MIN;
  const withinTime = detourMin <= limit;
  const withinDistance = detourKm <= MAX_DETOUR_KM;
  const compatible = isWithinDetourLimits(detourMin, detourKm, limit);
  return {
    compatible,
    reason: compatible ? "ok" : withinDistance ? "detour_time" : "detour_distance",
    detour_min: detourMin,
    detour_km: detourKm,
    route_duration_min: routed.duration_min,
    route_distance_km: routed.distance_km,
    max_detour_min: limit,
    provider: routed.provider ?? null,
    waypoints_hash: routed.waypoints_hash ?? null,
    waypoints: built.waypoints,
  };
}

/** Effective max detour is the strictest of driver route setting and passenger preference. */
export function effectiveMaxDetour(routeMax, requestMax) {
  const values = [routeMax, requestMax].filter((value) => Number.isFinite(value));
  return values.length > 0 ? Math.min(...values) : DEFAULT_MAX_DETOUR_MIN;
}
