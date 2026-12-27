import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  brand?: boolean;
}

export function ScreenHeader({ title, subtitle, onBack, right, brand = false }: ScreenHeaderProps) {
  return (
    <View style={styles.container}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          onPress={onBack}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
      ) : null}
      {brand ? (
        <View style={styles.brandMark}>
          <Text style={styles.brandMarkText}>B</Text>
        </View>
      ) : null}
      <View style={styles.copy}>
        <Text style={[styles.title, brand && styles.brandTitle]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.background,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  pressed: { opacity: 0.7 },
  backIcon: { fontSize: 28, lineHeight: 30, color: theme.colors.text, marginTop: -2 },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "-6deg" }],
  },
  brandMarkText: { color: theme.colors.onPrimary, fontWeight: "900", fontSize: 24, transform: [{ rotate: "6deg" }] },
  copy: { flex: 1 },
  title: { ...theme.typography.title },
  brandTitle: { fontSize: 24, letterSpacing: -0.4 },
  subtitle: { ...theme.typography.small, marginTop: 2 },
  right: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
});
