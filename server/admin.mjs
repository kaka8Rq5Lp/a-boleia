import { angolaIso } from "../src/format.ts";
import { conflict, notFound, unprocessable } from "./errors.mjs";
import { inTransaction } from "./db.mjs";
import { nowIso } from "./model.mjs";

export const VERIFICATION_REJECTION_REASONS = [
  "bi_photo_blurry",
  "selfie_mismatch",
  "license_expired",
  "vehicle_doc_invalid",
  "name_mismatch",
];

export const VERIFICATION_VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;

/** Approves or rejects a pending verification submission (shared by API and CLI). */
export function reviewVerification(db, { verificationId, action, reason = null, reviewerId }) {
  if (action !== "approve" && action !== "reject") {
    throw unprocessable("Ação inválida. Usa approve ou reject.", "invalid_action");
  }
  const verification = db
    .prepare("SELECT * FROM verifications WHERE verification_id = ?")
    .get(verificationId);
  if (!verification) throw notFound("Pedido de verificação não encontrado.", "verification_not_found");
  if (verification.status !== "pending") throw conflict("Este pedido já foi revisto.", "verification_reviewed");

  const stamp = nowIso();
  if (action === "approve") {
    const expiresAt = angolaIso(new Date(Date.now() + VERIFICATION_VALIDITY_MS));
    const isDriver = verification.level === "driver";
    inTransaction(db, () => {
      db.prepare(
        `UPDATE verifications SET status = 'approved', rejection_reason = NULL,
           reviewed_at = ?, reviewed_by = ?, expires_at = ? WHERE verification_id = ?`,
      ).run(stamp, reviewerId ?? null, expiresAt, verificationId);
      db.prepare(
        `UPDATE users SET verification_status = 'approved', verification_approved_at = ?,
           verification_expires_at = ?, bi_verified = 1, selfie_verified = 1,
           license_verified = ?, vehicle_doc_verified = ?, verification_rejection_reason = NULL,
           updated_at = ? WHERE user_id = ?`,
      ).run(stamp, expiresAt, isDriver ? 1 : 0, isDriver ? 1 : 0, stamp, verification.user_id);
    });
    return { ok: true, status: "approved", expires_at: expiresAt };
  }

  if (reason !== null && !VERIFICATION_REJECTION_REASONS.includes(reason)) {
    throw unprocessable("Motivo de rejeição inválido.", "invalid_rejection_reason");
  }
  inTransaction(db, () => {
    db.prepare(
      `UPDATE verifications SET status = 'rejected', rejection_reason = ?,
         reviewed_at = ?, reviewed_by = ?, expires_at = NULL WHERE verification_id = ?`,
    ).run(reason, stamp, reviewerId ?? null, verificationId);
    db.prepare(
      `UPDATE users SET verification_status = 'rejected', verification_rejection_reason = ?,
         bi_verified = 0, selfie_verified = 0, license_verified = 0, vehicle_doc_verified = 0,
         verification_approved_at = NULL, verification_expires_at = NULL, updated_at = ?
       WHERE user_id = ?`,
    ).run(reason, stamp, verification.user_id);
  });
  return { ok: true, status: "rejected", reason };
}
