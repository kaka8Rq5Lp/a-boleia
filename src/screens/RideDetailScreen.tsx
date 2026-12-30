import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { AvatarVerified } from "../components/AvatarVerified";
import { LiveLocationCard } from "../components/LiveLocationCard";
import { OptionSelector } from "../components/OptionSelector";
import { PassengerRow } from "../components/PassengerRow";
import { PriceTag } from "../components/PriceTag";
import { PrimaryButton } from "../components/PrimaryButton";
import { RouteTimeline } from "../components/RouteTimeline";
import { ScreenHeader } from "../components/ScreenHeader";
import type { Booking, DeviceLocation, PaymentMethod, Ride, RideStatus, Route } from "../domain/carpooling";
import { formatDepartureDate, formatDepartureTime } from "../format";
import { theme } from "../theme";

export interface RideDetailScreenProps {
  ride: Ride;
  route: Route;
  alreadyBooked: boolean;
  isOwnRide?: boolean;
  currentUserId: string;
  bookings: Booking[];
  deviceLocations: DeviceLocation[];
  locationStreamConnected: boolean;
  sharingLocation: boolean;
  startingLocationShare: boolean;
  locationShareError: string;
  sharingLastSentAt: string | null;
  onStartLocationShare: () => void;
  onStopLocationShare: () => void;
  onBack: () => void;
  onReserve: (method: PaymentMethod) => Promise<string | null>;
  onSpeakToDriver: () => void;
}

const TERMINAL_LABEL: Partial<Record<RideStatus, string>> = {
  completed: "Viagem concluída pelo motorista.",
  cancelled: "Esta boleia foi cancelada pelo motorista.",
  expired: "Esta boleia expirou.",
};

const PAYMENT_METHODS: { value: PaymentMethod; label: string; description: string }[] = [
  {
    value: "cash",
    label: "Dinheiro ao motorista",
    description: "Pagas em mão ao motorista no início da viagem.",
  },
  {
    value: "transfer",
    label: "Transferência bancária",
    description: "Transferes para o motorista (IBAN combinado no chat privado).",
  },
];

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

