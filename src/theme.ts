import type { TextStyle, ViewStyle } from "react-native";

const colors = {
  primary: "#00A86B",
  primaryDark: "#0F1F1A",
  background: "#F6F7F6",
  card: "#FFFFFF",
  accent: "#FFC531",
  text: "#14201B",
  textMuted: "#6B7A72",
  border: "#E3E8E4",
  danger: "#E5484D",
  success: "#00A86B",
  onPrimary: "#FFFFFF",
  primarySoft: "#E5F6EF",
  accentSoft: "#FFF6D9",
  dangerSoft: "#FDECEC",
  overlay: "rgba(15, 31, 26, 0.35)",
  transparent: "transparent",
} as const;

const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

const radius = { card: 20, button: 16, input: 14, avatar: 999, pill: 999, sm: 10, md: 12 } as const;

const sizes = {
  buttonHeight: 54,
  inputHeight: 54,
  tabBarHeight: 72,
  screenMaxWidth: 1160,
  avatarSm: 36,
  avatarMd: 48,
  avatarLg: 72,
  avatarXl: 96,
} as const;

type TypographyVariant =
  | "display"
  | "title"
  | "section"
  | "subtitle"
  | "body"
  | "bodyStrong"
  | "small"
  | "smallStrong"
  | "caption"
  | "button"
  | "price"
  | "priceLarge";

const typography: Record<TypographyVariant, TextStyle> = {
  display: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.8, color: colors.text },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "800", letterSpacing: -0.5, color: colors.text },
  section: { fontSize: 18, lineHeight: 24, fontWeight: "800", color: colors.text },
  subtitle: { fontSize: 16, lineHeight: 22, fontWeight: "700", color: colors.text },
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400", color: colors.text },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: "700", color: colors.text },
  small: { fontSize: 13, lineHeight: 19, fontWeight: "400", color: colors.textMuted },
  smallStrong: { fontSize: 13, lineHeight: 19, fontWeight: "700", color: colors.text },
  caption: { fontSize: 11, lineHeight: 16, fontWeight: "800", letterSpacing: 0.8, color: colors.textMuted, textTransform: "uppercase" },
  button: { fontSize: 16, lineHeight: 20, fontWeight: "800", color: colors.onPrimary },
  price: { fontSize: 20, lineHeight: 24, fontWeight: "900", letterSpacing: -0.4, color: colors.primaryDark },
  priceLarge: { fontSize: 28, lineHeight: 32, fontWeight: "900", letterSpacing: -0.6, color: colors.primaryDark },
};

type ShadowVariant = "card" | "button";

const shadows: Record<ShadowVariant, ViewStyle> = {
  card: { shadowColor: colors.primaryDark, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  button: { shadowColor: colors.primary, shadowOpacity: 0.22, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
};

export const theme = { colors, spacing, radius, sizes, typography, shadows } as const;
export type Theme = typeof theme;
export default theme;
