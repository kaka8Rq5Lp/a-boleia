import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatKz } from "../format";
import { theme } from "../theme";

export interface PriceTagProps {
  amountKz: number;
  label?: string;
  size?: "sm" | "md" | "lg";
  align?: "left" | "right" | "center";
  color?: "default" | "onDark";
}

export function PriceTag({ amountKz, label, size = "md", align = "left", color = "default" }: PriceTagProps) {
  const priceStyle = size === "lg" ? styles.priceLarge : size === "sm" ? styles.priceSmall : styles.price;
  const onDark = color === "onDark";
  return (
    <View style={[styles.container, align === "right" && styles.alignRight, align === "center" && styles.alignCenter]}>
      {label ? <Text style={[styles.label, onDark && styles.labelOnDark]}>{label}</Text> : null}
      <Text style={[priceStyle, onDark && styles.priceOnDark]}>{formatKz(amountKz)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "flex-start" },
  alignRight: { alignItems: "flex-end" },
  alignCenter: { alignItems: "center" },
  label: { ...theme.typography.small, marginBottom: theme.spacing.xs },
  labelOnDark: { color: theme.colors.primarySoft },
  price: { ...theme.typography.price },
  priceSmall: { ...theme.typography.subtitle, fontWeight: "900", color: theme.colors.primaryDark },
  priceLarge: { ...theme.typography.priceLarge },
  priceOnDark: { color: theme.colors.onPrimary },
});
