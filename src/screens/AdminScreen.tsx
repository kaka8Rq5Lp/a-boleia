import React, { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { PendingVerification, RejectionReason } from "../domain/carpooling";
import { errorMessage, mediaUrl } from "../api";
import { REJECTION_REASON_OPTIONS, rejectionReasonLabel } from "../labels";
import { EmptyState } from "../components/EmptyState";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import { formatDepartureDate, formatDepartureTime } from "../format";
import { theme } from "../theme";

type RejectionCode = NonNullable<RejectionReason>;

export interface AdminScreenProps {
  verifications: PendingVerification[];
  onBack: () => void;
  onReview: (verificationId: string, action: "approve" | "reject", reason?: RejectionCode) => Promise<string | null>;
}

function DocumentImage({ label, url }: { label: string; url: string | null }) {
  if (!url) return null;
  return (
    <View style={styles.docBox}>
      <Text style={styles.docLabel}>{label}</Text>
      <Image source={{ uri: mediaUrl(url) }} style={styles.docImage} resizeMode="contain" />
    </View>
  );
}

export function AdminScreen({ verifications, onBack, onReview }: AdminScreenProps) {
  const [reasons, setReasons] = useState<Record<string, RejectionCode>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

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

  return (
    <View style={styles.root}>
      <ScreenHeader title="Administração" subtitle="Revisão de verificações" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.page}>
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
                            setReasons((current) => ({ ...current, [verification.verification_id]: option.value }))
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
  count: { ...theme.typography.smallStrong, marginBottom: theme.spacing.md },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    ...theme.shadows.card,
  },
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
  levelPassenger: { backgroundColor: theme.colors.primarySoft },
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
    gap: theme.spacing.md,
    marginTop: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  actionButton: { flex: 1 },
  reasonHint: { ...theme.typography.small, fontSize: 11, marginTop: theme.spacing.sm },
});
