import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { DeviceLocation, Ride, Route } from "../domain/carpooling";
import {
  createGoogleMapController,
  createLeafletMapController,
  createMapLibreMapController,
  decodePolyline,
  type GeoPoint,
  type LiveMapController,
  type LiveMapProvider,
  type MapMarkerData,
} from "../liveMap";
import { theme } from "../theme";

export interface RideLiveMapProps {
  ride: Ride;
  route: Route;
  locations: DeviceLocation[];
  currentUserId: string;
}

function mapLabel(location: DeviceLocation, ride: Ride, currentUserId: string): string {
  if (location.user_id === currentUserId) {
    return location.role === "driver" ? "Tu (motorista)" : "Tu (passageiro)";
  }
  if (location.role === "driver") return "Motorista";
  const passenger = ride.passengers_public.find((item) => item.user_id === location.user_id);
  return passenger ? `Passageiro (${passenger.pickup_zone})` : "Passageiro";
}

function routeToPoints(route: Route): GeoPoint[] {
  const decoded = decodePolyline(route.polyline);
  if (decoded.length >= 2) return decoded;
  const points: GeoPoint[] = [{ lat: route.origin.lat, lng: route.origin.lng }];
  for (const stop of [...route.stops].sort((a, b) => a.order - b.order)) {
    points.push({ lat: stop.lat, lng: stop.lng });
  }
  points.push({ lat: route.destination.lat, lng: route.destination.lng });
  return points;
}

const GOOGLE_MAPS_API_KEY = (process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || "").trim();

const PROVIDER_LABEL: Record<LiveMapProvider, string> = {
  google: "Google Maps",
  maplibre: "OpenFreeMap · MapLibre",
  osm: "OpenStreetMap",
};

export function RideLiveMap({ ride, route, locations, currentUserId }: RideLiveMapProps) {
  const containerRef = useRef<ComponentRef<typeof View> | null>(null);
  const [controller, setController] = useState<LiveMapController | null>(null);
  const [provider, setProvider] = useState<LiveMapProvider | null>(null);
  const [mapError, setMapError] = useState("");
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );

  const routePoints = useMemo(() => routeToPoints(route), [route]);

  const markers = useMemo<MapMarkerData[]>(() => {
    const list: MapMarkerData[] = locations.map((location) => ({
      id: `loc:${location.user_id}`,
      lat: location.lat,
      lng: location.lng,
      kind: location.role,
      label: mapLabel(location, ride, currentUserId),
      isSelf: location.user_id === currentUserId,
    }));
    if (list.length === 0) {
      list.push({
        id: "landmark:origin",
        lat: route.origin.lat,
        lng: route.origin.lng,
        kind: "pickup",
        label: `Origem: ${route.origin.name}`,
        isSelf: false,
      });
      list.push({
        id: "landmark:destination",
        lat: route.destination.lat,
        lng: route.destination.lng,
        kind: "dropoff",
        label: `Destino: ${route.destination.name}`,
        isSelf: false,
      });
    }
    return list;
  }, [locations, ride, currentUserId, route]);

  useEffect(() => {
    const node = containerRef.current as unknown as HTMLElement | null;
    if (!node || typeof document === "undefined") return;
    let cancelled = false;
    let created: LiveMapController | null = null;

    const boot = async () => {
      if (GOOGLE_MAPS_API_KEY) {
        try {
          const googleController = await createGoogleMapController(node, GOOGLE_MAPS_API_KEY);
          if (cancelled) {
            googleController.destroy();
            return;
          }
          created = googleController;
        } catch (error) {
          console.warn("[map] Google Maps indisponível, a usar MapLibre/OpenFreeMap:", error);
        }
      }
      if (!created) {
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        if (!offline) {
          try {
            const mapLibreController = await createMapLibreMapController(node);
            if (cancelled) {
              mapLibreController.destroy();
              return;
            }
            created = mapLibreController;
          } catch (error) {
            console.warn("[map] MapLibre/OpenFreeMap indisponível, a usar Leaflet/OSM:", error);
            if (node) node.innerHTML = "";
          }
        }
      }
      if (!created) {
        try {
          created = createLeafletMapController(node);
        } catch (error) {
          console.warn("[map] não foi possível criar o mapa:", error);
          if (!cancelled) setMapError("Não foi possível carregar o mapa neste dispositivo.");
          return;
        }
      }
      if (cancelled) {
        created.destroy();
        return;
      }
      setController(created);
      setProvider(created.provider);
    };

    void boot();
    return () => {
      cancelled = true;
      created?.destroy();
      created = null;
    };
  }, []);

  useEffect(() => {
    controller?.setData(markers, routePoints);
  }, [controller, markers, routePoints]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const update = () => setOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return (
    <View style={styles.wrap}>
      <View ref={containerRef} style={styles.map} />

      {provider ? (
        <View style={styles.providerPill} pointerEvents="none">
          <Text style={styles.providerText}>{PROVIDER_LABEL[provider]}</Text>
        </View>
      ) : null}

      {!online && !mapError ? (
        <View style={styles.offlinePill} pointerEvents="none">
          <Text style={styles.offlineText}>Sem rede · a usar mapa guardado</Text>
        </View>
      ) : null}

      {!mapError ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Centrar mapa"
          onPress={() => controller?.fit()}
          style={({ pressed }) => [styles.centerButton, pressed && styles.centerButtonPressed]}
        >
          <Text style={styles.centerButtonText}>Centrar</Text>
        </Pressable>
      ) : null}

      {locations.length === 0 && !mapError ? (
        <View style={styles.emptyHint} pointerEvents="none">
          <Text style={styles.emptyHintText}>Ainda sem localização em direto</Text>
        </View>
      ) : null}

      {mapError ? (
        <View style={styles.errorOverlay}>
          <Text style={styles.errorText}>{mapError}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 300,
    borderRadius: theme.radius.card,
    overflow: "hidden",
    backgroundColor: "#E8EDE9",
    position: "relative",
  },
  map: { flex: 1 },
  providerPill: {
    position: "absolute",
    top: 10,
    left: 10,
    backgroundColor: "rgba(15, 31, 26, 0.78)",
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  providerText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  offlinePill: {
    position: "absolute",
    top: 42,
    left: 10,
    backgroundColor: "#FFF6D9",
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  offlineText: { color: "#6B5A10", fontSize: 10, fontWeight: "700" },
  centerButton: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: theme.radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowColor: "#000000",
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  centerButtonPressed: { opacity: 0.75 },
  centerButtonText: { color: theme.colors.text, fontSize: 12, fontWeight: "700" },
  emptyHint: {
    position: "absolute",
    left: 10,
    right: 10,
    bottom: 10,
    alignItems: "center",
    pointerEvents: "none",
  },
  emptyHintText: {
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    color: theme.colors.textMuted,
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    overflow: "hidden",
  },
  errorOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing.lg,
    backgroundColor: "#F6F7F6",
  },
  errorText: { ...theme.typography.small, textAlign: "center", color: theme.colors.textMuted },
});
