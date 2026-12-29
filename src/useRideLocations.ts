import { useEffect, useState } from "react";
import { API_URL, getApiToken } from "./api";
import type { DeviceLocation } from "./domain/carpooling";

export interface RideLocationsState {
  /** Latest known device locations for the ride (stream when connected, snapshot fallback). */
  locations: DeviceLocation[];
  /** True while the real-time SSE stream is connected. */
  connected: boolean;
}

/**
 * Subscribes to the ride's Server-Sent Events stream (`GET /api/rides/:rideId/locations/stream`)
 * so positions update in near real time instead of waiting for the 4 s snapshot poll.
 * Falls back to the snapshot locations whenever the stream is disabled or disconnected,
 * and reconnects automatically with exponential backoff.
 */
export function useRideLocations(
  rideId: string | null,
  snapshotLocations: DeviceLocation[],
  enabled: boolean,
): RideLocationsState {
  const [streamLocations, setStreamLocations] = useState<DeviceLocation[] | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    setStreamLocations(null);
    setConnected(false);
    if (!rideId || !enabled) return;
    if (typeof fetch !== "function") return;

    const controller = new AbortController();
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (disposed) return;
      const token = getApiToken();
      const headers: Record<string, string> = { Accept: "text/event-stream" };
      if (token) headers.Authorization = `Bearer ${token}`;
      let shouldRetry = true;
      try {
        const response = await fetch(`${API_URL}/api/rides/${encodeURIComponent(rideId)}/locations/stream`, {
          headers,
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok || !response.body) {
          if (response.status === 401 || response.status === 403 || response.status === 404) {
            shouldRetry = false;
          }
          throw new Error(`stream_status_${response.status}`);
        }
        if (disposed) return;
        attempt = 0;
        setConnected(true);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary: number;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const raw = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            let eventName = "message";
            const dataLines: string[] = [];
            for (const line of raw.split(/\r?\n/)) {
              if (line.startsWith("event:")) eventName = line.slice(6).trim();
              else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
            }
            if (eventName !== "locations" || dataLines.length === 0) continue;
            try {
              const payload = JSON.parse(dataLines.join("\n")) as { locations?: DeviceLocation[] };
              if (!disposed && Array.isArray(payload.locations)) {
                setStreamLocations(payload.locations);
              }
            } catch {
              // Ignore malformed event and wait for the next one.
            }
          }
        }
      } catch (error) {
        if (disposed) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
      } finally {
        if (!disposed) setConnected(false);
      }
      if (disposed || !shouldRetry) return;
      attempt = Math.min(attempt + 1, 6);
      retryTimer = setTimeout(() => {
        void connect();
      }, Math.min(1000 * 2 ** (attempt - 1), 15000));
    };

    void connect();

    return () => {
      disposed = true;
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [rideId, enabled]);

  return {
    locations: streamLocations ?? snapshotLocations,
    connected,
  };
}
