import React from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { theme } from "../theme";

export type ButtonVariant = "primary" | "outline" | "soft" | "danger";

export interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: ButtonVariant;
  small?: boolean;
  icon?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  variant = "primary",
  small = false,
  icon,
  style,
  accessibilityLabel,
}: PrimaryButtonProps) {
  const isPrimary = variant === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        small && styles.small,
        variant === "primary" && styles.primary,
        variant === "outline" && styles.outline,
        variant === "soft" && styles.soft,
        variant === "danger" && styles.danger,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      <View style={styles.content}>
        {icon ? (
          <Text style={[styles.icon, small && styles.iconSmall, isPrimary ? styles.textPrimary : styles.textColored]}>
            {icon}
          </Text>
        ) : null}
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            small && styles.labelSmall,
            isPrimary && styles.textPrimary,
            variant === "outline" && styles.textColored,
            variant === "soft" && styles.textColored,
            variant === "danger" && styles.textDanger,
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: theme.sizes.buttonHeight,
    borderRadius: theme.radius.button,
    paddingHorizontal: theme.spacing.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  small: { height: 40, paddingHorizontal: theme.spacing.md, borderRadius: theme.radius.md },
  primary: { backgroundColor: theme.colors.primary, ...theme.shadows.button },
  outline: { backgroundColor: theme.colors.card, borderWidth: 1.5, borderColor: theme.colors.primary },
  soft: { backgroundColor: theme.colors.primarySoft },
  danger: { backgroundColor: theme.colors.dangerSoft },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  label: { ...theme.typography.button },
  labelSmall: { fontSize: theme.typography.smallStrong.fontSize },
  icon: { fontSize: 18, fontWeight: "800", marginRight: theme.spacing.sm },
  iconSmall: { fontSize: 14, marginRight: theme.spacing.xs },
  textPrimary: { color: theme.colors.onPrimary },
  textColored: { color: theme.colors.primary },
  textDanger: { color: theme.colors.danger },
});
