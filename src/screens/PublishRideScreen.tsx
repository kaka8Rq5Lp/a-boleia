import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { SeatsStepper } from "../components/SeatsStepper";
import { TextInputField } from "../components/TextInputField";
import { defaultDateLabel, normalizeText, parseDateLabel, parseTimeLabel } from "../format";
import { MIN_RIDE_PRICE_KZ, PRICE_ROUNDING_STEP_KZ } from "../domain/carpooling";
import { theme } from "../theme";

export interface PublishRideInput {
  originName: string;
  destinationName: string;
  stopName?: string;
  date: string;
  time: string;
  seats: number;
  priceKz: number;
  allowsLuggage: boolean;
  womenOnly: boolean;
  recurring: boolean;
  notes?: string;
}

export interface PublishRideScreenProps {
  onPublish: (input: PublishRideInput) => Promise<string | null>;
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
}

function ToggleRow({ label, description, value, onToggle }: ToggleRowProps) {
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
        trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
        thumbColor={theme.colors.card}
        ios_backgroundColor={theme.colors.border}
      />
    </View>
  );
}

export function PublishRideScreen({
  onPublish,
  maxSeats = 4,
  blockedReason,
  resolveBlockedLabel,
  onResolveBlocked,
}: PublishRideScreenProps) {
  const [originName, setOriginName] = useState("");
  const [destinationName, setDestinationName] = useState("");
  const [hasStop, setHasStop] = useState(false);
  const [stopName, setStopName] = useState("");
  const [date, setDate] = useState(defaultDateLabel(1));
  const [time, setTime] = useState("07:00");
  const [seats, setSeats] = useState(Math.min(3, Math.max(1, maxSeats)));
  const [price, setPrice] = useState("1000");
  const [notes, setNotes] = useState("");
  const [allowsLuggage, setAllowsLuggage] = useState(true);
  const [womenOnly, setWomenOnly] = useState(false);
  const [recurring, setRecurring] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setSeats((current) => Math.min(Math.max(1, current), Math.max(1, maxSeats)));
  }, [maxSeats]);

  useEffect(() => {
    setError("");
  }, [originName, destinationName, hasStop, stopName, date, time, seats, price, notes, allowsLuggage, womenOnly, recurring]);

  const submit = async () => {
    if (busy) return;
    const origin = originName.trim();
    const destination = destinationName.trim();
    if (!origin || !destination) {
      setError("Indica a origem e o destino da rota.");
      return;
    }
    if (normalizeText(origin) === normalizeText(destination)) {
      setError("A origem e o destino têm de ser diferentes.");
      return;
    }
    if (
      hasStop &&
      stopName.trim() &&
      (normalizeText(stopName) === normalizeText(origin) || normalizeText(stopName) === normalizeText(destination))
    ) {
      setError("A paragem tem de ser diferente da origem e do destino.");
      return;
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
    if (hasStop && !stopName.trim()) {
      setError("Escreve o nome da paragem ou remove a paragem.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await onPublish({
        originName: origin,
        destinationName: destination,
        stopName: hasStop ? stopName.trim() : undefined,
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

  return (
    <View style={styles.root}>
      <ScreenHeader title="Publicar boleia" subtitle="Partilha os lugares livres do teu carro" />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>A tua rota</Text>
          <TextInputField
            label="Origem"
            value={originName}
            onChangeText={setOriginName}
            placeholder="Ex: Viana"
            autoCapitalize="words"
            editable={!busy}
          />
          <TextInputField
            label="Destino"
            value={destinationName}
            onChangeText={setDestinationName}
            placeholder="Ex: Mutamba"
            autoCapitalize="words"
            editable={!busy}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => setHasStop((current) => !current)}
            disabled={busy}
            style={({ pressed }) => [styles.addStopButton, pressed && styles.pressed]}
          >
            <Text style={styles.addStopPlus}>{hasStop ? "−" : "＋"}</Text>
            <Text style={styles.addStopText}>{hasStop ? "Remover paragem" : "Adicionar paragem"}</Text>
          </Pressable>
          {hasStop ? (
            <TextInputField
              label="Paragem"
              value={stopName}
              onChangeText={setStopName}
              placeholder="Ex: Estalagem"
              autoCapitalize="words"
              containerStyle={styles.stopField}
              editable={!busy}
            />
          ) : null}
          <Text style={styles.geoHint}>
            A origem, o destino e a paragem são localizados em Angola através do OpenStreetMap. A distância e a duração
            são calculadas com rotas reais.
          </Text>
        </View>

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
              editable={!busy}
            />
            <TextInputField
              label="Hora"
              value={time}
              onChangeText={setTime}
              placeholder="HH:MM"
              keyboardType="numbers-and-punctuation"
              containerStyle={styles.flexField}
              editable={!busy}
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
            editable={!busy}
            hint={`A app calcula o preço por passageiro por km, arredonda a ${PRICE_ROUNDING_STEP_KZ} Kz e aplica o mínimo de ${MIN_RIDE_PRICE_KZ} Kz. O preço tem de ser múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`}
          />
          <ToggleRow
            label="Bagagem"
            description="Aceito bagagem dos passageiros"
            value={allowsLuggage}
            onToggle={() => setAllowsLuggage(!allowsLuggage)}
          />
          <ToggleRow
            label="Só mulheres"
            description="Boleia exclusiva para mulheres"
            value={womenOnly}
            onToggle={() => setWomenOnly(!womenOnly)}
          />
          <ToggleRow
            label="Rota recorrente (seg-sex)"
            description="Repete de segunda a sexta-feira"
            value={recurring}
            onToggle={() => setRecurring(!recurring)}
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
            editable={!busy}
            hint={`${notes.length}/280 caracteres`}
            containerStyle={styles.notesField}
          />
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoIcon}>↗</Text>
          <Text style={styles.infoText}>
            O preço de cada passageiro é calculado pela distância percorrida, com arredondamento a {PRICE_ROUNDING_STEP_KZ} Kz e mínimo de {MIN_RIDE_PRICE_KZ} Kz.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={busy ? "A localizar e publicar..." : "Publicar boleia"}
          onPress={() => {
            void submit();
          }}
          disabled={busy}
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
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  addStopButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    alignSelf: "flex-start",
  },
  pressed: { opacity: 0.75 },
  addStopPlus: { fontSize: 18, fontWeight: "800", color: theme.colors.primary },
  addStopText: { ...theme.typography.smallStrong, color: theme.colors.primary },
  stopField: { marginTop: theme.spacing.md, marginBottom: 0 },
  geoHint: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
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
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, marginBottom: theme.spacing.md, textAlign: "center" },
});
