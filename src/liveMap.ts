import * as L from "leaflet";
import { LEAFLET_CSS } from "./leafletCss";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type MapMarkerKind = "driver" | "passenger" | "pickup" | "dropoff";

export interface MapMarkerData extends GeoPoint {
  id: string;
  kind: MapMarkerKind;
  label: string;
  isSelf: boolean;
}

export type LiveMapProvider = "google" | "osm";

export interface LiveMapController {
  provider: LiveMapProvider;
  setData: (markers: MapMarkerData[], routePoints: GeoPoint[]) => void;
  fit: () => void;
  destroy: () => void;
}

const LUANDA: GeoPoint = { lat: -8.8383, lng: 13.2344 };
const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const TILE_CACHE_NAME = "a-boleia-map-tiles-v1";
const MAX_CACHED_TILES = 900;
const KEEP_CACHED_TILES = 700;

/** Decodes a Google/OSRM encoded polyline into a list of points. Returns [] when invalid. */
export function decodePolyline(encoded: string): GeoPoint[] {
  if (!encoded || typeof encoded !== "string") return [];
  const points: GeoPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      if (index >= encoded.length) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const point = { lat: lat / 1e5, lng: lng / 1e5 };
    if (
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      Math.abs(point.lat) <= 90 &&
      Math.abs(point.lng) <= 180
    ) {
      points.push(point);
    }
  }
  return points;
}

function markerColor(kind: MapMarkerKind): string {
  switch (kind) {
    case "driver":
      return "#00A86B";
    case "passenger":
      return "#2F80ED";
    case "pickup":
      return "#FFC531";
    default:
      return "#0F1F1A";
  }
}

function markerLetter(kind: MapMarkerKind): string {
  switch (kind) {
    case "driver":
      return "M";
    case "passenger":
      return "P";
    case "pickup":
      return "S";
    default:
      return "D";
  }
}

/** Inline SVG pin shared by both map engines (no external image assets). */
function markerSvg(marker: MapMarkerData, size = 38): string {
  const fill = markerColor(marker.kind);
  const letter = markerLetter(marker.kind);
  const textFill = marker.kind === "pickup" ? "#0F1F1A" : "#FFFFFF";
  const stroke = marker.isSelf ? "#FFC531" : "#FFFFFF";
  const r = 14;
  const c = size / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${c}" cy="${c}" r="${c - 3}" fill="none" stroke="#0F1F1A" stroke-opacity="0.18" stroke-width="2"/>` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="3"/>` +
    `<text x="${c}" y="${c + 4.5}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="700" fill="${textFill}">${letter}</text>` +
    `</svg>`
  );
}

function markerSvgDataUri(marker: MapMarkerData): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(markerSvg(marker))}`;
}

function markerSignature(marker: MapMarkerData): string {
  return `${marker.kind}:${marker.isSelf ? "1" : "0"}:${marker.label}`;
}

function routeSignature(points: GeoPoint[]): string {
  if (points.length === 0) return "";
  const middle = points[Math.floor(points.length / 2)];
  return `${points.length}|${points[0].lat.toFixed(5)},${points[0].lng.toFixed(5)}|${middle.lat.toFixed(5)},${middle.lng.toFixed(5)}|${points[points.length - 1].lat.toFixed(5)},${points[points.length - 1].lng.toFixed(5)}`;
}

// ---------------------------------------------------------------------------
// OpenStreetMap / Leaflet fallback (works without any API key, with offline tile cache)
// ---------------------------------------------------------------------------

let leafletCssInjected = false;

function ensureLeafletCss(): void {
  if (leafletCssInjected || typeof document === "undefined") return;
  if (!document.getElementById("a-boleia-leaflet-css")) {
    const style = document.createElement("style");
    style.id = "a-boleia-leaflet-css";
    style.textContent = `${LEAFLET_CSS}
