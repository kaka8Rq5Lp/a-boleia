import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "../components/EmptyState";
import { OptionSelector } from "../components/OptionSelector";
import { PrimaryButton } from "../components/PrimaryButton";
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
} from "../domain/carpooling";
import { theme } from "../theme";

export interface PublishRequestInput {
  originName: string;
  destinationName: string;
  exactPickupName?: string;
  date: string;
  time: string;
  seats: number;
  offeredPriceKz: number;
  maxDetourMin: DetourMinOption;
  notes?: string;
}

export interface PublishRequestScreenProps {
  onPublish: (input: PublishRequestInput) => Promise<string | null>;
  onBack: () => void;
  blockedReason?: string;
  resolveBlockedLabel?: string;
  onResolveBlocked?: () => void;
  initialOrigin?: string;
  initialDestination?: string;
  initialDate?: string;
  initialTime?: string;
  initialSeats?: number;
}

const DETOUR_OPTIONS: { value: DetourMinOption; label: string; description: string }[] = DETOUR_MIN_OPTIONS.map(
  (minutes) => ({
    value: minutes,
    label: `${minutes} min`,
    description: minutes === 0 ? "Sem desvio" : minutes === 5 ? "Desvio curto" : "Até 10 min",
  }),
);

export function PublishRequestScreen({
  onPublish,
  onBack,
  blockedReason,
  resolveBlockedLabel,
  onResolveBlocked,
  initialOrigin = "",
  initialDestination = "",
  initialDate = "",
  initialTime = "",
  initialSeats = 1,
}: PublishRequestScreenProps) {
  const [originName, setOriginName] = useState(initialOrigin);
  const [destinationName, setDestinationName] = useState(initialDestination);
  const [exactPickupName, setExactPickupName] = useState("");
  const [date, setDate] = useState(() => {
    if (!initialDate) return defaultDateLabel(1);
    const parsed = parseDateLabel(initialDate);
    return parsed ? initialDate : defaultDateLabel(1);
  });
  const [time, setTime] = useState(() => {
    if (!initialTime) return "07:30";
    return parseTimeLabel(initialTime) ?? "07:30";
  });
  const [seats, setSeats] = useState(Math.min(8, Math.max(1, initialSeats)));
  const [price, setPrice] = useState("1000");
  const [maxDetour, setMaxDetour] = useState<DetourMinOption>(10);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
  }, [originName, destinationName, exactPickupName, date, time, seats, price, maxDetour, notes]);

  const submit = async () => {
    if (busy) return;
    const origin = originName.trim();
    const destination = destinationName.trim();
    const exact = exactPickupName.trim();
    if (!origin || !destination) {
      setError("Indica a zona aproximada de origem e o destino do pedido.");
      return;
    }
    if ([origin, destination, exact].some((name) => name.length > 80)) {
      setError("Os nomes dos locais não podem ter mais de 80 caracteres.");
      return;
    }
    if (normalizeText(origin) === normalizeText(destination)) {
      setError("A origem e o destino têm de ser diferentes.");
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
      setError(`O valor oferecido tem de ser um número inteiro igual ou superior a ${MIN_RIDE_PRICE_KZ} Kz.`);
      return;
    }
    if (priceValue % PRICE_ROUNDING_STEP_KZ !== 0) {
      setError(`O valor oferecido tem de ser um múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await onPublish({
        originName: origin,
        destinationName: destination,
        exactPickupName: exact || undefined,
        date,
        time: parseTimeLabel(time) ?? time,
        seats,
        offeredPriceKz: priceValue,
        maxDetourMin: maxDetour,
        notes: notes.trim() || undefined,
      });
      if (result) setError(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível publicar o pedido. Tenta novamente.");
    } finally {
      setBusy(false);
    }
  };

  if (blockedReason) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Publicar pedido" subtitle="Diz onde vais e quanto queres pagar" onBack={onBack} />
        <ScrollView contentContainerStyle={styles.page}>
          <EmptyState
            icon="🔒"
            title="Ainda não podes publicar pedidos"
            detail={blockedReason}
            actionLabel={resolveBlockedLabel}
            onAction={onResolveBlocked}
          />
          <Text style={styles.blockedNote}>
            Publicar pedidos exige uma conta de passageiro (ou passageiro e motorista) com verificação aprovada.
          </Text>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScreenHeader title="Publicar pedido" subtitle="Diz onde vais e quanto queres pagar" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Zona aproximada</Text>
          <TextInputField
            label="Zona de partida"
            value={originName}
            onChangeText={setOriginName}
            placeholder="Ex: Estalagem"
            autoCapitalize="words"
            editable={!busy}
            hint="Usa uma zona aproximada. Nunca escrevas a tua morada exata aqui."
          />
          <TextInputField
            label="Destino"
            value={destinationName}
            onChangeText={setDestinationName}
            placeholder="Ex: Mutamba"
            autoCapitalize="words"
            editable={!busy}
          />
          <TextInputField
            label="Ponto exato de recolha (opcional)"
            value={exactPickupName}
            onChangeText={setExactPickupName}
            placeholder="Ex: Rua da Igreja, Estalagem"
            autoCapitalize="words"
            editable={!busy}
            hint="Fica privado. Os motoristas só veem a zona aproximada; o ponto exato é confirmado antes da reserva."
            containerStyle={styles.lastField}
          />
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
            max={8}
            label="Lugares pretendidos"
            hint="Entre 1 e 8 lugares"
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Valor e desvio</Text>
          <TextInputField
            label="Valor que ofereces (Kz)"
            value={price}
            onChangeText={setPrice}
            placeholder="1000"
            keyboardType="number-pad"
            editable={!busy}
            hint={`Valor total da viagem (todos os lugares), múltiplo de ${PRICE_ROUNDING_STEP_KZ} Kz e mínimo ${MIN_RIDE_PRICE_KZ} Kz. O motorista pode aceitar ou fazer uma contraproposta.`}
          />
          <Text style={styles.fieldLabel}>Desvio adicional máximo aceite</Text>
          <OptionSelector<DetourMinOption> options={DETOUR_OPTIONS} value={maxDetour} onChange={setMaxDetour} />
          <Text style={styles.hintText}>
            O desvio efetivo é o menor entre o teu limite e o limite da rota do motorista, e nunca mais de {MAX_DETOUR_KM} km.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Nota para motoristas</Text>
          <TextInputField
            label="Nota (opcional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Ex: Tenho uma mala pequena. Prefiro sair até às 07:30."
            multiline
            maxLength={280}
            editable={!busy}
            hint={`${notes.length}/280 caracteres`}
            containerStyle={styles.lastField}
          />
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoIcon}>🔒</Text>
          <Text style={styles.infoText}>
            Antes de aceitares uma oferta, os motoristas veem apenas a zona aproximada, a data, os lugares e o valor. O
            ponto exato de recolha só é revelado ao motorista depois da reserva confirmada.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={busy ? "A publicar pedido..." : "Publicar pedido"}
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
  page: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxxl,
    width: "100%",
    maxWidth: theme.sizes.screenMaxWidth,
    alignSelf: "center",
  },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  lastField: { marginBottom: 0 },
  rowFields: { flexDirection: "row", gap: theme.spacing.md },
  flexField: { flex: 1, minWidth: 0 },
  fieldLabel: { ...theme.typography.smallStrong, marginBottom: theme.spacing.sm },
  hintText: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.sm },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.button,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  infoIcon: { fontSize: 16 },
  infoText: { ...theme.typography.small, color: theme.colors.primaryDark, flex: 1 },
  blockedNote: { ...theme.typography.small, fontSize: 12, textAlign: "center", marginTop: theme.spacing.lg },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, marginBottom: theme.spacing.md, textAlign: "center" },
});
