import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { AuthSessionResponse } from "../domain/carpooling";
import { api, errorMessage } from "../api";
import { PrimaryButton } from "../components/PrimaryButton";
import { TextInputField } from "../components/TextInputField";
import { theme } from "../theme";

export interface AuthScreenProps {
  notice?: string;
  onAuthenticated: (result: AuthSessionResponse) => Promise<void> | void;
}

interface OtpRequestResult {
  expires_in_seconds: number;
  resend_after_seconds: number;
}

function localPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00244")) digits = digits.slice(5);
  else if (digits.startsWith("244")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

function formatLocalPhone(digits: string): string {
  if (digits.length !== 9) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function AuthScreen({ notice = "", onAuthenticated }: AuthScreenProps) {
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const remainingSeconds = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));
  const normalizedPhone = localPhone(phoneDigits);
  const phoneValid = /^9\d{8}$/.test(normalizedPhone);

  const requestOtp = async (resend = false) => {
    if (busy) return;
    setError("");
    setInfo("");
    if (!phoneValid) {
      setError("Indica um número angolano válido de 9 dígitos, por exemplo 923 000 001.");
      return;
    }
    if (resend && remainingSeconds > 0) return;
    setBusy(true);
    try {
      const result = await api.post<OtpRequestResult>("/api/auth/request-otp", { phone: normalizedPhone });
      setStep("otp");
      setCode("");
      setInfo(
        `Código enviado por SMS para +244 ${formatLocalPhone(normalizedPhone)}. Válido durante ${Math.round(result.expires_in_seconds / 60)} minutos.`,
      );
      setCooldownUntil(Date.now() + result.resend_after_seconds * 1000);
      setNowMs(Date.now());
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      // If the server says to wait before resending, keep the countdown visible.
      if (/segundos/i.test(message)) {
        const match = /(\d+)\s*segundos/i.exec(message);
        if (match) {
          setCooldownUntil(Date.now() + Number(match[1]) * 1000);
          setNowMs(Date.now());
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (busy) return;
    setError("");
    if (!/^\d{6}$/.test(code.trim())) {
      setError("Introduz os 6 dígitos do código que recebeste por SMS.");
      return;
    }
    setBusy(true);
    try {
      const result = await api.post<AuthSessionResponse>("/api/auth/verify-otp", {
        phone: normalizedPhone,
        code: code.trim(),
      });
      await onAuthenticated(result);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const changeNumber = () => {
    if (busy) return;
    setStep("phone");
    setCode("");
    setError("");
    setInfo("");
    setCooldownUntil(0);
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>B</Text>
            </View>
            <Text style={styles.brandName}>A Boleia</Text>
          </View>
          <Text style={styles.heroEyebrow}>BOLEIA PARTILHADA · ANGOLA</Text>
          <Text style={styles.heroTitle}>
            {step === "phone" ? "Entra com o teu número" : "Confirma o teu código"}
          </Text>
          <Text style={styles.heroSubtitle}>
            {step === "phone"
              ? "Vais receber um código de 6 dígitos por SMS. Não precisas de palavra-passe."
              : "Introduz o código que enviámos por SMS para entrares na tua conta."}
          </Text>
        </View>

        <View style={styles.card}>
          {notice && step === "phone" ? <Text style={styles.notice}>{notice}</Text> : null}

          {step === "phone" ? (
            <>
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
                hint="Número angolano de 9 dígitos. O indicativo +244 é adicionado automaticamente."
                error={error || undefined}
                returnKeyType="done"
                onSubmitEditing={() => {
                  void requestOtp(false);
                }}
              />
              <PrimaryButton
                label={busy ? "A enviar código..." : "Receber código por SMS"}
                icon="✉"
                onPress={() => {
                  void requestOtp(false);
                }}
                disabled={busy || !phoneValid}
              />
            </>
          ) : (
            <>
              {info ? <Text style={styles.info}>{info}</Text> : null}
              <TextInputField
                label="Código de 6 dígitos"
                value={code}
                onChangeText={(text) => {
                  setCode(text.replace(/\D/g, "").slice(0, 6));
                  if (error) setError("");
                }}
                placeholder="000000"
                keyboardType="number-pad"
                autoComplete="sms-otp"
                maxLength={6}
                error={error || undefined}
                returnKeyType="done"
                onSubmitEditing={() => {
                  void verifyOtp();
                }}
              />
              <PrimaryButton
                label={busy ? "A confirmar..." : "Confirmar código"}
                onPress={() => {
                  void verifyOtp();
                }}
                disabled={busy || code.length !== 6}
              />
              <View style={styles.otpActions}>
                <PrimaryButton
                  label={remainingSeconds > 0 ? `Reenviar em ${remainingSeconds}s` : "Reenviar código"}
                  variant="outline"
                  small
                  onPress={() => {
                    void requestOtp(true);
                  }}
                  disabled={busy || remainingSeconds > 0}
                  style={styles.otpActionButton}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Usar outro número"
                  onPress={changeNumber}
                  disabled={busy}
                  style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                >
                  <Text style={styles.linkText}>Usar outro número</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>

        <View style={styles.privacyCard}>
          <Text style={styles.privacyTitle}>Privacidade à séria</Text>
          <Text style={styles.privacyText}>
            O teu número serve apenas para entrar na conta. Nomes completos e contactos nunca são mostrados nas
            boleias, na pesquisa nem no chat privado.
          </Text>
        </View>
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
    flexGrow: 1,
  },
  hero: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xxl,
    marginBottom: theme.spacing.lg,
    overflow: "hidden",
  },
  heroGlow: {
    position: "absolute",
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: theme.colors.primary,
    opacity: 0.22,
    right: -64,
    top: -78,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, marginBottom: theme.spacing.xl },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: theme.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMarkText: { color: theme.colors.onPrimary, fontSize: 18, fontWeight: "900" },
  brandName: { color: theme.colors.onPrimary, fontSize: 17, fontWeight: "800" },
  heroEyebrow: { ...theme.typography.caption, color: theme.colors.accent, marginBottom: theme.spacing.sm },
  heroTitle: { ...theme.typography.display, color: theme.colors.onPrimary },
  heroSubtitle: { ...theme.typography.body, color: theme.colors.primarySoft, marginTop: theme.spacing.sm, maxWidth: 320 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xl,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  notice: {
    ...theme.typography.smallStrong,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  info: {
    ...theme.typography.small,
    color: theme.colors.primaryDark,
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  otpActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.lg,
  },
  otpActionButton: { flexGrow: 1 },
  linkButton: { paddingVertical: theme.spacing.sm, paddingHorizontal: theme.spacing.sm },
  linkText: { ...theme.typography.smallStrong, color: theme.colors.primary },
  pressed: { opacity: 0.75 },
  privacyCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
  },
  privacyTitle: { ...theme.typography.smallStrong, color: theme.colors.primaryDark, marginBottom: theme.spacing.xs },
  privacyText: { ...theme.typography.small, fontSize: 12 },
});
