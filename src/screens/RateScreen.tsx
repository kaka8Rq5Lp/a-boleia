import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { PublicProfile } from "../domain/carpooling";
import { errorMessage } from "../api";
import { AvatarVerified } from "../components/AvatarVerified";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { TextInputField } from "../components/TextInputField";
import { theme } from "../theme";

export interface RateScreenProps {
  title: string;
  subtitle: string;
  target: PublicProfile;
  onBack: () => void;
  onSubmit: (stars: number, comment: string) => Promise<string | null>;
}

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

export function RateScreen({ title, subtitle, target, onBack, onSubmit }: RateScreenProps) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (busy) return;
    setError("");
    if (stars < 1) {
      setError("Escolhe uma classificação de 1 a 5 estrelas.");
      return;
    }
    setBusy(true);
    try {
      const message = await onSubmit(stars, comment.trim());
      if (message) setError(message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.targetRow}>
            <AvatarVerified profile={target} size={56} showTrips={false} />
          </View>
          <Text style={styles.question}>Como foi a viagem?</Text>
          <Text style={styles.hint}>
            A avaliação ajuda a comunidade. Só podes avaliar esta viagem uma vez e a avaliação não pode ser alterada.
          </Text>
          <View style={styles.starsRow} accessibilityRole="radiogroup">
            {STAR_VALUES.map((value) => {
              const active = value <= stars;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={`${value} ${value === 1 ? "estrela" : "estrelas"}`}
                  accessibilityState={{ checked: stars === value, selected: stars === value }}
                  onPress={() => {
                    setStars(value);
                    if (error) setError("");
                  }}
                  disabled={busy}
                  style={({ pressed }) => [styles.starButton, pressed && styles.pressed]}
                >
                  <Text style={[styles.star, active && styles.starActive]}>{active ? "★" : "☆"}</Text>
                </Pressable>
              );
            })}
          </View>
          {stars > 0 ? (
            <Text style={styles.starsLabel}>
              {stars} {stars === 1 ? "estrela" : "estrelas"}
            </Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <TextInputField
            label="Comentário (opcional)"
            value={comment}
            onChangeText={setComment}
            placeholder="Ex.: Pontual e conduziu com cuidado."
            multiline
            maxLength={500}
            editable={!busy}
          />
          <Text style={styles.counter}>{comment.length}/500</Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton
          label={busy ? "A enviar avaliação..." : "Enviar avaliação"}
          icon="★"
          onPress={() => {
            void submit();
          }}
          disabled={busy || stars < 1}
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
    maxWidth: 560,
    alignSelf: "center",
  },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  targetRow: { alignItems: "center", marginBottom: theme.spacing.md },
  question: { ...theme.typography.section, textAlign: "center" },
  hint: { ...theme.typography.small, fontSize: 12, textAlign: "center", marginTop: theme.spacing.xs },
  starsRow: { flexDirection: "row", justifyContent: "center", gap: theme.spacing.md, marginTop: theme.spacing.lg },
  starButton: { padding: theme.spacing.xs },
  pressed: { opacity: 0.75 },
  star: { fontSize: 40, lineHeight: 46, color: theme.colors.border },
  starActive: { color: theme.colors.accent },
  starsLabel: { ...theme.typography.smallStrong, textAlign: "center", marginTop: theme.spacing.sm },
  counter: { ...theme.typography.small, fontSize: 11, textAlign: "right", marginTop: -theme.spacing.sm },
  error: {
    ...theme.typography.smallStrong,
    color: theme.colors.danger,
    textAlign: "center",
    marginBottom: theme.spacing.md,
  },
});
