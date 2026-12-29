import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiPostNative, errorMessage } from "./api";
import type { Ride } from "./domain/carpooling";
import {
  distanceMeters,
  ensureLocationPermission,
  type DevicePosition,
  watchDevicePosition,
} from "./location";

/** Minimum delay between two GPS uploads for the same ride, unless the device moved enough. */
const MIN_SEND_INTERVAL_MS = 2500;
const MIN_MOVE_METERS = 8;

export interface LocationSharingController {
  sharingRideId: string | null;
  startingRideId: string | null;
  lastSentAt: string | null;
  error: string;
  errorRideId: string | null;
  startSharing: (rideId: string) => Promise<void>;
  stopSharing: () => void;
}

export interface UseLocationSharingOptions {
  rides: Ride[];
  appActive: boolean;
  /** Called after each successful upload so the snapshot (and other users) refreshes. */
  onUploaded: () => void | Promise<unknown>;
}

/**
 * Shares the current device's GPS position for an active ride while the user keeps
 * sharing and the app is in the foreground. Uploads are throttled by time/distance.
 */
export function useLocationSharing({
  rides,
  appActive,
  onUploaded,
}: UseLocationSharingOptions): LocationSharingController {
  const [sharingRideId, setSharingRideId] = useState<string | null>(null);
  const [startingRideId, setStartingRideId] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [errorRideId, setErrorRideId] = useState<string | null>(null);

  const sharingRef = useRef<string | null>(null);
  sharingRef.current = sharingRideId;
  const startingRef = useRef<string | null>(null);
  const sessionRef = useRef(0);
  const lastSentRef = useRef<{ at: number; lat: number; lng: number } | null>(null);
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;

  const stopSharing = useCallback(() => {
    sessionRef.current += 1;
    startingRef.current = null;
    sharingRef.current = null;
    lastSentRef.current = null;
    setSharingRideId(null);
    setStartingRideId(null);
    setLastSentAt(null);
  }, []);

  const startSharing = useCallback(async (rideId: string) => {
    if (sharingRef.current === rideId || startingRef.current === rideId) return;
    const session = ++sessionRef.current;
    startingRef.current = rideId;
    setStartingRideId(rideId);
    setError("");
    setErrorRideId(null);
    try {
      const allowed = await ensureLocationPermission();
      if (session !== sessionRef.current) return;
      if (!allowed) {
        setError("Permissão de localização negada. Ativa o GPS nas definições do telemóvel e tenta novamente.");
        setErrorRideId(rideId);
        return;
      }
      lastSentRef.current = null;
      setLastSentAt(null);
      sharingRef.current = rideId;
      setSharingRideId(rideId);
    } catch (err) {
      if (session !== sessionRef.current) return;
      setError(errorMessage(err));
      setErrorRideId(rideId);
    } finally {
      if (startingRef.current === rideId) startingRef.current = null;
      if (session === sessionRef.current) setStartingRideId(null);
    }
  }, []);

  // Stop sharing automatically when the ride ends, is cancelled or expires.
  useEffect(() => {
    if (!sharingRideId) return;
    const ride = rides.find((item) => item.ride_id === sharingRideId);
    if (!ride || (ride.status !== "active" && ride.status !== "full")) {
      stopSharing();
    }
  }, [rides, sharingRideId, stopSharing]);

  // Watch the device GPS while sharing. On native Android the background watcher keeps
  // running with the screen locked / app in background; on web it only runs in foreground.
  const shouldWatch = Boolean(sharingRideId) && (appActive || Capacitor.isNativePlatform());
  useEffect(() => {
    if (!sharingRideId || !shouldWatch) return;
    const rideId = sharingRideId;
    let cancelled = false;
    let stopWatch: (() => void) | null = null;

    const upload = async (position: DevicePosition) => {
      if (cancelled) return;
      const now = Date.now();
      const previous = lastSentRef.current;
      if (
        previous &&
        now - previous.at < MIN_SEND_INTERVAL_MS &&
        distanceMeters(previous.lat, previous.lng, position.lat, position.lng) < MIN_MOVE_METERS
      ) {
        return;
      }
      lastSentRef.current = { at: now, lat: position.lat, lng: position.lng };
      try {
        await apiPostNative(`/api/rides/${rideId}/locations`, position);
        if (cancelled) return;
        setLastSentAt(position.recorded_at);
        setError("");
        setErrorRideId(null);
        void onUploadedRef.current();
      } catch (err) {
        if (cancelled) return;
        if (lastSentRef.current?.at === now) lastSentRef.current = null;
        setError(errorMessage(err));
        setErrorRideId(rideId);
        if (err instanceof ApiError && [401, 403, 404, 409, 422].includes(err.status)) {
          stopSharing();
        }
      }
    };

    void watchDevicePosition(
      (position) => {
        void upload(position);
      },
      (message) => {
        if (cancelled) return;
        setError(message);
        setErrorRideId(rideId);
      },
    )
      .then((stop) => {
        if (cancelled) stop();
        else stopWatch = stop;
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setErrorRideId(rideId);
        stopSharing();
      });

    return () => {
      cancelled = true;
      stopWatch?.();
      stopWatch = null;
    };
  }, [sharingRideId, shouldWatch, stopSharing]);

  return {
    sharingRideId,
    startingRideId,
    lastSentAt,
    error,
    errorRideId,
    startSharing,
    stopSharing,
  };
}
