import type {
  Gender,
  PaymentMethod,
  PaymentStatus,
  RejectionReason,
  UserRole,
  VerificationStatus,
} from "./domain/carpooling";

export const REJECTION_REASON_OPTIONS: { value: NonNullable<RejectionReason>; label: string }[] = [
  { value: "bi_photo_blurry", label: "Foto do BI desfocada ou ilegível" },
  { value: "selfie_mismatch", label: "A selfie não corresponde à foto do BI" },
  { value: "license_expired", label: "Carta de condução inválida ou expirada" },
  { value: "vehicle_doc_invalid", label: "Documento do veículo inválido" },
  { value: "name_mismatch", label: "Nome do perfil não corresponde ao documento" },
];

export function rejectionReasonLabel(reason: RejectionReason): string {
  if (!reason) return "";
  return REJECTION_REASON_OPTIONS.find((option) => option.value === reason)?.label ?? reason;
}

export const VERIFICATION_STATUS_LABEL: Record<VerificationStatus, string> = {
  not_submitted: "Verificação não submetida",
  pending: "Verificação em análise",
  approved: "Verificação aprovada",
  rejected: "Verificação rejeitada",
  expired: "Verificação expirada",
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Dinheiro ao motorista",
  transfer: "Transferência bancária",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "Pendente",
  paid: "Pago",
  refunded: "A reembolsar",
  failed: "Não cobrado",
};

export const ROLE_LABEL: Record<UserRole, string> = {
  passenger: "Passageiro",
  driver: "Motorista",
  both: "Passageiro e motorista",
};

export const GENDER_LABEL: Record<Gender, string> = {
  male: "Masculino",
  female: "Feminino",
};
