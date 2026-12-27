/**
 * SMS delivery for OTP codes.
 *
 * Production: point SMS_WEBHOOK_URL at your SMS gateway (or a small relay to your provider).
 * The gateway receives POST JSON { to, message } and must return 2xx on success.
 * Development: when SMS_WEBHOOK_URL is not set the code is written to the server log instead
 * of being sent (never returned by the API).
 */
export function createSmsSender({ webhookUrl = "", webhookToken = "", log = console.log } = {}) {
  const codeMessage = (code) =>
    `A Boleia: o teu codigo de verificacao e ${code}. Valido por 10 minutos. Nao partilhes este codigo.`;

  return {
    configured: Boolean(webhookUrl),
    async sendOtp(phone, code) {
      const message = codeMessage(code);
      if (!webhookUrl) {
        log(`[SMS] gateway não configurado — código OTP para ${phone}: ${code}`);
        return;
      }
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
    },
  };
}
