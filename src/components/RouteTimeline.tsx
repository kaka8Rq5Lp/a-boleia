import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Location, Route } from "../domain/carpooling";
import { theme } from "../theme";

export interface RouteTimelineProps {
  route: Route;
  compact?: boolean;
  showMeta?: boolean;
}

interface TimelinePoint extends Location {
  kind: "origin" | "stop" | "destination";
  order: number;
}

export function RouteTimeline({ route, compact = false, showMeta = true }: RouteTimelineProps) {
  const orderedStops = [...route.stops].sort((a, b) => a.order - b.order);
  const points: TimelinePoint[] = [
    { ...route.origin, kind: "origin", order: 0 },
    ...orderedStops.map((stop) => ({ name: stop.name, lat: stop.lat, lng: stop.lng, kind: "stop" as const, order: stop.order })),
    { ...route.destination, kind: "destination", order: orderedStops.length + 1 },
  ];

  return (
    <View>
      {points.map((point, index) => {
        const isFirst = index === 0;
        const isLast = index === points.length - 1;
        return (
          <View key={`${point.kind}-${point.name}-${index}`} style={[styles.row, compact && styles.rowCompact]}>
            <View style={styles.rail}>
              <View
                style={[
                  styles.dot,
                  point.kind === "origin" && styles.dotOrigin,
                  point.kind === "stop" && styles.dotStop,
                  point.kind === "destination" && styles.dotDestination,
                ]}
              />
              {!isLast ? <View style={styles.line} /> : null}
            </View>
            <View style={styles.copy}>
              <Text
                style={[
                  point.kind === "stop" ? styles.stopName : styles.endpointName,
                  compact && styles.nameCompact,
                ]}
              >
                {point.name}
              </Text>
              {!compact ? (
                <Text style={styles.kind}>
                  {point.kind === "origin" ? "Origem" : point.kind === "destination" ? "Destino" : `Paragem ${point.order}`}
                </Text>
              ) : null}
            </View>
            {isFirst ? <Text style={styles.tag}>Saída</Text> : isLast ? <Text style={styles.tagEnd}>Chegada</Text> : null}
          </View>
        );
      })}
      {showMeta ? (
        <Text style={styles.meta}>
          {route.distance_km} km · cerca de {route.duration_min} min · desvio máx. {route.max_detour_min} min
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", minHeight: 46 },
  rowCompact: { minHeight: 34 },
  rail: { width: 22, alignItems: "center", alignSelf: "stretch" },
  dot: {
    width: 12,
    height: 12,
    borderRadius: theme.radius.avatar,
    marginTop: theme.spacing.xs,
    backgroundColor: theme.colors.border,
  },
  dotOrigin: { backgroundColor: theme.colors.card, borderWidth: 3, borderColor: theme.colors.primary },
  dotStop: { backgroundColor: theme.colors.accent, width: 10, height: 10 },
  dotDestination: { backgroundColor: theme.colors.primary },
  line: { flex: 1, width: 2, backgroundColor: theme.colors.border, marginVertical: 2 },
  copy: { flex: 1, paddingBottom: theme.spacing.md },
  endpointName: { ...theme.typography.bodyStrong },
  stopName: { ...theme.typography.body, color: theme.colors.text },
  nameCompact: { fontSize: theme.typography.smallStrong.fontSize, lineHeight: theme.typography.smallStrong.lineHeight },
  kind: { ...theme.typography.small, fontSize: 11 },
  tag: { ...theme.typography.caption, color: theme.colors.primary },
  tagEnd: { ...theme.typography.caption, color: theme.colors.primaryDark },
  meta: { ...theme.typography.small, marginTop: theme.spacing.sm },
});
