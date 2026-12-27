import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { PublicPassenger } from "../domain/carpooling";
import { theme } from "../theme";

export interface PassengerRowProps {
  passengers: PublicPassenger[];
  seatsTotal: number;
  seatsOccupied: number;
  showZones?: boolean;
  avatarSize?: number;
}

export function PassengerRow({
  passengers,
  seatsTotal,
  seatsOccupied,
  showZones = false,
  avatarSize = theme.sizes.avatarSm,
}: PassengerRowProps) {
  const filledSeats: PublicPassenger[] = [];
  for (const passenger of passengers) {
    const count = Math.max(1, passenger.seats_booked);
    for (let i = 0; i < count && filledSeats.length < seatsTotal; i += 1) filledSeats.push(passenger);
  }
  const emptySeats = Math.max(0, seatsTotal - filledSeats.length);
  const text = `${seatsOccupied} de ${seatsTotal} lugares ocupados`;

  return (
    <View>
      <View style={styles.avatarsRow}>
        {filledSeats.map((passenger, index) => (
          <View
            key={`${passenger.user_id}-${index}`}
            style={[styles.avatarWrap, index > 0 && styles.avatarOverlap]}
          >
            <Image
              source={{ uri: passenger.photo_url }}
              style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}
            />
          </View>
        ))}
        {Array.from({ length: emptySeats }).map((_, index) => (
          <View
            key={`empty-${index}`}
            style={[
              styles.emptySeat,
              { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 },
              index > 0 || filledSeats.length > 0 ? styles.avatarOverlap : undefined,
            ]}
          />
        ))}
        <Text style={styles.count}>{text}</Text>
      </View>
      {showZones && passengers.length > 0 ? (
        <View style={styles.zones}>
          {passengers.map((passenger) => (
            <View key={passenger.user_id} style={styles.zonePill}>
              <Text style={styles.zoneText}>
                {passenger.pickup_zone}
                {passenger.seats_booked > 1 ? ` · ${passenger.seats_booked} lugares` : ""}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatarsRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing.xs },
  avatarWrap: { borderWidth: 2, borderColor: theme.colors.card, borderRadius: theme.radius.avatar },
  avatarOverlap: { marginLeft: -theme.spacing.sm },
  avatar: { backgroundColor: theme.colors.primarySoft },
  emptySeat: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    marginLeft: -theme.spacing.sm,
  },
  count: { ...theme.typography.small, marginLeft: theme.spacing.sm },
  zones: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.md },
  zonePill: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  zoneText: { ...theme.typography.small, color: theme.colors.text, fontSize: 12 },
});
