import crypto from "node:crypto";
import { angolaIso } from "../src/format.ts";
import { badRequest, tooManyRequests, upstreamError } from "./errors.mjs";
import { id, nowIso } from "./model.mjs";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_PER_WINDOW = 5;
export const OTP_WINDOW_MS = 60 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Accepts Angolan mobile numbers in local or international form and normalises to +2449XXXXXXXX. */
export function normalizePhone(input) {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\D/g, "");
  let local = digits;
  if (local.startsWith("00244")) local = local.slice(5);
  else if (local.startsWith("244")) local = local.slice(3);
  else if (local.startsWith("0")) local = local.slice(1);
  if (!/^9\d{8}$/.test(local)) return null;
  return `+244${local}`;
}

const sha256Hex = (value) => crypto.createHash("sha256").update(value).digest("hex");

export function normalizeEmail(input) {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function createAuth({ db, sms, email, secret }) {
  const hashCode = (phone, code) => crypto.createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");
  const hashEmailCode = (address, code) => crypto.createHmac("sha256", secret).update(`${address}:${code}`).digest("hex");

  const auth = {
    normalizePhone,

    async requestOtp(rawPhone) {
      const phone = normalizePhone(rawPhone);
      if (!phone) throw badRequest("Número inválido. Usa um telemóvel angolano, por exemplo 923 000 001.", "invalid_phone");

      const now = Date.now();
      const existing = db.prepare("SELECT * FROM otp_codes WHERE phone = ?").get(phone);
      let sendCount = 1;
      let windowStartedAt = angolaIso(new Date(now));

      if (existing) {
        const lastSent = Date.parse(existing.last_sent_at);
        if (Number.isFinite(lastSent) && now - lastSent < OTP_RESEND_COOLDOWN_MS) {
          const wait = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastSent)) / 1000);
          throw tooManyRequests(`Aguarda ${wait} segundos antes de pedir um novo código.`, "otp_cooldown");
        }
        const windowStart = Date.parse(existing.window_started_at);
        if (Number.isFinite(windowStart) && now - windowStart < OTP_WINDOW_MS) {
          if (existing.send_count >= OTP_MAX_PER_WINDOW) {
            throw tooManyRequests("Demasiados pedidos de código. Tenta novamente dentro de uma hora.", "otp_rate_limited");
          }
          sendCount = existing.send_count + 1;
          windowStartedAt = existing.window_started_at;
        }
      }

      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
      try {
        await sms.sendOtp(phone, code);
      } catch (error) {
        console.error("[auth] falha ao enviar SMS:", error instanceof Error ? error.message : error);
        throw upstreamError("Não foi possível enviar o SMS neste momento. Tenta novamente.", "sms_failed");
      }

      const stamp = nowIso();
      const expiresAt = angolaIso(new Date(now + OTP_TTL_MS));
      db.prepare(
        `INSERT INTO otp_codes (phone, code_hash, expires_at, attempts, created_at, last_sent_at, send_count, window_started_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)
         ON CONFLICT(phone) DO UPDATE SET
           code_hash = excluded.code_hash,
           expires_at = excluded.expires_at,
           attempts = 0,
           created_at = excluded.created_at,
           last_sent_at = excluded.last_sent_at,
           send_count = excluded.send_count,
           window_started_at = excluded.window_started_at`,
      ).run(phone, hashCode(phone, code), expiresAt, stamp, stamp, sendCount, windowStartedAt);

      return { expires_in_seconds: OTP_TTL_MS / 1000, resend_after_seconds: OTP_RESEND_COOLDOWN_MS / 1000 };
    },

    async requestEmailOtp(rawEmail) {
      const address = normalizeEmail(rawEmail);
      if (!address) throw badRequest("Indica um endereço de email válido.", "invalid_email");

      const now = Date.now();
      const existing = db.prepare("SELECT * FROM email_otp_codes WHERE email = ?").get(address);
      let sendCount = 1;
      let windowStartedAt = angolaIso(new Date(now));
      if (existing) {
        const lastSent = Date.parse(existing.last_sent_at);
        if (Number.isFinite(lastSent) && now - lastSent < OTP_RESEND_COOLDOWN_MS) {
          const wait = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastSent)) / 1000);
          throw tooManyRequests(`Aguarda ${wait} segundos antes de pedir um novo código.`, "otp_cooldown");
        }
        const windowStart = Date.parse(existing.window_started_at);
        if (Number.isFinite(windowStart) && now - windowStart < OTP_WINDOW_MS) {
          if (existing.send_count >= OTP_MAX_PER_WINDOW) {
            throw tooManyRequests("Demasiados pedidos de código. Tenta novamente dentro de uma hora.", "otp_rate_limited");
          }
          sendCount = existing.send_count + 1;
          windowStartedAt = existing.window_started_at;
        }
      }

      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
      try {
        await email.sendOtp(address, code);
      } catch (error) {
        console.error("[auth] falha ao enviar email:", error instanceof Error ? error.message : error);
        throw upstreamError("Não foi possível enviar o email neste momento. Tenta novamente.", "email_failed");
      }

      const stamp = nowIso();
      const expiresAt = angolaIso(new Date(now + OTP_TTL_MS));
      db.prepare(
        `INSERT INTO email_otp_codes (email, code_hash, expires_at, attempts, created_at, last_sent_at, send_count, window_started_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
           attempts = 0, created_at = excluded.created_at, last_sent_at = excluded.last_sent_at,
           send_count = excluded.send_count, window_started_at = excluded.window_started_at`,
      ).run(address, hashEmailCode(address, code), expiresAt, stamp, stamp, sendCount, windowStartedAt);
      return { expires_in_seconds: OTP_TTL_MS / 1000, resend_after_seconds: OTP_RESEND_COOLDOWN_MS / 1000 };
    },

    verifyEmailOtp(rawEmail, rawCode) {
      const address = normalizeEmail(rawEmail);
      if (!address) throw badRequest("Endereço de email inválido.", "invalid_email");
      const code = String(rawCode ?? "").trim();
      if (!/^\d{6}$/.test(code)) throw badRequest("Introduz o código de 6 dígitos que recebeste por email.", "invalid_code");
      const row = db.prepare("SELECT * FROM email_otp_codes WHERE email = ?").get(address);
      if (!row || Date.parse(row.expires_at) <= Date.now()) {
        if (row) db.prepare("DELETE FROM email_otp_codes WHERE email = ?").run(address);
        throw badRequest("O código expirou ou não existe. Pede um novo código.", "otp_expired");
      }
      const expected = Buffer.from(row.code_hash, "hex");
      const actual = Buffer.from(hashEmailCode(address, code), "hex");
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        const attempts = row.attempts + 1;
        if (attempts >= OTP_MAX_ATTEMPTS) {
          db.prepare("DELETE FROM email_otp_codes WHERE email = ?").run(address);
          throw badRequest("Demasiadas tentativas incorretas. Pede um novo código.", "otp_locked");
        }
        db.prepare("UPDATE email_otp_codes SET attempts = ? WHERE email = ?").run(attempts, address);
        throw badRequest("Código incorreto. Verifica e tenta novamente.", "otp_invalid");
      }

      db.prepare("DELETE FROM email_otp_codes WHERE email = ?").run(address);
      const stamp = nowIso();
      let user = db.prepare("SELECT * FROM users WHERE email = ?").get(address);
      let isNew = false;
      if (!user) {
        const userId = id("usr");
        db.prepare("INSERT INTO users (user_id, email, email_verified, created_at, updated_at) VALUES (?, ?, 1, ?, ?)")
          .run(userId, address, stamp, stamp);
        user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
        isNew = true;
      } else if (!user.email_verified) {
        db.prepare("UPDATE users SET email_verified = 1, updated_at = ? WHERE user_id = ?").run(stamp, user.user_id);
        user.email_verified = 1;
      }
      return { user_id: user.user_id, is_new: isNew };
    },

    verifyOtp(rawPhone, rawCode) {
      const phone = normalizePhone(rawPhone);
      if (!phone) throw badRequest("Número inválido.", "invalid_phone");
      const code = String(rawCode ?? "").trim();
      if (!/^\d{6}$/.test(code)) throw badRequest("Introduz o código de 6 dígitos que recebeste por SMS.", "invalid_code");

      const row = db.prepare("SELECT * FROM otp_codes WHERE phone = ?").get(phone);
      if (!row || Date.parse(row.expires_at) <= Date.now()) {
        if (row) db.prepare("DELETE FROM otp_codes WHERE phone = ?").run(phone);
        throw badRequest("O código expirou ou não existe. Pede um novo código.", "otp_expired");
      }

      const expected = Buffer.from(row.code_hash, "hex");
      const actual = Buffer.from(hashCode(phone, code), "hex");
      const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
      if (!matches) {
        const attempts = row.attempts + 1;
        if (attempts >= OTP_MAX_ATTEMPTS) {
          db.prepare("DELETE FROM otp_codes WHERE phone = ?").run(phone);
          throw badRequest("Demasiadas tentativas incorretas. Pede um novo código.", "otp_locked");
        }
        db.prepare("UPDATE otp_codes SET attempts = ? WHERE phone = ?").run(attempts, phone);
        throw badRequest("Código incorreto. Verifica e tenta novamente.", "otp_invalid");
      }

      db.prepare("DELETE FROM otp_codes WHERE phone = ?").run(phone);
      const stamp = nowIso();
      let user = db.prepare("SELECT * FROM users WHERE phone = ?").get(phone);
      let isNew = false;
      if (!user) {
        const userId = id("usr");
        db.prepare(
          `INSERT INTO users (user_id, phone, phone_verified, created_at, updated_at) VALUES (?, ?, 1, ?, ?)`,
        ).run(userId, phone, stamp, stamp);
        user = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
        isNew = true;
      } else if (!user.phone_verified) {
        db.prepare("UPDATE users SET phone_verified = 1, updated_at = ? WHERE user_id = ?").run(stamp, user.user_id);
      }
      return { user_id: user.user_id, is_new: isNew };
    },

    createSession(userId) {
      const token = crypto.randomBytes(32).toString("hex");
      const now = Date.now();
      db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso());
      db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
        sha256Hex(token),
        userId,
        angolaIso(new Date(now)),
        angolaIso(new Date(now + SESSION_TTL_MS)),
      );
      return token;
    },

    getUserByToken(token) {
      if (!token) return null;
      const row = db
        .prepare(
          `SELECT u.*, s.expires_at AS session_expires_at
           FROM sessions s JOIN users u ON u.user_id = s.user_id
           WHERE s.token_hash = ?`,
        )
        .get(sha256Hex(token));
      if (!row) return null;
      if (Date.parse(row.session_expires_at) <= Date.now()) {
        db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
        return null;
      }
      delete row.session_expires_at;
      return row;
    },

    revokeSession(token) {
      if (!token) return;
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256Hex(token));
    },
  };

  return auth;
}
