import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "../api";
import { AvatarVerified } from "../components/AvatarVerified";
import { EmptyState } from "../components/EmptyState";
import { PassengerRow } from "../components/PassengerRow";
import { PriceTag } from "../components/PriceTag";
import { PrimaryButton } from "../components/PrimaryButton";
import { RideCard } from "../components/RideCard";
import { ScreenHeader } from "../components/ScreenHeader";
import {
  canAccessBookingThread,
  type Booking,
  type BookingStatus,
  type ChatMessage,
  type ChatThread,
  type Payment,
  type PublicProfile,
  type Rating,
  type Ride,
  type Route,
} from "../domain/carpooling";
import { formatDepartureDate, formatDepartureTime } from "../format";
import { PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from "../labels";
import { theme } from "../theme";

export type MyRidesTab = "passenger" | "driver";

export interface MyRidesScreenProps {
  currentUserId: string;
  initialTab?: MyRidesTab;
  bookings: Booking[];
  rides: Ride[];
  routesById: Map<string, Route>;
  threads: ChatThread[];
  messages: ChatMessage[];
  payments: Payment[];
  ratings: Rating[];
  profiles: Record<string, PublicProfile>;
  onBack: () => void;
  onOpenRide: (rideId: string) => void;
  onOpenChat: (threadId: string) => void;
  onCancelBooking: (bookingId: string) => Promise<string | null>;
  onOpenChatList: () => void;
  onMarkPaid: (paymentId: string) => Promise<string | null>;
  onCompleteRide: (rideId: string) => Promise<string | null>;
  onCancelRide: (rideId: string) => Promise<string | null>;
  onRate: (rideId: string, rateeId: string, title: string, subtitle: string) => void;
  onTabChange?: (tab: MyRidesTab) => void;
  onFindRides?: () => void;
  onPublish?: () => void;
}

const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  pending: "Pendente",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  completed: "Concluída",
  no_show: "Não compareceu",
};

const STATUS_PILL_STYLE: Record<BookingStatus, "ok" | "wait" | "bad"> = {
  pending: "wait",
  confirmed: "ok",
  cancelled: "bad",
  completed: "ok",
  no_show: "bad",
};

function lastMessageFor(messages: ChatMessage[], threadId: string): ChatMessage | null {
  let latest: ChatMessage | null = null;
  for (const message of messages) {
    if (message.thread_id !== threadId) continue;
    if (!latest || Date.parse(message.sent_at) >= Date.parse(latest.sent_at)) latest = message;
  }
  return latest;
}

interface PassengerBookingView {
  booking: Booking;
  ride: Ride;
  route: Route;
  thread: ChatThread | null;
  lastMessage: ChatMessage | null;
  payment: Payment | null;
}

interface DriverThreadView {
  thread: ChatThread;
  ride: Ride;
  route: Route;
  otherProfile: PublicProfile;
  lastMessage: ChatMessage | null;
  sortTime: number;
}

function hasRated(ratings: Rating[], rideId: string, raterId: string, rateeId: string): boolean {
  return ratings.some(
    (rating) => rating.ride_id === rideId && rating.rater_id === raterId && rating.ratee_id === rateeId,
  );
}

function PaymentNote({ payment }: { payment: Payment }) {
  const paid = payment.status === "paid";
  const pending = payment.status === "pending";
  return (
    <View style={[styles.paymentBox, paid && styles.paymentBoxPaid, !paid && !pending && styles.paymentBoxFailed]}>
      <Text style={styles.paymentBoxLabel}>Pagamento</Text>
      <Text style={styles.paymentBoxText}>
        {PAYMENT_METHOD_LABEL[payment.method]} ·{" "}
        <Text
          style={[
            styles.paymentBoxStrong,
            paid && styles.paymentTextPaid,
            !paid && !pending && styles.paymentTextFailed,
          ]}
        >
          {PAYMENT_STATUS_LABEL[payment.status]}
        </Text>
      </Text>
    </View>
  );
}

