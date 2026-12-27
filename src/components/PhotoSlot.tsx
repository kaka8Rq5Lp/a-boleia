import React from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";

export interface PhotoSlotProps {
  label: string;
  hint?: string;
  imageUri?: string | null;
  busy?: boolean;
  onPress: () => void;
}

/** Document/vehicle photo picker slot with preview. */
export function PhotoSlot({ label, hint, imageUri, busy = false, onPress }: PhotoSlotProps) {
  const hasImage = Boolean(imageUri);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hasImage ? `Alterar ${label}` : `Escolher ${label}`}
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.slot, hasImage && styles.slotFilled, pressed && !busy && styles.pressed]}
    >
      {hasImage ? (
        <Image source={{ uri: imageUri ?? undefined }} style={styles.preview} resizeMode="cover" />
      ) : (
        <View style={styles.placeholder}>
          <Text style={styles.placeholderIcon}>＋</Text>
        </View>
      )}
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        <View style={[styles.pill, hasImage && styles.pillFilled]}>
          <Text style={[styles.pillText, hasImage && styles.pillTextFilled]}>
            {busy ? "A enviar..." : hasImage ? "Alterar foto" : "Escolher foto"}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderStyle: "dashed",
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  slotFilled: { borderStyle: "solid", borderColor: theme.colors.primary, backgroundColor: theme.colors.card },
  pressed: { opacity: 0.8 },
  preview: { width: 72, height: 72, borderRadius: theme.radius.sm, backgroundColor: theme.colors.primarySoft },
  placeholder: {
    width: 72,
    height: 72,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderIcon: { fontSize: 28, fontWeight: "700", color: theme.colors.primary },
  copy: { flex: 1, alignItems: "flex-start" },
  label: { ...theme.typography.bodyStrong },
  hint: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  pill: {
    marginTop: theme.spacing.sm,
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  pillFilled: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primarySoft },
  pillText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.textMuted },
  pillTextFilled: { color: theme.colors.primary },
});
