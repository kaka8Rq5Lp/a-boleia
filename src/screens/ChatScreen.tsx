import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AvatarVerified } from "../components/AvatarVerified";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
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

export interface ChatScreenProps {
  thread: ChatThread;
  booking: Booking;
  ride: Ride;
  route: Route;
  messages: ChatMessage[];
  profiles: Record<string, PublicProfile>;
  currentUserId: string;
  onBack: () => void;
  onSend: (body: string) => Promise<string | null>;
  onMarkRead: (threadId: string) => void;
}

export function ChatScreen({
  thread,
  booking,
  ride,
  route,
  messages,
  profiles,
  currentUserId,
  onBack,
  onSend,
  onMarkRead,
}: ChatScreenProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const markReadRef = useRef(onMarkRead);
  markReadRef.current = onMarkRead;

  useEffect(() => {
    setDraft("");
    setError("");
  }, [thread.thread_id]);

  const canChat = canAccessBookingThread(thread, booking, ride, currentUserId, "read");
  const isDriver = currentUserId === thread.driver_id;
  const otherPartyId = isDriver ? thread.passenger_id : thread.driver_id;
  const otherProfile: PublicProfile | null =
    profiles[otherPartyId] ??
    (isDriver
      ? ride.passengers_public.find((passenger) => passenger.user_id === otherPartyId)
      : ride.driver_public) ??
    null;
  const roleLabel = isDriver ? "Passageiro verificado" : "Motorista verificado";

  const threadMessages = useMemo(
    () =>
      messages
        .filter((message) => message.thread_id === thread.thread_id)
        .slice()
        .sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at)),
    [messages, thread.thread_id],
  );

  const hasUnreadIncoming = useMemo(
    () =>
      threadMessages.some(
        (message) => message.sender_id !== currentUserId && message.read_at === null,
      ),
    [threadMessages, currentUserId],
  );

  useEffect(() => {
    if (canChat && hasUnreadIncoming) {
      markReadRef.current(thread.thread_id);
    }
  }, [canChat, hasUnreadIncoming, thread.thread_id]);

  const send = async () => {
    if (sending) return;
    const body = draft.trim();
    if (!body) {
      setError("Escreve uma mensagem antes de enviar.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const result = await onSend(body);
      if (result) {
        setError(result);
        return;
      }
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar a mensagem. Tenta novamente.");
    } finally {
      setSending(false);
    }
  };

  const unavailableTitle =
    thread.status === "closed" || booking.status === "cancelled" ? "Conversa encerrada" : "Conversa indisponível";

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader
        title="Conversa privada"
        subtitle={`${route.origin.name} → ${route.destination.name}`}
        onBack={onBack}
        right={
          <View style={styles.privatePill}>
            <Text style={styles.privatePillText}>Privada</Text>
          </View>
        }
      />

      {!canChat ? (
        <ScrollView contentContainerStyle={styles.page}>
          <EmptyState
            icon="🔒"
            title={unavailableTitle}
            detail="Esta conversa privada só está disponível enquanto a reserva está confirmada e até 2 horas após a viagem terminar."
          />
        </ScrollView>
      ) : (
        <>
          <View style={styles.participantBar}>
            {otherProfile ? (
              <AvatarVerified profile={otherProfile} size={48} label={roleLabel} />
            ) : (
              <Text style={styles.participantFallback}>{roleLabel}</Text>
            )}
            <View style={styles.zonePill}>
              <Text style={styles.zoneText} numberOfLines={1}>
                Subida · {booking.pickup_name}
              </Text>
            </View>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.messages}
            contentContainerStyle={styles.messagesContent}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.privateHint}>
              Conversa privada entre motorista e passageiro · sem grupos · nomes nunca são mostrados
            </Text>

            {threadMessages.map((message) => {
              const time = formatDepartureTime(message.sent_at);
              if (message.type === "system") {
                return (
                  <View key={message.message_id} style={styles.systemRow}>
                    <Text style={styles.systemText}>{message.body}</Text>
                    <Text style={styles.systemTime}>{time}</Text>
                  </View>
                );
              }
              const own = message.sender_id === currentUserId;
              return (
                <View key={message.message_id} style={[styles.messageRow, own && styles.messageRowOwn]}>
                  <View style={[styles.bubble, own ? styles.bubbleOwn : styles.bubbleOther]}>
                    <Text style={[styles.bubbleText, own && styles.bubbleTextOwn]}>{message.body}</Text>
                    <Text style={[styles.bubbleTime, own && styles.bubbleTimeOwn]}>{time}</Text>
                  </View>
                </View>
              );
            })}

            {threadMessages.length === 0 ? (
              <Text style={styles.emptyThread}>
                Ainda não há mensagens. Envia a primeira para combinar a subida.
              </Text>
            ) : null}
          </ScrollView>

          <View style={styles.composerWrap}>
            <View style={styles.composerInner}>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <View style={styles.composer}>
                <TextInputField
                  value={draft}
                  onChangeText={(text) => {
                    setDraft(text);
                    if (error) setError("");
                  }}
                  placeholder="Escreve uma mensagem..."
                  containerStyle={styles.inputContainer}
                  returnKeyType="send"
                  onSubmitEditing={() => {
                    void send();
                  }}
                  editable={!sending}
                  accessibilityLabel="Mensagem"
                />
                <PrimaryButton
                  label={sending ? "A enviar..." : "Enviar"}
                  onPress={() => {
                    void send();
                  }}
                  disabled={sending || draft.trim().length === 0}
                />
              </View>
            </View>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: {
    padding: theme.spacing.xl,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  privatePill: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  privatePillText: { ...theme.typography.smallStrong, fontSize: 11, color: theme.colors.primary },
  participantBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.md,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  participantFallback: { ...theme.typography.smallStrong, flexShrink: 1 },
  zonePill: {
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    flexShrink: 1,
  },
  zoneText: { ...theme.typography.small, fontSize: 12, color: theme.colors.text },
  messages: { flex: 1 },
  messagesContent: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.lg,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
    flexGrow: 1,
  },
  privateHint: {
    ...theme.typography.small,
    fontSize: 12,
    textAlign: "center",
    marginBottom: theme.spacing.lg,
  },
  systemRow: { alignItems: "center", marginBottom: theme.spacing.lg },
  systemText: {
    ...theme.typography.small,
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: "center",
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    overflow: "hidden",
  },
  systemTime: { ...theme.typography.small, fontSize: 10, marginTop: theme.spacing.xs },
  messageRow: { flexDirection: "row", marginBottom: theme.spacing.md, justifyContent: "flex-start" },
  messageRowOwn: { justifyContent: "flex-end" },
  bubble: {
    maxWidth: "82%",
    borderRadius: theme.radius.card,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  bubbleOther: {
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderBottomLeftRadius: theme.radius.sm,
  },
  bubbleOwn: {
    backgroundColor: theme.colors.primary,
    borderBottomRightRadius: theme.radius.sm,
  },
  bubbleText: { ...theme.typography.body, color: theme.colors.text },
  bubbleTextOwn: { color: theme.colors.onPrimary },
  bubbleTime: { ...theme.typography.small, fontSize: 10, marginTop: theme.spacing.xs, alignSelf: "flex-end" },
  bubbleTimeOwn: { color: theme.colors.onPrimary, opacity: 0.8 },
  emptyThread: { ...theme.typography.small, textAlign: "center", marginTop: theme.spacing.xxl },
  composerWrap: {
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
  },
  composerInner: {
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  composer: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md },
  inputContainer: { flex: 1, marginBottom: 0 },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, marginBottom: theme.spacing.sm },
});
