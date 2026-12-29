import { Capacitor, registerPlugin } from "@capacitor/core";
import { Geolocation, type Position } from "@capacitor/geolocation";
import type {
  BackgroundGeolocationPlugin,
  Location as BackgroundLocation,
} from "@capacitor-community/background-geolocation";
import { Linking, Platform } from "react-native";

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");

/** Normalised GPS fix captured from the device (Capacitor native plugin or browser API). */
export interface DevicePosition {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  altitude_m: number | null;
  heading_deg: number | null;
  speed_mps: number | null;
  recorded_at: string;
}

export class LocationPermissionError extends Error {
  constructor(message = "Permissão de localização negada. Ativa o GPS nas definições do telemóvel e tenta novamente.") {
    super(message);
    this.name = "LocationPermissionError";
  }
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizePosition(raw: {
  coords: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    altitude?: number | null;
    heading?: number | null;
    speed?: number | null;
  };
  timestamp: number;
}): DevicePosition | null {
  const lat = Number(raw.coords.latitude);
  const lng = Number(raw.coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const timestamp = Number.isFinite(raw.timestamp) && raw.timestamp > 0 ? raw.timestamp : Date.now();
  const heading = finiteOrNull(raw.coords.heading);
  const speed = finiteOrNull(raw.coords.speed);
  return {
    lat,
    lng,
    accuracy_m: finiteOrNull(raw.coords.accuracy),
    altitude_m: finiteOrNull(raw.coords.altitude),
    heading_deg: heading === null ? null : ((heading % 360) + 360) % 360,
    speed_mps: speed === null ? null : Math.max(0, speed),
    recorded_at: new Date(timestamp).toISOString(),
  };
}

function geopositionErrorCode(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = Number((error as { code?: unknown }).code);
    return Number.isFinite(code) ? code : null;
  }
  return null;
}

/** Friendly Portuguese message for a geolocation error from either platform. */
export function locationErrorMessage(error: unknown): string {
  const code = geopositionErrorCode(error);
  if (code === 1) return new LocationPermissionError().message;
  if (code === 2) return "Sinal GPS indisponível. Verifica se a localização está ligada.";
  if (code === 3) return "O GPS demorou demasiado a responder. Tenta novamente.";
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "Não foi possível obter a localização do dispositivo.";
}

/**
 * Asks for (or verifies) the device location permission.
 * Native Android uses the Capacitor Geolocation plugin (ACCESS_FINE/COARSE_LOCATION);
 * web/PWA falls back to the browser Geolocation API prompt.
 */
export async function ensureLocationPermission(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      let status = await Geolocation.checkPermissions();
      if (status.location !== "granted" && status.coarseLocation !== "granted") {
        status = await Geolocation.requestPermissions({ permissions: ["location"] });
      }
      return status.location === "granted" || status.coarseLocation === "granted";
    } catch {
      return false;
    }
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) return false;
  try {
    const permissions = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (permissions?.query) {
      const status = await permissions.query({ name: "geolocation" as PermissionName });
      if (status.state === "denied") return false;
    }
  } catch {
    // Browsers without the Permissions API still prompt on watchPosition.
  }
  return true;
}

function normalizeBackgroundLocation(raw: BackgroundLocation): DevicePosition | null {
  return normalizePosition({
    coords: {
      latitude: raw.latitude,
      longitude: raw.longitude,
      accuracy: raw.accuracy,
      altitude: raw.altitude,
      heading: raw.bearing,
      speed: raw.speed,
    },
    timestamp: raw.time ?? Date.now(),
  });
}

function backgroundErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code ?? "");
    if (code === "NOT_AUTHORIZED") return new LocationPermissionError().message;
  }
  return locationErrorMessage(error);
}

/**
 * Starts watching the device GPS. Returns a stop function that clears the watch.
 * On native Android this uses a background-capable watcher (foreground service with a
 * persistent notification, so sharing continues with the screen locked / app in background);
 * if that plugin is unavailable it falls back to the foreground Capacitor Geolocation plugin.
 * On web the browser Geolocation API is used.
 */
export async function watchDevicePosition(
  onPosition: (position: DevicePosition) => void,
  onError: (message: string) => void,
): Promise<() => void> {
  if (Capacitor.isNativePlatform()) {
    let stopped = false;
    try {
      const watcherId = await BackgroundGeolocation.addWatcher(
        {
          backgroundTitle: "A Boleia — localização em direto",
          backgroundMessage: "A tua localização está a ser partilhada com a boleia. Toca para abrir a app.",
          requestPermissions: false,
          stale: false,
          distanceFilter: 5,
        },
        (location, error) => {
          if (stopped) return;
          if (error) {
            onError(backgroundErrorMessage(error));
            return;
          }
          if (!location) return;
          const position = normalizeBackgroundLocation(location);
          if (position) onPosition(position);
        },
      );
      return () => {
        if (stopped) return;
        stopped = true;
        void BackgroundGeolocation.removeWatcher({ id: watcherId }).catch(() => {});
      };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error) {
        if (String((error as { code?: unknown }).code ?? "") === "NOT_AUTHORIZED") {
          onError(backgroundErrorMessage(error));
          return () => {};
        }
      }
      // Fall through to the foreground-only Capacitor Geolocation watcher.
    }

    const emit = (raw: Position | null, error?: unknown) => {
      if (stopped) return;
      if (error) {
        onError(locationErrorMessage(error));
        return;
      }
      if (!raw) return;
      const position = normalizePosition(raw);
      if (position) onPosition(position);
    };
    const watchId = await Geolocation.watchPosition(
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 2000,
        interval: 3000,
        minimumUpdateInterval: 2000,
      },
      emit,
    );
    return () => {
      if (stopped) return;
      stopped = true;
      void Geolocation.clearWatch({ id: watchId }).catch(() => {});
    };
  }

  if (typeof navigator === "undefined" || !navigator.geolocation) {
    throw new Error("Este dispositivo não suporta localização GPS.");
  }
  const watchId = navigator.geolocation.watchPosition(
    (raw) => {
      const position = normalizePosition({ coords: raw.coords, timestamp: raw.timestamp });
      if (position) onPosition(position);
    },
    (error) => onError(locationErrorMessage(error)),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 },
  );
  return () => navigator.geolocation.clearWatch(watchId);
}

/** Great-circle distance in metres between two GPS points (haversine). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusM = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Opens the device's map app (or Google Maps) at the given coordinates. */
export async function openMapLocation(lat: number, lng: number, label = "Localização"): Promise<void> {
  const coords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const encodedLabel = encodeURIComponent(label);
  const fallback = `https://www.google.com/maps/search/?api=1&query=${coords}`;
  const url =
    Platform.OS === "android"
      ? `geo:${coords}?q=${coords}(${encodedLabel})`
      : Platform.OS === "ios"
        ? `maps:0,0?q=${encodedLabel}@${coords}`
        : fallback;
  try {
    await Linking.openURL(url);
  } catch {
    await Linking.openURL(fallback).catch(() => {});
  }
}
