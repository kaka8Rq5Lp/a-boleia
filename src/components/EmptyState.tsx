import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";
import { PrimaryButton } from "./PrimaryButton";

export interface EmptyStateProps {
  title: string;
  detail?: string;
  icon?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ title, detail, icon = "⌕", actionLabel, onAction }: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Text style={styles.iconText}>{icon}</Text>
      </View>
      <Text style={styles.title}>{title}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      {actionLabel && onAction ? (
        <PrimaryButton label={actionLabel} onPress={onAction} variant="soft" small style={styles.action} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingVertical: theme.spacing.xxxl,
    paddingHorizontal: theme.spacing.xl,
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginTop: theme.spacing.md,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: theme.spacing.md,
  },
  iconText: { fontSize: 26, color: theme.colors.primary, fontWeight: "800" },
  title: { ...theme.typography.subtitle, textAlign: "center" },
  detail: { ...theme.typography.small, textAlign: "center", marginTop: theme.spacing.sm, maxWidth: 280 },
  action: { marginTop: theme.spacing.lg },
});
