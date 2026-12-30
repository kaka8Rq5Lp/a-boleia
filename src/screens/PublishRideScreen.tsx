import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { EmptyState } from "../components/EmptyState";
import { OptionSelector } from "../components/OptionSelector";
import { PrimaryButton } from "../components/PrimaryButton";
import { RouteTimeline } from "../components/RouteTimeline";
import { ScreenHeader } from "../components/ScreenHeader";
import { SeatsStepper } from "../components/SeatsStepper";
import { TextInputField } from "../components/TextInputField";
import { defaultDateLabel, normalizeText, parseDateLabel, parseTimeLabel } from "../format";
import {
  DETOUR_MIN_OPTIONS,
  MAX_DETOUR_KM,
  MIN_RIDE_PRICE_KZ,
  PRICE_ROUNDING_STEP_KZ,
  type DetourMinOption,
  type Route,
  type RouteVisibility,
} from "../domain/carpooling";
import { theme } from "../theme";

export interface PublishRideInput {
  routeId?: string;
  originName: string;
  destinationName: string;
  stops: string[];
  maxDetourMin: DetourMinOption;
  routeVisibility: RouteVisibility;
  date: string;
  time: string;
  seats: number;
  priceKz: number;
  allowsLuggage: boolean;
  womenOnly: boolean;
  recurring: boolean;
  notes?: string;
}

export interface CreateRouteInput {
  originName: string;
  destinationName: string;
  stops: string[];
  maxDetourMin: DetourMinOption;
  visibility: RouteVisibility;
  departureTime: string;
  recurring: boolean;
}

export interface PublishRideScreenProps {
  onPublish: (input: PublishRideInput) => Promise<string | null>;
  onCreateRoute: (input: CreateRouteInput) => Promise<{ routeId: string | null; error: string | null }>;
  onUpdateRouteVisibility?: (routeId: string, visibility: RouteVisibility) => Promise<string | null>;
  routes?: Route[];
  currentUserId?: string;
  maxSeats?: number;
  /** When present the form is replaced by an explanation of what is missing before publishing. */
  blockedReason?: string;
  resolveBlockedLabel?: string;
  onResolveBlocked?: () => void;
}

interface ToggleRowProps {
  label: string;
  description: string;
  value: boolean;
  onToggle: () => void;
  disabled?: boolean;
}

function ToggleRow({ label, description, value, onToggle, disabled }: ToggleRowProps) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleCopy}>
        <Text style={styles.toggleLabel}>{label}</Text>
        <Text style={styles.toggleDescription}>{description}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onToggle}
        disabled={disabled}
        trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
        thumbColor={theme.colors.card}
        ios_backgroundColor={theme.colors.border}
      />
    </View>
  );
}

function routeAccessLabel(route: Route, currentUserId?: string): string {
  if (route.kind === "official") return "Rota oficial";
  if (route.driver_id === currentUserId) return route.visibility === "public" ? "Minha · pública" : "Minha · privada";
  return "Rota pública";
}

const DETOUR_OPTIONS: { value: DetourMinOption; label: string; description: string }[] = DETOUR_MIN_OPTIONS.map(
  (minutes) => ({
    value: minutes,
    label: `${minutes} min`,
    description: minutes === 0 ? "Sem desvio" : minutes === 5 ? "Desvio curto" : "Até 10 min",
  }),
);

