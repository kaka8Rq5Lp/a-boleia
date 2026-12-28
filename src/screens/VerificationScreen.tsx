import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import type {
  User,
  Vehicle,
  VehicleType,
  VerificationLevel,
} from "../domain/carpooling";
import { errorMessage, mediaUrl } from "../api";
import { rejectionReasonLabel } from "../labels";
import { pickImage, uploadPickedImage, type PickImageOptions } from "../media";
import { OptionSelector } from "../components/OptionSelector";
import { PhotoSlot } from "../components/PhotoSlot";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { SeatsStepper } from "../components/SeatsStepper";
import { TextInputField } from "../components/TextInputField";
import { theme } from "../theme";

export interface VerificationVehiclePayload {
  type: VehicleType;
  brand: string;
  model: string;
  year: number;
  color: string;
  plate: string;
  seats_total: number;
  has_ac: boolean;
  photo_url: string;
}

export interface VerificationPayload {
  level: VerificationLevel;
  bi_document_url: string;
  selfie_url: string;
  license_url?: string;
  vehicle_document_url?: string;
  vehicle?: VerificationVehiclePayload;
}

export interface VerificationScreenProps {
  user: User;
  vehicle: Vehicle | null;
  defaultLevel?: VerificationLevel;
  onBack: () => void;
  onSubmit: (payload: VerificationPayload) => Promise<string | null>;
}

type SlotKey = "bi" | "selfie" | "license" | "vehicleDoc" | "vehiclePhoto";
interface UploadedSlot {
  localUri: string;
  url: string;
}

