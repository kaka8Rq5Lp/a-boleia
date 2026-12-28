import React, { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { Gender, User, UserRole } from "../domain/carpooling";
import { errorMessage } from "../api";
import { pickImage, uploadPickedImage } from "../media";
import { OptionSelector } from "../components/OptionSelector";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
import { theme } from "../theme";

export interface OnboardingProfileInput {
  phone: string;
  full_name: string;
  gender: Gender;
  role: UserRole;
  photo_url: string;
}

export interface OnboardingScreenProps {
  user: User;
  onComplete: (input: OnboardingProfileInput) => Promise<string | null>;
  onLogout: () => void;
}

export function OnboardingScreen({ user, onComplete, onLogout }: OnboardingScreenProps) {
  const [fullName, setFullName] = useState("");
  const [phoneDigits, setPhoneDigits] = useState(user.phone.replace(/^\+244/, ""));
  const [gender, setGender] = useState<Gender | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [photo, setPhoto] = useState<{ localUri: string; url: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const choosePhoto = async () => {
    if (photoBusy || saving) return;
    setError("");
    setPhotoBusy(true);
    try {
      const image = await pickImage({ aspect: [1, 1], quality: 0.5 });
      if (!image) return;
      const url = await uploadPickedImage(image);
      setPhoto({ localUri: image.uri, url });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhotoBusy(false);
    }
  };

  const submit = async () => {
    if (saving || photoBusy) return;
    setError("");
    const name = fullName.trim().replace(/\s+/g, " ");
    if (name.length < 2) {
      setError("Indica o teu nome completo (pelo menos 2 caracteres).");
      return;
    }
    const phone = phoneDigits.replace(/\D/g, "").replace(/^244/, "").replace(/^0/, "");
    if (!/^9\d{8}$/.test(phone)) {
      setError("Indica um número angolano válido de 9 dígitos, por exemplo 923 000 001.");
      return;
    }
    if (!gender) {
      setError("Seleciona o teu género.");
      return;
    }
    if (!role) {
      setError("Escolhe como vais usar a A Boleia: passageiro ou motorista.");
      return;
    }
    if (!photo) {
      setError("Adiciona uma foto de perfil para continuares.");
      return;
    }
    setSaving(true);
    try {
      const message = await onComplete({ phone, full_name: name, gender, role, photo_url: photo.url });
      if (message) setError(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader brand title="A Boleia" subtitle="Completa o teu perfil" />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.phoneBanner}>
          <Text style={styles.phoneCheck}>✓</Text>
          <View style={styles.phoneCopy}>
            <Text style={styles.phoneTitle}>Email confirmado</Text>
            <Text style={styles.phoneNumber}>{user.email}</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Foto de perfil</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={photo ? "Alterar foto de perfil" : "Escolher foto de perfil"}
            onPress={() => {
              void choosePhoto();
            }}
            disabled={photoBusy || saving}
            style={({ pressed }) => [styles.photoRow, pressed && styles.pressed]}
          >
            {photo ? (
              <Image source={{ uri: photo.localUri }} style={styles.photo} />
            ) : (
              <View style={styles.photoPlaceholder}>
                <Text style={styles.photoPlaceholderIcon}>＋</Text>
              </View>
            )}
            <View style={styles.photoCopy}>
              <Text style={styles.photoAction}>
                {photoBusy ? "A enviar fotografia..." : photo ? "Alterar fotografia" : "Escolher fotografia"}
              </Text>
              <Text style={styles.photoHint}>
                Usa uma foto nítida da tua cara. É a única imagem visível nas boleias e no chat.
              </Text>
            </View>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Os teus dados</Text>
          <TextInputField
            label="Número de telemóvel (+244)"
            value={phoneDigits}
            onChangeText={(text) => {
              setPhoneDigits(text.replace(/[^\d\s]/g, "").slice(0, 11));
              if (error) setError("");
            }}
            placeholder="923 000 001"
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={11}
            hint="Usamos o teu telemóvel nas funções da boleia. O código de entrada chega por email."
          />
          <TextInputField
            label="Nome completo"
            value={fullName}
            onChangeText={(text) => {
              setFullName(text);
              if (error) setError("");
            }}
            placeholder="Ex.: Ana Silva"
            autoCapitalize="words"
            autoComplete="name"
            maxLength={80}
          />
          <Text style={styles.fieldLabel}>Género</Text>
          <OptionSelector<Gender>
            options={[
              { value: "female", label: "Feminino" },
              { value: "male", label: "Masculino" },
            ]}
            value={gender}
            onChange={(value) => {
              setGender(value);
              if (error) setError("");
            }}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Como vais usar a A Boleia?</Text>
          <OptionSelector<UserRole>
            layout="column"
            options={[
              { value: "passenger", label: "Passageiro", description: "Quero reservar lugares em boleias." },
              { value: "driver", label: "Motorista", description: "Quero publicar boleias no meu veículo." },
            ]}
            value={role}
            onChange={(value) => {
              setRole(value);
              if (error) setError("");
            }}
          />
          <Text style={styles.note}>
            Esta escolha é definitiva e não pode ser alterada mais tarde. Se precisares de usar a app como passageiro e
            motorista, cria outra conta. Para reservar ou publicar precisas de concluir a verificação de identidade.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={saving ? "A guardar perfil..." : "Concluir perfil"}
          icon="✓"
          onPress={() => {
            void submit();
          }}
          disabled={saving || photoBusy}
        />
        <Pressable
          accessibilityRole="button"
          onPress={onLogout}
          disabled={saving}
          style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
        >
          <Text style={styles.logoutText}>Sair desta conta</Text>
        </Pressable>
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
    maxWidth: 560,
    alignSelf: "center",
  },
  phoneBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  phoneCheck: { fontSize: 20, fontWeight: "900", color: theme.colors.primary },
  phoneCopy: { flex: 1 },
  phoneTitle: { ...theme.typography.smallStrong, color: theme.colors.primaryDark },
  phoneNumber: { ...theme.typography.small, marginTop: 2 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  photoRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.lg },
  pressed: { opacity: 0.8 },
  photo: { width: 88, height: 88, borderRadius: 44, backgroundColor: theme.colors.primarySoft },
  photoPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: theme.colors.primarySoft,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  photoPlaceholderIcon: { fontSize: 34, fontWeight: "700", color: theme.colors.primary },
  photoCopy: { flex: 1 },
  photoAction: { ...theme.typography.bodyStrong, color: theme.colors.primary },
  photoHint: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.xs },
  fieldLabel: { ...theme.typography.smallStrong, color: theme.colors.text, marginBottom: theme.spacing.sm },
  note: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, textAlign: "center", marginBottom: theme.spacing.md },
  logoutButton: { alignItems: "center", paddingVertical: theme.spacing.lg },
  logoutText: { ...theme.typography.smallStrong, color: theme.colors.danger },
});