export function MyRidesScreen({
  currentUserId,
  initialTab = "passenger",
  bookings,
  rides,
  routesById,
  threads,
  messages,
  payments,
  ratings,
  profiles,
  onBack,
  onOpenRide,
  onOpenChat,
  onCancelBooking,
  onOpenChatList,
  onMarkPaid,
  onCompleteRide,
  onCancelRide,
  onRate,
  onTabChange,
  onFindRides,
  onPublish,
}: MyRidesScreenProps) {
  const [activeTab, setActiveTab] = useState<MyRidesTab>(initialTab);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const selectTab = (next: MyRidesTab) => {
    setActiveTab(next);
    setActionError("");
    onTabChange?.(next);
  };

  const runAction = async (key: string, action: () => Promise<string | null>) => {
    if (busyKey) return;
    setActionError("");
    setBusyKey(key);
    try {
      const message = await action();
      if (message) setActionError(message);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const passengerViews = useMemo<PassengerBookingView[]>(() => {
    const views: PassengerBookingView[] = [];
    for (const booking of bookings) {
      if (booking.passenger_id !== currentUserId) continue;
      const ride = rides.find((item) => item.ride_id === booking.ride_id);
      const route = ride ? routesById.get(ride.route_id) : undefined;
      if (!ride || !route) continue;
      const thread =
        threads.find(
          (item) =>
            item.booking_id === booking.booking_id &&
            canAccessBookingThread(item, booking, ride, currentUserId, "read"),
        ) ?? null;
      const payment = payments.find((item) => item.booking_id === booking.booking_id) ?? null;
      views.push({
        booking,
        ride,
        route,
        thread,
        lastMessage: thread ? lastMessageFor(messages, thread.thread_id) : null,
        payment,
      });
    }
    return views.sort((a, b) => Date.parse(b.booking.created_at) - Date.parse(a.booking.created_at));
  }, [bookings, rides, routesById, threads, messages, payments, currentUserId]);

  const driverRides = useMemo(
    () =>
      rides
        .filter((ride) => ride.driver_id === currentUserId)
        .sort((a, b) => Date.parse(a.departure_at) - Date.parse(b.departure_at)),
    [rides, currentUserId],
  );

  const driverThreads = useMemo<DriverThreadView[]>(() => {
    const views: DriverThreadView[] = [];
    for (const thread of threads) {
      if (thread.driver_id !== currentUserId) continue;
      const booking = bookings.find((item) => item.booking_id === thread.booking_id);
      const ride = rides.find((item) => item.ride_id === thread.ride_id);
      const route = ride ? routesById.get(ride.route_id) : undefined;
      if (!booking || !ride || !route) continue;
      if (!canAccessBookingThread(thread, booking, ride, currentUserId, "read")) continue;
      const otherProfile =
        profiles[thread.passenger_id] ??
        ride.passengers_public.find((passenger) => passenger.user_id === thread.passenger_id);
      if (!otherProfile) continue;
      const lastMessage = lastMessageFor(messages, thread.thread_id);
      views.push({
        thread,
        ride,
        route,
        otherProfile,
        lastMessage,
        sortTime: Date.parse(lastMessage?.sent_at ?? thread.created_at),
      });
    }
    return views.sort((a, b) => b.sortTime - a.sortTime);
  }, [threads, bookings, rides, routesById, profiles, messages, currentUserId]);

  const renderPassenger = () => (
    <>
      <Text style={styles.sectionTitle}>As minhas reservas</Text>
      {passengerViews.length === 0 ? (
        <EmptyState
          icon="▤"
          title="Ainda não tens reservas"
          detail="Procura uma boleia e reserva um lugar. As tuas reservas confirmadas aparecem aqui."
          actionLabel={onFindRides ? "Procurar boleias" : undefined}
          onAction={onFindRides}
        />
      ) : (
        passengerViews.map(({ booking, ride, route, thread, lastMessage, payment }) => {
          const pillKind = STATUS_PILL_STYLE[booking.status];
          const confirmed = booking.status === "confirmed";
          const completed = booking.status === "completed";
          const ratedDriver = hasRated(ratings, ride.ride_id, currentUserId, ride.driver_id);
          const cancelKey = `cancel-booking:${booking.booking_id}`;
          const canMessage = (confirmed || completed) && thread !== null;
          return (
            <View key={booking.booking_id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.cardHeadCopy}>
                  <Text style={styles.routeTitle} numberOfLines={2}>
                    {route.origin.name} <Text style={styles.routeArrow}>→</Text> {route.destination.name}
                  </Text>
                  <Text style={styles.meta}>
                    {formatDepartureDate(ride.departure_at)} · {formatDepartureTime(ride.departure_at)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    pillKind === "ok" && styles.statusOk,
                    pillKind === "wait" && styles.statusWait,
                    pillKind === "bad" && styles.statusBad,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      pillKind === "ok" && styles.statusTextOk,
                      pillKind === "wait" && styles.statusTextWait,
                      pillKind === "bad" && styles.statusTextBad,
                    ]}
                  >
                    {BOOKING_STATUS_LABEL[booking.status]}
                  </Text>
                </View>
              </View>

              <View style={styles.boardingBox}>
                <Text style={styles.boardingText}>
                  Subida em <Text style={styles.boardingStrong}>{booking.pickup_name}</Text>
                </Text>
                <Text style={styles.boardingText}>
                  Descida em <Text style={styles.boardingStrong}>{booking.dropoff_name}</Text>
                </Text>
              </View>

              <View style={styles.driverRow}>
                <AvatarVerified
                  profile={ride.driver_public}
                  size={38}
                  showTrips={false}
                  label="Motorista verificado"
                />
                <PriceTag
                  amountKz={booking.total_price_kz}
                  label={`${booking.seats_booked} ${booking.seats_booked === 1 ? "lugar" : "lugares"} · total`}
                  align="right"
                  size="sm"
                />
              </View>

              {payment ? <PaymentNote payment={payment} /> : null}

              {canMessage && lastMessage ? (
                <Text style={styles.previewLine} numberOfLines={1}>
                  {lastMessage.sender_id === currentUserId ? "Tu: " : ""}
                  {lastMessage.body}
                </Text>
              ) : null}

              {completed && ratedDriver ? <Text style={styles.ratedNote}>✓ Já avaliaste o motorista desta viagem.</Text> : null}

              <View style={styles.actionsRow}>
                {canMessage && thread ? (
                  <PrimaryButton
                    small
                    variant="soft"
                    icon="✉"
                    label="Mensagem"
                    onPress={() => onOpenChat(thread.thread_id)}
                    style={styles.actionButton}
                  />
                ) : null}
                <PrimaryButton
                  small
                  variant="outline"
                  label="Ver boleia"
                  onPress={() => onOpenRide(ride.ride_id)}
                  style={styles.actionButton}
                />
                {confirmed ? (
                  <PrimaryButton
                    small
                    variant="danger"
                    label={busyKey === cancelKey ? "A cancelar..." : "Cancelar"}
                    onPress={() => {
                      void runAction(cancelKey, () => onCancelBooking(booking.booking_id));
                    }}
                    disabled={busyKey !== null}
                    style={styles.actionButton}
                  />
                ) : null}
                {completed && !ratedDriver ? (
                  <PrimaryButton
                    small
                    variant="primary"
                    icon="★"
                    label="Avaliar motorista"
                    onPress={() =>
                      onRate(
                        ride.ride_id,
                        ride.driver_id,
                        "Avaliar motorista",
                        `${route.origin.name} → ${route.destination.name}`,
                      )
                    }
                    disabled={busyKey !== null}
                    style={styles.actionButton}
                  />
                ) : null}
              </View>
            </View>
          );
        })
      )}
    </>
  );

  const renderDriver = () => (
    <>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Boleias publicadas</Text>
        {driverRides.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir todas as conversas"
            onPress={onOpenChatList}
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
          >
            <Text style={styles.linkText}>Todas as conversas ›</Text>
          </Pressable>
        ) : null}
      </View>

      {driverRides.length === 0 ? (
        <EmptyState
          icon="＋"
          title="Ainda não publicaste boleias"
          detail="Publica a tua rota e define os lugares livres, o preço e as condições da viagem."
          actionLabel={onPublish ? "Publicar boleia" : undefined}
          onAction={onPublish}
        />
      ) : (
        driverRides.map((ride) => {
          const route = routesById.get(ride.route_id);
          if (!route) return null;
          const rideBookings = bookings
            .filter(
              (booking) =>
                booking.ride_id === ride.ride_id &&
                (booking.status === "confirmed" || booking.status === "completed"),
            )
            .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
          const rideActive = ride.status === "active" || ride.status === "full";
          const rideDeparted = Date.parse(ride.departure_at) <= Date.now();
          const completeKey = `complete:${ride.ride_id}`;
          const cancelRideKey = `cancel-ride:${ride.ride_id}`;
          return (
            <RideCard
              key={ride.ride_id}
              ride={ride}
              route={route}
              footer={
                <View>
                  <PassengerRow
                    passengers={ride.passengers_public}
                    seatsTotal={ride.seats_total}
                    seatsOccupied={ride.seats_occupied}
                    showZones
                  />

                  {rideBookings.length > 0 ? (
                    <View style={styles.bookingList}>
                      <Text style={styles.subSectionTitle}>Reservas e pagamentos</Text>
                      {rideBookings.map((booking) => {
                        const passengerProfile =
                          profiles[booking.passenger_id] ??
                          ride.passengers_public.find((passenger) => passenger.user_id === booking.passenger_id);
                        const payment = payments.find((item) => item.booking_id === booking.booking_id) ?? null;
                        const ratedPassenger = hasRated(ratings, ride.ride_id, currentUserId, booking.passenger_id);
                        const markPaidKey = `mark-paid:${booking.booking_id}`;
                        const canMarkPaid =
                          payment !== null &&
                          payment.status === "pending" &&
                          (booking.status === "confirmed" || booking.status === "completed");
                        return (
                          <View key={booking.booking_id} style={styles.bookingBox}>
                            <View style={styles.bookingHead}>
                              {passengerProfile ? (
                                <AvatarVerified
                                  profile={passengerProfile}
                                  size={34}
                                  showRating={false}
                                  showTrips={false}
                                />
                              ) : null}
                              <View style={styles.bookingCopy}>
                                <Text style={styles.bookingTitle}>Passageiro verificado</Text>
                                <Text style={styles.bookingMeta}>
                                  {booking.pickup_name} → {booking.dropoff_name} · {booking.seats_booked}{" "}
                                  {booking.seats_booked === 1 ? "lugar" : "lugares"}
                                </Text>
                              </View>
                              <PriceTag amountKz={booking.total_price_kz} size="sm" align="right" />
                            </View>

                            {payment ? <PaymentNote payment={payment} /> : null}

                            {canMarkPaid || (booking.status === "completed" && !ratedPassenger) || (booking.status === "completed" && ratedPassenger) ? (
                              <View style={styles.subActions}>
                                {canMarkPaid && payment ? (
                                  <PrimaryButton
                                    small
                                    variant="soft"
                                    label={busyKey === markPaidKey ? "A confirmar..." : "Confirmar recebimento"}
                                    onPress={() => {
                                      void runAction(markPaidKey, () => onMarkPaid(payment.payment_id));
                                    }}
                                    disabled={busyKey !== null}
                                    style={styles.actionButton}
                                  />
                                ) : null}
                                {booking.status === "completed" && !ratedPassenger ? (
                                  <PrimaryButton
                                    small
                                    variant="outline"
                                    icon="★"
                                    label="Avaliar passageiro"
                                    onPress={() =>
                                      onRate(
                                        ride.ride_id,
                                        booking.passenger_id,
                                        "Avaliar passageiro",
                                        `${route.origin.name} → ${route.destination.name}`,
                                      )
                                    }
                                    disabled={busyKey !== null}
                                    style={styles.actionButton}
                                  />
                                ) : null}
                                {booking.status === "completed" && ratedPassenger ? (
                                  <Text style={styles.ratedNote}>✓ Passageiro avaliado</Text>
                                ) : null}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  <View style={styles.actionsRow}>
                    <PrimaryButton
                      small
                      variant="soft"
                      label="Ver boleia"
                      onPress={() => onOpenRide(ride.ride_id)}
                      style={styles.actionButton}
                    />
                    <PrimaryButton
                      small
                      variant="outline"
                      icon="✉"
                      label="Conversas"
                      onPress={onOpenChatList}
                      style={styles.actionButton}
                    />
                    {rideActive ? (
                      <PrimaryButton
                        small
                        variant="primary"
                        label={busyKey === completeKey ? "A concluir..." : "Concluir viagem"}
                        onPress={() => {
                          void runAction(completeKey, () => onCompleteRide(ride.ride_id));
                        }}
                        disabled={busyKey !== null || !rideDeparted}
                        style={styles.actionButton}
                      />
                    ) : null}
                    {rideActive ? (
                      <PrimaryButton
                        small
                        variant="danger"
                        label={busyKey === cancelRideKey ? "A cancelar..." : "Cancelar boleia"}
                        onPress={() => {
                          void runAction(cancelRideKey, () => onCancelRide(ride.ride_id));
                        }}
                        disabled={busyKey !== null}
                        style={styles.actionButton}
                      />
                    ) : null}
                  </View>
                  {rideActive && !rideDeparted ? (
                    <Text style={styles.hintNote}>
                      Podes concluir a viagem depois da hora de partida ({formatDepartureDate(ride.departure_at)} às{" "}
                      {formatDepartureTime(ride.departure_at)}).
                    </Text>
                  ) : null}
                </View>
              }
            />
          );
        })
      )}

      <Text style={[styles.sectionTitle, styles.sectionSpacer]}>Conversas com passageiros</Text>
      {driverThreads.length === 0 ? (
        <EmptyState
          icon="✉"
          title="Sem conversas de momento"
          detail="Quando alguém reservar um lugar numa boleia tua, a conversa privada aparece aqui."
        />
      ) : (
        driverThreads.map(({ thread, route, otherProfile, lastMessage }) => (
          <Pressable
            key={thread.thread_id}
            accessibilityRole="button"
            accessibilityLabel="Abrir conversa privada"
            onPress={() => onOpenChat(thread.thread_id)}
            style={({ pressed }) => [styles.conversationRow, pressed && styles.pressed]}
          >
            <AvatarVerified profile={otherProfile} size={46} showRating={false} />
            <View style={styles.conversationCopy}>
              <View style={styles.conversationTop}>
                <Text style={styles.conversationRole}>Passageiro verificado</Text>
                {lastMessage ? (
                  <Text style={styles.conversationTime}>{formatDepartureTime(lastMessage.sent_at)}</Text>
                ) : null}
              </View>
              <Text style={styles.conversationRoute} numberOfLines={1}>
                {route.origin.name} → {route.destination.name}
              </Text>
              <Text style={styles.conversationPreview} numberOfLines={1}>
                {lastMessage
                  ? `${lastMessage.sender_id === currentUserId ? "Tu: " : ""}${lastMessage.body}`
                  : "Sem mensagens ainda"}
              </Text>
            </View>
            {lastMessage && lastMessage.sender_id !== currentUserId && lastMessage.read_at === null ? (
              <View style={styles.unreadDot} />
            ) : null}
          </Pressable>
        ))
      )}
      <Text style={styles.privacyNote}>
        Cada conversa é privada entre o motorista e o passageiro dessa reserva. Não existem chats de grupo e nomes
        nunca são mostrados.
      </Text>
    </>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader title="As minhas boleias" subtitle="Reservas e boleias publicadas" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.tabs} accessibilityRole="tablist">
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "passenger" }}
            aria-selected={activeTab === "passenger"}
            onPress={() => selectTab("passenger")}
            style={({ pressed }) => [
              styles.tab,
              activeTab === "passenger" && styles.tabActive,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.tabText, activeTab === "passenger" && styles.tabTextActive]}>
              Como passageiro
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "driver" }}
            aria-selected={activeTab === "driver"}
            onPress={() => selectTab("driver")}
            style={({ pressed }) => [
              styles.tab,
              activeTab === "driver" && styles.tabActive,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.tabText, activeTab === "driver" && styles.tabTextActive]}>Como driver</Text>
          </Pressable>
        </View>

        {actionError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{actionError}</Text>
          </View>
        ) : null}

        {activeTab === "passenger" ? renderPassenger() : renderDriver()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxxl,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.button,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.xs,
    gap: theme.spacing.xs,
    marginBottom: theme.spacing.xl,
  },
  tab: {
    flex: 1,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  tabActive: { backgroundColor: theme.colors.primary },
  tabText: { ...theme.typography.smallStrong, color: theme.colors.textMuted },
  tabTextActive: { color: theme.colors.onPrimary },
  pressed: { opacity: 0.8 },
  errorBanner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  errorBannerText: { ...theme.typography.smallStrong, color: theme.colors.danger, textAlign: "center" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  sectionTitle: { ...theme.typography.section, marginBottom: theme.spacing.md },
  subSectionTitle: { ...theme.typography.caption, marginBottom: theme.spacing.sm },
  sectionSpacer: { marginTop: theme.spacing.xl },
  linkButton: { paddingVertical: theme.spacing.xs },
  linkText: { ...theme.typography.smallStrong, color: theme.colors.primary },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing.md,
  },
  cardHeadCopy: { flex: 1 },
  routeTitle: { ...theme.typography.section, fontSize: 17 },
  routeArrow: { color: theme.colors.primary },
  meta: { ...theme.typography.small, marginTop: theme.spacing.xs },
  statusPill: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.pill,
  },
  statusOk: { backgroundColor: theme.colors.primarySoft },
  statusWait: { backgroundColor: theme.colors.accentSoft },
  statusBad: { backgroundColor: theme.colors.dangerSoft },
  statusText: { ...theme.typography.smallStrong, fontSize: 11 },
  statusTextOk: { color: theme.colors.primary },
  statusTextWait: { color: theme.colors.text },
  statusTextBad: { color: theme.colors.danger },
  boardingBox: {
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
  },
  boardingText: { ...theme.typography.small, color: theme.colors.text },
  boardingStrong: { ...theme.typography.smallStrong, color: theme.colors.text },
  driverRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.md,
    marginTop: theme.spacing.md,
  },
  paymentBox: {
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    gap: 2,
  },
  paymentBoxPaid: { backgroundColor: theme.colors.primarySoft },
  paymentBoxFailed: { backgroundColor: theme.colors.background },
  paymentBoxLabel: { ...theme.typography.caption, fontSize: 10 },
  paymentBoxText: { ...theme.typography.small, color: theme.colors.text },
  paymentBoxStrong: { ...theme.typography.smallStrong, color: theme.colors.text },
  paymentTextPaid: { color: theme.colors.primary },
  paymentTextFailed: { color: theme.colors.danger },
  previewLine: {
    ...theme.typography.small,
    marginTop: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    color: theme.colors.primaryDark,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  ratedNote: {
    ...theme.typography.smallStrong,
    fontSize: 12,
    color: theme.colors.primary,
    marginTop: theme.spacing.md,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  actionButton: { flexGrow: 1 },
  hintNote: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.sm },
  bookingList: {
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: theme.spacing.sm,
  },
  bookingBox: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
  },
  bookingHead: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  bookingCopy: { flex: 1 },
  bookingTitle: { ...theme.typography.smallStrong, color: theme.colors.text },
  bookingMeta: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  subActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
  },
  conversationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  },
  conversationCopy: { flex: 1 },
  conversationTop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: theme.spacing.sm },
  conversationRole: { ...theme.typography.smallStrong },
  conversationTime: { ...theme.typography.small, fontSize: 12 },
  conversationRoute: { ...theme.typography.small, color: theme.colors.text, marginTop: 2 },
  conversationPreview: { ...theme.typography.small, marginTop: theme.spacing.xs },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.primary,
  },
  privacyNote: {
    ...theme.typography.small,
    fontSize: 12,
    textAlign: "center",
    marginTop: theme.spacing.md,
  },
});
