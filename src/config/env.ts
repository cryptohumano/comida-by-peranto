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

function legalText(name: string): string {
  const raw = process.env[name]?.trim() ?? "";
  if (
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

const legal = {
  name: legalText("LEGAL_NAME"),
  rfc: legalText("LEGAL_RFC"),
  address: legalText("LEGAL_ADDRESS"),
  privacyEmail: legalText("LEGAL_PRIVACY_EMAIL"),
  contactEmail: legalText("LEGAL_CONTACT_EMAIL"),
  phone: legalText("LEGAL_PHONE"),
  jurisdiction: legalText("LEGAL_JURISDICTION"),
  updatedAt: legalText("LEGAL_UPDATED"),
  approved: truthy("LEGAL_APPROVED", false),
};
if (appEnv === "production" && (!legal.name || !legal.address || !legal.privacyEmail || !legal.contactEmail || !legal.jurisdiction)) {
  console.warn("[legal] Faltan datos del responsable en LEGAL_*. Las páginas mostrarán pendientes.");
}

function optionalCoordinate(name: string, min: number, max: number): number | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} no es válido`);
  return value;
}

function optionalHttpsUrl(name: string): string {
  const raw = process.env[name]?.trim() ?? "";
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") throw new Error("protocolo");
    return url.toString();
  } catch {
    throw new Error(`${name} debe ser una URL https://`);
  }
}

// Zona de entrega a pie del QR de la colonia. Sin coordenadas el bloque no se muestra.
const deliveryLat = optionalCoordinate("DELIVERY_LAT", -90, 90);
const deliveryLng = optionalCoordinate("DELIVERY_LNG", -180, 180);
if ((deliveryLat === null) !== (deliveryLng === null)) {
  throw new Error("DELIVERY_LAT y DELIVERY_LNG deben definirse juntas");
}
const deliveryRadiusMeters = Number(process.env.DELIVERY_RADIUS_METERS?.trim() || "1000");
if (!Number.isFinite(deliveryRadiusMeters) || deliveryRadiusMeters <= 0 || deliveryRadiusMeters > 50_000) {
  throw new Error("DELIVERY_RADIUS_METERS debe estar entre 1 y 50000");
}
const uberEatsUrlConfigured = optionalHttpsUrl("UBER_EATS_URL");
const orderUrlConfigured = optionalHttpsUrl("ORDER_WHATSAPP_URL");
// En desarrollo se puede ensayar la comprobación; los enlaces de ejemplo no se muestran.
const deliveryPreview = appEnv !== "production" && deliveryLat !== null && (!uberEatsUrlConfigured || !orderUrlConfigured);
const uberEatsUrl = uberEatsUrlConfigured || (deliveryPreview ? "https://example.com/uber-eats" : "");
const orderUrl = orderUrlConfigured || (deliveryPreview ? "https://example.com/pedido" : "");
// La zona solo necesita coordenadas: el pedido en línea y "recoger" funcionan sin los enlaces externos.
const deliveryConfigured = deliveryLat !== null && deliveryLng !== null;
if (deliveryConfigured && (!uberEatsUrlConfigured || !orderUrlConfigured)) {
  console.warn(
    "[coverage] Faltan UBER_EATS_URL u ORDER_WHATSAPP_URL: se mostrará solo pedido en línea y recoger.",
  );
}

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
  delivery: {
    configured: deliveryConfigured,
    preview: deliveryPreview,
    lat: deliveryLat,
    lng: deliveryLng,
    radiusMeters: deliveryRadiusMeters,
    uberEatsUrl,
    orderUrl,
  },
  bodyLimit,
  legal,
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
  peyForwardWebhookUrl: process.env.PEY_FORWARD_WEBHOOK_URL?.trim() ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
  googleRedirectLogin: truthy("GOOGLE_REDIRECT_LOGIN", false),
  closeTime: process.env.CLOSE_TIME?.trim() || "21:00",
  backupDir: process.env.BACKUP_DIR?.trim() || "/home/usuario/backups/el-irlandes",
};
