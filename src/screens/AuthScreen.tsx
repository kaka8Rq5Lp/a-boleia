import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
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

export function AuthScreen({ notice = "", onAuthenticated }: AuthScreenProps) {
  const { width } = useWindowDimensions();
  const desktop = Platform.OS === "web" && width >= 900;
  const androidBrowser =
    Platform.OS === "web" && typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
  const [step, setStep] = useState<"email" | "otp">("email");
  const [email, setEmail] = useState("");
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
  const normalizedEmail = email.trim().toLowerCase();
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);

  const requestOtp = async (resend = false) => {
    if (busy) return;
    setError("");
    setInfo("");
    if (!emailValid) {
      setError("Indica um endereço de email válido.");
      return;
    }
    if (resend && remainingSeconds > 0) return;
    setBusy(true);
    try {
      const result = await api.post<OtpRequestResult>("/api/auth/request-email-otp", { email: normalizedEmail });
      setStep("otp");
      setCode("");
      setInfo(
        `Código enviado para ${normalizedEmail}. Válido durante ${Math.round(result.expires_in_seconds / 60)} minutos.`,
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
      setError("Introduz os 6 dígitos do código que recebeste por email.");
      return;
    }
    setBusy(true);
    try {
      const result = await api.post<AuthSessionResponse>("/api/auth/verify-email-otp", {
        email: normalizedEmail,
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
    setStep("email");
    setCode("");
    setError("");
    setInfo("");
    setCooldownUntil(0);
  };

  const privacyCard = (
    <View style={styles.privacyCard}>
      <Text style={styles.privacyTitle}>Privacidade à séria</Text>
      <Text style={styles.privacyText}>
        O teu email serve para entrar na conta. Nomes completos e contactos nunca são mostrados nas
        boleias, na pesquisa nem no chat privado.
      </Text>
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[styles.page, desktop && styles.desktopPage]} keyboardShouldPersistTaps="handled">
        <View style={[styles.heroColumn, desktop && styles.desktopColumn]}>
          <View style={[styles.hero, desktop && styles.desktopHero]}>
            <View style={styles.heroGlow} />
            <View style={styles.brandRow}>
              <View style={styles.brandMark}>
                <Text style={styles.brandMarkText}>B</Text>
              </View>
              <Text style={styles.brandName}>A Boleia</Text>
            </View>
            <Text style={styles.heroEyebrow}>BOLEIA PARTILHADA · ANGOLA</Text>
            <Text style={[styles.heroTitle, desktop && styles.desktopHeroTitle]}>
              {step === "email" ? "Entra com o teu email" : "Confirma o teu código"}
            </Text>
            <Text style={styles.heroSubtitle}>
              {step === "email"
                ? "Vais receber um código de 6 dígitos por email. Não precisas de palavra-passe."
                : "Introduz o código que enviámos por email para entrares na tua conta."}
            </Text>
          </View>
          {desktop ? privacyCard : null}
        </View>

        <View style={[styles.formColumn, desktop && styles.desktopColumn]}>
          <View style={[styles.card, desktop && styles.desktopCard]}>
            {notice && step === "email" ? <Text style={styles.notice}>{notice}</Text> : null}

            {step === "email" ? (
              <>
                <TextInputField
                  label="Endereço de email"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text.slice(0, 254));
                    if (error) setError("");
                  }}
                  placeholder="nome@exemplo.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  maxLength={254}
                  hint="O código de acesso será enviado para este endereço."
                  error={error || undefined}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    void requestOtp(false);
                  }}
                />
                <PrimaryButton
                  label={busy ? "A enviar código..." : "Receber código por email"}
                  icon="✉"
                  onPress={() => {
                    void requestOtp(false);
                  }}
                  disabled={busy || !emailValid}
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
                  autoComplete="one-time-code"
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
                    accessibilityLabel="Usar outro email"
                    onPress={changeNumber}
                    disabled={busy}
                    style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.linkText}>Usar outro email</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>

          {!desktop ? privacyCard : null}
          {androidBrowser ? (
            <View style={styles.installCard}>
              <Text style={styles.installTitle}>Instala a app A Boleia</Text>
              <Text style={styles.installText}>Descarrega a aplicação Android para abrir a Boleia como uma app.</Text>
              <Pressable
                accessibilityRole="link"
                onPress={() => {
                  if (typeof window !== "undefined") window.location.assign("/download/android");
                }}
                style={({ pressed }) => [styles.installButton, pressed && styles.pressed]}
              >
                <Text style={styles.installButtonText}>Descarregar app Android</Text>
              </Pressable>
            </View>
          ) : null}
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
  desktopPage: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    maxWidth: 1120,
    paddingHorizontal: 48,
    paddingVertical: 48,
    gap: 32,
  },
  heroColumn: { width: "100%" },
  formColumn: { width: "100%" },
  desktopColumn: { flex: 1, maxWidth: 500 },
  hero: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xxl,
    marginBottom: theme.spacing.lg,
    overflow: "hidden",
  },
  desktopHero: { minHeight: 340, justifyContent: "center", padding: 40, marginBottom: 16 },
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
  desktopHeroTitle: { fontSize: 38, lineHeight: 46 },
  heroSubtitle: { ...theme.typography.body, color: theme.colors.primarySoft, marginTop: theme.spacing.sm, maxWidth: 320 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xl,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
  desktopCard: { marginBottom: 16 },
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
  installCard: {
    backgroundColor: theme.colors.primaryDark,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  installTitle: { ...theme.typography.smallStrong, color: theme.colors.onPrimary, marginBottom: theme.spacing.xs },
  installText: { ...theme.typography.small, color: theme.colors.primarySoft, marginBottom: theme.spacing.md },
  installButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
  },
  installButtonText: { ...theme.typography.smallStrong, color: theme.colors.onPrimary },
});
