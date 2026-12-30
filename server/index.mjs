import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { createApp } from "./app.mjs";
import { openDb } from "./db.mjs";
import { createOsmGeo } from "./geo.mjs";
import { expireStaleRides } from "./model.mjs";
import { createSmsSender } from "./sms.mjs";
import { createEmailSender } from "./email.mjs";
import { createUploads } from "./uploads.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");

const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || "0.0.0.0",
  dbPath: process.env.DB_PATH || path.join(rootDir, "data", "a-boleia.db"),
  uploadsDir: process.env.UPLOADS_DIR || path.join(rootDir, "uploads"),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""),
  corsOrigin: process.env.CORS_ORIGIN || "*",
  smsWebhookUrl: process.env.SMS_WEBHOOK_URL || "",
  smsWebhookToken: process.env.SMS_WEBHOOK_TOKEN || "",
  brevoApiKey: process.env.BREVO_API_KEY || "",
  brevoSender: process.env.BREVO_SMS_SENDER || "",
  brevoEmailSender: process.env.BREVO_EMAIL_SENDER || "",
  brevoEmailSenderName: process.env.BREVO_EMAIL_SENDER_NAME || "A Boleia",
  kambaApiKey: process.env.KAMBASMS_API_KEY || "",
  easySendSmsApiKey: process.env.EASYSENDSMS_API_KEY || "",
  easySendSmsSender: process.env.EASYSENDSMS_SENDER || "",
  nominatimUserAgent:
    process.env.NOMINATIM_USER_AGENT || "A Boleia/1.0 (https://aboleia.ao; suporte@aboleia.ao)",
  orsApiKey: (process.env.ORS_API_KEY || "").trim(),
  otpSecret: process.env.OTP_SECRET || "",
};

if (!config.otpSecret) {
  config.otpSecret = crypto.randomBytes(32).toString("hex");
  console.warn(
    "[config] OTP_SECRET não definido: a ser gerado um segredo temporário. Define OTP_SECRET em produção.",
  );
}

if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  console.warn(
    "[config] HTTPS_PROXY está definido mas NODE_USE_ENV_PROXY não: chamadas externas (mapas) podem falhar. Define NODE_USE_ENV_PROXY=1.",
  );
}

const db = openDb(config.dbPath);
const uploads = createUploads({ dir: config.uploadsDir });
const sms = createSmsSender({
  webhookUrl: config.smsWebhookUrl,
  webhookToken: config.smsWebhookToken,
  brevoApiKey: config.brevoApiKey,
  brevoSender: config.brevoSender,
  kambaApiKey: config.kambaApiKey,
  easySendSmsApiKey: config.easySendSmsApiKey,
  easySendSmsSender: config.easySendSmsSender,
  log: console.log,
});
const email = createEmailSender({
  apiKey: config.brevoApiKey,
  senderEmail: config.brevoEmailSender,
  senderName: config.brevoEmailSenderName,
  log: console.log,
});
const geo = createOsmGeo({
  db,
  userAgent: config.nominatimUserAgent,
  orsApiKey: config.orsApiKey,
});

if (!config.orsApiKey) {
  console.warn(
    "[config] ORS_API_KEY não definido: as rotas usam o OSRM público como fallback. Define ORS_API_KEY para usar o OpenRouteService.",
  );
}

if (!email.configured) {
  console.warn(
    "[config] Email OTP sem configuração (define BREVO_API_KEY e BREVO_EMAIL_SENDER): os códigos são impressos no log apenas em desenvolvimento.",
  );
}

const app = createApp({
  db,
  geo,
  sms,
  email,
  uploads,
  authSecret: config.otpSecret,
  corsOrigin: config.corsOrigin,
  publicBaseUrl: config.publicBaseUrl,
});

const server = http.createServer(app);

const expiryTimer = setInterval(() => {
  try {
    const count = expireStaleRides(db);
    if (count > 0) console.log(`[rides] ${count} boleia(s) expirada(s).`);
  } catch (error) {
    console.error("[rides] falha ao expirar boleias:", error);
  }
}, 60_000);
expiryTimer.unref();

server.listen(config.port, config.host, () => {
  console.log(`A Boleia API a ouvir em http://localhost:${config.port}`);
  console.log(`Base de dados: ${config.dbPath}`);
  console.log(`Uploads: ${config.uploadsDir}`);
});

function shutdown() {
  clearInterval(expiryTimer);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