.boleia-map-pin { background: transparent; border: 0; }
.leaflet-container { font-family: inherit; background: #E8EDE9; }
.leaflet-control-attribution { font-size: 9px; background: rgba(255,255,255,0.78); }`;
    document.head.appendChild(style);
  }
  leafletCssInjected = true;
}

async function pruneTileCache(cache: Cache): Promise<void> {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_CACHED_TILES) return;
    const excess = keys.slice(0, keys.length - KEEP_CACHED_TILES);
    await Promise.all(excess.map((key) => cache.delete(key).catch(() => false)));
  } catch {
    // Cache pruning is best effort.
  }
}

/**
 * Leaflet tile layer backed by the browser Cache API: every tile viewed is kept on the
 * device so areas already opened keep rendering when the phone loses network coverage.
 */
class CachedOsmTileLayer extends L.TileLayer {
  override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const img = document.createElement("img");
    img.alt = "";
    img.setAttribute("role", "presentation");
    img.draggable = false;
    const url = this.getTileUrl(coords);
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      done(error, img);
    };
    img.onload = () => finish();
    img.onerror = () => finish(new Error("tile_error"));

    void (async () => {
      try {
        if (typeof caches !== "undefined" && typeof fetch === "function") {
          const cache = await caches.open(TILE_CACHE_NAME);
          let response = await cache.match(url);
          if (!response) {
            const network = await fetch(url, { mode: "cors" });
            if (network.ok) {
              void cache.put(url, network.clone()).then(() => pruneTileCache(cache)).catch(() => undefined);
              response = network;
            }
          }
          if (response) {
            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            img.onload = () => {
              URL.revokeObjectURL(objectUrl);
              finish();
            };
            img.src = objectUrl;
            return;
          }
        }
      } catch {
        // Offline cache unavailable: fall through to a direct tile request.
      }
      img.src = url;
    })();

    return img;
  }
}

export function createLeafletMapController(container: HTMLElement): LiveMapController {
  ensureLeafletCss();
  const map = L.map(container, {
    center: [LUANDA.lat, LUANDA.lng],
    zoom: 12,
    zoomControl: false,
    attributionControl: true,
  });
  map.addLayer(
    new CachedOsmTileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      minZoom: 3,
      attribution: OSM_ATTRIBUTION,
      crossOrigin: true,
    }),
  );
  L.control.zoom({ position: "bottomright" }).addTo(map);

  const markersLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const markerEntries = new Map<string, { marker: L.Marker; sig: string; label: string }>();
  let currentMarkers: MapMarkerData[] = [];
  let currentRoute: GeoPoint[] = [];
  let lastRouteKey = "";
  let fitted = false;

  const fitView = () => {
    const live = currentMarkers.filter((marker) => marker.kind === "driver" || marker.kind === "passenger");
    const focus: GeoPoint[] = live.length > 0 ? live : currentMarkers.length > 0 ? currentMarkers : currentRoute;
    if (focus.length === 0) {
      map.setView([LUANDA.lat, LUANDA.lng], 12);
      return;
    }
    if (focus.length === 1) {
      map.setView([focus[0].lat, focus[0].lng], 15);
      return;
    }
    const bounds = L.latLngBounds(focus.map((point) => [point.lat, point.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16 });
  };

  const resizeTimer = setTimeout(() => map.invalidateSize(), 60);
  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container);
  }

  return {
    provider: "osm",
    setData(markers, routePoints) {
      currentMarkers = markers;
      currentRoute = routePoints;

      const present = new Set<string>();
      for (const marker of markers) {
        present.add(marker.id);
        const sig = markerSignature(marker);
        const existing = markerEntries.get(marker.id);
        if (existing) {
          existing.marker.setLatLng([marker.lat, marker.lng]);
          if (existing.sig !== sig) {
            existing.marker.setIcon(
              L.divIcon({
                className: "boleia-map-pin",
                html: markerSvg(marker),
                iconSize: [38, 38],
                iconAnchor: [19, 19],
                tooltipAnchor: [0, -20],
              }),
            );
            existing.marker.setTooltipContent(marker.label);
            existing.sig = sig;
            existing.label = marker.label;
          }
        } else {
          const created = L.marker([marker.lat, marker.lng], {
            icon: L.divIcon({
              className: "boleia-map-pin",
              html: markerSvg(marker),
              iconSize: [38, 38],
              iconAnchor: [19, 19],
              tooltipAnchor: [0, -20],
            }),
            title: marker.label,
            keyboard: false,
            zIndexOffset: marker.isSelf ? 500 : 100,
          });
          created.bindTooltip(marker.label, { direction: "top", offset: [0, -18], opacity: 0.95 });
          created.addTo(markersLayer);
          markerEntries.set(marker.id, { marker: created, sig, label: marker.label });
        }
      }
      for (const [id, entry] of [...markerEntries.entries()]) {
        if (present.has(id)) continue;
        markersLayer.removeLayer(entry.marker);
        markerEntries.delete(id);
      }

      const nextRouteKey = routeSignature(routePoints);
      if (nextRouteKey !== lastRouteKey) {
        lastRouteKey = nextRouteKey;
        routeLayer.clearLayers();
        if (routePoints.length >= 2) {
          L.polyline(
            routePoints.map((point) => [point.lat, point.lng] as [number, number]),
            { color: "#00A86B", weight: 4, opacity: 0.65, lineJoin: "round" },
          ).addTo(routeLayer);
        }
      }

      if (!fitted && (markers.length > 0 || routePoints.length > 0)) {
        fitted = true;
        fitView();
      }
    },
    fit: fitView,
    destroy() {
      clearTimeout(resizeTimer);
      observer?.disconnect();
      markerEntries.clear();
      map.remove();
    },
  };
}

// ---------------------------------------------------------------------------
// Google Maps JavaScript API (used when EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is set)
// ---------------------------------------------------------------------------

type GoogleMapsNamespace = any;

declare global {
  interface Window {
    google?: { maps?: GoogleMapsNamespace };
    gm_authFailure?: () => void;
  }
}

let googleLoader: Promise<GoogleMapsNamespace> | null = null;

export function loadGoogleMaps(apiKey: string): Promise<GoogleMapsNamespace> {
  if (typeof window === "undefined") return Promise.reject(new Error("Sem janela para carregar o mapa."));
  if (window.google?.maps) return Promise.resolve(window.google.maps);
  if (googleLoader) return googleLoader;

  googleLoader = new Promise<GoogleMapsNamespace>((resolve, reject) => {
    const callbackName = "__boleiaGoogleMapsReady";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanupGlobals = () => {
      if (timer) clearTimeout(timer);
      try {
        delete (window as unknown as Record<string, unknown>)[callbackName];
      } catch {
        // ignore
      }
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanupGlobals();
      if (window.google?.maps) resolve(window.google.maps);
      else reject(new Error("Google Maps não ficou disponível."));
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanupGlobals();
      reject(new Error(message));
    };

    timer = setTimeout(() => fail("Tempo esgotado a carregar o Google Maps."), 15000);
    (window as unknown as Record<string, unknown>)[callbackName] = succeed;
    window.gm_authFailure = () => fail("Chave do Google Maps inválida ou sem permissões.");

    const script = document.createElement("script");
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&callback=${callbackName}`;
    script.onerror = () => fail("Não foi possível contactar o Google Maps.");
    document.head.appendChild(script);
  }).catch((error) => {
    googleLoader = null;
    throw error;
  });

  return googleLoader;
}

