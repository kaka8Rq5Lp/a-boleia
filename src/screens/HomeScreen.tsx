import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { SeatsStepper } from "../components/SeatsStepper";
import { PriceTag } from "../components/PriceTag";
import { TextInputField } from "../components/TextInputField";
import type { PopularRoute } from "../domain/carpooling";
import { theme } from "../theme";

export interface SearchFilters {
  origin: string;
  destination: string;
  date: string;
  time: string;
  seats: number;
}

export interface HomeScreenProps {
  filters: SearchFilters;
  onChangeFilters: (next: SearchFilters) => void;
  onSearch: (filters: SearchFilters) => void;
  popularRoutes: PopularRoute[];
  onSelectPopular: (route: PopularRoute) => void;
  onOpenMyRides: () => void;
  onOpenChats: () => void;
  conversationsCount: number;
}

export function HomeScreen({
  filters,
  onChangeFilters,
  onSearch,
  popularRoutes,
  onSelectPopular,
  onOpenMyRides,
  onOpenChats,
  conversationsCount,
}: HomeScreenProps) {
  const update = (patch: Partial<SearchFilters>) => onChangeFilters({ ...filters, ...patch });

  return (
    <View style={styles.root}>
      <ScreenHeader
        brand
        title="Boleia"
        subtitle="Partilhar o caminho · Angola"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir conversas"
            onPress={onOpenChats}
            style={({ pressed }) => [styles.chatButton, pressed && styles.pressed]}
          >
            <Text style={styles.chatIcon}>✉</Text>
            <Text style={styles.chatLabel}>Chats</Text>
            {conversationsCount > 0 ? (
              <View style={styles.chatBadge}>
                <Text style={styles.chatBadgeText}>{conversationsCount}</Text>
              </View>
            ) : null}
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <Text style={styles.heroEyebrow}>BOLEIA PARTILHADA · LUANDA</Text>
          <Text style={styles.heroTitle}>Para onde vais?</Text>
          <Text style={styles.heroSubtitle}>
            Encontra um lugar livre numa rota que já passa por ti.
          </Text>
        </View>

        <View style={styles.searchCard}>
          <Text style={styles.cardTitle}>Procurar boleia</Text>
          <TextInputField
            label="Origem"
            value={filters.origin}
            onChangeText={(text) => update({ origin: text })}
            placeholder="Ex: Viana"
            autoCapitalize="words"
            returnKeyType="next"
          />
          <TextInputField
            label="Destino"
            value={filters.destination}
            onChangeText={(text) => update({ destination: text })}
            placeholder="Ex: Mutamba"
            autoCapitalize="words"
            returnKeyType="next"
          />
          <View style={styles.rowFields}>
            <TextInputField
              label="Data (opcional)"
              value={filters.date}
              onChangeText={(text) => update({ date: text })}
              placeholder="DD/MM/AAAA"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.flexField}
            />
            <TextInputField
              label="Hora (opcional)"
              value={filters.time}
              onChangeText={(text) => update({ time: text })}
              placeholder="HH:MM"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.flexField}
            />
          </View>
          <Text style={styles.fieldsHint}>
            Deixa a data ou a hora em branco para ver todas as boleias. A hora mostra partidas a partir desse horário.
          </Text>
          <SeatsStepper
            value={filters.seats}
            onChange={(seats) => update({ seats })}
            min={1}
            max={4}
            label="Lugares"
            hint="Quantos lugares precisas"
          />
          <PrimaryButton label="Procurar" icon="⌕" onPress={() => onSearch(filters)} />
        </View>

        <View style={styles.quickRow}>
          <Pressable
            accessibilityRole="button"
            onPress={onOpenMyRides}
            style={({ pressed }) => [styles.quickCard, pressed && styles.pressed]}
          >
            <View style={styles.quickIconCircle}>
              <Text style={styles.quickIcon}>▤</Text>
            </View>
            <View style={styles.quickCopy}>
              <Text style={styles.quickTitle}>As minhas boleias</Text>
              <Text style={styles.quickSubtitle}>Reservas e boleias publicadas</Text>
            </View>
            <Text style={styles.quickArrow}>›</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onOpenChats}
            style={({ pressed }) => [styles.quickCard, pressed && styles.pressed]}
          >
            <View style={styles.quickIconCircle}>
              <Text style={styles.quickIcon}>✉</Text>
            </View>
            <View style={styles.quickCopy}>
              <Text style={styles.quickTitle}>Conversas</Text>
              <Text style={styles.quickSubtitle}>Chat privado por reserva</Text>
            </View>
            <Text style={styles.quickArrow}>›</Text>
          </Pressable>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Rotas populares</Text>
          {popularRoutes.length > 0 ? <Text style={styles.sectionHint}>Toca para procurar</Text> : null}
        </View>
        {popularRoutes.length === 0 ? (
          <View style={styles.popularEmpty}>
            <Text style={styles.popularEmptyTitle}>Ainda não há rotas populares</Text>
            <Text style={styles.popularEmptyText}>
              Quando existirem boleias publicadas, as rotas com mais viagens aparecem aqui.
            </Text>
          </View>
        ) : (
          popularRoutes.map((route) => (
            <Pressable
              key={`${route.origin}-${route.destination}`}
              accessibilityRole="button"
              onPress={() => onSelectPopular(route)}
              style={({ pressed }) => [styles.popularCard, pressed && styles.pressed]}
            >
              <View style={styles.popularCopy}>
                <Text style={styles.popularRoute}>
                  {route.origin} <Text style={styles.popularArrow}>→</Text> {route.destination}
                </Text>
                <Text style={styles.popularHint}>Boleias ativas nesta rota</Text>
              </View>
              <PriceTag amountKz={route.from_kz} label="desde" align="right" size="sm" />
              <Text style={styles.popularChevron}>›</Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: { padding: theme.spacing.xl, paddingBottom: theme.spacing.xxxl, width: "100%", maxWidth: theme.sizes.screenMaxWidth, alignSelf: "center" },
  chatButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radius.pill,
  },
  pressed: { opacity: 0.8 },
  chatIcon: { fontSize: 16, color: theme.colors.primary },
  chatLabel: { ...theme.typography.smallStrong, color: theme.colors.primary },
  chatBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing.xs,
  },
  chatBadgeText: { fontSize: 10, fontWeight: "800", color: theme.colors.onPrimary },
  hero: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xxl,
    marginBottom: theme.spacing.lg,
    overflow: "hidden",
  },
  heroGlow: {
    position: "absolute",
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: theme.colors.primary,
    opacity: 0.22,
    right: -60,
    top: -70,
  },
  heroEyebrow: { ...theme.typography.caption, color: theme.colors.accent, marginBottom: theme.spacing.sm },
  heroTitle: { ...theme.typography.display, color: theme.colors.onPrimary },
  heroSubtitle: { ...theme.typography.body, color: theme.colors.primarySoft, marginTop: theme.spacing.sm, maxWidth: 320 },
  searchCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  rowFields: { flexDirection: "row", gap: theme.spacing.md },
  flexField: { flex: 1 },
  fieldsHint: { ...theme.typography.small, fontSize: 12, marginTop: -theme.spacing.sm, marginBottom: theme.spacing.lg },
  quickRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.md, marginBottom: theme.spacing.xl },
  quickCard: {
    flexGrow: 1,
    flexBasis: 220,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  quickIconCircle: {
    width: 42,
    height: 42,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  quickIcon: { fontSize: 18, color: theme.colors.primary, fontWeight: "800" },
  quickCopy: { flex: 1 },
  quickTitle: { ...theme.typography.bodyStrong },
  quickSubtitle: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  quickArrow: { fontSize: 24, color: theme.colors.textMuted },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: theme.spacing.md },
  sectionTitle: { ...theme.typography.section },
  sectionHint: { ...theme.typography.small },
  popularCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  popularCopy: { flex: 1 },
  popularRoute: { ...theme.typography.subtitle },
  popularArrow: { color: theme.colors.primary },
  popularHint: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  popularChevron: { fontSize: 24, color: theme.colors.textMuted },
  popularEmpty: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: "dashed",
    padding: theme.spacing.lg,
  },
  popularEmptyTitle: { ...theme.typography.smallStrong },
  popularEmptyText: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.xs },
});
