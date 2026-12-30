import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { RideCard } from "../components/RideCard";
import { ScreenHeader } from "../components/ScreenHeader";
import type { Ride, Route } from "../domain/carpooling";
import type { SearchFilters } from "./HomeScreen";
import { theme } from "../theme";

export interface SearchResultsScreenProps {
  rides: Ride[];
  routesById: Map<string, Route>;
  filters: SearchFilters;
  hasActiveFilters: boolean;
  onOpenRide: (rideId: string) => void;
  onEditSearch: () => void;
  onResetFilters: () => void;
  onPublishRequest?: () => void;
}

export function SearchResultsScreen({
  rides,
  routesById,
  filters,
  hasActiveFilters,
  onOpenRide,
  onEditSearch,
  onResetFilters,
  onPublishRequest,
}: SearchResultsScreenProps) {
  const originLabel = filters.origin.trim() || "Todas as origens";
  const destinationLabel = filters.destination.trim() || "Todos os destinos";
  const countLabel = `${rides.length} ${rides.length === 1 ? "boleia encontrada" : "boleias encontradas"}`;

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Boleias disponíveis"
        subtitle={`${originLabel} → ${destinationLabel}`}
        right={<PrimaryButton label="Alterar" variant="soft" small onPress={onEditSearch} />}
      />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.summaryRow}>
          <Text style={styles.count}>{countLabel}</Text>
          <Text style={styles.summary}>
            {filters.seats} {filters.seats === 1 ? "lugar" : "lugares"} · {filters.date || "qualquer data"} · {filters.time || "qualquer hora"}
          </Text>
        </View>
        {onPublishRequest ? (
          <View style={styles.requestCard}>
            <View style={styles.requestCopy}>
              <Text style={styles.requestTitle}>Não encontraste a boleia ideal?</Text>
              <Text style={styles.requestText}>
                Publica um pedido de viagem com a zona aproximada e o valor que ofereces. Motoristas verificados podem
                aceitar ou contrapropor.
              </Text>
            </View>
            <PrimaryButton label="Publicar pedido" small variant="soft" onPress={onPublishRequest} />
          </View>
        ) : null}
        {rides.length === 0 ? (
          <EmptyState
            icon="⌕"
            title="Ainda não há boleias para essa pesquisa"
            detail="Experimenta outra origem, destino ou menos lugares. Também podes limpar os filtros e ver todas as boleias."
            actionLabel={hasActiveFilters ? "Limpar filtros" : undefined}
            onAction={hasActiveFilters ? onResetFilters : undefined}
          />
        ) : (
          rides.map((ride) => {
            const route = routesById.get(ride.route_id);
            if (!route) return null;
            return <RideCard key={ride.ride_id} ride={ride} route={route} onPress={() => onOpenRide(ride.ride_id)} />;
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: { padding: theme.spacing.xl, paddingBottom: theme.spacing.xxxl, width: "100%", maxWidth: theme.sizes.screenMaxWidth, alignSelf: "center" },
  requestCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  requestCopy: { gap: theme.spacing.xs },
  requestTitle: { ...theme.typography.subtitle },
  requestText: { ...theme.typography.small, fontSize: 12 },
  summaryRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: theme.spacing.sm, marginBottom: theme.spacing.lg },
  count: { ...theme.typography.bodyStrong },
  summary: { ...theme.typography.small },
});
