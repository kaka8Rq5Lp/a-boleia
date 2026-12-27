import React, { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AvatarVerified } from "../components/AvatarVerified";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import {
  canAccessBookingThread,
  type Booking,
  type ChatMessage,
  type ChatThread,
  type PublicProfile,
  type Ride,
  type Route,
} from "../domain/carpooling";
import { formatDepartureTime } from "../format";
import { theme } from "../theme";

export interface ChatListScreenProps {
  currentUserId: string;
  threads: ChatThread[];
  bookings: Booking[];
  rides: Ride[];
  routesById: Map<string, Route>;
  messages: ChatMessage[];
  profiles: Record<string, PublicProfile>;
  onBack: () => void;
  onOpenChat: (threadId: string) => void;
  onFindRides?: () => void;
}

interface ConversationView {
  thread: ChatThread;
  route: Route;
  pickupName: string;
  otherProfile: PublicProfile;
  otherRoleLabel: string;
  lastMessage: ChatMessage | null;
  sortTime: number;
}

function lastMessageFor(messages: ChatMessage[], threadId: string): ChatMessage | null {
  let latest: ChatMessage | null = null;
  for (const message of messages) {
    if (message.thread_id !== threadId) continue;
    if (!latest || Date.parse(message.sent_at) >= Date.parse(latest.sent_at)) latest = message;
  }
  return latest;
}

export function ChatListScreen({
  currentUserId,
  threads,
  bookings,
  rides,
  routesById,
  messages,
  profiles,
  onBack,
  onOpenChat,
  onFindRides,
}: ChatListScreenProps) {
  const conversations = useMemo<ConversationView[]>(() => {
    const views: ConversationView[] = [];
    for (const thread of threads) {
      const isDriver = thread.driver_id === currentUserId;
      const isPassenger = thread.passenger_id === currentUserId;
      if (!isDriver && !isPassenger) continue;
      const booking = bookings.find((item) => item.booking_id === thread.booking_id);
      const ride = rides.find((item) => item.ride_id === thread.ride_id);
      const route = ride ? routesById.get(ride.route_id) : undefined;
      if (!booking || !ride || !route) continue;
      if (!canAccessBookingThread(thread, booking, ride, currentUserId, "read")) continue;

      const otherPartyId = isDriver ? thread.passenger_id : thread.driver_id;
      const otherProfile =
        profiles[otherPartyId] ??
        (isDriver
          ? ride.passengers_public.find((passenger) => passenger.user_id === otherPartyId)
          : ride.driver_public);
      if (!otherProfile) continue;

      const lastMessage = lastMessageFor(messages, thread.thread_id);
      views.push({
        thread,
        route,
        pickupName: booking.pickup_name,
        otherProfile,
        otherRoleLabel: isDriver ? "Passageiro verificado" : "Motorista verificado",
        lastMessage,
        sortTime: Date.parse(lastMessage?.sent_at ?? thread.created_at),
      });
    }
    return views.sort((a, b) => b.sortTime - a.sortTime);
  }, [threads, bookings, rides, routesById, messages, profiles, currentUserId]);

  const countLabel = `${conversations.length} ${conversations.length === 1 ? "conversa ativa" : "conversas ativas"}`;

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Conversas"
        subtitle="Privadas, uma por reserva · sem grupos"
        onBack={onBack}
      />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.notice}>
          <Text style={styles.noticeIcon}>🔒</Text>
          <Text style={styles.noticeText}>
            Cada conversa é privada entre o motorista e o passageiro dessa reserva. Não há chats de grupo nem nomes
            visíveis.
          </Text>
        </View>

        {conversations.length === 0 ? (
          <EmptyState
            icon="✉"
            title="Ainda não tens conversas"
            detail="As conversas aparecem aqui depois de reservares um lugar ou receberes uma reserva numa boleia."
            actionLabel={onFindRides ? "Procurar boleias" : undefined}
            onAction={onFindRides}
          />
        ) : (
          <>
            <Text style={styles.count}>{countLabel}</Text>
            {conversations.map(({ thread, route, pickupName, otherProfile, otherRoleLabel, lastMessage }) => {
              const unread =
                !!lastMessage && lastMessage.sender_id !== currentUserId && lastMessage.read_at === null;
              const preview = lastMessage
                ? `${lastMessage.sender_id === currentUserId ? "Tu: " : ""}${lastMessage.body}`
                : "Sem mensagens ainda";
              const when = lastMessage ? lastMessage.sent_at : thread.created_at;
              return (
                <Pressable
                  key={thread.thread_id}
                  accessibilityRole="button"
                  accessibilityLabel="Abrir conversa privada"
                  onPress={() => onOpenChat(thread.thread_id)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                >
                  <AvatarVerified profile={otherProfile} size={48} showRating={false} />
                  <View style={styles.copy}>
                    <View style={styles.topLine}>
                      <Text style={styles.role}>{otherRoleLabel}</Text>
                      <Text style={styles.time}>{formatDepartureTime(when)}</Text>
                    </View>
                    <Text style={styles.route} numberOfLines={1}>
                      {route.origin.name} <Text style={styles.arrow}>→</Text> {route.destination.name}
                    </Text>
                    <Text style={styles.zone} numberOfLines={1}>
                      Zona de subida: {pickupName}
                    </Text>
                    <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
                      {preview}
                    </Text>
                  </View>
                  {unread ? <View style={styles.unreadDot} /> : <Text style={styles.chevron}>›</Text>}
                </Pressable>
              );
            })}
          </>
        )}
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
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  noticeIcon: { fontSize: 16 },
  noticeText: { ...theme.typography.small, flex: 1 },
  count: { ...theme.typography.smallStrong, color: theme.colors.textMuted, marginBottom: theme.spacing.md },
  row: {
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
  pressed: { opacity: 0.8 },
  copy: { flex: 1 },
  topLine: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: theme.spacing.sm },
  role: { ...theme.typography.smallStrong },
  time: { ...theme.typography.small, fontSize: 12 },
  route: { ...theme.typography.bodyStrong, marginTop: 2 },
  arrow: { color: theme.colors.primary },
  zone: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  preview: { ...theme.typography.small, marginTop: theme.spacing.xs },
  previewUnread: { color: theme.colors.text, fontWeight: "700" },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: theme.radius.avatar,
    backgroundColor: theme.colors.primary,
  },
  chevron: { fontSize: 24, color: theme.colors.textMuted },
});
