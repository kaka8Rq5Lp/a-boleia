import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";

export interface SelectorOption<T extends string | number> {
  value: T;
  label: string;
  description?: string;
}

export interface OptionSelectorProps<T extends string | number> {
  options: SelectorOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  layout?: "row" | "column";
}

/** Accessible single-choice chips/cards used for gender, role and verification level. */
export function OptionSelector<T extends string | number>({
  options,
  value,
  onChange,
  layout = "row",
}: OptionSelectorProps<T>) {
  return (
    <View style={[styles.wrap, layout === "column" && styles.wrapColumn]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: active, selected: active }}
            accessibilityLabel={option.label}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.option,
              layout === "column" ? styles.optionColumn : styles.optionRow,
              active && styles.optionActive,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.radio, active && styles.radioActive]}>
              {active ? <View style={styles.radioDot} /> : null}
            </View>
            <View style={styles.copy}>
              <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
              {option.description ? (
                <Text style={[styles.description, active && styles.descriptionActive]}>{option.description}</Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  wrapColumn: { flexDirection: "column" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.card,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.input,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  },
  optionRow: { flexGrow: 1, flexBasis: 130 },
  optionColumn: { width: "100%" },
  optionActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  pressed: { opacity: 0.8 },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { borderColor: theme.colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary },
  copy: { flex: 1 },
  label: { ...theme.typography.smallStrong, color: theme.colors.text },
  labelActive: { color: theme.colors.primaryDark },
  description: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  descriptionActive: { color: theme.colors.primaryDark },
});
