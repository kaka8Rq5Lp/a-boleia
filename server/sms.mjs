/**
 * SMS delivery for OTP codes.
 *
 * Production options:
 *  - Brevo transactional SMS API (BREVO_API_KEY + optional BREVO_SMS_SENDER)
 *  - Generic webhook (SMS_WEBHOOK_URL + optional SMS_WEBHOOK_TOKEN): receives POST JSON { to, message }
 *    and must return 2xx on success.
 * Development: when neither is configured the code is written to the server log instead
 * of being sent (never returned by the API).
 */
const BREVO_SMS_URL = "https://api.brevo.com/v3/transactionalSMS/sms";

export function createSmsSender({
  webhookUrl = "",
  webhookToken = "",
  brevoApiKey = "",
  brevoSender = "",
  log = console.log,
} = {}) {
  const codeMessage = (code) =>
    `A Boleia: o teu codigo de verificacao e ${code}. Valido por 10 minutos. Nao partilhes este codigo.`;
  const sender = brevoSender.trim() || "ABoleia";

  async function sendWebhook(phone, message) {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(webhookToken ? { Authorization: `Bearer ${webhookToken}` } : {}),
      },
      body: JSON.stringify({ to: phone, message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`gateway SMS respondeu ${response.status}${body ? `: ${body.slice(0, 120)}` : ""}`);
    }
  }

  async function sendBrevo(phone, message) {
    const response = await fetch(BREVO_SMS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "api-key": brevoApiKey,
      },
      body: JSON.stringify({ sender, recipient: phone, content: message, type: "transactional" }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Brevo SMS respondeu ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    }
  }

  return {
    configured: Boolean(webhookUrl || brevoApiKey),
    async sendOtp(phone, code) {
      const message = codeMessage(code);
      if (webhookUrl) return sendWebhook(phone, message);
      if (brevoApiKey) return sendBrevo(phone, message);
      log(`[SMS] gateway não configurado — código OTP para ${phone}: ${code}`);
    },
  };
}