export function RideDetailScreen({
  ride,
  route,
  alreadyBooked,
  isOwnRide = false,
  currentUserId,
  bookings,
  deviceLocations,
  locationStreamConnected,
  sharingLocation,
  startingLocationShare,
  locationShareError,
  sharingLastSentAt,
  onStartLocationShare,
  onStopLocationShare,
  onBack,
  onReserve,
  onSpeakToDriver,
}: RideDetailScreenProps) {
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const isFull = ride.seats_available <= 0;
  const terminal = ride.status !== "active" && ride.status !== "full";
  const departed = Date.parse(ride.departure_at) <= Date.now();
  const canReserve = !isOwnRide && !alreadyBooked && !terminal && !departed && !isFull;
  const isRideParticipant =
    isOwnRide ||
    bookings.some(
      (booking) =>
        booking.ride_id === ride.ride_id &&
        booking.passenger_id === currentUserId &&
        (booking.status === "confirmed" || booking.status === "completed"),
    );
  const reserveLabel = terminal
    ? "Boleia encerrada"
    : isOwnRide
      ? "Esta boleia é tua"
      : alreadyBooked
        ? "Reserva confirmada"
        : departed
          ? "Boleia já partiu"
          : isFull
            ? "Boleia completa"
            : busy
              ? "A reservar..."
              : "Reservar lugar";

  const reserve = async () => {
    if (busy || !canReserve) return;
    if (!method) {
      setError("Escolhe a forma de pagamento antes de reservar.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const message = await onReserve(method);
      if (message) setError(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível concluir a reserva. Tenta novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Detalhes da boleia"
        subtitle={`${route.origin.name} → ${route.destination.name}`}
        onBack={onBack}
      />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.summaryCard}>
          <View style={styles.summaryTop}>
            <View style={styles.summaryWhen}>
              <Text style={styles.summaryDate}>{formatDepartureDate(ride.departure_at)}</Text>
              <Text style={styles.summaryTime}>{formatDepartureTime(ride.departure_at)}</Text>
            </View>
            <View style={styles.seatsBadge}>
              <Text style={styles.seatsBadgeText}>
                {terminal
                  ? ride.status === "completed"
                    ? "Concluída"
                    : ride.status === "cancelled"
                      ? "Cancelada"
                      : "Expirada"
                  : departed
                    ? "Já partiu"
                    : isFull
                      ? "Sem lugares livres"
                      : `${ride.seats_available} lugares livres`}
              </Text>
            </View>
          </View>
          <View style={styles.summaryBottom}>
            <PriceTag amountKz={ride.price_full_route_kz} label="por passageiro · rota completa" size="lg" color="onDark" />
            <Text style={styles.summaryMeta}>
              {route.distance_km} km · {route.duration_min} min
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Text style={[styles.cardTitle, styles.routeCardTitle]}>Rota e paragens</Text>
            <View style={styles.routeBadges}>
              {route.kind === "official" ? (
                <View style={styles.officialBadge}>
                  <Text style={styles.officialBadgeText}>Rota oficial</Text>
                </View>
              ) : null}
              {route.visibility === "public" && route.kind !== "official" ? (
                <View style={styles.publicBadge}>
                  <Text style={styles.publicBadgeText}>Rota pública</Text>
                </View>
              ) : null}
            </View>
          </View>
          <RouteTimeline route={route} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Motorista</Text>
          <AvatarVerified profile={ride.driver_public} size={56} label="Motorista verificado" />
          {ride.notes ? <Text style={styles.notes}>{ride.notes}</Text> : null}
          <View style={styles.factsRow}>
            <Fact label="Bagagem" value={ride.allows_luggage ? "Permitida" : "Não permitida"} />
            <Fact label="Animais" value={ride.allows_pets ? "Permitidos" : "Não permitidos"} />
            <Fact label="Só mulheres" value={ride.women_only ? "Sim" : "Não"} />
            <Fact label="Desvio máx." value={`${route.max_detour_min} min`} />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Quem já vai na boleia</Text>
          <PassengerRow
            passengers={ride.passengers_public}
            seatsTotal={ride.seats_total}
            seatsOccupied={ride.seats_occupied}
            showZones
          />
          <Text style={styles.privacyNote}>
            Vês apenas a foto verificada, avaliação, viagens feitas e zona de subida. Nomes e contactos nunca são mostrados.
          </Text>
        </View>

        <LiveLocationCard
          ride={ride}
          route={route}
          currentUserId={currentUserId}
          isParticipant={isRideParticipant}
          locations={deviceLocations}
          bookings={bookings}
          streamConnected={locationStreamConnected}
          sharing={sharingLocation}
          starting={startingLocationShare}
          lastSentAt={sharingLastSentAt}
          error={locationShareError}
          onStartSharing={onStartLocationShare}
          onStopSharing={onStopLocationShare}
        />

        {canReserve ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Forma de pagamento</Text>
            <OptionSelector<PaymentMethod>
              layout="column"
              options={PAYMENT_METHODS}
              value={method}
              onChange={(value) => {
                setMethod(value);
                if (error) setError("");
              }}
            />
            <Text style={styles.paymentNotice}>
              A A Boleia não cobra nem movimenta dinheiro. O pagamento é feito diretamente entre passageiro e
              motorista; a app apenas registra a forma escolhida e o motorista confirma o recebimento.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {isOwnRide ? (
          <Text style={styles.bookedNote}>Esta boleia é tua. Acompanha as reservas em As minhas boleias.</Text>
        ) : alreadyBooked ? (
          <Text style={styles.bookedNote}>✓ Já tens lugar confirmado nesta boleia.</Text>
        ) : terminal ? (
          <Text style={styles.closedNote}>{TERMINAL_LABEL[ride.status] ?? "Esta boleia já não está disponível."}</Text>
        ) : departed ? (
          <Text style={styles.closedNote}>Esta boleia já partiu. Escolhe outra boleia disponível.</Text>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={reserveLabel}
          onPress={() => {
            void reserve();
          }}
          disabled={!canReserve || busy || (!alreadyBooked && !method)}
        />
        {!isOwnRide ? (
          <PrimaryButton label="Falar com o driver" variant="outline" icon="✉" onPress={onSpeakToDriver} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: { padding: theme.spacing.xl, paddingBottom: theme.spacing.xxxl, width: "100%", maxWidth: theme.sizes.screenMaxWidth, alignSelf: "center", gap: theme.spacing.lg },
  summaryCard: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xxl,
    gap: theme.spacing.xl,
  },
  summaryTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: theme.spacing.md },
  summaryWhen: { flex: 1 },
  summaryDate: { ...theme.typography.smallStrong, color: theme.colors.accent },
  summaryTime: { ...theme.typography.display, color: theme.colors.onPrimary, marginTop: theme.spacing.xs },
  seatsBadge: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  seatsBadgeText: { ...theme.typography.smallStrong, color: theme.colors.onPrimary, fontSize: 12 },
  summaryBottom: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: theme.spacing.md },
  summaryMeta: { ...theme.typography.small, color: theme.colors.primarySoft },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  cardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.lg,
  },
  cardTitleRowTitle: { ...theme.typography.section },
  routeBadges: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs },
  officialBadge: {
    backgroundColor: theme.colors.accent,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
  },
  officialBadgeText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primaryDark },
  publicBadge: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
  },
  publicBadgeText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primary },
  routeCardTitle: { ...theme.typography.section, marginBottom: 0 },
  notes: {
    ...theme.typography.body,
    color: theme.colors.textMuted,
    marginTop: theme.spacing.lg,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  factsRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.lg },
  fact: {
    flexGrow: 1,
    flexBasis: "45%",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  factLabel: { ...theme.typography.caption, fontSize: 10 },
  factValue: { ...theme.typography.smallStrong, marginTop: theme.spacing.xs },
  privacyNote: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.lg },
  paymentNotice: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  footer: {
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.md,
  },
  bookedNote: { ...theme.typography.smallStrong, color: theme.colors.primary, textAlign: "center" },
  closedNote: { ...theme.typography.smallStrong, color: theme.colors.danger, textAlign: "center" },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, textAlign: "center" },
});
