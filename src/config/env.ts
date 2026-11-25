import dotenv from "dotenv";

export type AppEnv = "development" | "production";

const appEnv: AppEnv =
  process.env.APP_ENV === "production" || process.env.NODE_ENV === "production"
    ? "production"
    : "development";

// Producción recibe las variables del orquestador (env_file en Docker, variables de Railway).
// Nunca carga un .env del disco: evita que un proceso productivo apunte a la base de desarrollo.
if (appEnv !== "production") {
  dotenv.config({ path: process.env.ENV_FILE ?? ".env" });
}

function required(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Falta la variable obligatoria ${name}`);
  return value.trim();
}

function truthy(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value === "1" || value.toLowerCase() === "true" || value.toLowerCase() === "yes";
}

const databaseUrl = required("DATABASE_URL");
const port = Number(process.env.PORT ?? 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT no es válido");

const publicOrigin = process.env.PUBLIC_ORIGIN?.trim().replace(/\/$/, "") ?? "";
const trustProxy = process.env.TRUST_PROXY?.trim() || (appEnv === "production" ? "" : "none");
if (!["none", "railway", "cloudflare"].includes(trustProxy)) {
  throw new Error("TRUST_PROXY debe ser none, railway o cloudflare");
}

if (appEnv === "production") {
  if (!trustProxy) throw new Error("Producción exige TRUST_PROXY");
  if (!/^https:\/\//.test(publicOrigin)) throw new Error("Producción exige PUBLIC_ORIGIN con https://");
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (url.port === "5440" || /(^|_)dev($|_)/.test(database)) {
    throw new Error("Producción no puede apuntar a una base de desarrollo");
  }
  if (truthy("SEED_ALLOW", false)) throw new Error("SEED_ALLOW no está permitido en producción");
}

if (!process.env.TZ) process.env.TZ = "America/Mexico_City";

const bodyLimit = Number(process.env.BODY_LIMIT ?? 1024 * 1024);
if (!Number.isInteger(bodyLimit) || bodyLimit < 1024) throw new Error("BODY_LIMIT no es válido");

export const env = {
  appEnv,
  isProduction: appEnv === "production",
  instance: process.env.INSTANCE_ID?.trim() || (appEnv === "production" ? "production" : "development"),
  databaseUrl,
  port,
  host: process.env.HOST?.trim() || (appEnv === "production" ? "127.0.0.1" : "0.0.0.0"),
  publicOrigin,
  trustProxy: trustProxy as "none" | "railway" | "cloudflare",
  cookieSecure: truthy(
    "COOKIE_SECURE",
    appEnv === "production" && process.env.ALLOW_HTTP_LAN !== "1",
  ),
  maintenanceMode: truthy("MAINTENANCE_MODE", false),
  timeZone: process.env.TZ,
  bodyLimit,
  notifyChannel: (process.env.NOTIFY_CHANNEL ?? "none").trim() || "none",
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "",
  telegramChatId: process.env.TELEGRAM_CHAT_ID?.trim() ?? "",
  resendApiKey: process.env.RESEND_API_KEY?.trim() ?? "",
  resendFrom: process.env.RESEND_FROM?.trim() ?? "",
  resendTo: process.env.RESEND_TO?.trim() ?? "",
  peyApiKey: process.env.PEY_API_KEY?.trim() ?? "",
  peyWebhookSecret: process.env.PEY_WEBHOOK_SECRET?.trim() ?? "",
  peyBankAccountId: process.env.PEY_BANK_ACCOUNT_ID?.trim() ?? "",
  peySuccessUrl: process.env.PEY_SUCCESS_URL?.trim() ?? "",
  peyBackUrl: process.env.PEY_BACK_URL?.trim() ?? "",
  closeTime: process.env.CLOSE_TIME?.trim() || "21:00",
  backupDir: process.env.BACKUP_DIR?.trim() || "/home/usuario/backups/el-irlandes",
};
