import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Ride, RideStatus, Route } from "../domain/carpooling";
import { formatDepartureDate, formatDepartureTime } from "../format";
import { theme } from "../theme";
import { AvatarVerified } from "./AvatarVerified";
import { PriceTag } from "./PriceTag";

export interface RideCardProps {
  ride: Ride;
  route: Route;
  onPress?: () => void;
  footer?: ReactNode;
}

const TERMINAL_LABEL: Partial<Record<RideStatus, string>> = {
  completed: "Concluída",
  cancelled: "Cancelada",
  expired: "Expirada",
};

export function RideCard({ ride, route, onPress, footer }: RideCardProps) {
  const stops = [...route.stops].sort((a, b) => a.order - b.order);
  const stopsLabel = stops.length > 0 ? stops.map((stop) => stop.name).join(" · ") : "Viagem direta";
  const terminalLabel = TERMINAL_LABEL[ride.status];
  const isFull = ride.seats_available <= 0;
  const departed = !terminalLabel && Date.parse(ride.departure_at) <= Date.now();

  const content = (
    <>
      <View style={styles.topRow}>
        <View style={styles.when}>
          <Text style={styles.time}>{formatDepartureTime(ride.departure_at)}</Text>
          <Text style={styles.date}>{formatDepartureDate(ride.departure_at)}</Text>
        </View>
        <View style={styles.pills}>
          {route.kind === "official" ? (
            <View style={styles.officialPill}>
              <Text style={styles.officialText}>Rota oficial</Text>
            </View>
          ) : null}
          {ride.women_only ? (
            <View style={styles.womenPill}>
              <Text style={styles.womenText}>Só mulheres</Text>
            </View>
          ) : null}
          {terminalLabel ? (
            <View
              style={[
                styles.seatsPill,
                ride.status === "completed" ? styles.statusCompleted : styles.statusTerminated,
              ]}
            >
              <Text
                style={[
                  styles.seatsText,
                  ride.status === "completed" ? styles.seatsTextCompleted : styles.statusTerminatedText,
                ]}
              >
                {terminalLabel}
              </Text>
            </View>
          ) : departed ? (
            <View style={[styles.seatsPill, styles.statusTerminated]}>
              <Text style={[styles.seatsText, styles.statusTerminatedText]}>Já partiu</Text>
            </View>
          ) : (
            <View style={[styles.seatsPill, isFull && styles.seatsPillFull]}>
              <Text style={[styles.seatsText, isFull && styles.seatsTextFull]}>
                {isFull ? "Boleia completa" : `${ride.seats_available} lugares livres`}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={styles.routeBlock}>
        <View style={styles.routeTrack}>
          <View style={styles.originDot} />
          <View style={styles.routeLine} />
          <View style={styles.destinationDot} />
        </View>
        <View style={styles.routeEndpoints}>
          <View style={styles.endpoint}>
            <Text style={styles.endpointName} numberOfLines={1}>{route.origin.name}</Text>
            <Text style={styles.endpointRole}>Partida</Text>
          </View>
          <View style={styles.endpoint}>
            <Text style={styles.endpointName} numberOfLines={1}>{route.destination.name}</Text>
            <Text style={styles.endpointRole}>Destino</Text>
          </View>
        </View>
      </View>

      <View style={styles.stopsRow}>
        <Text style={styles.stopsIcon}>●</Text>
        <Text style={styles.stopsText} numberOfLines={2}>
          {stops.length > 0 ? `Paragens: ${stopsLabel}` : "Sem paragens intermédias"}
        </Text>
      </View>

      <View style={styles.divider} />

      <View style={styles.bottomRow}>
        <AvatarVerified profile={ride.driver_public} size={38} showTrips={false} label="Motorista verificado" />
        <PriceTag amountKz={ride.price_full_route_kz} label="rota completa" align="right" size="md" />
      </View>

      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </>
  );

  if (!onPress) return <View style={styles.card}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    shadowColor: theme.colors.primaryDark,
    shadowOpacity: 0.045,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },
  pressed: { opacity: 0.88 },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: theme.spacing.sm },
  when: { flexDirection: "row", alignItems: "baseline", gap: theme.spacing.sm, flexShrink: 1 },
  time: { ...theme.typography.section, color: theme.colors.primaryDark },
  date: { ...theme.typography.small },
  pills: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", gap: theme.spacing.xs },
  officialPill: {
    backgroundColor: theme.colors.accent,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  officialText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primaryDark },
  womenPill: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  womenText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.text },
  seatsPill: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  seatsPillFull: { backgroundColor: theme.colors.background, borderWidth: 1, borderColor: theme.colors.border },
  statusCompleted: { backgroundColor: theme.colors.primarySoft },
  statusTerminated: { backgroundColor: theme.colors.dangerSoft },
  seatsText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primary },
  seatsTextFull: { color: theme.colors.textMuted },
  seatsTextCompleted: { color: theme.colors.primary },
  statusTerminatedText: { color: theme.colors.danger },
  routeBlock: { flexDirection: "row", alignItems: "stretch", marginTop: theme.spacing.lg, gap: theme.spacing.md },
  routeTrack: { width: 14, alignItems: "center", paddingTop: 5, paddingBottom: 5 },
  originDot: { width: 10, height: 10, borderRadius: theme.radius.avatar, borderWidth: 3, borderColor: theme.colors.primary, backgroundColor: theme.colors.card },
  routeLine: { flex: 1, width: 2, minHeight: 18, backgroundColor: theme.colors.border, marginVertical: 4 },
  destinationDot: { width: 10, height: 10, borderRadius: 3, backgroundColor: theme.colors.primaryDark },
  routeEndpoints: { flex: 1, gap: theme.spacing.md },
  endpoint: { minHeight: 39, justifyContent: "center" },
  endpointName: { ...theme.typography.section, fontSize: 17 },
  endpointRole: { ...theme.typography.caption, marginTop: 1 },
  stopsRow: { flexDirection: "row", alignItems: "flex-start", marginTop: theme.spacing.md, gap: theme.spacing.sm },
  stopsIcon: { fontSize: 8, color: theme.colors.accent, marginTop: 5 },
  stopsText: { ...theme.typography.small, flex: 1 },
  divider: { height: 1, backgroundColor: theme.colors.border, marginVertical: theme.spacing.lg },
  bottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.md },
  footer: { marginTop: theme.spacing.lg },
});
