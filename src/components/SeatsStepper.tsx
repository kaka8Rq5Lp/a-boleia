import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";

export interface SeatsStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label?: string;
  hint?: string;
}

export function SeatsStepper({ value, onChange, min = 1, max = 4, label = "Lugares", hint }: SeatsStepperProps) {
  return (
    <View style={styles.container}>
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : <Text style={styles.hint}>{value} {value === 1 ? "lugar" : "lugares"}</Text>}
      </View>
      <View style={styles.stepper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Diminuir lugares"
          disabled={value <= min}
          onPress={() => onChange(Math.max(min, value - 1))}
          style={({ pressed }) => [styles.button, value <= min && styles.disabled, pressed && styles.pressed]}
        >
          <Text style={styles.symbol}>−</Text>
        </Pressable>
        <Text style={styles.count}>{value}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Aumentar lugares"
          disabled={value >= max}
          onPress={() => onChange(Math.min(max, value + 1))}
          style={({ pressed }) => [styles.button, value >= max && styles.disabled, pressed && styles.pressed]}
        >
          <Text style={styles.symbol}>＋</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  copy: { flex: 1 },
  label: { ...theme.typography.smallStrong },
  hint: { ...theme.typography.small, marginTop: 2 },
  stepper: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  button: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  symbol: { fontSize: 22, lineHeight: 24, fontWeight: "800", color: theme.colors.primary },
  count: { ...theme.typography.section, minWidth: 24, textAlign: "center" },
});