export function VerificationScreen({ user, vehicle, defaultLevel, onBack, onSubmit }: VerificationScreenProps) {
  const previous = user.verification;
  const canChooseLevel = user.role === "both";
  const upgradeToDriver =
    canChooseLevel && previous.status === "approved" && previous.level === "passenger";
  const [level, setLevel] = useState<VerificationLevel>(() => {
    if (user.role === "passenger") return "passenger";
    if (user.role === "driver") return "driver";
    if (upgradeToDriver) return "driver";
    if (defaultLevel) return defaultLevel;
    return "driver";
  });

  const [images, setImages] = useState<Partial<Record<SlotKey, UploadedSlot>>>(() =>
    vehicle ? { vehiclePhoto: { localUri: mediaUrl(vehicle.photo_url), url: vehicle.photo_url } } : {},
  );
  const [busySlot, setBusySlot] = useState<SlotKey | null>(null);

  const [vehicleType, setVehicleType] = useState<VehicleType>(vehicle?.type ?? "car");
  const [brand, setBrand] = useState(vehicle?.brand ?? "");
  const [vehicleModel, setVehicleModel] = useState(vehicle?.model ?? "");
  const [year, setYear] = useState(vehicle ? String(vehicle.year) : "");
  const [color, setColor] = useState(vehicle?.color ?? "");
  const [plate, setPlate] = useState(vehicle?.plate ?? "");
  const [seats, setSeats] = useState(vehicle?.seats_total ?? 4);
  const [hasAc, setHasAc] = useState(vehicle?.has_ac ?? false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const chooseImage = async (slot: SlotKey, options: PickImageOptions) => {
    if (busySlot || submitting) return;
    setError("");
    setBusySlot(slot);
    try {
      const image = await pickImage(options);
      if (!image) return;
      const url = await uploadPickedImage(image);
      setImages((current) => ({ ...current, [slot]: { localUri: image.uri, url } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusySlot(null);
    }
  };

  const submit = async () => {
    if (submitting || busySlot) return;
    setError("");

    const bi = images.bi;
    const selfie = images.selfie;
    if (!bi || !selfie) {
      setError("Adiciona a foto do Bilhete de Identidade e uma selfie tua.");
      return;
    }

    const payload: VerificationPayload = {
      level,
      bi_document_url: bi.url,
      selfie_url: selfie.url,
    };

    if (level === "driver") {
      const license = images.license;
      const vehicleDoc = images.vehicleDoc;
      const vehiclePhoto = images.vehiclePhoto;
      if (!license || !vehicleDoc || !vehiclePhoto) {
        setError(
          "Para a verificação de motorista adiciona a carta de condução, o documento do veículo e uma foto do veículo.",
        );
        return;
      }
      const trimmedBrand = brand.trim();
      const trimmedModel = vehicleModel.trim();
      const trimmedColor = color.trim();
      const trimmedPlate = plate.trim().toUpperCase();
      if (!trimmedBrand || !trimmedModel || !trimmedColor || !trimmedPlate) {
        setError("Preenche a marca, o modelo, a cor e a matrícula do veículo.");
        return;
      }
      const yearNumber = Number(year.trim());
      const maxYear = new Date().getFullYear() + 1;
      if (!Number.isInteger(yearNumber) || yearNumber < 1980 || yearNumber > maxYear) {
        setError(`Indica um ano válido para o veículo (entre 1980 e ${maxYear}).`);
        return;
      }
      payload.license_url = license.url;
      payload.vehicle_document_url = vehicleDoc.url;
      payload.vehicle = {
        type: vehicleType,
        brand: trimmedBrand,
        model: trimmedModel,
        year: yearNumber,
        color: trimmedColor,
        plate: trimmedPlate,
        seats_total: seats,
        has_ac: hasAc,
        photo_url: vehiclePhoto.url,
      };
    }

    setSubmitting(true);
    try {
      const message = await onSubmit(payload);
      if (message) setError(message);
      else onBack();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const needsDriverDocs = level === "driver";
  const disabledAll = submitting || busySlot !== null;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader title="Verificação" subtitle="Revisão manual pela equipa A Boleia" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {previous.status === "rejected" ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningTitle}>Verificação anterior rejeitada</Text>
            <Text style={styles.warningText}>
              Motivo: {rejectionReasonLabel(previous.rejection_reason) || "documentos inválidos"}. Corrige e submete
              novamente.
            </Text>
          </View>
        ) : null}
        {previous.status === "expired" ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningTitle}>Verificação expirada</Text>
            <Text style={styles.warningText}>Submete novamente os documentos para voltares a reservar ou publicar.</Text>
          </View>
        ) : null}

        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>Como funciona</Text>
          <Text style={styles.infoText}>
            1. Escolhes o tipo de verificação e envias fotografias nítidas.{"\n"}
            2. A equipa da A Boleia revê o pedido manualmente, pela ordem de chegada.{"\n"}
            3. A decisão aparece no teu perfil. Se for rejeitada, o motivo é indicado e podes corrigir.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tipo de verificação</Text>
          {!canChooseLevel ? (
            <>
              <Text style={styles.paragraph}>
                {user.role === "driver" ? "Verificação de motorista" : "Verificação de passageiro"}
              </Text>
              <Text style={styles.hint}>
                {user.role === "driver"
                  ? "Para publicar boleias: BI, selfie, carta de condução e documentos do veículo."
                  : "Para reservar lugares: BI, selfie e foto de perfil."}
              </Text>
            </>
          ) : upgradeToDriver ? (
            <Text style={styles.paragraph}>
              A tua verificação de passageiro já está aprovada. Para começares a publicar boleias, envia agora a carta
              de condução e os dados do veículo.
            </Text>
          ) : (
            <OptionSelector<VerificationLevel>
              layout="column"
              options={[
                {
                  value: "passenger",
                  label: "Passageiro",
                  description: "Para reservar lugares: BI, selfie e foto de perfil.",
                },
                {
                  value: "driver",
                  label: "Motorista",
                  description: "Para publicar boleias: BI, selfie, carta de condução e documentos do veículo.",
                },
              ]}
              value={level}
              onChange={(value) => {
                setLevel(value);
                if (error) setError("");
              }}
            />
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Identificação</Text>
          <PhotoSlot
            label="Bilhete de Identidade"
            hint="Fotografia nítida do BI, com o número e a validade legíveis."
            imageUri={images.bi?.localUri}
            busy={busySlot === "bi"}
            onPress={() => {
              void chooseImage("bi", { aspect: [4, 3], allowsEditing: true, quality: 0.6 });
            }}
          />
          <PhotoSlot
            label="Selfie"
            hint="Selfie tua, com boa luz, sem óculos escuros nem boné."
            imageUri={images.selfie?.localUri}
            busy={busySlot === "selfie"}
            onPress={() => {
              void chooseImage("selfie", { aspect: [3, 4], allowsEditing: true, quality: 0.5 });
            }}
          />
        </View>

        {needsDriverDocs ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Carta de condução e veículo</Text>
              <PhotoSlot
                label="Carta de condução"
                hint="Fotografia da carta, com validade e categorias legíveis."
                imageUri={images.license?.localUri}
                busy={busySlot === "license"}
                onPress={() => {
                  void chooseImage("license", { aspect: [4, 3], allowsEditing: true, quality: 0.6 });
                }}
              />
              <PhotoSlot
                label="Documento do veículo (livrete)"
                hint="Página com a matrícula, o proprietário e a validade."
                imageUri={images.vehicleDoc?.localUri}
                busy={busySlot === "vehicleDoc"}
                onPress={() => {
                  void chooseImage("vehicleDoc", { aspect: [4, 3], allowsEditing: true, quality: 0.6 });
                }}
              />
              <PhotoSlot
                label="Foto do veículo"
                hint="Carro ou mota inteira, com a matrícula visível."
                imageUri={images.vehiclePhoto?.localUri}
                busy={busySlot === "vehiclePhoto"}
                onPress={() => {
                  void chooseImage("vehiclePhoto", { aspect: [4, 3], allowsEditing: true, quality: 0.6 });
                }}
              />
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Dados do veículo</Text>
              <Text style={styles.fieldLabel}>Tipo de veículo</Text>
              <OptionSelector<VehicleType>
                options={[
                  { value: "car", label: "Carro" },
                  { value: "motorcycle", label: "Mota" },
                ]}
                value={vehicleType}
                onChange={setVehicleType}
              />
              <View style={styles.spacer} />
              <TextInputField
                label="Marca"
                value={brand}
                onChangeText={setBrand}
                placeholder="Ex.: Toyota"
                autoCapitalize="words"
                maxLength={40}
              />
              <TextInputField
                label="Modelo"
                value={vehicleModel}
                onChangeText={setVehicleModel}
                placeholder="Ex.: Corolla"
                autoCapitalize="words"
                maxLength={40}
              />
              <View style={styles.rowFields}>
                <TextInputField
                  label="Ano"
                  value={year}
                  onChangeText={(text) => setYear(text.replace(/\D/g, "").slice(0, 4))}
                  placeholder="Ex.: 2018"
                  keyboardType="number-pad"
                  maxLength={4}
                  containerStyle={styles.flexField}
                />
                <TextInputField
                  label="Cor"
                  value={color}
                  onChangeText={setColor}
                  placeholder="Ex.: Prata"
                  autoCapitalize="words"
                  maxLength={30}
                  containerStyle={styles.flexField}
                />
              </View>
              <TextInputField
                label="Matrícula"
                value={plate}
                onChangeText={(text) => setPlate(text.toUpperCase())}
                placeholder="Ex.: LD-45-67-BB"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={16}
              />
              <SeatsStepper
                value={seats}
                onChange={setSeats}
                min={1}
                max={8}
                label="Lugares para passageiros"
                hint="Máximo de lugares que podes oferecer nas boleias"
              />
              <View style={styles.toggleRow}>
                <View style={styles.toggleCopy}>
                  <Text style={styles.toggleLabel}>Ar condicionado</Text>
                  <Text style={styles.toggleHint}>O veículo tem ar condicionado a funcionar</Text>
                </View>
                <Switch
                  accessibilityLabel="Ar condicionado"
                  value={hasAc}
                  onValueChange={setHasAc}
                  trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
                  thumbColor={theme.colors.card}
                  ios_backgroundColor={theme.colors.border}
                />
              </View>
            </View>
          </>
        ) : null}

        <View style={styles.privacyNote}>
          <Text style={styles.privacyText}>
            As fotografias são enviadas para o servidor da A Boleia e vistas apenas por ti e pelos administradores que
            revêem o pedido. Não aparecem nas boleias, na pesquisa nem no chat.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={submitting ? "A enviar pedido..." : "Submeter para revisão"}
          icon="✓"
          onPress={() => {
            void submit();
          }}
          disabled={disabledAll}
        />
        <Text style={styles.footnote}>
          A verificação aprovada é válida durante 12 meses. Podes acompanhar o estado no teu perfil.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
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
  warningBanner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  warningTitle: { ...theme.typography.smallStrong, color: theme.colors.danger },
  warningText: { ...theme.typography.small, color: theme.colors.text, marginTop: theme.spacing.xs },
  infoCard: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  infoTitle: { ...theme.typography.subtitle, color: theme.colors.onPrimary, marginBottom: theme.spacing.sm },
  infoText: { ...theme.typography.small, color: theme.colors.primarySoft, lineHeight: 21 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  paragraph: { ...theme.typography.body, color: theme.colors.text },
  hint: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  fieldLabel: { ...theme.typography.smallStrong, color: theme.colors.text, marginBottom: theme.spacing.sm },
  spacer: { height: theme.spacing.lg },
  rowFields: { flexDirection: "row", gap: theme.spacing.md },
  flexField: { flex: 1 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.md,
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  toggleCopy: { flex: 1 },
  toggleLabel: { ...theme.typography.bodyStrong },
  toggleHint: { ...theme.typography.small, fontSize: 12, marginTop: 2 },
  privacyNote: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  privacyText: { ...theme.typography.small, fontSize: 12 },
  error: {
    ...theme.typography.smallStrong,
    color: theme.colors.danger,
    textAlign: "center",
    marginBottom: theme.spacing.md,
  },
  footnote: { ...theme.typography.small, fontSize: 12, textAlign: "center", marginTop: theme.spacing.md },
});
