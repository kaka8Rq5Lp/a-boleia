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
import { errorMessage, mediaUrl } from "../api";
import { pickImage, uploadPickedImage } from "../media";
import { OptionSelector } from "../components/OptionSelector";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
import { theme } from "../theme";

export interface EditProfileInput {
  full_name: string;
  gender: Gender;
  role: UserRole;
  photo_url?: string;
}

export interface EditProfileScreenProps {
  user: User;
  onBack: () => void;
  onSave: (input: EditProfileInput) => Promise<string | null>;
}

export function EditProfileScreen({ user, onBack, onSave }: EditProfileScreenProps) {
  const [fullName, setFullName] = useState(user.full_name);
  const [gender, setGender] = useState<Gender>(user.gender);
  const [role, setRole] = useState<UserRole>(user.role);
  const [photoLocalUri, setPhotoLocalUri] = useState(mediaUrl(user.photo_url));
  const [newPhotoUrl, setNewPhotoUrl] = useState<string | undefined>(undefined);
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
      setPhotoLocalUri(image.uri);
      setNewPhotoUrl(url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhotoBusy(false);
    }
  };

  const save = async () => {
    if (saving || photoBusy) return;
    setError("");
    const name = fullName.trim().replace(/\s+/g, " ");
    if (name.length < 2) {
      setError("Indica o teu nome completo (pelo menos 2 caracteres).");
      return;
    }
    setSaving(true);
    try {
      const message = await onSave({
        full_name: name,
        gender,
        role,
        ...(newPhotoUrl ? { photo_url: newPhotoUrl } : {}),
      });
      if (message) setError(message);
      else onBack();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader title="Editar perfil" subtitle="Dados visíveis só para ti" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.photoCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Alterar foto de perfil"
            onPress={() => {
              void choosePhoto();
            }}
            disabled={photoBusy || saving}
            style={({ pressed }) => [styles.photoRow, pressed && styles.pressed]}
          >
            <Image source={{ uri: photoLocalUri }} style={styles.photo} />
            <View style={styles.photoCopy}>
              <Text style={styles.photoAction}>
                {photoBusy ? "A enviar fotografia..." : "Alterar foto de perfil"}
              </Text>
              <Text style={styles.photoHint}>Uma foto nítida da tua cara. Nomes e contactos nunca são mostrados.</Text>
            </View>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Dados pessoais</Text>
          <TextInputField
            label="Nome completo"
            value={fullName}
            onChangeText={(text) => {
              setFullName(text);
              if (error) setError("");
            }}
            autoCapitalize="words"
            maxLength={80}
          />
          <Text style={styles.fieldLabel}>Género</Text>
          <OptionSelector<Gender>
            options={[
              { value: "female", label: "Feminino" },
              { value: "male", label: "Masculino" },
            ]}
            value={gender}
            onChange={setGender}
          />
          <Text style={styles.phoneNote}>Telemóvel verificado: {user.phone}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tipo de conta</Text>
          <OptionSelector<UserRole>
            layout="column"
            options={[
              { value: "passenger", label: "Passageiro", description: "Reservar lugares em boleias." },
              { value: "driver", label: "Motorista", description: "Publicar boleias no meu veículo." },
              { value: "both", label: "Passageiro e motorista", description: "Reservar e publicar boleias." },
            ]}
            value={role}
            onChange={setRole}
          />
          <Text style={styles.note}>
            Publicar boleias exige verificação de motorista aprovada. Reservar exige verificação de passageiro
            aprovada.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={saving ? "A guardar..." : "Guardar alterações"}
          onPress={() => {
            void save();
          }}
          disabled={saving || photoBusy}
        />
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
  pressed: { opacity: 0.8 },
  photoCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  photoRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.lg },
  photo: { width: 76, height: 76, borderRadius: 38, backgroundColor: theme.colors.primarySoft },
  photoCopy: { flex: 1 },
  photoAction: { ...theme.typography.bodyStrong, color: theme.colors.primary },
  photoHint: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.xs },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  fieldLabel: { ...theme.typography.smallStrong, color: theme.colors.text, marginBottom: theme.spacing.sm },
  phoneNote: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  note: { ...theme.typography.small, fontSize: 12, marginTop: theme.spacing.md },
  error: { ...theme.typography.smallStrong, color: theme.colors.danger, textAlign: "center", marginBottom: theme.spacing.md },
});
