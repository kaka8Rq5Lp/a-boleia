import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { DeviceLocation, Ride } from "../domain/carpooling";
import { openMapLocation } from "../location";
import { theme } from "../theme";
import { PrimaryButton } from "./PrimaryButton";

export interface LiveLocationCardProps {
  ride: Ride;
  currentUserId: string;
  isParticipant: boolean;
  locations: DeviceLocation[];
  sharing: boolean;
  starting: boolean;
  lastSentAt: string | null;
  error: string;
  onStartSharing: () => void;
  onStopSharing: () => void;
}

const STALE_AFTER_MS = 2 * 60 * 1000;

function formatAge(recordedAt: string, now: number): string {
  const ms = Date.parse(recordedAt);
  if (!Number.isFinite(ms)) return "";
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 10) return "agora";
  if (seconds < 60) return `há ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  return `há ${Math.floor(minutes / 60)} h`;
}

function formatCoord(value: number): string {
  return value.toFixed(5).replace(".", ",");
}

function locationLabel(location: DeviceLocation, ride: Ride, currentUserId: string): string {
  if (location.user_id === currentUserId) {
    return location.role === "driver" ? "Tu (motorista)" : "Tu (passageiro)";
  }
  if (location.role === "driver") return "Motorista";
  const passenger = ride.passengers_public.find((item) => item.user_id === location.user_id);
  return passenger ? `Passageiro · subida em ${passenger.pickup_zone}` : "Passageiro";
}

export function LiveLocationCard({
  ride,
  currentUserId,
  isParticipant,
  locations,
  sharing,
  starting,
  lastSentAt,
  error,
  onStartSharing,
  onStopSharing,
}: LiveLocationCardProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  const orderedLocations = useMemo(
    () =>
      [...locations].sort((a, b) => {
        if (a.role !== b.role) return a.role === "driver" ? -1 : 1;
        const aOwn = a.user_id === currentUserId ? 1 : 0;
        const bOwn = b.user_id === currentUserId ? 1 : 0;
        if (aOwn !== bOwn) return aOwn - bOwn;
        return a.user_id.localeCompare(b.user_id);
      }),
    [locations, currentUserId],
  );

  if (!isParticipant || (ride.status !== "active" && ride.status !== "full")) return null;

  const ownLocation = orderedLocations.find((location) => location.user_id === currentUserId) ?? null;
  const isDriver = ride.driver_id === currentUserId;
  const emptyDetail = isDriver
    ? "Os passageiros confirmados ainda não partilharam a localização."
    : "O motorista ainda não partilhou a localização.";

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Localização em direto</Text>
        {sharing ? (
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>A PARTILHAR</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.description}>
        {isDriver
          ? "Partilha o GPS deste telemóvel para os passageiros te verem, e acompanha a localização de quem já partilhou."
          : "Partilha o GPS deste telemóvel para o motorista te localizar. Só o motorista e os passageiros confirmados veem a localização."}
      </Text>

      {sharing ? (
        <View style={styles.sharingBox}>
          <Text style={styles.sharingTitle}>A tua localização está a ser partilhada</Text>
          <Text style={styles.sharingMeta}>
            {lastSentAt
              ? `Último envio ${formatAge(lastSentAt, now)}`
              : "À espera do primeiro sinal do GPS..."}
          </Text>
          {ownLocation ? (
            <Text style={styles.sharingMeta}>
              {formatCoord(ownLocation.lat)}, {formatCoord(ownLocation.lng)}
              {ownLocation.accuracy_m !== null ? ` · precisão ±${Math.round(ownLocation.accuracy_m)} m` : ""}
            </Text>
          ) : null}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <PrimaryButton
        small={sharing}
        variant={sharing ? "danger" : "primary"}
        icon="◎"
        label={starting ? "A pedir GPS..." : sharing ? "Parar partilha" : "Partilhar a minha localização"}
        onPress={sharing ? onStopSharing : onStartSharing}
        disabled={starting}
      />

      <View style={styles.list}>
        <Text style={styles.sectionLabel}>
          {isDriver ? "Passageiros e motorista" : "Motorista e tu"}
        </Text>
        {orderedLocations.length === 0 ? (
          <Text style={styles.empty}>{emptyDetail}</Text>
        ) : (
          orderedLocations.map((location) => {
            const ageMs = now - Date.parse(location.recorded_at);
            const stale = Number.isFinite(ageMs) && ageMs > STALE_AFTER_MS;
            const details: string[] = [];
            if (location.accuracy_m !== null) details.push(`precisão ±${Math.round(location.accuracy_m)} m`);
            if (location.speed_mps !== null && location.speed_mps > 0.5) {
              details.push(`${Math.round(location.speed_mps * 3.6)} km/h`);
            }
            const ageText = formatAge(location.recorded_at, now);
            if (ageText) details.push(ageText);
            const label = locationLabel(location, ride, currentUserId);
            return (
              <View key={location.location_id} style={styles.locationRow}>
                <View style={styles.locationHead}>
                  <View style={styles.locationCopy}>
                    <Text style={styles.locationLabel}>{label}</Text>
                    <Text style={styles.locationCoords}>
                      {formatCoord(location.lat)}, {formatCoord(location.lng)}
                    </Text>
                    <Text style={[styles.locationMeta, stale && styles.locationMetaStale]}>
                      {details.join(" · ")}
                      {stale ? " · desatualizada" : ""}
                    </Text>
                  </View>
                  <PrimaryButton
                    small
                    variant="soft"
                    label="Mapa"
                    accessibilityLabel={`Abrir no mapa a localização de ${label}`}
                    onPress={() => {
                      void openMapLocation(location.lat, location.lng, label);
                    }}
                  />
                </View>
              </View>
            );
          })
        )}
      </View>

      <Text style={styles.privacyNote}>
        A localização é guardada apenas enquanto a boleia está ativa e para quando a partilha é desligada ou a viagem
        termina. O GPS pode falhar dentro de edifícios ou com pouca cobertura.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
    ...theme.shadows.card,
  },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.md },
  title: { ...theme.typography.section },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  liveDot: { width: 8, height: 8, borderRadius: theme.radius.pill, backgroundColor: theme.colors.primary },
  livePillText: { ...theme.typography.caption, color: theme.colors.primary, fontSize: 10 },
  description: { ...theme.typography.small },
  sharingBox: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: 2,
  },
  sharingTitle: { ...theme.typography.smallStrong, color: theme.colors.primary },
  sharingMeta: { ...theme.typography.small, fontSize: 12 },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger },
  list: { gap: theme.spacing.sm },
  sectionLabel: { ...theme.typography.caption, marginTop: theme.spacing.xs },
  empty: { ...theme.typography.small, fontSize: 12 },
  locationRow: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  locationHead: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  locationCopy: { flex: 1, gap: 2 },
  locationLabel: { ...theme.typography.smallStrong, color: theme.colors.text },
  locationCoords: { ...theme.typography.small, fontSize: 12 },
  locationMeta: { ...theme.typography.small, fontSize: 12 },
  locationMetaStale: { color: theme.colors.danger },
  privacyNote: { ...theme.typography.small, fontSize: 12 },
});
