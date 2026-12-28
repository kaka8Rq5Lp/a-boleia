const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";

/** Transactional email delivery for sign-in codes. */
export function createEmailSender({
  apiKey = "",
  senderEmail = "",
  senderName = "A Boleia",
  log = console.log,
  allowDevelopmentLog = process.env.NODE_ENV !== "production" && process.env.RENDER !== "true",
} = {}) {
  const configured = Boolean(apiKey && senderEmail);

  return {
    configured,
    async sendOtp(to, code) {
      const text = `O teu código de acesso à A Boleia é ${code}. É válido por 10 minutos. Não partilhes este código.`;
      if (!configured) {
        if (!allowDevelopmentLog) throw new Error("Email OTP não configurado para produção.");
        log(`[EMAIL] gateway não configurado — código OTP para ${to}: ${code}`);
        return;
      }
      const response = await fetch(BREVO_EMAIL_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "api-key": apiKey },
        body: JSON.stringify({
          sender: { email: senderEmail, name: senderName },
          to: [{ email: to }],
          subject: "O teu código de acesso à A Boleia",
          textContent: text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Brevo Email respondeu ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
      }
    },
  };
}
