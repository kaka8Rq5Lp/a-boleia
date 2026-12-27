import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { PublicProfile } from "../domain/carpooling";
import { formatRating } from "../format";
import { theme } from "../theme";

export interface AvatarVerifiedProps {
  profile: Pick<PublicProfile, "photo_url" | "rating_avg" | "trips_completed" | "is_verified">;
  size?: number;
  showRating?: boolean;
  showTrips?: boolean;
  label?: string;
  stacked?: boolean;
}

export function AvatarVerified({
  profile,
  size = theme.sizes.avatarMd,
  showRating = true,
  showTrips = true,
  label,
  stacked = false,
}: AvatarVerifiedProps) {
  const badgeSize = Math.max(18, Math.round(size * 0.34));
  return (
    <View style={[styles.row, stacked && styles.stacked]}>
      <View style={{ width: size, height: size }}>
        <Image
          source={{ uri: profile.photo_url }}
          style={[styles.photo, { width: size, height: size, borderRadius: size / 2 }]}
        />
        {profile.is_verified ? (
          <View
            style={[
              styles.badge,
              { width: badgeSize, height: badgeSize, borderRadius: badgeSize / 2 },
            ]}
          >
            <Text style={[styles.badgeText, { fontSize: Math.round(badgeSize * 0.6) }]}>✓</Text>
          </View>
        ) : null}
      </View>
      {showRating || label ? (
        <View style={[styles.copy, stacked && styles.copyStacked]}>
          {label ? <Text style={styles.label}>{label}</Text> : null}
          {showRating ? (
            <Text style={styles.rating} numberOfLines={1}>
              ★ {formatRating(profile.rating_avg)}
              {showTrips ? <Text style={styles.trips}> · {profile.trips_completed} viagens</Text> : null}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  stacked: { flexDirection: "column", alignItems: "center", gap: theme.spacing.sm },
  photo: { backgroundColor: theme.colors.primarySoft },
  badge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: theme.colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: theme.colors.onPrimary, fontWeight: "900", lineHeight: undefined },
  copy: { flexShrink: 1 },
  copyStacked: { alignItems: "center" },
  label: { ...theme.typography.smallStrong, color: theme.colors.text },
  rating: { ...theme.typography.smallStrong, color: theme.colors.text, marginTop: 1 },
  trips: { ...theme.typography.small, fontWeight: "400" },
});
