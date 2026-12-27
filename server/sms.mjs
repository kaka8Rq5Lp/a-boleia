/**
 * SMS delivery for OTP codes.
 *
 * Providers (first configured wins, in this order):
 *  1. Generic webhook: SMS_WEBHOOK_URL (+ optional SMS_WEBHOOK_TOKEN) -> POST { to, message }
 *  2. KambaSMS (Angola): KAMBASMS_API_KEY -> POST https://api.kambasms.ao/messages/send
 *  3. EasySendSMS: EASYSENDSMS_API_KEY (+ optional EASYSENDSMS_SENDER) -> POST https://restapi.easysendsms.app/v1/rest/sms/send
 *  4. Brevo: BREVO_API_KEY (+ optional BREVO_SMS_SENDER) -> POST https://api.brevo.com/v3/transactionalSMS/sms
 *
 * Development: when none is configured the code is written to the server log instead
 * of being sent (never returned by the API).
 */
import crypto from "node:crypto";

const BREVO_SMS_URL = "https://api.brevo.com/v3/transactionalSMS/sms";
const KAMBA_SMS_URL = "https://api.kambasms.ao/messages/send";
const EASYSENDSMS_URL = "https://restapi.easysendsms.app/v1/rest/sms/send";

export function createSmsSender({
  webhookUrl = "",
  webhookToken = "",
  brevoApiKey = "",
  brevoSender = "",
  kambaApiKey = "",
  easySendSmsApiKey = "",
  easySendSmsSender = "",
  log = console.log,
} = {}) {
  const codeMessage = (code) =>
    `A Boleia: o teu codigo de verificacao e ${code}. Valido por 10 minutos. Nao partilhes este codigo.`;
  const brevoFrom = brevoSender.trim() || "ABoleia";
  const easyFrom = easySendSmsSender.trim() || "ABoleia";

  async function postJson(provider, url, headers, payload) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`${provider} respondeu ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    }
  }

  async function sendWebhook(phone, message) {
    await postJson(
      "gateway SMS",
      webhookUrl,
      webhookToken ? { Authorization: `Bearer ${webhookToken}` } : {},
      { to: phone, message },
    );
  }

  async function sendKamba(phone, message) {
    await postJson(
      "KambaSMS",
      KAMBA_SMS_URL,
      { "X-API-Key": kambaApiKey, "Idempotency-Key": crypto.randomUUID() },
      { to: phone, text: message },
    );
  }

  async function sendEasySendSms(phone, message) {
    await postJson(
      "EasySendSMS",
      EASYSENDSMS_URL,
      { apikey: easySendSmsApiKey },
      { from: easyFrom, to: phone.replace(/^\+/, ""), text: message, type: "0" },
    );
  }

  async function sendBrevo(phone, message) {
    await postJson(
      "Brevo SMS",
      BREVO_SMS_URL,
      { "api-key": brevoApiKey },
      { sender: brevoFrom, recipient: phone, content: message, type: "transactional" },
    );
  }

  return {
    configured: Boolean(webhookUrl || kambaApiKey || easySendSmsApiKey || brevoApiKey),
    async sendOtp(phone, code) {
      const message = codeMessage(code);
      if (webhookUrl) return sendWebhook(phone, message);
      if (kambaApiKey) return sendKamba(phone, message);
      if (easySendSmsApiKey) return sendEasySendSms(phone, message);
      if (brevoApiKey) return sendBrevo(phone, message);
      log(`[SMS] gateway não configurado — código OTP para ${phone}: ${code}`);
    },
  };
}
