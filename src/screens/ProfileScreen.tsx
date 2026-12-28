import React from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { mediaUrl } from "../api";
import { AvatarVerified } from "../components/AvatarVerified";
import { PrimaryButton } from "../components/PrimaryButton";
import { ScreenHeader } from "../components/ScreenHeader";
import type { User, Vehicle } from "../domain/carpooling";
import { formatDepartureDate, formatRating } from "../format";
import { GENDER_LABEL, ROLE_LABEL, VERIFICATION_STATUS_LABEL, rejectionReasonLabel } from "../labels";
import { theme } from "../theme";

export interface ProfileScreenProps {
  user: User;
  vehicle: Vehicle | null;
  isAdmin: boolean;
  pendingVerificationsCount: number;
  loggingOut?: boolean;
  onOpenMyRides: () => void;
  onEditProfile: () => void;
  onOpenVerification: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

function VerifyLine({ label, done }: { label: string; done: boolean }) {
  return (
    <View style={styles.verifyLine}>
      <View style={[styles.verifyCheck, done && styles.verifyCheckDone]}>
        <Text style={[styles.verifyCheckText, done && styles.verifyCheckTextDone]}>{done ? "✓" : "·"}</Text>
      </View>
      <Text style={styles.verifyLineText}>{label}</Text>
      <Text style={[styles.verifyDoneText, done ? styles.verifyDoneTextOk : undefined]}>{done ? "Confirmado" : "Pendente"}</Text>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

export function ProfileScreen({
  user,
  vehicle,
  isAdmin,
  pendingVerificationsCount,
  loggingOut = false,
  onOpenMyRides,
  onEditProfile,
  onOpenVerification,
  onOpenAdmin,
  onLogout,
}: ProfileScreenProps) {
  const verification = user.verification;
  const approved = verification.status === "approved";
  const statusSoft =
    verification.status === "approved" || verification.status === "pending"
      ? verification.status === "approved"
        ? styles.statusApproved
        : styles.statusPending
      : styles.statusProblem;
  const statusTextStyle =
    verification.status === "approved"
      ? styles.statusTextApproved
      : verification.status === "pending"
        ? styles.statusTextPending
        : styles.statusTextProblem;

  let ctaLabel = "";
  if (verification.status === "not_submitted") ctaLabel = "Submeter verificação";
  else if (verification.status === "rejected") ctaLabel = "Corrigir e submeter novamente";
  else if (verification.status === "expired") ctaLabel = "Renovar verificação";
  else if (verification.status === "approved" && verification.level === "passenger" && user.role === "both") ctaLabel = "Pedir verificação de motorista";

  const rejection = verification.status === "rejected" ? rejectionReasonLabel(verification.rejection_reason) : "";

  return (
    <View style={styles.root}>
      <ScreenHeader title="Perfil" subtitle="A tua conta e verificação" />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.profileCard}>
          <AvatarVerified
            profile={{
              photo_url: user.photo_url,
              rating_avg: user.rating_avg,
              trips_completed: user.trips_completed,
              is_verified: approved,
            }}
            size={theme.sizes.avatarXl}
            showRating={false}
          />
          <Text style={styles.name}>{user.full_name}</Text>
          <Text style={styles.phone}>{user.phone ? `Telemóvel: ${user.phone}` : "Telemóvel por adicionar"}</Text>
          <Text style={styles.identity}>
            {ROLE_LABEL[user.role]} · {GENDER_LABEL[user.gender]}
          </Text>
          <View style={styles.statsRow}>
            <Text style={styles.rating}>★ {formatRating(user.rating_avg)}</Text>
            <Text style={styles.trips}>{user.trips_completed} viagens concluídas</Text>
          </View>
          <View style={[styles.statusPill, statusSoft]}>
            <Text style={[styles.statusText, statusTextStyle]}>{VERIFICATION_STATUS_LABEL[verification.status]}</Text>
          </View>
        </View>

        <View style={styles.actions}>
          <PrimaryButton label="Editar perfil" variant="outline" icon="✎" onPress={onEditProfile} style={styles.actionGrow} />
          <PrimaryButton label="As minhas boleias" variant="outline" icon="▤" onPress={onOpenMyRides} style={styles.actionGrow} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Estado da verificação</Text>
          <View style={[styles.statusPill, styles.statusPillInline, statusSoft]}>
            <Text style={[styles.statusText, statusTextStyle]}>{VERIFICATION_STATUS_LABEL[verification.status]}</Text>
          </View>
          {verification.status === "rejected" ? (
            <View style={styles.rejectionBanner}>
              <Text style={styles.rejectionTitle}>Pedido rejeitado</Text>
              <Text style={styles.rejectionText}>
                {rejection ? `Motivo: ${rejection}.` : "Os documentos não foram aceites."} Corrige e submete novamente.
              </Text>
            </View>
          ) : null}
          {verification.status === "pending" ? (
            <Text style={styles.infoNote}>
              A equipa da A Boleia está a rever os teus documentos. A decisão aparece aqui automaticamente.
            </Text>
          ) : null}
          {approved && verification.expires_at ? (
            <Text style={styles.expiry}>Válida até {formatDepartureDate(verification.expires_at)}</Text>
          ) : null}
          {verification.status === "expired" && verification.expires_at ? (
            <Text style={styles.expiry}>Expirou em {formatDepartureDate(verification.expires_at)}.</Text>
          ) : null}
          <View style={styles.verifyList}>
            <VerifyLine label="Email confirmado" done={user.email_verified} />
            <VerifyLine label="Telefone confirmado" done={user.phone_verified} />
            <VerifyLine label="Bilhete de Identidade" done={verification.bi_verified} />
            <VerifyLine label="Selfie e foto de perfil" done={verification.selfie_verified} />
            <VerifyLine label="Carta de condução" done={verification.license_verified} />
            <VerifyLine label="Documento do veículo" done={verification.vehicle_doc_verified} />
          </View>
          {ctaLabel ? (
            <PrimaryButton
              label={ctaLabel}
              icon="✓"
              onPress={onOpenVerification}
              style={styles.verificationButton}
            />
          ) : null}
        </View>

        {vehicle ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>O meu veículo</Text>
            <Image source={{ uri: mediaUrl(vehicle.photo_url) }} style={styles.vehiclePhoto} />
            <View style={styles.vehicleTop}>
              <View style={styles.vehicleCopy}>
                <Text style={styles.vehicleName}>{vehicle.brand} {vehicle.model}</Text>
                <Text style={styles.vehicleMeta}>{vehicle.year} · {vehicle.color}</Text>
              </View>
              <View style={styles.plate}>
                <Text style={styles.plateText}>{vehicle.plate}</Text>
              </View>
            </View>
            <InfoRow label="Tipo" value={vehicle.type === "car" ? "Carro" : "Mota"} />
            <InfoRow label="Lugares" value={`${vehicle.seats_total} lugares`} />
            <InfoRow label="Ar condicionado" value={vehicle.has_ac ? "Sim" : "Não"} />
          </View>
        ) : null}

        {isAdmin ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Administração</Text>
            <Text style={styles.adminText}>
              {pendingVerificationsCount === 0
                ? "Não há pedidos de verificação pendentes."
                : `${pendingVerificationsCount} ${pendingVerificationsCount === 1 ? "pedido de verificação pendente" : "pedidos de verificação pendentes"} para rever.`}
            </Text>
            <PrimaryButton label="Rever verificações" icon="🛡" variant="soft" onPress={onOpenAdmin} />
          </View>
        ) : null}

        <PrimaryButton
          label={loggingOut ? "A terminar sessão..." : "Terminar sessão"}
          variant="outline"
          onPress={onLogout}
          disabled={loggingOut}
        />
        <Text style={styles.footnote}>
          O teu nome completo, telefone e documentos são privados. Nas boleias e no chat só aparecem a foto, a
          avaliação e as viagens concluídas.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  page: { padding: theme.spacing.xl, paddingBottom: theme.spacing.xxxl, width: "100%", maxWidth: theme.sizes.screenMaxWidth, alignSelf: "center", gap: theme.spacing.lg },
  profileCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.xxl,
    alignItems: "center",
    ...theme.shadows.card,
  },
  name: { ...theme.typography.title, fontSize: 22, marginTop: theme.spacing.lg, textAlign: "center" },
  phone: { ...theme.typography.bodyStrong, color: theme.colors.primaryDark, marginTop: theme.spacing.xs },
  identity: { ...theme.typography.small, marginTop: theme.spacing.xs, textAlign: "center" },
  statsRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "center", gap: theme.spacing.md, marginTop: theme.spacing.md },
  rating: { ...theme.typography.section },
  trips: { ...theme.typography.small },
  statusPill: {
    marginTop: theme.spacing.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radius.pill,
  },
  statusPillInline: { alignSelf: "flex-start", marginTop: 0, marginBottom: theme.spacing.md },
  statusApproved: { backgroundColor: theme.colors.primarySoft },
  statusPending: { backgroundColor: theme.colors.accentSoft },
  statusProblem: { backgroundColor: theme.colors.dangerSoft },
  statusText: { ...theme.typography.smallStrong },
  statusTextApproved: { color: theme.colors.primary },
  statusTextPending: { color: theme.colors.text },
  statusTextProblem: { color: theme.colors.danger },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.md },
  actionGrow: { flexGrow: 1, flexBasis: 160 },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radius.card,
    padding: theme.spacing.lg,
    ...theme.shadows.card,
  },
  cardTitle: { ...theme.typography.section, marginBottom: theme.spacing.lg },
  rejectionBanner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  rejectionTitle: { ...theme.typography.smallStrong, color: theme.colors.danger },
  rejectionText: { ...theme.typography.small, color: theme.colors.text, marginTop: 2 },
  infoNote: {
    ...theme.typography.small,
    backgroundColor: theme.colors.primarySoft,
    color: theme.colors.primaryDark,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  vehiclePhoto: { width: "100%", height: 170, borderRadius: theme.radius.md, backgroundColor: theme.colors.primarySoft, marginBottom: theme.spacing.lg },
  vehicleTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.md, marginBottom: theme.spacing.md },
  vehicleCopy: { flex: 1 },
  vehicleName: { ...theme.typography.section, fontSize: 17 },
  vehicleMeta: { ...theme.typography.small, marginTop: 2 },
  plate: { backgroundColor: theme.colors.primaryDark, borderRadius: theme.radius.sm, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm },
  plateText: { color: theme.colors.onPrimary, fontWeight: "800", fontSize: 13, letterSpacing: 1 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: theme.spacing.sm, borderTopWidth: 1, borderTopColor: theme.colors.border },
  infoLabel: { ...theme.typography.small },
  infoValue: { ...theme.typography.smallStrong },
  expiry: { ...theme.typography.small, marginBottom: theme.spacing.md },
  verifyList: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  verifyLine: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  verifyCheck: { width: 24, height: 24, borderRadius: theme.radius.avatar, backgroundColor: theme.colors.background, alignItems: "center", justifyContent: "center" },
  verifyCheckDone: { backgroundColor: theme.colors.primarySoft },
  verifyCheckText: { fontSize: 13, fontWeight: "900", color: theme.colors.textMuted },
  verifyCheckTextDone: { color: theme.colors.primary },
  verifyLineText: { ...theme.typography.body, flex: 1 },
  verifyDoneText: { ...theme.typography.small, fontSize: 12 },
  verifyDoneTextOk: { color: theme.colors.primary, fontWeight: "700" },
  verificationButton: { marginTop: theme.spacing.lg },
  adminText: { ...theme.typography.small, marginBottom: theme.spacing.md },
  footnote: { ...theme.typography.small, fontSize: 12, textAlign: "center" },
});
