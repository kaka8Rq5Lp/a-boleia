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
        const isPublish = tab.id === "publish";
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            aria-selected={active}
            accessibilityLabel={tab.label}
            onPress={() => onChange(tab.id)}
            style={({ pressed }) => [styles.item, isPublish && styles.publishItem, pressed && styles.pressed]}
          >
            <View style={[styles.iconWrap, isPublish && styles.publishIconWrap, active && !isPublish && styles.iconWrapActive]}>
              <Text style={[styles.symbol, active && styles.symbolActive, isPublish && styles.publishSymbol]}>{tab.symbol}</Text>
            </View>
            <Text style={[styles.label, active && styles.labelActive, isPublish && styles.publishLabel]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: theme.sizes.tabBarHeight + 4,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-around",
    paddingHorizontal: theme.spacing.sm,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.xs,
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  item: {
    flex: 1,
    maxWidth: 110,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: theme.spacing.xs,
    gap: 3,
  },
  publishItem: { transform: [{ translateY: -8 }] },
  pressed: { opacity: 0.7 },
  iconWrap: { width: 40, height: 34, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center" },
  iconWrapActive: { backgroundColor: theme.colors.primarySoft },
  publishIconWrap: { width: 50, height: 50, borderRadius: theme.radius.avatar, backgroundColor: theme.colors.primary, marginBottom: 1, ...theme.shadows.button },
  symbol: { fontSize: 22, lineHeight: 26, color: theme.colors.textMuted, fontWeight: "700" },
  symbolActive: { color: theme.colors.primary },
  publishSymbol: { fontSize: 27, lineHeight: 30, color: theme.colors.onPrimary },
  label: { fontSize: 11, lineHeight: 15, fontWeight: "700", color: theme.colors.textMuted },
  labelActive: { color: theme.colors.primary },
  publishLabel: { color: theme.colors.primaryDark, fontWeight: "800" },
});