export function PublishRideScreen({
  onPublish,
  onCreateRoute,
  onUpdateRouteVisibility,
  routes = [],
  currentUserId,
  maxSeats = 4,
  blockedReason,
  resolveBlockedLabel,
  onResolveBlocked,
}: PublishRideScreenProps) {
  const [selectedRouteId, setSelectedRouteId] = useState<string>("new");
  const [originName, setOriginName] = useState("");
  const [destinationName, setDestinationName] = useState("");
  const [stops, setStops] = useState<string[]>([]);
  const [maxDetour, setMaxDetour] = useState<DetourMinOption>(10);
  const [routeVisibility, setRouteVisibility] = useState<RouteVisibility>("private");
  const [date, setDate] = useState(defaultDateLabel(1));
  const [time, setTime] = useState("07:00");
  const [seats, setSeats] = useState(Math.min(3, Math.max(1, maxSeats)));
  const [price, setPrice] = useState("1000");
  const [notes, setNotes] = useState("");
  const [allowsLuggage, setAllowsLuggage] = useState(true);
  const [womenOnly, setWomenOnly] = useState(false);
  const [recurring, setRecurring] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingRoute, setSavingRoute] = useState(false);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectableRoutes = useMemo(
    () =>
      routes.filter(
        (route) =>
          route.driver_id === currentUserId || route.kind === "official" || route.visibility === "public",
      ),
    [routes, currentUserId],
  );

  const selectedRoute = useMemo(
    () =>
      selectedRouteId === "new"
        ? undefined
        : selectableRoutes.find((route) => route.route_id === selectedRouteId),
    [selectableRoutes, selectedRouteId],
  );

  useEffect(() => {
    setSeats((current) => Math.min(Math.max(1, current), Math.max(1, maxSeats)));
  }, [maxSeats]);

  useEffect(() => {
    if (!selectedRoute) return;
    const minutes = selectedRoute.max_detour_min;
    setMaxDetour(
      (DETOUR_MIN_OPTIONS as readonly number[]).includes(minutes) ? (minutes as DetourMinOption) : 10,
    );
  }, [selectedRoute?.route_id]);

  // If the selected route disappears (e.g. after refresh), fall back to a new route.
  useEffect(() => {
    if (
      selectedRouteId !== "new" &&
      selectableRoutes.length > 0 &&
      !selectableRoutes.some((route) => route.route_id === selectedRouteId)
    ) {
      setSelectedRouteId("new");
    }
  }, [selectableRoutes, selectedRouteId]);

  useEffect(() => {
    setError("");
    setNotice("");
  }, [
    selectedRouteId,
    originName,
    destinationName,
    stops,
    maxDetour,
    routeVisibility,
    date,
    time,
    seats,
    price,
    notes,
    allowsLuggage,
    womenOnly,
    recurring,
  ]);

  const updateStop = (index: number, value: string) => {
    setStops((current) => current.map((item, i) => (i === index ? value : item)));
  };

  const addStop = () => {
    if (stops.length >= 10) {
      setError("Uma rota pode ter no máximo 10 paragens.");
      return;
    }
    setStops((current) => [...current, ""]);
  };

  const removeStop = (index: number) => {
    setStops((current) => current.filter((_, i) => i !== index));
  };

  const validateNewRoutePlaces = (): { origin: string; destination: string; cleanStops: string[] } | string => {
    const origin = originName.trim();
    const destination = destinationName.trim();
    if (!origin || !destination) return "Indica a origem e o destino da rota.";
    if (normalizeText(origin) === normalizeText(destination)) return "A origem e o destino têm de ser diferentes.";
    const cleanStops = stops.map((stop) => stop.trim()).filter(Boolean);
    if (cleanStops.some((stop) => stop.length > 80) || origin.length > 80 || destination.length > 80) {
      return "Os nomes dos locais não podem ter mais de 80 caracteres.";
    }
    const normalized = [origin, ...cleanStops, destination].map((name) => normalizeText(name));
    if (new Set(normalized).size !== normalized.length) {
      return "As paragens têm de ser diferentes entre si, da origem e do destino.";
    }
    return { origin, destination, cleanStops };
  };

  const saveRoute = async () => {
    if (busy || savingRoute) return;
    const places = validateNewRoutePlaces();
    if (typeof places === "string") {
      setError(places);
      return;
    }
    if (!parseTimeLabel(time)) {
      setError("Hora inválida. Usa o formato HH:MM (24 horas).");
      return;
    }
    setSavingRoute(true);
    setError("");
    setNotice("");
    try {
      const result = await onCreateRoute({
        originName: places.origin,
        destinationName: places.destination,
        stops: places.cleanStops,
        maxDetourMin: maxDetour,
        visibility: routeVisibility,
        departureTime: parseTimeLabel(time) ?? time,
        recurring,
      });
      if (result.error) {
        setError(result.error);
      } else {
        setNotice("Rota guardada. Já podes usá-la para publicar boleias.");
        if (result.routeId) setSelectedRouteId(result.routeId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível guardar a rota. Tenta novamente.");
    } finally {
      setSavingRoute(false);
    }
  };

  const toggleRouteVisibility = async (next: boolean) => {
    if (!selectedRoute || savingVisibility || !onUpdateRouteVisibility) return;
    setSavingVisibility(true);
    setError("");
    setNotice("");
    try {
      const message = await onUpdateRouteVisibility(selectedRoute.route_id, next ? "public" : "private");
      if (message) setError(message);
      else setNotice(next ? "Rota publicada para outros motoristas." : "Rota agora é privada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível atualizar a rota.");
    } finally {
      setSavingVisibility(false);
    }
  };

  const submit = async () => {
    if (busy || savingRoute) return;
    let routeId: string | undefined;
    let origin = originName.trim();
    let destination = destinationName.trim();
    let cleanStops: string[] = [];

    if (selectedRoute) {
      routeId = selectedRoute.route_id;
      origin = selectedRoute.origin.name;
      destination = selectedRoute.destination.name;
      cleanStops = [...selectedRoute.stops].sort((a, b) => a.order - b.order).map((stop) => stop.name);
    } else {
      const places = validateNewRoutePlaces();
      if (typeof places === "string") {
        setError(places);
        return;
      }
      origin = places.origin;
      destination = places.destination;
      cleanStops = places.cleanStops;
    }

    if (!parseDateLabel(date)) {
      setError("Data inválida. Usa o formato DD/MM/AAAA.");
      return;
    }
    if (!parseTimeLabel(time)) {
      setError("Hora inválida. Usa o formato HH:MM (24 horas).");
      return;
    }
    const priceValue = Number(price.trim());
    if (!Number.isInteger(priceValue) || priceValue < MIN_RIDE_PRICE_KZ) {
      setError(`O preço da rota completa tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`);
      return;
    }
    if (priceValue % PRICE_ROUNDING_STEP_KZ !== 0) {
      setError(`O preço da rota completa tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await onPublish({
        routeId,
        originName: origin,
        destinationName: destination,
        stops: cleanStops,
        maxDetourMin: maxDetour,
        routeVisibility,
        date,
        time: parseTimeLabel(time) ?? time,
        seats,
        priceKz: priceValue,
        allowsLuggage,
        womenOnly,
        recurring,
        notes: notes.trim() || undefined,
      });
      if (result) setError(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível publicar a boleia. Tenta novamente.");
    } finally {
      setBusy(false);
    }
  };

  if (blockedReason) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Publicar boleia" subtitle="Partilha os lugares livres do teu carro" />
        <ScrollView contentContainerStyle={styles.page}>
          <EmptyState
            icon="🔒"
            title="Ainda não podes publicar"
            detail={blockedReason}
            actionLabel={resolveBlockedLabel}
            onAction={onResolveBlocked}
          />
          <Text style={styles.blockedNote}>
            Publicar boleias exige uma conta de motorista (ou passageiro e motorista), verificação de motorista aprovada
            e o veículo registado nessa verificação.
          </Text>
        </ScrollView>
      </View>
    );
  }

  const disabled = busy || savingRoute;
  const hasOwnSelectedRoute = Boolean(
    selectedRoute && selectedRoute.kind !== "official" && selectedRoute.driver_id === currentUserId,
  );
  const selectedIsOfficial = selectedRoute?.kind === "official";

  return (
    <View style={styles.root}>
      <ScreenHeader title="Publicar boleia" subtitle="Partilha os lugares livres do teu carro" />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Rota</Text>
          <Text style={styles.cardHint}>
            Usa uma rota guardada (oficial, pública ou tua) ou cria uma nova com várias paragens pela ordem da viagem.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: selectedRouteId === "new" }}
            onPress={() => setSelectedRouteId("new")}
            disabled={disabled}
            style={({ pressed }) => [
              styles.routeOption,
              selectedRouteId === "new" && styles.routeOptionActive,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.routeOptionCopy}>
              <Text style={styles.routeOptionTitle}>＋ Nova rota</Text>
              <Text style={styles.routeOptionMeta}>Define origem, paragens e destino</Text>
            </View>
          </Pressable>
          {selectableRoutes.map((route) => {
            const active = selectedRouteId === route.route_id;
            const orderedStops = [...route.stops].sort((a, b) => a.order - b.order);
            return (
              <Pressable
                key={route.route_id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedRouteId(route.route_id)}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.routeOption,
                  active && styles.routeOptionActive,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.routeOptionCopy}>
                  <View style={styles.routeOptionTop}>
                    <Text style={styles.routeOptionTitle} numberOfLines={1}>
                      {route.origin.name} → {route.destination.name}
                    </Text>
                    <View
                      style={[
                        styles.routeBadge,
                        route.kind === "official"
                          ? styles.routeBadgeOfficial
                          : route.visibility === "public"
                            ? styles.routeBadgePublic
                            : styles.routeBadgePrivate,
                      ]}
                    >
                      <Text style={styles.routeBadgeText}>{routeAccessLabel(route, currentUserId)}</Text>
                    </View>
                  </View>
                  <Text style={styles.routeOptionMeta} numberOfLines={2}>
                    {orderedStops.length > 0 ? `${orderedStops.map((stop) => stop.name).join(" · ")} · ` : "Direta · "}
                    {route.distance_km} km · {route.duration_min} min · desvio {route.max_detour_min} min
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {selectedRoute ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Detalhes da rota</Text>
            <RouteTimeline route={selectedRoute} />
            {selectedIsOfficial ? (
              <Text style={styles.officialNote}>
                Rota oficial A Boleia. Podes publicar boleias com ela; a rota em si só é alterada por administradores.
              </Text>
            ) : null}
            {hasOwnSelectedRoute && onUpdateRouteVisibility ? (
              <ToggleRow
                label="Rota pública"
                description="Outros motoristas verificados podem usar esta rota nas boleias deles"
                value={selectedRoute.visibility === "public"}
                onToggle={() => {
                  void toggleRouteVisibility(selectedRoute.visibility !== "public");
                }}
                disabled={disabled || savingVisibility}
              />
            ) : null}
            {selectedRoute.kind === "driver" && selectedRoute.driver_id === currentUserId ? (
              <View style={styles.detourBlock}>
                <Text style={styles.fieldLabel}>Desvio adicional máximo</Text>
                <OptionSelector<DetourMinOption>
                  options={DETOUR_OPTIONS}
                  value={maxDetour}
                  onChange={setMaxDetour}
                />
                {maxDetour !== selectedRoute.max_detour_min ? (
                  <Text style={styles.hintText}>
                    Se publicares com {maxDetour} min, a app cria uma cópia privada desta rota para esta boleia.
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.detourBlock}>
                <Text style={styles.fieldLabel}>Desvio adicional máximo para esta boleia</Text>
                <OptionSelector<DetourMinOption>
                  options={DETOUR_OPTIONS}
                  value={maxDetour}
                  onChange={setMaxDetour}
                />
                {maxDetour !== selectedRoute.max_detour_min ? (
                  <Text style={styles.hintText}>
                    A rota original mantém-se; esta boleia usa uma cópia privada com {maxDetour} min de desvio.
                  </Text>
                ) : null}
              </View>
            )}
            <Text style={styles.hintText}>Limite de distância para desvio: {MAX_DETOUR_KM} km (o que ocorrer primeiro).</Text>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>A tua nova rota</Text>
            <TextInputField
              label="Origem"
              value={originName}
              onChangeText={setOriginName}
              placeholder="Ex: Kilamba"
              autoCapitalize="words"
              editable={!disabled}
            />
            <TextInputField
              label="Destino"
              value={destinationName}
              onChangeText={setDestinationName}
              placeholder="Ex: Cacuaco"
              autoCapitalize="words"
              editable={!disabled}
            />
            {stops.map((stop, index) => (
              <View key={`stop-${index}`} style={styles.stopRow}>
                <TextInputField
                  label={`Paragem ${index + 1}`}
                  value={stop}
                  onChangeText={(value) => updateStop(index, value)}
                  placeholder="Ex: Viana"
                  autoCapitalize="words"
                  containerStyle={styles.stopField}
                  editable={!disabled}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remover paragem ${index + 1}`}
                  onPress={() => removeStop(index)}
                  disabled={disabled}
                  style={({ pressed }) => [styles.removeStop, pressed && styles.pressed]}
                >
                  <Text style={styles.removeStopText}>Remover</Text>
                </Pressable>
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={addStop}
              disabled={disabled || stops.length >= 10}
              style={({ pressed }) => [styles.addStopButton, pressed && styles.pressed]}
            >
              <Text style={styles.addStopPlus}>＋</Text>
              <Text style={styles.addStopText}>Adicionar paragem ({stops.length}/10)</Text>
            </Pressable>
            <Text style={styles.fieldLabel}>Visibilidade da rota</Text>
            <OptionSelector<RouteVisibility>
              options={[
                {
                  value: "private",
                  label: "Privada",
                  description: "Só tu usas esta rota",
                },
                {
                  value: "public",
                  label: "Pública",
                  description: "Outros motoristas podem usar",
                },
              ]}
              value={routeVisibility}
              onChange={setRouteVisibility}
            />
            <View style={styles.detourBlock}>
              <Text style={styles.fieldLabel}>Desvio adicional máximo</Text>
              <OptionSelector<DetourMinOption>
                options={DETOUR_OPTIONS}
                value={maxDetour}
                onChange={setMaxDetour}
              />
            </View>
            <Text style={styles.geoHint}>
              A origem, as paragens e o destino são localizados em Angola e a rota real é calculada no servidor com
              OpenRouteService (ou OSRM como alternativa). A geometria fica guardada na base de dados.
            </Text>
            <PrimaryButton
              label={savingRoute ? "A guardar rota..." : "Guardar rota"}
              variant="outline"
              small
              onPress={() => {
                void saveRoute();
              }}
              disabled={disabled}
              style={styles.saveRouteButton}
            />
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Quando e quantos lugares</Text>
          <View style={styles.rowFields}>
            <TextInputField
              label="Data"
              value={date}
              onChangeText={setDate}
              placeholder="DD/MM/AAAA"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.flexField}
              editable={!disabled}
            />
            <TextInputField
              label="Hora"
              value={time}
              onChangeText={setTime}
              placeholder="HH:MM"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.flexField}
              editable={!disabled}
            />
          </View>
          <SeatsStepper
            value={seats}
            onChange={setSeats}
            min={1}
            max={Math.max(1, maxSeats)}
            label="Lugares disponíveis"
            hint={`Máximo ${maxSeats} lugares do teu veículo`}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preço e condições</Text>
          <TextInputField
            label="Preço da rota completa (Kz)"
            value={price}
            onChangeText={setPrice}
            placeholder="1000"
            keyboardType="number-pad"
            editable={!disabled}
            hint={`A app calcula o preço por passageiro por km, arredonda a ${PRICE_ROUNDING_STEP_KZ} Kz e aplica o mínimo de ${MIN_RIDE_PRICE_KZ} Kz. O preço tem de ser múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`}
          />
          <ToggleRow
            label="Bagagem"
            description="Aceito bagagem dos passageiros"
            value={allowsLuggage}
            onToggle={() => setAllowsLuggage(!allowsLuggage)}
            disabled={disabled}
          />
          <ToggleRow
            label="Só mulheres"
            description="Boleia exclusiva para mulheres"
            value={womenOnly}
            onToggle={() => setWomenOnly(!womenOnly)}
            disabled={disabled}
          />
          <ToggleRow
            label="Rota recorrente (seg-sex)"
            description="Repete de segunda a sexta-feira"
            value={recurring}
            onToggle={() => setRecurring(!recurring)}
            disabled={disabled}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Nota para passageiros</Text>
          <TextInputField
            label="Nota (opcional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Ex: Saio da rotunda às 07:00 em ponto. Aceito bagagem pequena."
            multiline
            maxLength={280}
            editable={!disabled}
            hint={`${notes.length}/280 caracteres`}
            containerStyle={styles.notesField}
          />
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoIcon}>↗</Text>
          <Text style={styles.infoText}>
            O preço de cada passageiro é calculado pela distância percorrida, com arredondamento a {PRICE_ROUNDING_STEP_KZ} Kz e
            mínimo de {MIN_RIDE_PRICE_KZ} Kz. Os pedidos de viagem usam o desvio máximo configurado na rota e nunca mais de{" "}
            {MAX_DETOUR_KM} km.
          </Text>
        </View>

        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={busy ? "A localizar e publicar..." : "Publicar boleia"}
          onPress={() => {
            void submit();
          }}
          disabled={disabled}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: { padding: theme.spacing.xl, paddingBottom: theme.spacing.xxxl, width: "100%", maxWidth: theme.sizes.screenMaxWidth, alignSelf: "center" },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.md },
  cardHint: { ...theme.typography.small, fontSize: 12, marginBottom: theme.spacing.md },
  routeOption: {
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.input,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.sm,
    backgroundColor: theme.colors.card,
  },
  routeOptionActive: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  routeOptionCopy: { flex: 1, gap: 3 },
  routeOptionTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.sm },
  routeOptionTitle: { ...theme.typography.smallStrong, color: theme.colors.text, flexShrink: 1 },
  routeOptionMeta: { ...theme.typography.small, fontSize: 12 },
  routeBadge: { borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.sm, paddingVertical: 2 },
  routeBadgeOfficial: { backgroundColor: theme.colors.accentSoft },
  routeBadgePublic: { backgroundColor: theme.colors.primarySoft },
  routeBadgePrivate: { backgroundColor: theme.colors.background, borderWidth: 1, borderColor: theme.colors.border },
  routeBadgeText: { ...theme.typography.smallStrong, fontSize: 10, color: theme.colors.text },
  officialNote: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  fieldLabel: { ...theme.typography.smallStrong, marginBottom: theme.spacing.sm },
  hintText: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.sm },
  detourBlock: { marginTop: theme.spacing.lg },
  addStopButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    alignSelf: "flex-start",
    marginBottom: theme.spacing.sm,
  },
  pressed: { opacity: 0.75 },
  addStopPlus: { fontSize: 18, fontWeight: "800", color: theme.colors.primary },
  addStopText: { ...theme.typography.smallStrong, color: theme.colors.primary },
  stopRow: { flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.sm },
  stopField: { flex: 1, marginBottom: theme.spacing.md },
  removeStop: {
    height: theme.sizes.inputHeight,
    justifyContent: "center",
    paddingHorizontal: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  removeStopText: { ...theme.typography.smallStrong, color: theme.colors.danger, fontSize: 12 },
  geoHint: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  saveRouteButton: { marginTop: theme.spacing.lg },
  rowFields: { flexDirection: "row", gap: theme.spacing.md },
  flexField: { flex: 1 },
  notesField: { marginBottom: 0 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  toggleCopy: { flex: 1 },
  toggleLabel: { ...theme.typography.bodyStrong },
  toggleDescription: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.button,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  infoIcon: { fontSize: 18, fontWeight: "800", color: theme.colors.primary },
  infoText: { ...theme.typography.small, color: theme.colors.primaryDark, flex: 1 },
  blockedNote: { ...theme.typography.small, fontSize: 12, textAlign: "center", marginTop: theme.spacing.lg },
  notice: { ...theme.typography.smallStrong, color: theme.colors.primary, marginBottom: theme.spacing.md, textAlign: "center" },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, marginBottom: theme.spacing.md, textAlign: "center" },
});