export async function createGoogleMapController(
  container: HTMLElement,
  apiKey: string,
): Promise<LiveMapController> {
  const google = await loadGoogleMaps(apiKey);
  const map = new google.maps.Map(container, {
    center: LUANDA,
    zoom: 12,
    disableDefaultUI: true,
    zoomControl: true,
    zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
    clickableIcons: false,
    gestureHandling: "greedy",
    keyboardShortcuts: false,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
  });

  const markerEntries = new Map<string, { marker: any; sig: string }>();
  let currentMarkers: MapMarkerData[] = [];
  let currentRoute: GeoPoint[] = [];
  let routeLine: any = null;
  let lastRouteKey = "";
  let fitted = false;

  const fitView = () => {
    const live = currentMarkers.filter((marker) => marker.kind === "driver" || marker.kind === "passenger");
    const focus: GeoPoint[] = live.length > 0 ? live : currentMarkers.length > 0 ? currentMarkers : currentRoute;
    if (focus.length === 0) {
      map.setCenter(LUANDA);
      map.setZoom(12);
      return;
    }
    if (focus.length === 1) {
      map.setCenter({ lat: focus[0].lat, lng: focus[0].lng });
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const point of focus) bounds.extend({ lat: point.lat, lng: point.lng });
    map.fitBounds(bounds, { top: 46, right: 46, bottom: 46, left: 46 });
  };

  return {
    provider: "google",
    setData(markers, routePoints) {
      currentMarkers = markers;
      currentRoute = routePoints;

      const present = new Set<string>();
      for (const marker of markers) {
        present.add(marker.id);
        const sig = markerSignature(marker);
        const existing = markerEntries.get(marker.id);
        const icon = {
          url: markerSvgDataUri(marker),
          scaledSize: new google.maps.Size(38, 38),
          anchor: new google.maps.Point(19, 19),
        };
        if (existing) {
          existing.marker.setPosition({ lat: marker.lat, lng: marker.lng });
          if (existing.sig !== sig) {
            existing.marker.setIcon(icon);
            existing.marker.setTitle(marker.label);
            existing.sig = sig;
          }
        } else {
          const created = new google.maps.Marker({
            map,
            position: { lat: marker.lat, lng: marker.lng },
            title: marker.label,
            icon,
            zIndex: marker.isSelf ? 20 : 10,
          });
          markerEntries.set(marker.id, { marker: created, sig });
        }
      }
      for (const [id, entry] of [...markerEntries.entries()]) {
        if (present.has(id)) continue;
        entry.marker.setMap(null);
        markerEntries.delete(id);
      }

      const nextRouteKey = routeSignature(routePoints);
      if (nextRouteKey !== lastRouteKey) {
        lastRouteKey = nextRouteKey;
        if (routeLine) {
          routeLine.setMap(null);
          routeLine = null;
        }
        if (routePoints.length >= 2) {
          routeLine = new google.maps.Polyline({
            map,
            path: routePoints.map((point) => ({ lat: point.lat, lng: point.lng })),
            geodesic: true,
            strokeColor: "#00A86B",
            strokeOpacity: 0.65,
            strokeWeight: 4,
          });
        }
      }

      if (!fitted && (markers.length > 0 || routePoints.length > 0)) {
        fitted = true;
        fitView();
      }
    },
    fit: fitView,
    destroy() {
      for (const entry of markerEntries.values()) entry.marker.setMap(null);
      markerEntries.clear();
      if (routeLine) routeLine.setMap(null);
      routeLine = null;
      // Google Maps has no official destroy API; clearing the container releases the DOM view.
      if (container) container.innerHTML = "";
    },
  };
}
