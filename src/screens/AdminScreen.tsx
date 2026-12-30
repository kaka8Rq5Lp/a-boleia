import React, { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type {
  DetourMinOption,
  PendingVerification,
  RejectionReason,
  Route,
  RouteVisibility,
} from "../domain/carpooling";
import { DETOUR_MIN_OPTIONS } from "../domain/carpooling";
import { errorMessage, mediaUrl } from "../api";
import { REJECTION_REASON_OPTIONS, rejectionReasonLabel } from "../labels";
import { EmptyState } from "../components/EmptyState";
import { OptionSelector } from "../components/OptionSelector";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
import { formatDepartureDate, formatDepartureTime, normalizeText, parseTimeLabel } from "../format";
import { theme } from "../theme";

type RejectionCode = NonNullable<RejectionReason>;

export interface OfficialRouteInput {
  originName: string;
  destinationName: string;
  stops: string[];
  maxDetourMin: DetourMinOption;
  departureTime: string;
  recurring: boolean;
}

export interface AdminScreenProps {
  verifications: PendingVerification[];
  routes?: Route[];
  onBack: () => void;
  onReview: (verificationId: string, action: "approve" | "reject", reason?: RejectionCode) => Promise<string | null>;
  onCreateOfficialRoute?: (input: OfficialRouteInput) => Promise<string | null>;
  onPromoteRoute?: (routeId: string) => Promise<string | null>;
  onDemoteRoute?: (routeId: string) => Promise<string | null>;
  onUpdateRouteVisibility?: (routeId: string, visibility: RouteVisibility) => Promise<string | null>;
}

const DETOUR_OPTIONS: { value: DetourMinOption; label: string; description: string }[] = DETOUR_MIN_OPTIONS.map(
  (minutes) => ({
    value: minutes,
    label: `${minutes} min`,
    description: minutes === 0 ? "Sem desvio" : minutes === 5 ? "Desvio curto" : "Até 10 min",
  }),
);

function DocumentImage({ label, url }: { label: string; url: string | null }) {
  if (!url) return null;
  return (
    <View style={styles.docBox}>
      <Text style={styles.docLabel}>{label}</Text>
      <Image source={{ uri: mediaUrl(url) }} style={styles.docImage} resizeMode="contain" />
    </View>
  );
}

function routeStopsLabel(route: Route): string {
  const stops = [...route.stops].sort((a, b) => a.order - b.order).map((stop) => stop.name);
  return stops.length > 0 ? stops.join(" → ") : "Sem paragens intermédias";
}

export function AdminScreen({
  verifications,
  routes = [],
  onBack,
  onReview,
  onCreateOfficialRoute,
  onPromoteRoute,
  onDemoteRoute,
  onUpdateRouteVisibility,
}: AdminScreenProps) {
  const [section, setSection] = useState<"verifications" | "routes">("verifications");
  const [reasons, setReasons] = useState<Record<string, RejectionCode>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Official routes management
  const [originName, setOriginName] = useState("");
  const [destinationName, setDestinationName] = useState("");
  const [stopsText, setStopsText] = useState("");
  const [departureTime, setDepartureTime] = useState("07:00");
  const [maxDetour, setMaxDetour] = useState<DetourMinOption>(10);
  const [routeFormBusy, setRouteFormBusy] = useState(false);
  const [routeBusyId, setRouteBusyId] = useState<string | null>(null);
  const [routeError, setRouteError] = useState("");
  const [routeNotice, setRouteNotice] = useState("");

  const reasonFor = (id: string): RejectionCode => reasons[id] ?? REJECTION_REASON_OPTIONS[0].value;

  const review = async (verification: PendingVerification, action: "approve" | "reject") => {
    if (busyKey) return;
    setError("");
    setBusyKey(`${verification.verification_id}:${action}`);
    try {
      const message = await onReview(
        verification.verification_id,
        action,
        action === "reject" ? reasonFor(verification.verification_id) : undefined,
      );
      if (message) setError(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const submitOfficialRoute = async () => {
    if (routeFormBusy || !onCreateOfficialRoute) return;
    const origin = originName.trim();
    const destination = destinationName.trim();
    if (!origin || !destination) {
      setRouteError("Indica a origem e o destino da rota oficial.");
      return;
    }
    if (normalizeText(origin) === normalizeText(destination)) {
      setRouteError("A origem e o destino têm de ser diferentes.");
      return;
    }
    const time = parseTimeLabel(departureTime);
    if (!time) {
      setRouteError("Hora de partida inválida. Usa HH:MM.");
      return;
    }
    const stops = stopsText
      .split(/[,\n;]+/)
      .map((stop) => stop.trim())
      .filter(Boolean);
    if (stops.length > 10) {
      setRouteError("Uma rota pode ter no máximo 10 paragens.");
      return;
    }
    setRouteFormBusy(true);
    setRouteError("");
    setRouteNotice("");
    try {
      const message = await onCreateOfficialRoute({
        originName: origin,
        destinationName: destination,
        stops,
        maxDetourMin: maxDetour,
        departureTime: time,
        recurring: true,
      });
      if (message) {
        setRouteError(message);
      } else {
        setRouteNotice("Rota oficial criada e disponível para todos os motoristas.");
        setOriginName("");
        setDestinationName("");
        setStopsText("");
      }
    } catch (err) {
      setRouteError(errorMessage(err));
    } finally {
      setRouteFormBusy(false);
    }
  };

  const runRouteAction = async (key: string, action: () => Promise<string | null>, successMessage: string) => {
    if (routeBusyId || routeFormBusy) return;
    setRouteBusyId(key);
    setRouteError("");
    setRouteNotice("");
    try {
      const message = await action();
      if (message) setRouteError(message);
      else setRouteNotice(successMessage);
    } catch (err) {
      setRouteError(errorMessage(err));
    } finally {
      setRouteBusyId(null);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title="Administração" subtitle="Verificações e rotas oficiais" onBack={onBack} />
      <View style={styles.sectionTabs}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: section === "verifications" }}
          onPress={() => setSection("verifications")}
          style={({ pressed }) => [
            styles.sectionTab,
            section === "verifications" && styles.sectionTabActive,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.sectionTabText, section === "verifications" && styles.sectionTabTextActive]}>
            Verificações{verifications.length > 0 ? ` (${verifications.length})` : ""}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: section === "routes" }}
          onPress={() => setSection("routes")}
          style={({ pressed }) => [
            styles.sectionTab,
            section === "routes" && styles.sectionTabActive,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.sectionTabText, section === "routes" && styles.sectionTabTextActive]}>
            Rotas{routes.length > 0 ? ` (${routes.length})` : ""}
          </Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {section === "verifications" ? (
          <>
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>Revisão manual</Text>
              <Text style={styles.noticeText}>
                Confirma que o BI, a selfie, a carta de condução e os documentos do veículo são legíveis e coerentes. A
                lista atualiza-se automaticamente. A decisão fica registada com o teu utilizador.
              </Text>
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {verifications.length === 0 ? (
              <EmptyState
                icon="✓"
                title="Sem pedidos pendentes"
                detail="Quando alguém submeter uma verificação, aparece aqui para revisão."
              />
            ) : (
              <>
                <Text style={styles.count}>
                  {verifications.length} {verifications.length === 1 ? "pedido em análise" : "pedidos em análise"}
                </Text>
                {verifications.map((verification) => {
                  const approveKey = `${verification.verification_id}:approve`;
                  const rejectKey = `${verification.verification_id}:reject`;
                  const selectedReason = reasonFor(verification.verification_id);
                  return (
                    <View key={verification.verification_id} style={styles.card}>
                      <View style={styles.cardTop}>
                        <View style={styles.cardHeadCopy}>
                          <Text style={styles.name}>{verification.full_name || "Sem nome"}</Text>
                          <Text style={styles.meta}>{verification.phone}</Text>
                          <Text style={styles.meta}>
                            Submetido em {formatDepartureDate(verification.submitted_at)} às{" "}
                            {formatDepartureTime(verification.submitted_at)}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.levelPill,
                            verification.level === "driver" ? styles.levelDriver : styles.levelPassenger,
                          ]}
                        >
                          <Text
                            style={[
                              styles.levelText,
                              verification.level === "driver" ? styles.levelTextDriver : styles.levelTextPassenger,
                            ]}
                          >
                            {verification.level === "driver" ? "Motorista" : "Passageiro"}
                          </Text>
                        </View>
                      </View>

                      <DocumentImage label="Bilhete de Identidade" url={verification.bi_document_url} />
                      <DocumentImage label="Selfie" url={verification.selfie_url} />
                      {verification.level === "driver" ? (
                        <>
                          <DocumentImage label="Carta de condução" url={verification.license_url} />
                          <DocumentImage label="Documento do veículo" url={verification.vehicle_document_url} />
                        </>
                      ) : null}

                      <Text style={styles.reasonLabel}>Motivo em caso de rejeição</Text>
                      <View style={styles.reasonList}>
                        {REJECTION_REASON_OPTIONS.map((option) => {
                          const active = option.value === selectedReason;
                          return (
                            <Pressable
                              key={option.value}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: active, selected: active }}
                              accessibilityLabel={option.label}
                              onPress={() =>
                                setReasons((current) => ({
                                  ...current,
                                  [verification.verification_id]: option.value,
                                }))
                              }
                              disabled={busyKey !== null}
                              style={({ pressed }) => [
                                styles.reasonChip,
                                active && styles.reasonChipActive,
                                pressed && styles.pressed,
                              ]}
                            >
                              <Text style={[styles.reasonChipText, active && styles.reasonChipTextActive]}>
                                {option.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={styles.actions}>
                        <PrimaryButton
                          label={busyKey === approveKey ? "A aprovar..." : "Aprovar"}
                          variant="primary"
                          small
                          onPress={() => {
                            void review(verification, "approve");
                          }}
                          disabled={busyKey !== null}
                          style={styles.actionButton}
                        />
                        <PrimaryButton
                          label={busyKey === rejectKey ? "A rejeitar..." : "Rejeitar"}
                          variant="danger"
                          small
                          onPress={() => {
                            void review(verification, "reject");
                          }}
                          disabled={busyKey !== null}
                          style={styles.actionButton}
                        />
                      </View>
                      <Text style={styles.reasonHint}>
                        Se rejeitares, o utilizador verá: “{rejectionReasonLabel(selectedReason)}”.
                      </Text>
                    </View>
                  );
                })}
              </>
            )}
          </>
        ) : (
          <>
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>Rotas oficiais e biblioteca de rotas</Text>
              <Text style={styles.noticeText}>
                Cria rotas oficiais (ex.: Kilamba → Viana → Sequele → Cacuaco) ou promove rotas públicas de motoristas.
                As rotas oficiais ficam visíveis para todos e podem ser usadas em qualquer boleia. A geometria é
                calculada no servidor e guardada na base de dados.
              </Text>
            </View>

            {onCreateOfficialRoute ? (
              <View style={styles.card}>
                <Text style={styles.cardHeading}>Criar rota oficial</Text>
                <TextInputField
                  label="Origem"
                  value={originName}
                  onChangeText={setOriginName}
                  placeholder="Ex: Kilamba"
                  autoCapitalize="words"
                  editable={!routeFormBusy}
                />
                <TextInputField
                  label="Destino"
                  value={destinationName}
                  onChangeText={setDestinationName}
                  placeholder="Ex: Cacuaco"
                  autoCapitalize="words"
                  editable={!routeFormBusy}
                />
                <TextInputField
                  label="Paragens intermédias (opcional)"
                  value={stopsText}
                  onChangeText={setStopsText}
                  placeholder="Ex: Viana, Sequele"
                  autoCapitalize="words"
                  editable={!routeFormBusy}
                  hint="Separa por vírgulas, pela ordem da viagem. Máximo 10 paragens."
                />
                <TextInputField
                  label="Hora de partida"
                  value={departureTime}
                  onChangeText={setDepartureTime}
                  placeholder="HH:MM"
                  keyboardType="numbers-and-punctuation"
                  editable={!routeFormBusy}
                />
                <Text style={styles.fieldLabel}>Desvio adicional máximo</Text>
                <OptionSelector<DetourMinOption> options={DETOUR_OPTIONS} value={maxDetour} onChange={setMaxDetour} />
                <PrimaryButton
                  label={routeFormBusy ? "A calcular e guardar rota..." : "Criar rota oficial"}
                  small
                  onPress={() => {
                    void submitOfficialRoute();
                  }}
                  disabled={routeFormBusy || routeBusyId !== null}
                  style={styles.formButton}
                />
              </View>
            ) : null}

            {routeNotice ? <Text style={styles.noticeSuccess}>{routeNotice}</Text> : null}
            {routeError ? <Text style={styles.error}>{routeError}</Text> : null}

            <Text style={styles.count}>
              {routes.length} {routes.length === 1 ? "rota na biblioteca" : "rotas na biblioteca"}
            </Text>
            {routes.length === 0 ? (
              <EmptyState
                icon="↗"
                title="Sem rotas guardadas"
                detail="Cria a primeira rota oficial ou promove uma rota pública criada por um motorista."
              />
            ) : (
              routes.map((route) => {
                const isOfficial = route.kind === "official";
                const visibilityKey = `visibility:${route.route_id}`;
                const promoteKey = `promote:${route.route_id}`;
                const demoteKey = `demote:${route.route_id}`;
                return (
                  <View key={route.route_id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <View style={styles.cardHeadCopy}>
                        <Text style={styles.name}>
                          {route.origin.name} → {route.destination.name}
                        </Text>
                        <Text style={styles.meta}>Paragens: {routeStopsLabel(route)}</Text>
                        <Text style={styles.meta}>
                          {route.distance_km} km · {route.duration_min} min · desvio máx. {route.max_detour_min} min ·
                          partida {route.departure_time} · motor {String(route.provider || "osrm").toUpperCase()}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.levelPill,
                          isOfficial
                            ? styles.levelOfficial
                            : route.visibility === "public"
                              ? styles.levelPassenger
                              : styles.levelPrivate,
                        ]}
                      >
                        <Text
                          style={[
                            styles.levelText,
                            isOfficial
                              ? styles.levelTextDriver
                              : route.visibility === "public"
                                ? styles.levelTextPassenger
                                : styles.meta,
                          ]}
                        >
                          {isOfficial ? "Oficial" : route.visibility === "public" ? "Pública" : "Privada"}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.actions}>
                      {isOfficial ? (
                        onDemoteRoute ? (
                          <PrimaryButton
                            label={routeBusyId === demoteKey ? "A remover..." : "Remover oficial"}
                            variant="outline"
                            small
                            onPress={() =>
                              void runRouteAction(demoteKey, () => onDemoteRoute(route.route_id), "Rota removida das oficiais.")
                            }
                            disabled={routeBusyId !== null || routeFormBusy}
                            style={styles.actionButton}
                          />
                        ) : null
                      ) : (
                        <>
                          {onPromoteRoute ? (
                            <PrimaryButton
                              label={routeBusyId === promoteKey ? "A promover..." : "Promover a oficial"}
                              small
                              onPress={() =>
                                void runRouteAction(
                                  promoteKey,
                                  () => onPromoteRoute(route.route_id),
                                  "Rota promovida a oficial.",
                                )
                              }
                              disabled={routeBusyId !== null || routeFormBusy}
                              style={styles.actionButton}
                            />
                          ) : null}
                          {onUpdateRouteVisibility ? (
                            <PrimaryButton
                              label={
                                routeBusyId === visibilityKey
                                  ? "A atualizar..."
                                  : route.visibility === "public"
                                    ? "Tornar privada"
                                    : "Tornar pública"
                              }
                              variant="outline"
                              small
                              onPress={() =>
                                void runRouteAction(
                                  visibilityKey,
                                  () =>
                                    onUpdateRouteVisibility(
                                      route.route_id,
                                      route.visibility === "public" ? "private" : "public",
                                    ),
                                  route.visibility === "public"
                                    ? "Rota agora é privada."
                                    : "Rota agora é pública.",
                                )
                              }
                              disabled={routeBusyId !== null || routeFormBusy}
                              style={styles.actionButton}
                            />
                          ) : null}
                        </>
                      )}
                    </View>
                  </View>
                );
              })
            )}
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
    maxWidth: 620,
    alignSelf: "center",
  },
  sectionTabs: {
    flexDirection: "row",
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  sectionTab: {
    flex: 1,
    alignItems: "center",
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  sectionTabActive: { borderBottomColor: theme.colors.primary },
  sectionTabText: { ...theme.typography.smallStrong, color: theme.colors.textMuted },
  sectionTabTextActive: { color: theme.colors.primary },
  notice: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  noticeTitle: { ...theme.typography.smallStrong, color: theme.colors.primaryDark },
  noticeText: { ...theme.typography.small, marginTop: theme.spacing.xs },
  error: {
    ...theme.typography.smallStrong,
    color: theme.colors.danger,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
    textAlign: "center",
  },
  noticeSuccess: {
    ...theme.typography.smallStrong,
    color: theme.colors.primary,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
    textAlign: "center",
  },
  count: { ...theme.typography.smallStrong, marginBottom: theme.spacing.md },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardHeading: { ...theme.typography.section, fontSize: 17, marginBottom: theme.spacing.lg },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  cardHeadCopy: { flex: 1 },
  name: { ...theme.typography.section, fontSize: 17 },
  meta: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  levelPill: { borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs },
  levelDriver: { backgroundColor: theme.colors.accentSoft },
  levelOfficial: { backgroundColor: theme.colors.accent },
  levelPassenger: { backgroundColor: theme.colors.primarySoft },
  levelPrivate: { backgroundColor: theme.colors.background, borderWidth: 1, borderColor: theme.colors.border },
  levelText: { ...theme.typography.smallStrong, fontSize: 11 },
  levelTextDriver: { color: theme.colors.text },
  levelTextPassenger: { color: theme.colors.primary },
  docBox: { marginBottom: theme.spacing.md },
  docLabel: { ...theme.typography.caption, marginBottom: theme.spacing.xs },
  docImage: {
    width: "100%",
    height: 220,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  reasonLabel: { ...theme.typography.smallStrong, marginTop: theme.spacing.sm, marginBottom: theme.spacing.sm },
  reasonList: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  reasonChip: {
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  reasonChipActive: { borderColor: theme.colors.danger, backgroundColor: theme.colors.dangerSoft },
  reasonChipText: { ...theme.typography.small, fontSize: 12, color: theme.colors.text },
  reasonChipTextActive: { color: theme.colors.danger, fontWeight: "700" },
  pressed: { opacity: 0.8 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing.md,
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  actionButton: { flex: 1, minWidth: 130 },
  reasonHint: { ...theme.typography.small, fontSize: 11, marginTop: theme.spacing.sm },
  fieldLabel: { ...theme.typography.smallStrong, marginBottom: theme.spacing.sm },
  formButton: { marginTop: theme.spacing.lg },
});
