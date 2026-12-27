import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";

export type TabId = "home" | "search" | "publish" | "profile";

interface TabItem {
  id: TabId;
  label: string;
  symbol: string;
}

const TABS: TabItem[] = [
  { id: "home", label: "Início", symbol: "⌂" },
  { id: "search", label: "Procurar", symbol: "⌕" },
  { id: "publish", label: "Publicar", symbol: "＋" },
  { id: "profile", label: "Perfil", symbol: "◉" },
];

export interface BottomTabBarProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
}

export function BottomTabBar({ activeTab, onChange }: BottomTabBarProps) {
  return (
    <View style={styles.bar}>
      {TABS.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            aria-selected={active}
            accessibilityLabel={tab.label}
            onPress={() => onChange(tab.id)}
            style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && styles.pressed]}
          >
            <Text style={[styles.symbol, active && styles.symbolActive]}>{tab.symbol}</Text>
            <Text style={[styles.label, active && styles.labelActive]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: theme.sizes.tabBarHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingHorizontal: theme.spacing.md,
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  item: {
    flex: 1,
    maxWidth: 110,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radius.button,
    gap: 2,
  },
  itemActive: { backgroundColor: theme.colors.primarySoft },
  pressed: { opacity: 0.7 },
  symbol: { fontSize: 20, lineHeight: 22, color: theme.colors.textMuted, fontWeight: "700" },
  symbolActive: { color: theme.colors.primary },
  label: { fontSize: 11, fontWeight: "700", color: theme.colors.textMuted },
  labelActive: { color: theme.colors.primary },
});
