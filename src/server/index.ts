import { env } from "../config/env.ts";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import QRCode from "qrcode";
import type { Hex } from "viem";
import { db } from "../prisma/db.ts";
import { parseClabe, formatClabe } from "../domain/clabe.ts";
import { pesosLabel, speiPayHtml, speiPayPath } from "../domain/spei-pay.ts";
import { AppError } from "../domain/errors.ts";
import { accountBalance, ensureChart, ensureCounters, nextNumber, postJournal, trialBalance, type Tx } from "../domain/ledger.ts";
import { financeView, fundShop, recordExpense, recordIncome, transferCash, undoFinance, withdrawableProfit, withdrawProfit, withdrawShop, type CashPurse, type FinanceKind, type Purse } from "../domain/finance.ts";
import {
  assetsView,
  closeDepreciation,
  disposeAsset,
  parseAssetPurchase,
  paybackReport,
  registerAssetPurchase,
} from "../domain/assets.ts";
import { quoteFinalPrice, quotePurchase } from "../domain/measure.ts";

function purchaseQuote(input: Parameters<typeof quotePurchase>[0]) {
  try {
    return quotePurchase(input);
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : "Línea de compra inválida");
  }
}

function purchaseTotal(input: Parameters<typeof quoteFinalPrice>[0]) {
  try {
    return quoteFinalPrice(input);
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : "Línea de compra inválida");
  }
}

type BuyLine = (
  | { itemId: string; qty: number; qtyUnit: string; totalPesos: number }
  | { itemId: string; qty: number; qtyUnit: string; pricePesos: number; priceUnit: string }
  | { itemId: string; qtyMilli: number; unitCostCents: number }
) & { description?: string };

function lineDescription(value: unknown) {
  const description = optionalText(value);
  if (description && description.length > 120) throw new AppError("La descripción admite hasta 120 caracteres");
  return description;
}

function parseBuyLines(raw: unknown): BuyLine[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new AppError("Agrega al menos un insumo o gasto");
  const parsed = raw.map((line) => {
    const row = line as Record<string, unknown>;
    const itemId = text(row.itemId, "Insumo");
    const description = lineDescription(row.description);
    if (typeof row.qtyUnit === "string" && (row.total !== undefined || row.priceUnit === undefined)) {
      return {
        itemId,
        description,
        qty: Number(String(row.qty ?? "").replace(",", ".")),
        qtyUnit: text(row.qtyUnit, "Unidad"),
        totalPesos: Number(String(row.total ?? "").replace(",", ".")),
      };
    }
    if (typeof row.qtyUnit === "string") {
      return {
        itemId,
        description,
        qty: Number(String(row.qty ?? "").replace(",", ".")),
        qtyUnit: text(row.qtyUnit, "Unidad"),
        pricePesos: Number(String(row.price ?? "").replace(",", ".")),
        priceUnit: text(row.priceUnit, "Unidad del precio"),
      };
    }
    return {
      itemId,
      description,
      qtyMilli: assertInt(row.qtyMilli, "Cantidad"),
      unitCostCents: assertInt(row.unitCostCents, "Costo"),
    };
  });
  return parsed;
}

async function insertBuyLines(tx: Tx, purchaseId: string, lines: BuyLine[]) {
  const seen = new Set<string>();
  for (const line of lines) {
    const item = await tx.orm.public.Item.where({ id: line.itemId }).first();
    if (!item || item.kind !== "INSUMO") throw new AppError("La compra solo recibe insumos");
    if (item.sku !== "OTROS" && seen.has(item.id)) {
      throw new AppError("Un insumo aparece dos veces en la compra");
    }
    seen.add(item.id);
    if (item.sku === "OTROS" && !line.description) {
      throw new AppError("Escribe el concepto del gasto en «Otros gastos»");
    }
    const quoted = "totalPesos" in line
      ? purchaseTotal({
          qty: line.qty,
          qtyUnit: line.qtyUnit,
          totalPesos: line.totalPesos,
          stockUnit: item.unit,
        })
      : "qtyUnit" in line
      ? purchaseQuote({
          qty: line.qty,
          qtyUnit: line.qtyUnit,
          pricePesos: line.pricePesos,
          priceUnit: line.priceUnit,
          stockUnit: item.unit,
        })
      : {
          qtyMilli: line.qtyMilli,
          unitCostCents: line.unitCostCents,
          totalCents: lineValue(line.qtyMilli, line.unitCostCents),
        };
    if (quoted.qtyMilli <= 0 || quoted.totalCents <= 0) throw new AppError("Línea de compra inválida");
    await tx.orm.public.PurchaseLine.create({
      purchaseId,
      itemId: line.itemId,
      qtyMilli: quoted.qtyMilli,
      unitCostCents: quoted.unitCostCents,
      valueCents: quoted.totalCents,
      ...(line.description ? { description: line.description } : {}),
    });
  }
}
import { assertInt, lineValue } from "../domain/money.ts";
import { referenceLineCost } from "../domain/recipes.ts";
import {
  CIGO_LOCATION_WAIVER,
  adjustInventory,
  cancelPurchase,
  closeShift,
  openShift,
  produce,
  receivePurchase,
  recordExternalSale,
  recordWaste,
  replaceRecipe,
  sell,
  shiftExpectedCents,
  updateWasteReason,
  voidSale,
  audit,
} from "../domain/ops.ts";
import { hashPassword, hashSessionToken, newSessionToken, verifyPassword } from "../domain/password.ts";
import {
  addressesEqual,
  authMessage,
  canonicalDid,
  holderFromPresentation,
  parseDid,
  recoverSigner,
} from "../domain/peranto.ts";
import { can, isReadOnlyRole, isRole, isStaffRole, permissionMatrix, permissionsFor, type Permission, type Role } from "../domain/permissions.ts";
import { FixedWindowRateLimiter } from "../domain/rate-limit.ts";
import { accessOverview, cleanupAccessData, eventFullIp, sessionFullIp } from "../domain/access.ts";
import { assignCustomer, ensureCustomer, ensureProgram, loginActorFromDid, loyaltyCard, memberContextFromPresentation, monthKey } from "../domain/loyalty.ts";
import { mergeAccounts, mergePreview, type MergeProofMethod } from "../domain/merge.ts";
import {
  activePromotionsByItem,
  effectiveUnitPriceCents,
  parsePromotionWindow,
  presentPromotion,
  livePromotionSummaries,
  promotionLive,
} from "../domain/promotions.ts";
import {
  altaLink,
  newChallengeHex,
  parseIdentityQr,
  parseShareQr,
  recoverEnroll,
  recoverShare,
  retoLink,
} from "../domain/cigo.ts";
import { dayRange, isDayKey, mexicoDay, monthBounds, previousRange, percentChange, shiftDay } from "../domain/stats.ts";
import { isSalesChannel, type SalesChannel } from "../domain/sales-channel.ts";
import { finishDelivery, parkDelivery, readDelivery } from "../domain/delivery.ts";
import {
  brandColor,
  buildMemberCredential,
  createNode,
  credentialLogo,
  discoveredNodes,
  pageLogo,
  shopName,
  nodeFromReceipt,
  prepareNode,
  publishCredential,
  readNodeName,
  revokeOnChain,
  serviceDid,
  serviceKey,
  serviceTreasury,
} from "../domain/issuer.ts";
import { assertResetWord, emptyShop, readShopBackup, RESTORE_WORD, restoreShop, shopBackup } from "../domain/shop-data.ts";
import { createPurchaseInsumo, ensureOtrosInsumo } from "../domain/catalog.ts";
import { CREDENTIAL_PRICE_OPTIONS, credentialPriceLabel } from "../domain/credential-prices.ts";
import { cleanSku, skuFromName, uniqueSku } from "../domain/sku.ts";
import { notify, notifyTelegram, notifyMessage, type TelegramButton } from "../domain/notifications.ts";
import {
  SECRET_KEYS,
  NOTIFICATION_SECRET_KEYS,
  PEY_SECRET_KEYS,
  loadSecrets,
  saveSecrets,
  type SecretKey,
  type SecretPatch,
} from "../domain/notification-secrets.ts";
import {
  createCodiQr,
  createPaymentLink,
  peyConfig,
  verifyPeyWebhook,
} from "../domain/pey.ts";
import { isWasteReason, WASTE_REASONS } from "../domain/waste.ts";
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import { profitReport, type GroupBy } from "../domain/profit.ts";
import { projectionView } from "../domain/projection-data.ts";
import {
  acceptOrderQuote,
  advanceOrder,
  cancelOrder,
  collectOrderCash,
  createOrderPaymentLink,
  createOrderPaymentQr,
  createOrderRequest,
  customerOrders,
  ensureOrderDefaults,
  expireUnpaidOrders,
  fulfillOrder,
  orderConfig,
  orderView,
  ordersList,
  quoteOrder,
  settleOrderPayment,
  updateOrderConfig,
  waiveCustomerCharge,
} from "../domain/orders.ts";
import type { AuthPurpose } from "../domain/peranto.ts";

const SESSION_MS = 12 * 60 * 60 * 1000;
const COOKIE = "irlandes_session";
const googleClient = new OAuth2Client();
const PAY = new Set(["CASH", "CARD", "TRANSFER"]);
const PAY_WITH = new Set(["CAJA", "BANCO", "CREDITO", "RESERVA"]);
const KINDS = new Set(["INSUMO", "PRODUCTO"]);
const UNITS = new Set(["KG", "G", "L", "ML", "PZA"]);
const PLATFORM = new Set<Role>(["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "AUDITOR"]);
let maintenanceMode = env.maintenanceMode;

// Límites en memoria por proceso. Protegen contra ráfagas y credenciales
// compartidas; si algún día hay varias réplicas, deben compartirse.
const RATE_WINDOW_MS = 60_000;
const apiIpLimiter = new FixedWindowRateLimiter(240, RATE_WINDOW_MS);
const apiSessionLimiter = new FixedWindowRateLimiter(120, RATE_WINDOW_MS);
const apiActorLimiter = new FixedWindowRateLimiter(180, RATE_WINDOW_MS);
const authIpLimiter = new FixedWindowRateLimiter(20, RATE_WINDOW_MS);
let lastRateLimitPrune = 0;

function isCredentialAuthPath(path: string): boolean {
  return (
    path === "/api/auth/login" ||
    path === "/api/auth/did/challenge" ||
    path === "/api/auth/did/verify" ||
    path.startsWith("/api/auth/cigo/") ||
    path.startsWith("/api/auth/google")
  );
}

type Actor = NonNullable<Awaited<ReturnType<typeof actorFromRequest>>>;

const app = new Hono();

app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      scriptSrc: ["'self'", "https://accounts.google.com/gsi/client"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style"],
      fontSrc: ["'self'", "data:"],
      imgSrc: ["'self'", "data:", "blob:", "https://*.tile.openstreetmap.org", "https://tile.openstreetmap.org"],
      connectSrc: ["'self'", "https://accounts.google.com/gsi/"],
      frameSrc: ["https://accounts.google.com/gsi/"],
    },
    crossOriginOpenerPolicy: "same-origin-allow-popups",
    crossOriginResourcePolicy: false,
    strictTransportSecurity: env.isProduction ? "max-age=31536000; includeSubDomains" : false,
    referrerPolicy: "strict-origin-when-cross-origin",
    xFrameOptions: "DENY",
  }),
);

app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json({ error: err.message }, err.status as 400);
  }
  const sqlState = typeof err === "object" && err !== null && "sqlState" in err ? String((err as { sqlState?: string }).sqlState) : "";
  if (sqlState === "23505") {
    return c.json({ error: "Conflicto de folio en el servidor. Recarga la página e intenta otra vez." }, 409);
  }
  if (sqlState === "22P02") {
    return c.json({ error: "Un identificador no es válido." }, 400);
  }
  console.error(err);
  return c.json({ error: "Error interno" }, 500);
});

function isPrivateAddress(ip: string): boolean {
  if (!isIP(ip)) return false;
  if (ip === "::1" || ip.startsWith("127.") || ip === "::ffff:127.0.0.1") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  const second = Number(ip.split(".")[1]);
  return ip.startsWith("172.") && second >= 16 && second <= 31;
}

function clientIp(c: Context): string | null {
  let remote: string | null = null;
  try {
    remote = getConnInfo(c).remote.address ?? null;
  } catch {
    remote = null;
  }
  const trustedProxy = env.trustProxy !== "none" && (!remote || isPrivateAddress(remote));
  if (trustedProxy && env.trustProxy === "cloudflare") {
    const header = c.req.header("cf-connecting-ip")?.trim();
    if (header && isIP(header)) return header;
  }
  if (trustedProxy && env.trustProxy === "railway") {
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded && isIP(forwarded)) return forwarded;
  }
  return remote;
}

function requestOrigin(c: Context): string {
  const origin = c.req.header("origin");
  if (origin) return origin;
  const referer = c.req.header("referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      /* sigue el origen de desarrollo */
    }
  }
  return "http://localhost:5173";
}

async function readJson(c: Context, allowEmpty = false): Promise<Record<string, unknown>> {
  let limit = env.bodyLimit;
  if (c.req.path === "/api/admin/restore") limit = 25 * 1024 * 1024;
  else if (c.req.path.startsWith("/api/items") || c.req.path.startsWith("/api/admin/profile")) limit = 8 * 1024 * 1024;
  const declared = Number(c.req.header("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > limit) throw new AppError("El cuerpo de la petición es demasiado grande", 413);
  try {
    const raw = await c.req.text();
    if (!raw.trim()) {
      if (allowEmpty) return {};
      throw new AppError("JSON inválido");
    }
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new AppError("JSON inválido");
    }
    if (JSON.stringify(value).length > limit) throw new AppError("El cuerpo de la petición es demasiado grande", 413);
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("JSON inválido");
  }
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new AppError(`${label} es obligatorio`);
  return value.trim();
}

function htmlEscape(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function phoneField(value: unknown): string {
  const raw = text(value, "WhatsApp");
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) {
    throw new AppError("El WhatsApp debe tener entre 10 y 15 dígitos");
  }
  return digits;
}

function emailField(value: unknown): string {
  const email = text(value, "Correo").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("El correo no es válido");
  return email;
}

function addressField(value: unknown): string {
  const address = text(value, "Dirección");
  if (address.length > 240) throw new AppError("La dirección es demasiado larga");
  return address;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BETA_CONSENT_VERSION = "beta-cigo-v1-2026-12";

function entityId(value: unknown, label: string): string {
  const id = text(value, label);
  if (!UUID_RE.test(id)) throw new AppError(`${label} no es válido`);
  return id;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalDate(value: unknown, label: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new AppError(`${label} no es válida`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(`${label} no es válida`);
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) throw new AppError(`${label} está fuera de rango`);
  if (date.getTime() > Date.now() + 10 * 60_000) throw new AppError(`${label} no puede ser futura`);
  return date;
}

/** Fecha/hora para agendar un pedido: sí puede ser futura. */
function scheduledDate(value: unknown, label: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new AppError(`${label} no es válida`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(`${label} no es válida`);
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) throw new AppError(`${label} está fuera de rango`);
  return date;
}

function noteField(value: unknown, label: string, max: number) {
  if (typeof value !== "string") throw new AppError(`${label} no se pudo leer`);
  const clean = value.trim();
  if (clean.length > max) throw new AppError(`${label} admite hasta ${max} caracteres`);
  return clean;
}

function sheetInt(value: unknown, label: string, max: number) {
  const number = assertInt(value ?? 0, label);
  if (number < 0 || number > max) throw new AppError(`${label} está fuera de rango`);
  return number;
}

function sheetFrom(body: Record<string, unknown>) {
  const data: {
    description?: string;
    portion?: string;
    allergens?: string;
    kcal?: number;
    proteinDg?: number;
    fatDg?: number;
    carbsDg?: number;
    sodiumMg?: number;
  } = {};
  if (body.description !== undefined) data.description = noteField(body.description, "Descripción", 2000);
  if (body.portion !== undefined) data.portion = noteField(body.portion, "Porción", 80);
  if (body.allergens !== undefined) data.allergens = noteField(body.allergens, "Alérgenos", 200);
  if (body.kcal !== undefined) data.kcal = sheetInt(body.kcal, "Energía", 5000);
  if (body.proteinDg !== undefined) data.proteinDg = sheetInt(body.proteinDg, "Proteínas", 5000);
  if (body.fatDg !== undefined) data.fatDg = sheetInt(body.fatDg, "Grasas", 5000);
  if (body.carbsDg !== undefined) data.carbsDg = sheetInt(body.carbsDg, "Carbohidratos", 5000);
  if (body.sodiumMg !== undefined) data.sodiumMg = sheetInt(body.sodiumMg, "Sodio", 20000);
  return data;
}

function memberName(value: unknown) {
  const clean = text(value, "Nombre").replace(/\s+/g, " ");
  if (clean.length < 2 || clean.length > 80) throw new AppError("El nombre usa entre 2 y 80 caracteres");
  return clean;
}

function memberPhone(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const clean = value.trim();
  if (!/^[+0-9][0-9 -]{7,18}$/.test(clean)) throw new AppError("El teléfono no tiene un formato usable");
  return clean;
}

function decodeImage(value: string) {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || value.length > 1_200_000) throw new AppError("La imagen tiene que ser JPG, PNG o WebP y pesar menos de 800 KB");
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length < 32 || bytes.length > 800_000) throw new AppError("La imagen tiene que pesar menos de 800 KB");
  const mime = match[1] === "jpeg" ? "image/jpeg" : match[1] === "png" ? "image/png" : "image/webp";
  const jpeg = mime === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = mime === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const webp = mime === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!jpeg && !png && !webp) throw new AppError("Ese archivo no es una imagen");
  return { mime, bytes };
}

function coordinate(value: unknown, label: string, min: number, max: number) {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(number) || number < min || number > max) throw new AppError(`El GPS no trae una ${label.toLowerCase()} usable`);
  return number;
}

function imageField(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string") throw new AppError("La imagen no se pudo leer");
  decodeImage(value);
  return value;
}

function withoutImage<T extends { imageData: string | null }>(item: T) {
  const { imageData, ...rest } = item;
  return { ...rest, hasImage: Boolean(imageData) };
}

async function nextMenuSortOrder(tx: Tx) {
  const last = await tx.orm.public.Item.where({ kind: "PRODUCTO" })
    .orderBy((item) => item.sortOrder.desc())
    .first();
  return (last?.sortOrder ?? 0) + 10;
}

async function picturedRevs() {
  const rows = await db.orm.public.Item.where((item) => item.imageData.isNotNull()).select("id", "imageRev").all();
  return new Map(rows.map((row) => [row.id, row.imageRev]));
}

function customerHandoff(releasedName: string | null, detail: string) {
  if (!releasedName) return detail;
  return `${releasedName} conserva su correo. Esta identidad de CiGo queda como cliente. ${detail}`.trim();
}

function shopHost() {
  const found: string[] = [];
  for (const rows of Object.values(networkInterfaces())) {
    for (const row of rows ?? []) {
      if (row.family === "IPv4" && !row.internal) found.push(row.address);
    }
  }
  return found.find((ip) => ip === "192.168.100.110")
    ?? found.find((ip) => ip.startsWith("192.168.100."))
    ?? found.find((ip) => ip.startsWith("192.168."))
    ?? "";
}

function envPublicOrigin() {
  return env.publicOrigin;
}

function tunnelOriginFromFile() {
  const explicit = process.env.TUNNEL_URL?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const file = fileURLToPath(new URL("../../.tunnel-url", import.meta.url));
  if (!existsSync(file)) return "";
  const value = readFileSync(file, "utf8").trim().replace(/\/$/, "");
  if (!/^https?:\/\/[^\s/]+$/.test(value)) return "";
  return value;
}

function localLanApiOrigin() {
  const host = shopHost();
  const port = env.port;
  return host ? `http://${host}:${port}` : `http://127.0.0.1:${port}`;
}

function isDevWebPort(port: string) {
  return port === "5173" || port === "4173" || port === "";
}

function publishedOrigin() {
  return envPublicOrigin();
}

function isPublicOrigin(origin: string) {
  try {
    const url = new URL(origin);
    const host = url.hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) return false;
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isLanOrigin(origin: string) {
  try {
    const host = new URL(origin).hostname;
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host);
  } catch {
    return false;
  }
}

function isLoopbackOrigin(origin: string) {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

/** URL que clientes pueden abrir (QR / enlaces). No usa túneles efímeros salvo `USE_TUNNEL_URL=1`. */
function deliveryOrigin(c: Context) {
  const env = envPublicOrigin();
  if (env) return env;

  const origin = requestOrigin(c);
  if (isPublicOrigin(origin)) return origin;
  if (isLanOrigin(origin)) {
    try {
      const url = new URL(origin);
      if (isDevWebPort(url.port)) return localLanApiOrigin();
    } catch {
      /* sigue */
    }
    return origin;
  }

  const forwardedHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() ?? "https";
  if (forwardedHost && !forwardedHost.includes("localhost")) {
    const candidate = `${forwardedProto}://${forwardedHost}`;
    if (isPublicOrigin(candidate)) return candidate;
  }

  const reqHost = c.req.header("host")?.trim();
  if (reqHost && !reqHost.startsWith("localhost") && !reqHost.startsWith("127.0.0.1")) {
    try {
      const url = new URL(`http://${reqHost}`);
      if (isLanOrigin(url.origin)) {
        if (isDevWebPort(url.port)) return localLanApiOrigin();
        return url.origin;
      }
    } catch {
      /* sigue */
    }
  }

  if (isLoopbackOrigin(origin)) return localLanApiOrigin();

  if (process.env.USE_TUNNEL_URL === "1") {
    const tunnel = tunnelOriginFromFile();
    if (tunnel) return tunnel;
  }

  return localLanApiOrigin();
}

function deliveryToken(value: unknown) {
  const token = text(value, "Enlace").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(token)) throw new AppError("Ese enlace no trae una credencial");
  return token;
}

async function credentialForCustomer(customerId: string) {
  const customer = await db.orm.public.Actor.where({ id: customerId }).first();
  if (!customer || customer.role !== "CLIENTE") throw new AppError("Ese cliente no tiene credencial");
  const own = await db.orm.public.IssuedCredential.where({ actorId: customer.id, status: "ACTIVE" }).first();
  if (own) return own;
  if (!customer.did) return null;
  return db.orm.public.IssuedCredential.where({ subjectDid: customer.did, status: "ACTIVE" }).first();
}

async function credentialSchemasForCustomer(client: Tx | typeof db, customerId: string) {
  const customer = await client.orm.public.Actor.where({ id: customerId }).select("did").first();
  const [own, byDid] = await Promise.all([
    client.orm.public.IssuedCredential.where({ actorId: customerId, status: "ACTIVE" })
      .select("schemaKey")
      .all(),
    customer?.did
      ? client.orm.public.IssuedCredential.where({ subjectDid: customer.did, status: "ACTIVE" })
          .select("schemaKey")
          .all()
      : Promise.resolve([]),
  ]);
  return new Set([...own, ...byDid].map((row) => row.schemaKey));
}

function credentialPriceRulesByItem(
  rows: { itemId: string; schemaKey: string; label: string; priceCents: number }[],
) {
  const byItem = new Map<string, typeof rows>();
  for (const row of rows) {
    const current = byItem.get(row.itemId) ?? [];
    current.push(row);
    byItem.set(row.itemId, current);
  }
  return byItem;
}

function bestCredentialRule(
  rules: { itemId: string; schemaKey: string; label: string; priceCents: number }[],
  schemas?: Set<string>,
) {
  const candidates = schemas ? rules.filter((rule) => schemas.has(rule.schemaKey)) : [];
  return candidates.reduce<typeof rules[number] | null>(
    (best, rule) => (best === null || rule.priceCents < best.priceCents ? rule : best),
    null,
  );
}

function bestCredentialTeaser(rules: { itemId: string; schemaKey: string; label: string; priceCents: number }[]) {
  return rules.reduce<typeof rules[number] | null>(
    (best, rule) => (best === null || rule.priceCents < best.priceCents ? rule : best),
    null,
  );
}

async function credentialDelivery(c: Context, jwt: string, subjectDid: string) {
  const parked = parkDelivery({ jwt, holder: parseDid(subjectDid).address });
  const deliveryUrl = `${deliveryOrigin(c)}/e/${parked.token}`;
  return {
    deliveryUrl,
    deliveryQr: await codeImage(deliveryUrl),
    link: `https://peranto.app/cigo#${jwt}`,
  };
}

async function codeImage(value: string) {
  try {
    return await QRCode.toDataURL(value, { errorCorrectionLevel: "L", margin: 1, width: 360 });
  } catch {
    return "";
  }
}

function asRows(value: unknown, emptyMessage: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(emptyMessage);
  return value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row));
}

async function openSession(c: Context) {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const session = await db.orm.public.Session.where({ tokenHash: hashSessionToken(token) }).first();
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  const actor = await db.orm.public.Actor.where({ id: session.actorId }).first();
  if (!actor || actor.status !== "ACTIVE") return null;
  const now = Date.now();
  if (now - session.lastSeenAt.getTime() > 5 * 60_000) {
    await db.orm.public.Session.where({ id: session.id }).update({ lastSeenAt: new Date(now) });
  }
  return { actor, authMethod: session.authMethod };
}

async function actorFromRequest(c: Context) {
  return (await openSession(c))?.actor ?? null;
}

async function requireActor(c: Context, permission: Permission) {
  const actor = await actorFromRequest(c);
  if (!actor) throw new AppError("No autenticado", 401);
  if (!can(actor.role, permission)) throw new AppError("No tienes permiso para esto", 403);
  if (isReadOnlyRole(actor.role) && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    throw new AppError("El rol de auditoría es de solo lectura", 403);
  }
  const actorResult = apiActorLimiter.consume(`actor:${actor.id}`);
  if (!actorResult.allowed) {
    c.header("Retry-After", String(actorResult.retryAfterSeconds));
    throw new AppError("Demasiadas solicitudes. Espera un momento.", 429);
  }
  return actor;
}

async function requirePlatformDid(c: Context) {
  const session = await openSession(c);
  if (!session) throw new AppError("No autenticado", 401);
  if (session.authMethod !== "DID" || !session.actor.did || !PLATFORM.has(session.actor.role)) {
    throw new AppError("Entra con el DID de administración, caja, horno, contabilidad o auditoría", 403);
  }
  return session.actor;
}

/** Caja exige DID vinculado en el perfil (rol CAJERO). */
async function requireCajaDid(actor: { role: Role; did: string | null }) {
  if (actor.role === "CAJERO" && !actor.did?.trim()) {
    throw new AppError(
      "El puesto de caja requiere un DID vinculado. Un administrador debe firmar y vincular tu did:peranto.",
      403,
    );
  }
}

async function requirePosActor(c: Context, permission: Permission) {
  const actor = await requireActor(c, permission);
  await requireCajaDid(actor);
  return actor;
}

function presentActor(actor: {
  id: string;
  displayName: string;
  email: string | null;
  did: string | null;
  didName?: string | null;
  googleSub?: string | null;
  googleName?: string | null;
  address: string | null;
  phone?: string | null;
  role: Role;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: Date;
  passwordHash?: string | null;
  mustChangePassword?: boolean;
}, authMethod?: "PASSWORD" | "DID" | "GOOGLE" | null) {
  return {
    id: actor.id,
    displayName: actor.displayName,
    email: actor.email,
    did: actor.did,
    didName: actor.didName ?? null,
    googleLinked: Boolean(actor.googleSub),
    googleName: actor.googleName ?? null,
    address: actor.address,
    phone: actor.phone ?? null,
    role: actor.role,
    status: actor.status,
    createdAt: actor.createdAt,
    authMethod: authMethod ?? null,
    mustChangePassword: actor.mustChangePassword ?? false,
    hasPassword: Boolean(actor.passwordHash),
    permissions: permissionsFor(actor.role),
  };
}

async function issueSession(c: Context, actorId: string, authMethod: "PASSWORD" | "DID" | "GOOGLE") {
  const token = newSessionToken();
  const ip = clientIp(c);
  const userAgent = c.req.header("user-agent") ?? null;
  await db.transaction(async (tx) => {
    await tx.orm.public.Session.create({
      actorId,
      tokenHash: hashSessionToken(token),
      authMethod,
      expiresAt: new Date(Date.now() + SESSION_MS),
      userAgent,
      ip,
    });
    await audit(tx, {
      actorId,
      action: "auth.login",
      entity: "Actor",
      entityId: actorId,
      detail: { method: authMethod, ip, userAgent },
    });
  });
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: env.cookieSecure,
    maxAge: SESSION_MS / 1000,
  });
}

function startOfBusinessDay(): Date {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return new Date(`${day}T00:00:00-06:00`);
}

async function tooManyAttempts(key: string, limit = 8) {
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const attempts = await db.orm.public.LoginAttempt.where((row) => row.key.eq(key))
    .where((row) => row.failedAt.gte(since))
    .all();
  return attempts.length >= limit;
}

app.use("/api/*", async (c, next) => {
  const path = c.req.path;
  if (path === "/api/health" || path === "/api/ready") {
    await next();
    return;
  }

  const now = Date.now();
  if (now - lastRateLimitPrune > RATE_WINDOW_MS) {
    apiIpLimiter.prune(now);
    apiSessionLimiter.prune(now);
    apiActorLimiter.prune(now);
    authIpLimiter.prune(now);
    lastRateLimitPrune = now;
  }

  const ip = clientIp(c) ?? "unknown";
  const ipLimiter = isCredentialAuthPath(path) ? authIpLimiter : apiIpLimiter;
  const ipResult = ipLimiter.consume(`ip:${ip}`, now);
  if (!ipResult.allowed) {
    c.header("Retry-After", String(ipResult.retryAfterSeconds));
    return c.json({ error: "Demasiadas solicitudes. Espera un momento." }, 429);
  }

  const token = getCookie(c, COOKIE);
  if (token) {
    const sessionResult = apiSessionLimiter.consume(`session:${hashSessionToken(token)}`, now);
    if (!sessionResult.allowed) {
      c.header("Retry-After", String(sessionResult.retryAfterSeconds));
      return c.json({ error: "Demasiadas solicitudes. Espera un momento." }, 429);
    }
  }

  await next();
});

app.use("*", async (c, next) => {
  if (maintenanceMode && c.req.path.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    // Durante el mantenimiento se permite autenticarse y apagar el propio modo
    // desde Administración; el resto de escrituras sigue bloqueado.
    const allowed =
      c.req.path.startsWith("/api/auth/") ||
      c.req.path === "/api/settings" ||
      c.req.path === "/api/settings/test-notification" ||
      // Los cobros pueden llegar mientras la app está en mantenimiento.
      c.req.path === "/api/webhooks/pey" ||
      // Los botones de Telegram también deben responder en mantenimiento.
      c.req.path === "/api/telegram/webhook";
    if (!allowed) throw new AppError("El puesto está en mantenimiento. No se pueden registrar operaciones.", 503);
  }
  await next();
});

app.get("/api/health", (c) =>
  c.json({ ok: true, service: "comida-by-peranto", instance: env.instance, maintenance: maintenanceMode }),
);

app.get("/api/ready", async (c) => {
  try {
    await db.orm.public.Account.first();
    return c.json({
      ok: true,
      db: true,
      instance: env.instance,
      maintenance: maintenanceMode,
      timeZone: env.timeZone,
    });
  } catch (error) {
    console.error("ready:", error);
    return c.json({ ok: false, db: false }, 503);
  }
});

app.post("/api/auth/login", async (c) => {
  const body = await readJson(c);
  const email = text(body.email, "Correo").toLowerCase();
  const password = text(body.password, "Contraseña");
  const ip = clientIp(c);
  if ((await tooManyAttempts(email, 5)) || (ip && (await tooManyAttempts(`ip:${ip}`, 20)))) {
    throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
  }
  const actor = await db.orm.public.Actor.where({ email }).first();
  const valid = actor?.passwordHash ? await verifyPassword(password, actor.passwordHash) : false;
  if (!actor || !valid || actor.status !== "ACTIVE") {
    const userAgent = c.req.header("user-agent") ?? null;
    await db.transaction(async (tx) => {
      await tx.orm.public.LoginAttempt.create({ key: email });
      if (ip) await tx.orm.public.LoginAttempt.create({ key: `ip:${ip}` });
      if (actor) {
        await audit(tx, {
          actorId: actor.id,
          action: "auth.login.failed",
          entity: "Actor",
          entityId: actor.id,
          detail: { email, ip, userAgent },
        });
      }
    });
    throw new AppError("Correo o contraseña incorrectos", 401);
  }
  await issueSession(c, actor.id, "PASSWORD");
  return c.json({ actor: presentActor(actor, "PASSWORD") });
});

app.post("/api/auth/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) {
    const session = await db.orm.public.Session.where({ tokenHash: hashSessionToken(token) }).first();
    if (session) {
      await db.transaction(async (tx) => {
        await audit(tx, {
          actorId: session.actorId,
          action: "auth.logout",
          entity: "Actor",
          entityId: session.actorId,
          detail: {
            method: session.authMethod,
            ip: clientIp(c),
            userAgent: c.req.header("user-agent") ?? null,
          },
        });
        await tx.orm.public.Session.where({ id: session.id }).deleteAll();
      });
    }
  }
  deleteCookie(c, COOKIE, {
    path: "/",
    secure: env.cookieSecure,
  });
  return c.json({ ok: true });
});

app.get("/api/auth/me", async (c) => {
  const session = await openSession(c);
  return c.json({ actor: session ? presentActor(session.actor, session.authMethod) : null });
});

app.post("/api/auth/password", async (c) => {
  const session = await openSession(c);
  if (!session) throw new AppError("No autenticado", 401);
  const body = await readJson(c);
  const next = text(body.newPassword, "Contraseña nueva");
  if (next.length < 12) throw new AppError("La contraseña necesita al menos 12 caracteres");
  const hasPassword = Boolean(session.actor.passwordHash);
  if (hasPassword) {
    const current = text(body.currentPassword, "Contraseña actual");
    if (!(await verifyPassword(current, session.actor.passwordHash!))) {
      throw new AppError("La contraseña actual no es correcta", 401);
    }
  } else if (!session.actor.email) {
    throw new AppError("Tu cuenta no tiene correo; pide a administración que agregue uno para usar contraseña");
  }
  const passwordHash = await hashPassword(next);
  const authMethod = session.authMethod;
  const actorId = session.actor.id;
  await db.transaction(async (tx) => {
    await tx.orm.public.Actor.where({ id: actorId }).update({
      passwordHash,
      passwordChangedAt: new Date(),
      mustChangePassword: false,
    });
    // Las sesiones anteriores dejan de ser válidas. Se emite una nueva abajo.
    await tx.orm.public.Session.where({ actorId }).deleteAll();
    await audit(tx, {
      actorId,
      action: hasPassword ? "auth.password.change" : "auth.password.create",
      entity: "Actor",
      entityId: actorId,
    });
  });
  await issueSession(c, actorId, authMethod);
  const actor = await db.orm.public.Actor.where({ id: actorId }).first();
  return c.json({ actor: presentActor(actor!, authMethod) });
});

app.post("/api/auth/did/challenge", async (c) => {
  const body = await readJson(c);
  const purpose: AuthPurpose =
    body.purpose === "link"
      ? "link"
      : body.purpose === "merge"
        ? "merge"
        : body.purpose === "customer"
          ? "customer"
          : "login";
  if (purpose === "link" || purpose === "merge") await requireActor(c, "menu.read");
  const nonce = newSessionToken();
  const origin = requestOrigin(c);
  const row = await db.orm.public.DidChallenge.create({
    nonce,
    origin,
    purpose,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  return c.json({ challengeId: row.id, nonce, origin, purpose });
});

app.post("/api/auth/did/verify", async (c) => {
  const body = await readJson(c);
  const challengeId = text(body.challengeId, "Reto");
  const result = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError("El reto expiró. Pide otro.", 401);
    }
    if (challenge.purpose !== "login") throw new AppError("Este reto no es de acceso", 401);
    const did = await didFromBody(body, challenge.nonce, challenge.origin, "login");
    await rejectRevokedPresentation(tx, body.presentation);
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
    return loginActorFromDid(tx, did, body.presentation);
  });
  await issueSession(c, result.id, "DID");
  await db.orm.public.AuditLog.create({
    actorId: result.id,
    action: "auth.did",
    entity: "Actor",
    entityId: result.id,
    detail: JSON.stringify({ did: result.did }),
  });
  return c.json({ actor: presentActor(result, "DID") });
});

app.post("/api/auth/cigo/challenge", async (c) => {
  const nonce = newChallengeHex();
  const origin = requestOrigin(c);
  const row = await db.orm.public.DidChallenge.create({
    nonce,
    origin,
    purpose: "cigo-login",
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  const link = `${retoLink(nonce, (await shopProfile()).name)}&return=${encodeURIComponent(`${origin}/login?reto=${row.id}`)}`;
  return c.json({ challengeId: row.id, link, qr: await codeImage(link) });
});

app.get("/api/auth/cigo/challenge/:id", async (c) => {
  const challengeId = entityId(c.req.param("id"), "Reto");
  const claimed = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.purpose !== "cigo-login") return { status: "INVALID" as const };
    if (challenge.origin !== requestOrigin(c)) return { status: "INVALID" as const };
    if (challenge.expiresAt.getTime() <= Date.now()) return { status: "EXPIRED" as const };
    if (!challenge.completedActorId) return { status: "PENDING" as const };
    const actorId = challenge.completedActorId;
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({
      completedActorId: null,
    });
    return { status: "COMPLETED" as const, actorId };
  });
  if (claimed.status !== "COMPLETED") return c.json({ status: claimed.status });
  const actor = await db.orm.public.Actor.where({ id: claimed.actorId }).first();
  if (!actor) return c.json({ status: "PENDING" });
  await issueSession(c, actor.id, "DID");
  return c.json({ status: "COMPLETED", actor: presentActor(actor, "DID") });
});

app.post("/api/auth/cigo/enter", async (c) => {
  const body = await readJson(c);
  const ip = clientIp(c);
  if (ip && (await tooManyAttempts(`cigo:${ip}`))) {
    throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
  }
  const challengeId = text(body.challengeId, "Reto");
  const parsed = parseShareQr(text(body.code, "Código"));
  if (!parsed) throw new AppError("Ese código no es la respuesta de CiGo");
  let actor;
  try {
    actor = await db.transaction(async (tx) => {
      const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
      if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
        throw new AppError("El reto expiró. Pide otro.", 401);
      }
      if (challenge.purpose !== "cigo-login") throw new AppError("Este reto no es de acceso", 401);
      let signer: string;
      try {
        signer = await recoverShare(challenge.nonce, parsed.credHash, parsed.signature);
      } catch {
        throw new AppError("La firma de CiGo no cuadra", 401);
      }
      const cred = await tx.orm.public.IssuedCredential.where({ credHash: parsed.credHash }).first();
      if (cred?.status === "REVOKED") throw new AppError("Esa credencial está revocada", 401);
      if (cred && !addressesEqual(signer, parseDid(cred.subjectDid).address)) {
        throw new AppError("La firma no es del titular", 401);
      }
      const did = cred?.subjectDid || `did:peranto:paseo:${signer}`;
      const customer = await ensureCustomer(tx, did, parsed.name || cred?.fullName || undefined);
      if (cred && cred.actorId !== customer.id) {
        await tx.orm.public.IssuedCredential.where({ id: cred.id }).update({ actorId: customer.id });
      }
      await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({
        consumedAt: new Date(),
        completedActorId: customer.id,
        completedAt: new Date(),
      });
      await audit(tx, {
        actorId: customer.id,
        action: "auth.cigo",
        entity: "Actor",
        entityId: customer.id,
        detail: { did: customer.did },
      });
      return customer;
    });
  } catch (error) {
    if (error instanceof AppError && error.message === "La firma de CiGo no cuadra" && ip) {
      await db.orm.public.LoginAttempt.create({ key: `cigo:${ip}` });
    }
    throw error;
  }
  await issueSession(c, actor.id, "DID");
  return c.json({ actor: presentActor(actor, "DID") });
});

app.post("/api/auth/did/link", async (c) => {
  const actor = await requireActor(c, "menu.read");
  const body = await readJson(c);
  const challengeId = text(body.challengeId, "Reto");
  const did = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError("El reto expiró. Pide otro.", 401);
    }
    if (challenge.purpose !== "link") throw new AppError("Este reto no es para vincular", 401);
    const linked = await didFromBody(body, challenge.nonce, challenge.origin, "link");
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
    const taken = await tx.orm.public.Actor.where({ did: linked }).first();
    if (taken && taken.id !== actor.id) {
      throw new AppError(
        "Ese DID ya pertenece a otra cuenta. Para combinar su historial usa «Unificar otra cuenta» con «Probar con Aura».",
        409,
      );
    }
    const parsed = parseDid(linked);
    const { fullName } = memberContextFromPresentation(body.presentation);
    await tx.orm.public.Actor.where({ id: actor.id }).update({
      did: linked,
      address: parsed.address,
      ...(fullName ? { didName: fullName } : {}),
    });
    await audit(tx, {
      actorId: actor.id,
      action: "auth.link",
      entity: "Actor",
      entityId: actor.id,
      detail: { did: linked },
    });
    return linked;
  });
  return c.json({ did });
});

app.get("/api/auth/google/config", (c) =>
  c.json({
    enabled: Boolean(env.googleClientId),
    clientId: env.googleClientId || null,
    redirectLogin: env.googleRedirectLogin,
  }),
);

async function verifyGoogleCredential(credential: string, ip: string | null) {
  const clientId = env.googleClientId;
  if (!clientId) throw new AppError("Google no está configurado", 503);
  if (ip && (await tooManyAttempts(`google:${ip}`))) {
    throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
  }
  let payload: TokenPayload | undefined;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
    payload = ticket.getPayload();
  } catch {
    if (ip) await db.orm.public.LoginAttempt.create({ key: `google:${ip}` });
    throw new AppError("Google no pudo verificar tu cuenta", 401);
  }
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    if (ip) await db.orm.public.LoginAttempt.create({ key: `google:${ip}` });
    throw new AppError("Google no verificó tu correo", 401);
  }
  return {
    email: payload.email.toLowerCase(),
    sub: payload.sub,
    displayName: payload.name?.trim() || payload.email.split("@")[0] || "Cliente",
  };
}

async function googleActorFromCredential(credential: string, ip: string | null) {
  const { email, sub, displayName } = await verifyGoogleCredential(credential, ip);
  return db.transaction(async (tx) => {
    const bySub = await tx.orm.public.Actor.where({ googleSub: sub }).first();
    if (bySub) {
      if (bySub.mergedAt) {
        throw new AppError("Esa cuenta se unificó con otra. Entra con tu cuenta principal.", 409);
      }
      if (bySub.status !== "ACTIVE") throw new AppError("Tu cuenta está suspendida", 403);
      if (bySub.role !== "CLIENTE") {
        throw new AppError("Ese acceso es para clientes; el personal usa su acceso normal", 403);
      }
      if (bySub.googleName !== displayName) {
        await tx.orm.public.Actor.where({ id: bySub.id }).update({ googleName: displayName });
        return { ...bySub, googleName: displayName };
      }
      return bySub;
    }
    const byEmail = await tx.orm.public.Actor.where({ email }).first();
    if (byEmail) {
      if (byEmail.mergedAt) {
        throw new AppError("Esa cuenta se unificó con otra. Entra con tu cuenta principal.", 409);
      }
      if (byEmail.role !== "CLIENTE") {
        throw new AppError("Ese correo es de personal; usa tu acceso normal", 403);
      }
      if (byEmail.status !== "ACTIVE") throw new AppError("Tu cuenta está suspendida", 403);
      if (byEmail.googleSub && byEmail.googleSub !== sub) {
        throw new AppError("Ese correo ya está vinculado a otra cuenta de Google", 409);
      }
      await tx.orm.public.Actor.where({ id: byEmail.id }).update({ googleSub: sub, googleName: displayName });
      await audit(tx, {
        actorId: byEmail.id,
        action: "auth.google.link",
        entity: "Actor",
        entityId: byEmail.id,
        detail: { email, source: "login" },
      });
      return { ...byEmail, googleSub: sub, googleName: displayName };
    }
    const created = await tx.orm.public.Actor.create({
      displayName,
      googleName: displayName,
      email,
      googleSub: sub,
      role: "CLIENTE",
    });
    await audit(tx, {
      actorId: created.id,
      action: "auth.google.create",
      entity: "Actor",
      entityId: created.id,
      detail: { email },
    });
    return created;
  });
}

app.post("/api/auth/google/link", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El acceso con Google es para clientes", 403);
  const body = await readJson(c);
  const { email, sub, displayName } = await verifyGoogleCredential(text(body.credential, "Credencial de Google"), clientIp(c));
  const updated = await db.transaction(async (tx) => {
    const bySub = await tx.orm.public.Actor.where({ googleSub: sub }).first();
    if (bySub && bySub.id !== actor.id) {
      throw new AppError("Esa cuenta de Google ya está vinculada a otra persona", 409);
    }
    const byEmail = await tx.orm.public.Actor.where({ email }).first();
    if (byEmail && byEmail.id !== actor.id) {
      throw new AppError("Ese correo ya pertenece a otra cuenta", 409);
    }
    const next = await tx.orm.public.Actor.where({ id: actor.id }).update({
      googleSub: sub,
      googleName: displayName,
      ...(actor.email ? {} : { email }),
    });
    if (!next) throw new AppError("No se pudo vincular Google", 500);
    await audit(tx, {
      actorId: actor.id,
      action: "auth.google.link",
      entity: "Actor",
      entityId: actor.id,
      detail: { email, source: "profile" },
    });
    return next;
  });
  return c.json({ actor: presentActor(updated, null) });
});

app.post("/api/auth/google/unlink", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El acceso con Google es para clientes", 403);
  if (!actor.googleSub) throw new AppError("Tu cuenta no tiene Google vinculado", 409);
  if (!actor.did && !actor.passwordHash) {
    throw new AppError("Antes de desvincular Google, crea una contraseña o vincula tu DID.", 409);
  }
  const updated = await db.transaction(async (tx) => {
    const next = await tx.orm.public.Actor.where({ id: actor.id }).update({ googleSub: null, googleName: null });
    if (!next) throw new AppError("No se pudo desvincular Google", 500);
    await audit(tx, {
      actorId: actor.id,
      action: "auth.google.unlink",
      entity: "Actor",
      entityId: actor.id,
    });
    return next;
  });
  return c.json({ actor: presentActor(updated, null) });
});

app.post("/api/auth/did/unlink", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El acceso con DID es para clientes", 403);
  if (!actor.did) throw new AppError("Tu cuenta no tiene un DID vinculado", 409);
  if (!actor.googleSub && !actor.passwordHash) {
    throw new AppError("Antes de desvincular tu DID, crea una contraseña o vincula Google.", 409);
  }
  const updated = await db.transaction(async (tx) => {
    await tx.orm.public.IssuedCredential.where({ actorId: actor.id, status: "ACTIVE" }).updateAll({
      status: "REVOKED",
      revokedAt: new Date(),
      revokeReason: "El DID se desvinculó de la cuenta",
    });
    // La credencial revocada deja de pertenecer a la cuenta y no conserva
    // nombre, teléfono, JWT ni el DID del titular.
    await tx.orm.public.IssuedCredential.where({ actorId: actor.id }).updateAll({
      actorId: null,
      subjectDid: "",
      fullName: "",
      phone: null,
      jwt: "",
      note: null,
    });
    const next = await tx.orm.public.Actor.where({ id: actor.id }).update({
      did: null,
      didName: null,
      address: null,
    });
    if (!next) throw new AppError("No se pudo desvincular el DID", 500);
    await audit(tx, {
      actorId: actor.id,
      action: "auth.did.unlink",
      entity: "Actor",
      entityId: actor.id,
      detail: { did: actor.did, credentialsRevoked: true },
    });
    return next;
  });
  return c.json({ actor: presentActor(updated, null) });
});

app.post("/api/auth/google", async (c) => {
  const body = await readJson(c);
  const actor = await googleActorFromCredential(text(body.credential, "Credencial de Google"), clientIp(c));
  await issueSession(c, actor.id, "GOOGLE");
  return c.json({ actor: presentActor(actor, "GOOGLE") });
});

app.post("/api/auth/google/redirect", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  if (!contentType.includes("application/x-www-form-urlencoded")) {
    return c.redirect("/login?google=error");
  }
  const form = await c.req.parseBody();
  const credential = typeof form.credential === "string" ? form.credential : "";
  const bodyToken = typeof form.g_csrf_token === "string" ? form.g_csrf_token : "";
  const cookieToken = getCookie(c, "g_csrf_token") ?? "";
  if (!credential || !bodyToken || !cookieToken || bodyToken !== cookieToken) {
    return c.redirect("/login?google=csrf");
  }
  try {
    const actor = await googleActorFromCredential(credential, clientIp(c));
    await issueSession(c, actor.id, "GOOGLE");
    const rawCookie = getCookie(c, "irlandes_login_next") ?? "";
    let rawNext = "";
    try {
      rawNext = rawCookie ? decodeURIComponent(rawCookie) : "";
    } catch {
      rawNext = "";
    }
    deleteCookie(c, "irlandes_login_next", { path: "/" });
    const nextPath =
      rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/login")
        ? rawNext
        : "/pedir";
    return c.redirect(nextPath);
  } catch (error) {
    console.error("google redirect login", error);
    return c.redirect("/login?google=error");
  }
});

async function rejectRevokedPresentation(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], presentation: unknown) {
  if (!presentation || typeof presentation !== "object") return;
  const body = presentation as Record<string, unknown>;
  const credential = body.credential as { credHash?: string } | undefined;
  const credHash = String(credential?.credHash || body.credHash || "").toLowerCase();
  if (!credHash) return;
  const row = await tx.orm.public.IssuedCredential.where({ credHash }).first();
  if (row?.status === "REVOKED") throw new AppError("Esa credencial está revocada", 401);
}

async function didFromBody(
  body: Record<string, unknown>,
  nonce: string,
  origin: string,
  purpose: AuthPurpose,
) {
  if (body.presentation) {
    if (!env.isProduction) {
      const raw = body.presentation as Record<string, unknown> | null;
      const proof = raw && typeof raw === "object" ? (raw.proof as Record<string, unknown> | undefined) : undefined;
      console.warn("[did] presentación", {
        keys: raw && typeof raw === "object" ? Object.keys(raw) : typeof raw,
        proofKeys: proof && typeof proof === "object" ? Object.keys(proof) : null,
      });
    }
    return holderFromPresentation(body.presentation, nonce, origin);
  }
  const did = canonicalDid(text(body.did, "DID"));
  const signature = text(body.signature, "Firma");
  const recovered = await recoverSigner(authMessage(purpose, origin, nonce, did), signature);
  if (!addressesEqual(recovered, parseDid(did).address)) {
    throw new AppError("La firma no corresponde al DID", 401);
  }
  return did;
}

app.get("/api/dashboard", async (c) => {
  const actor = await requireActor(c, "tablero.read");
  const start = startOfBusinessDay();
  const [sales, waste, batches, books, items] = await Promise.all([
    db.orm.public.Sale.where((sale) => sale.createdAt.gte(start)).where({ status: "PAID" }).all(),
    db.orm.public.WasteRecord.where((row) => row.createdAt.gte(start)).all(),
    db.orm.public.ProductionBatch.where((row) => row.createdAt.gte(start)).all(),
    trialBalance(),
    db.orm.public.Item.where({ active: true })
      .select("id", "sku", "name", "unit", "stockMilli", "minStockMilli")
      .all(),
  ]);
  const caja = books.rows.find((row) => row.systemKey === "CAJA");
  const reserva = books.rows.find((row) => row.systemKey === "CAJA_INSUMOS");
  const today = mexicoDay();
  const profit = can(actor.role, "reports.profit")
    ? await profitReport({ from: today, to: today, groupBy: "product" })
    : null;
  return c.json({
    salesCents: sales.reduce((sum, sale) => sum + sale.totalCents, 0),
    salesCount: sales.length,
    wasteCents: waste.reduce((sum, row) => sum + Math.round((row.qtyMilli * row.unitCostCents) / 1000), 0),
    producedUnits: batches.reduce((sum, row) => sum + row.qtyMilli / 1000, 0),
    cajaCents: caja?.balance ?? 0,
    reservaCents: reserva?.balance ?? 0,
    cashTotalCents: (caja?.balance ?? 0) + (reserva?.balance ?? 0),
    booksBalanced: books.balanced,
    profitCents: profit?.netProfitCents ?? null,
    grossProfitCents: profit?.grossProfitCents ?? null,
    lowStock: items
      .filter((item) => item.stockMilli < item.minStockMilli)
      .map((item) => ({
        id: item.id,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        stockMilli: item.stockMilli,
        minStockMilli: item.minStockMilli,
      })),
  });
});

app.get("/api/items", async (c) => {
  await requireActor(c, "inventory.read");
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const [items, pictured, recipes, recipeAlternatives, sales, credentialRows] = await Promise.all([
    db.orm.public.Item.orderBy((item) => item.sortOrder.asc()).orderBy((item) => item.name.asc())
      .select("id", "sku", "name", "description", "portion", "kcal", "proteinDg", "fatDg", "carbsDg", "sodiumMg", "allergens", "kind", "unit", "costCents", "priceCents", "deliveryPriceCents", "uberPriceCents", "stockMilli", "minStockMilli", "active", "publicVisible", "seasonal", "eventOnly", "component", "sortOrder", "createdAt")
      .all(),
    picturedRevs(),
    db.orm.public.RecipeLine.all(),
    db.orm.public.RecipeAlternative.all(),
    db.orm.public.SaleLine.include("sale", (sale) => sale.select("status", "createdAt")).all(),
    db.orm.public.ItemCredentialPrice.orderBy((row) => row.priceCents.asc()).all(),
  ]);
  const costOf = new Map(items.map((item) => [item.id, item.costCents]));
  const alternativesByLine = new Map<string, string[]>();
  for (const alternative of recipeAlternatives) {
    const list = alternativesByLine.get(alternative.recipeLineId) ?? [];
    list.push(alternative.ingredientId);
    alternativesByLine.set(alternative.recipeLineId, list);
  }
  const recipeCost = new Map<string, number>();
  for (const line of recipes) {
    const costs = [
      costOf.get(line.ingredientId) ?? 0,
      ...(alternativesByLine.get(line.id) ?? []).map((id) => costOf.get(id) ?? 0),
    ];
    const lineCost = referenceLineCost(line.qtyMilli, costs);
    recipeCost.set(line.productId, (recipeCost.get(line.productId) ?? 0) + lineCost);
  }
  const sold = new Map<string, number>();
  for (const line of sales) {
    if (line.sale?.status !== "PAID" || line.sale.createdAt.getTime() < since) continue;
    sold.set(line.itemId, (sold.get(line.itemId) ?? 0) + line.qtyMilli);
  }
  const recipeProducts = new Set(recipes.map((line) => line.productId));
  const credentialByItem = credentialPriceRulesByItem(credentialRows);
  const promos = await activePromotionsByItem(db);
  return c.json({
    items: items.map((item) => {
      const promo = item.kind === "PRODUCTO" ? promos.get(item.id) : undefined;
      const salePriceCents =
        promo && item.priceCents > 0 ? effectiveUnitPriceCents(item.priceCents, promo) : item.priceCents;
      return {
        ...item,
        salePriceCents,
        promotion: promo ? presentPromotion(promo, item.priceCents) : null,
        hasImage: pictured.has(item.id),
        imageRev: pictured.get(item.id) ?? 0,
        recipeCostCents: item.kind === "PRODUCTO" && recipeCost.has(item.id) ? recipeCost.get(item.id) ?? 0 : null,
        hasRecipe: item.kind === "PRODUCTO" && recipeProducts.has(item.id),
        soldMilli30: sold.get(item.id) ?? 0,
        credentialPrices: item.kind === "PRODUCTO" ? (credentialByItem.get(item.id) ?? []) : [],
      };
    }),
  });
});

app.get("/api/items/:id/image", async (c) => {
  const item = await db.orm.public.Item.where({ id: c.req.param("id") }).select("imageData", "kind", "active").first();
  const onTheMenu = item?.kind === "PRODUCTO" && item.active;
  if (!onTheMenu) {
    const actor = await actorFromRequest(c);
    if (!actor) throw new AppError("No autenticado", 401);
    if (!can(actor.role, "menu.read") && !can(actor.role, "inventory.read")) {
      throw new AppError("No tienes permiso para esto", 403);
    }
  }
  if (!item?.imageData) throw new AppError("Sin imagen", 404);
  const image = decodeImage(item.imageData);
  return c.body(image.bytes, 200, {
    "content-type": image.mime,
    "cache-control": "private, no-cache, max-age=0, must-revalidate",
  });
});

app.post("/api/items", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  const kind = text(body.kind, "Tipo");
  const unit = text(body.unit, "Unidad");
  if (!KINDS.has(kind) || !UNITS.has(unit)) throw new AppError("Tipo o unidad inválidos");
  const item = await db.transaction(async (tx) => {
    const name = text(body.name, "Nombre");
    const requested = typeof body.sku === "string" ? body.sku.trim() : "";
    const sku = requested ? cleanSku(requested) : await uniqueSku(tx, cleanSku(skuFromName(name)));
    if (requested && await tx.orm.public.Item.where({ sku }).first()) throw new AppError("Esa clave ya existe");
    const basePrice = Math.max(0, assertInt(body.priceCents ?? 0, "Precio"));
    const sortOrder =
      kind === "PRODUCTO"
        ? body.sortOrder !== undefined
          ? Math.max(0, assertInt(body.sortOrder, "Orden del menú"))
          : await nextMenuSortOrder(tx)
        : 0;
    const created = await tx.orm.public.Item.create({
      sku,
      name,
      ...sheetFrom(body),
      kind: kind as "INSUMO" | "PRODUCTO",
      unit: unit as "KG" | "G" | "L" | "ML" | "PZA",
      costCents: Math.max(0, assertInt(body.costCents ?? 0, "Costo")),
      priceCents: basePrice,
      deliveryPriceCents: Math.max(0, assertInt(body.deliveryPriceCents ?? basePrice, "Precio domicilio")),
      uberPriceCents: Math.max(0, assertInt(body.uberPriceCents ?? basePrice, "Precio Uber Eats")),
      minStockMilli: Math.max(0, assertInt(body.minStockMilli ?? 0, "Mínimo")),
      seasonal: kind === "PRODUCTO" && body.seasonal === true,
      eventOnly: kind === "PRODUCTO" && body.eventOnly === true,
      component: kind === "PRODUCTO" && body.component === true,
      publicVisible: !(kind === "PRODUCTO" && body.component === true),
      sortOrder,
    });
    await audit(tx, { actorId: actor.id, action: "catalog.create", entity: "Item", entityId: created.id });
    return created;
  });
  return c.json({ item: withoutImage(item) }, 201);
});

app.patch("/api/items/:id", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  const id = c.req.param("id");
  const data: {
    sku?: string;
    name?: string;
    priceCents?: number;
    deliveryPriceCents?: number;
    uberPriceCents?: number;
    costCents?: number;
    unit?: "KG" | "G" | "L" | "ML" | "PZA";
    minStockMilli?: number;
    active?: boolean;
    publicVisible?: boolean;
    seasonal?: boolean;
    eventOnly?: boolean;
    component?: boolean;
    sortOrder?: number;
    imageData?: string | null;
    imageRev?: number;
    description?: string;
    portion?: string;
    allergens?: string;
    kcal?: number;
    proteinDg?: number;
    fatDg?: number;
    carbsDg?: number;
    sodiumMg?: number;
  } = {};
  Object.assign(data, sheetFrom(body));
  if (body.name !== undefined) data.name = text(body.name, "Nombre");
  if (body.sku !== undefined) data.sku = cleanSku(String(body.sku));
  if (body.priceCents !== undefined) data.priceCents = Math.max(0, assertInt(body.priceCents, "Precio"));
  if (body.deliveryPriceCents !== undefined) {
    data.deliveryPriceCents = Math.max(0, assertInt(body.deliveryPriceCents, "Precio domicilio"));
  }
  if (body.uberPriceCents !== undefined) {
    data.uberPriceCents = Math.max(0, assertInt(body.uberPriceCents, "Precio Uber Eats"));
  }
  if (body.costCents !== undefined) data.costCents = Math.max(0, assertInt(body.costCents, "Costo"));
  if (body.unit !== undefined) {
    const unit = text(body.unit, "Unidad");
    if (!UNITS.has(unit)) throw new AppError("Unidad inválida");
    data.unit = unit as "KG" | "G" | "L" | "ML" | "PZA";
  }
  if (body.minStockMilli !== undefined) {
    data.minStockMilli = Math.max(0, assertInt(body.minStockMilli, "Mínimo"));
  }
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") throw new AppError("Activo debe ser sí o no");
    data.active = body.active;
  }
  if (body.publicVisible !== undefined) {
    if (typeof body.publicVisible !== "boolean") throw new AppError("Visible en menú debe ser sí o no");
    data.publicVisible = body.publicVisible;
  }
  if (body.seasonal !== undefined) {
    if (typeof body.seasonal !== "boolean") throw new AppError("De temporada debe ser sí o no");
    data.seasonal = body.seasonal;
  }
  if (body.eventOnly !== undefined) {
    if (typeof body.eventOnly !== "boolean") throw new AppError("Solo eventos debe ser sí o no");
    data.eventOnly = body.eventOnly;
  }
  if (body.component !== undefined) {
    if (typeof body.component !== "boolean") throw new AppError("Componente debe ser sí o no");
    data.component = body.component;
    if (body.component) data.publicVisible = false;
  }
  if (body.sortOrder !== undefined) {
    data.sortOrder = Math.max(0, assertInt(body.sortOrder, "Orden del menú"));
  }
  let credentialPrices: { schemaKey: string; label: string; priceCents: number }[] | undefined;
  if (body.credentialPrices !== undefined) {
    if (!Array.isArray(body.credentialPrices)) throw new AppError("Los precios con credencial no son válidos");
    const allowed = new Set(CREDENTIAL_PRICE_OPTIONS.map((option) => option.id));
    const seen = new Set<string>();
    credentialPrices = body.credentialPrices.map((raw) => {
      if (!raw || typeof raw !== "object") throw new AppError("Precio con credencial inválido");
      const rule = raw as Record<string, unknown>;
      const schemaKey = text(rule.schemaKey, "Credencial");
      if (!allowed.has(schemaKey as (typeof CREDENTIAL_PRICE_OPTIONS)[number]["id"])) {
        throw new AppError("Esa credencial no está disponible");
      }
      if (seen.has(schemaKey)) throw new AppError("Hay una credencial repetida");
      seen.add(schemaKey);
      const priceCents = Math.max(1, assertInt(rule.priceCents, "Precio con credencial"));
      const label = optionalText(rule.label)?.slice(0, 40) ?? "";
      return { schemaKey, label, priceCents };
    });
  }
  const item = await db.transaction(async (tx) => {
    const current = await tx.orm.public.Item.where({ id }).first();
    if (!current) throw new AppError("Artículo no encontrado", 404);
    if (data.eventOnly === true && current.kind !== "PRODUCTO") {
      throw new AppError("Solo los productos terminados pueden ser solo eventos");
    }
    if (data.component === true && current.kind !== "PRODUCTO") {
      throw new AppError("Solo los productos terminados pueden ser componentes");
    }
    if (data.sku && data.sku !== current.sku) {
      const taken = await tx.orm.public.Item.where({ sku: data.sku }).first();
      if (taken) throw new AppError("Esa clave ya existe");
    }
    if (body.imageData !== undefined) {
      data.imageData = imageField(body.imageData);
      data.imageRev = data.imageData ? Math.max(1, current.imageRev + 1) : 0;
    }
    await tx.orm.public.Item.where({ id }).update(data);
    if (credentialPrices) {
      await tx.orm.public.ItemCredentialPrice.where({ itemId: id }).deleteAll();
      for (const rule of credentialPrices) {
        await tx.orm.public.ItemCredentialPrice.create({ itemId: id, ...rule });
      }
    }
    await audit(tx, { actorId: actor.id, action: "catalog.update", entity: "Item", entityId: id });
    return tx.orm.public.Item.where({ id }).first();
  });
  if (!item) throw new AppError("Artículo no encontrado", 404);
  return c.json({ item: withoutImage(item) });
});

app.post("/api/items/reorder", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  if (!Array.isArray(body.ids)) throw new AppError("Falta el orden del menú");
  const ids = body.ids.map((value) => entityId(value, "Producto"));
  if (ids.length === 0) throw new AppError("El menú no tiene productos");
  if (new Set(ids).size !== ids.length) throw new AppError("Hay productos repetidos en el orden");
  await db.transaction(async (tx) => {
    const products = await tx.orm.public.Item.where({ kind: "PRODUCTO" }).select("id").all();
    const valid = new Set(products.map((row) => row.id));
    if (ids.some((id) => !valid.has(id))) {
      throw new AppError("Hay un producto que no existe o no es de menú");
    }
    for (let index = 0; index < ids.length; index += 1) {
      await tx.orm.public.Item.where({ id: ids[index] }).update({ sortOrder: (index + 1) * 10 });
    }
    await audit(tx, {
      actorId: actor.id,
      action: "catalog.reorder",
      entity: "Item",
      detail: { count: ids.length },
    });
  });
  return c.json({ ok: true });
});

app.delete("/api/items/:id", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const id = c.req.param("id");
  await db.transaction(async (tx) => {
    const item = await tx.orm.public.Item.where({ id }).first();
    if (!item) throw new AppError("Artículo no encontrado", 404);
    if (item.stockMilli !== 0) {
      throw new AppError("Todavía tiene existencias. Registra la merma y después se puede borrar.");
    }
    const [sale, purchase, batch, consumption, waste, ingredient, alternativeIngredient] = await Promise.all([
      tx.orm.public.SaleLine.where({ itemId: id }).first(),
      tx.orm.public.PurchaseLine.where({ itemId: id }).first(),
      tx.orm.public.ProductionBatch.where({ productId: id }).first(),
      tx.orm.public.ProductionLine.where({ itemId: id }).first(),
      tx.orm.public.WasteRecord.where({ itemId: id }).first(),
      tx.orm.public.RecipeLine.where({ ingredientId: id }).first(),
      tx.orm.public.RecipeAlternative.where({ ingredientId: id }).first(),
    ]);
    if (sale || purchase || batch || consumption || waste || ingredient || alternativeIngredient) {
      throw new AppError("Ya tiene compras, producción, ventas o recetas. Apaga «Activo en el puesto» para ocultarlo; el historial se queda.");
    }
    await tx.orm.public.RecipeLine.where({ productId: id }).deleteAll();
    await tx.orm.public.Item.where({ id }).delete();
    await audit(tx, { actorId: actor.id, action: "catalog.delete", entity: "Item", entityId: id, detail: { name: item.name, sku: item.sku } });
  });
  return c.json({ ok: true });
});

app.get("/api/items/:id/recipe", async (c) => {
  await requireActor(c, "inventory.read");
  const productId = c.req.param("id");
  const lines = await db.orm.public.RecipeLine.where({ productId })
    .include("ingredient", (ingredient) => ingredient.select("id", "name", "sku", "unit"))
    .all();
  const alternatives = lines.length
    ? await db.orm.public.RecipeAlternative.where((row) => row.recipeLineId.in(lines.map((line) => line.id)))
        .orderBy((row) => row.sortOrder.asc())
        .all()
    : [];
  return c.json({
    lines: lines.map((line) => ({
      ...line,
      alternatives: alternatives
        .filter((alternative) => alternative.recipeLineId === line.id)
        .map((alternative) => ({ id: alternative.id, ingredientId: alternative.ingredientId })),
    })),
  });
});

app.put("/api/items/:id/recipe", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  if (!Array.isArray(body.lines)) throw new AppError("La receta no tiene líneas");
  const lines = body.lines.map((line) => {
    const row = line as Record<string, unknown>;
    return {
      ingredientId: text(row.ingredientId, "Insumo"),
      qtyMilli: assertInt(row.qtyMilli, "Cantidad"),
      alternatives: Array.isArray(row.alternatives)
        ? row.alternatives.map((alternative) => text(alternative, "Alternativa"))
        : [],
    };
  });
  await db.transaction((tx) =>
    replaceRecipe(tx, { productId: c.req.param("id"), actorId: actor.id, lines }),
  );
  return c.json({ ok: true });
});

app.get("/api/suppliers", async (c) => {
  await requireActor(c, "purchases.read");
  const suppliers = await db.orm.public.Supplier.orderBy((supplier) => supplier.name.asc()).all();
  return c.json({ suppliers });
});

app.get("/api/purchases/otros-insumo", async (c) => {
  await requireActor(c, "purchases.read");
  const item = await ensureOtrosInsumo();
  if (!item.active) {
    throw new AppError("Los gastos sueltos se registran en Finanzas > Movimiento express > Gasto.");
  }
  return c.json({ item: withoutImage(item) });
});

app.post("/api/purchases/insumos", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const unit = text(body.unit, "Unidad");
  const item = await db.transaction((tx) =>
    createPurchaseInsumo(tx, {
      name: text(body.name, "Nombre"),
      unit,
      actorId: actor.id,
    }),
  );
  return c.json({ item: withoutImage(item) }, 201);
});

app.post("/api/suppliers", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const supplier = await db.transaction(async (tx) => {
    const created = await tx.orm.public.Supplier.create({
      name: text(body.name, "Nombre"),
      rfc: optionalText(body.rfc) ?? null,
      phone: optionalText(body.phone) ?? null,
      notes: optionalText(body.notes) ?? null,
    });
    await audit(tx, { actorId: actor.id, action: "supplier.create", entity: "Supplier", entityId: created.id });
    return created;
  });
  return c.json({ supplier }, 201);
});

app.get("/api/purchases", async (c) => {
  await requireActor(c, "purchases.read");
  const purchases = await db.orm.public.Purchase.include("supplier", (supplier) =>
    supplier.select("id", "name"),
  )
    .include("lines", (line) => line.include("item", (item) => item.select("id", "name", "sku", "unit")))
    .orderBy((purchase) => purchase.number.desc())
    .limit(40)
    .all();
  const books = await trialBalance();
  const balance = (key: string) => books.rows.find((row) => row.systemKey === key)?.balance ?? 0;
  return c.json({
    purchases,
    cajaCents: balance("CAJA"),
    reservaCents: balance("CAJA_INSUMOS"),
    bancoCents: balance("BANCO"),
  });
});

app.post("/api/purchases", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const payWith = text(body.payWith, "Forma de pago");
  if (!PAY_WITH.has(payWith)) throw new AppError("Forma de pago inválida");
  const orderedAt = optionalDate(body.orderedAt, "La fecha y hora del pedido");
  const lines = parseBuyLines(body.lines);
  const purchase = await db.transaction(async (tx) => {
    const supplier = await tx.orm.public.Supplier.where({ id: text(body.supplierId, "Proveedor") }).first();
    if (!supplier || !supplier.active) throw new AppError("Proveedor no disponible");
    const number = await nextNumber(tx, "purchase");
    const created = await tx.orm.public.Purchase.create({
      number,
      supplierId: supplier.id,
      status: "ORDERED",
      payWith: payWith as "CAJA" | "BANCO" | "CREDITO" | "RESERVA",
      createdById: actor.id,
      ...(orderedAt ? { orderedAt } : {}),
      ...(optionalText(body.note) ? { note: optionalText(body.note) } : {}),
    });
    await insertBuyLines(tx, created.id, lines);
    await audit(tx, { actorId: actor.id, action: "purchase.create", entity: "Purchase", entityId: created.id });
    return created;
  });
  return c.json({ purchase }, 201);
});

app.patch("/api/purchases/:id", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const payWith = text(body.payWith, "Forma de pago");
  if (!PAY_WITH.has(payWith)) throw new AppError("Forma de pago inválida");
  const orderedAt = optionalDate(body.orderedAt, "La fecha y hora del pedido");
  const lines = parseBuyLines(body.lines);
  const supplierId = text(body.supplierId, "Proveedor");
  await db.transaction(async (tx) => {
    const purchase = await tx.orm.public.Purchase.where({ id: c.req.param("id") }).forUpdate().first();
    if (!purchase) throw new AppError("Compra no encontrada", 404);
    if (purchase.status !== "ORDERED") throw new AppError("Solo se modifican las órdenes pedidas");
    const supplier = await tx.orm.public.Supplier.where({ id: supplierId }).first();
    if (!supplier || !supplier.active) throw new AppError("Proveedor no disponible");
    await tx.orm.public.Purchase.where({ id: purchase.id }).update({
      supplierId: supplier.id,
      payWith: payWith as "CAJA" | "BANCO" | "CREDITO" | "RESERVA",
      ...(orderedAt ? { orderedAt } : {}),
    });
    await tx.orm.public.PurchaseLine.where({ purchaseId: purchase.id }).deleteAll();
    await insertBuyLines(tx, purchase.id, lines);
    await audit(tx, {
      actorId: actor.id,
      action: "purchase.update",
      entity: "Purchase",
      entityId: purchase.id,
      detail: { lines: lines.length, payWith, supplierId: supplier.id },
    });
  });
  return c.json({ ok: true });
});

app.post("/api/purchases/:id/receive", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c, true);
  const receivedAt = optionalDate(body.receivedAt, "La fecha y hora de recepción");
  const result = await db.transaction((tx) =>
    receivePurchase(tx, c.req.param("id"), actor.id, receivedAt),
  );
  return c.json(result);
});

app.post("/api/purchases/:id/cancel", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const result = await db.transaction((tx) =>
    cancelPurchase(tx, { purchaseId: c.req.param("id"), actorId: actor.id }),
  );
  return c.json(result);
});

app.post("/api/purchases/:id/supplier", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const supplierId = text(body.supplierId, "Comercio");
  await db.transaction(async (tx) => {
    const purchase = await tx.orm.public.Purchase.where({ id: c.req.param("id") }).forUpdate().first();
    if (!purchase) throw new AppError("Compra no encontrada", 404);
    if (purchase.status === "CANCELLED") throw new AppError("La compra está cancelada");
    const supplier = await tx.orm.public.Supplier.where({ id: supplierId }).first();
    if (!supplier || !supplier.active) throw new AppError("Comercio no disponible");
    if (purchase.supplierId === supplier.id) return;
    await tx.orm.public.Purchase.where({ id: purchase.id }).update({ supplierId: supplier.id });
    await audit(tx, {
      actorId: actor.id,
      action: "purchase.supplier",
      entity: "Purchase",
      entityId: purchase.id,
      detail: { from: purchase.supplierId, to: supplier.id },
    });
  });
  return c.json({ ok: true });
});

function purseOf(value: unknown): Purse {
  const into = text(value, "Destino");
  if (into !== "CAJA" && into !== "BANCO" && into !== "CAJA_INSUMOS") {
    throw new AppError("Elige caja de cambio, reserva de insumos o banco");
  }
  return into;
}

app.get("/api/finance", async (c) => {
  await requireActor(c, "ledger.read");
  return c.json(await financeView());
});

app.get("/api/finance/withdrawable", async (c) => {
  await requireActor(c, "ledger.post");
  return c.json(await withdrawableProfit());
});

app.get("/api/assets", async (c) => {
  await requireActor(c, "assets.read");
  return c.json(await assetsView());
});

app.post("/api/assets", async (c) => {
  const actor = await requireActor(c, "assets.write");
  const parsed = parseAssetPurchase(await readJson(c));
  const entry = await db.transaction((tx) =>
    registerAssetPurchase(tx, { actorId: actor.id, ...parsed }),
  );
  return c.json(entry, 201);
});

app.post("/api/assets/depreciate", async (c) => {
  const actor = await requireActor(c, "assets.write");
  const body = await readJson(c);
  const month = typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month)
    ? body.month
    : mexicoDay().slice(0, 7);
  const result = await db.transaction((tx) => closeDepreciation(tx, { actorId: actor.id, month }));
  return c.json(result);
});

app.post("/api/assets/:id/dispose", async (c) => {
  const actor = await requireActor(c, "assets.write");
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    disposeAsset(tx, { actorId: actor.id, assetId: c.req.param("id"), note: optionalText(body.note) }),
  );
  return c.json(result);
});

app.get("/api/reports/payback", async (c) => {
  await requireActor(c, "reports.payback");
  return c.json(await paybackReport());
});

app.post("/api/finance", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const body = await readJson(c);
  const kind = text(body.kind, "Movimiento") as FinanceKind;
  const into = purseOf(body.into);
  const amountCents = assertInt(body.amountCents, "Importe");
  const note = optionalText(body.note);
  const category = optionalText(body.category);
  const occurredAt = optionalDate(body.occurredAt, "La fecha y hora del movimiento");
  const run = {
    fund: fundShop,
    withdraw: withdrawShop,
    profit: withdrawProfit,
    expense: recordExpense,
    income: recordIncome,
  }[kind];
  if (!run) throw new AppError("Ese movimiento no existe");
  const entry = await db.transaction((tx) =>
    run(tx, {
      actorId: actor.id,
      into,
      amountCents,
      ...(note ? { note } : {}),
      ...(category ? { category } : {}),
      ...(occurredAt ? { postedAt: occurredAt } : {}),
    }),
  );
  return c.json(entry, 201);
});

app.post("/api/finance/:id/undo", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const entry = await db.transaction((tx) => undoFinance(tx, { actorId: actor.id, entryId: c.req.param("id") }));
  return c.json(entry);
});

app.post("/api/finance/transfer", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const body = await readJson(c);
  const from = text(body.from, "Origen");
  const to = text(body.to, "Destino");
  if ((from !== "CAJA" && from !== "CAJA_INSUMOS") || (to !== "CAJA" && to !== "CAJA_INSUMOS")) {
    throw new AppError("El traspaso es entre caja de cambio y reserva de insumos");
  }
  const amountCents = assertInt(body.amountCents, "Importe");
  const note = optionalText(body.note);
  const occurredAt = optionalDate(body.occurredAt, "La fecha y hora del traspaso");
  const entry = await db.transaction((tx) =>
    transferCash(tx, {
      actorId: actor.id,
      from: from as CashPurse,
      to: to as CashPurse,
      amountCents,
      ...(note ? { note } : {}),
      ...(occurredAt ? { postedAt: occurredAt } : {}),
    }),
  );
  return c.json(entry, 201);
});

app.post("/api/funds", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const body = await readJson(c);
  const into = purseOf(body.into);
  const amountCents = assertInt(body.amountCents, "Importe");
  const note = optionalText(body.note);
  const occurredAt = optionalDate(body.occurredAt, "La fecha y hora del movimiento");
  const entry = await db.transaction((tx) =>
    fundShop(tx, {
      actorId: actor.id,
      into,
      amountCents,
      ...(note ? { note } : {}),
      ...(occurredAt ? { postedAt: occurredAt } : {}),
    }),
  );
  return c.json(entry, 201);
});

app.post("/api/funds/:id/undo", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const entry = await db.transaction((tx) => undoFinance(tx, { actorId: actor.id, entryId: c.req.param("id") }));
  return c.json(entry);
});

app.post("/api/payments/supplier", async (c) => {
  const actor = await requireActor(c, "purchases.manage");
  const body = await readJson(c);
  const amount = assertInt(body.amountCents, "Importe");
  const from = text(body.from, "Origen");
  if (amount <= 0) throw new AppError("El importe debe ser mayor a cero");
  if (from !== "CAJA" && from !== "BANCO" && from !== "CAJA_INSUMOS") {
    throw new AppError("Paga desde caja de cambio, reserva de insumos o banco");
  }
  const occurredAt = optionalDate(body.occurredAt, "La fecha y hora del abono");
  const entry = await db.transaction(async (tx) => {
    const owed = await accountBalance(tx, "CXP");
    if (owed < amount) throw new AppError("El importe supera lo que se debe a proveedores");
    const available = await accountBalance(tx, from);
    if (available < amount) throw new AppError("No hay saldo suficiente");
    const posted = await postJournal(tx, {
      description: optionalText(body.note) ?? "Pago a proveedores",
      sourceType: "PAYMENT",
      createdById: actor.id,
      ...(occurredAt ? { postedAt: occurredAt } : {}),
      lines: [
        { systemKey: "CXP", debit: amount },
        { systemKey: from, credit: amount },
      ],
    });
    await audit(tx, {
      actorId: actor.id,
      action: "supplier.pay",
      entity: "JournalEntry",
      entityId: posted.id,
      detail: { amount, from },
    });
    return posted;
  });
  return c.json({ number: entry.number });
});

app.get("/api/production", async (c) => {
  await requireActor(c, "production.run");
  const batches = await db.orm.public.ProductionBatch.select(
    "id",
    "number",
    "productId",
    "qtyMilli",
    "createdAt",
    "note",
  )
    .include("product", (product) => product.select("name", "sku"))
    .orderBy((batch) => batch.createdAt.desc())
    .limit(30)
    .all();
  return c.json({ batches });
});

app.post("/api/production", async (c) => {
  const actor = await requireActor(c, "production.run");
  const body = await readJson(c);
  const rawChoices = body.choices;
  const choices =
    rawChoices && typeof rawChoices === "object" && !Array.isArray(rawChoices)
      ? Object.fromEntries(
          Object.entries(rawChoices as Record<string, unknown>)
            .filter(([, value]) => typeof value === "string" && value.trim())
            .map(([key, value]) => [key, (value as string).trim()]),
        )
      : undefined;
  const result = await db.transaction((tx) =>
    produce(tx, {
      productId: entityId(body.productId, "Producto"),
      qtyMilli: assertInt(body.qtyMilli, "Cantidad"),
      actorId: actor.id,
      note: optionalText(body.note),
      ...(choices ? { choices } : {}),
    }),
  );
  return c.json(result, 201);
});

app.get("/api/waste", async (c) => {
  await requireActor(c, "waste.record");
  const reason = c.req.query("reason")?.trim() || "";
  const from = c.req.query("from")?.trim() || "";
  const to = c.req.query("to")?.trim() || "";
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);
  for (const value of [from, to]) {
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError("Fecha inválida");
  }
  if (reason && !isWasteReason(reason)) throw new AppError("Motivo de merma inválido");

  let query = db.orm.public.WasteRecord.include("item", (item) => item.select("name", "sku", "unit"));
  if (reason) query = query.where({ reason } as never);
  if (from) {
    const start = new Date(`${from}T00:00:00-06:00`);
    query = query.where((row) => row.createdAt.gte(start));
  }
  if (to) {
    const start = new Date(`${to}T00:00:00-06:00`);
    query = query.where((row) => row.createdAt.lt(new Date(start.getTime() + 86_400_000)));
  }
  const totalRow = await query.aggregate((agg) => ({ n: agg.count() }));
  const records = await query.orderBy((row) => row.createdAt.desc()).limit(limit).offset(offset).all();
  return c.json({ records, total: totalRow.n ?? 0, limit, offset, hasMore: offset + records.length < (totalRow.n ?? 0) });
});

app.post("/api/waste", async (c) => {
  const actor = await requireActor(c, "waste.record");
  const body = await readJson(c);
  const reason = text(body.reason, "Motivo");
  if (!isWasteReason(reason)) throw new AppError("Motivo de merma inválido");
  const result = await db.transaction((tx) =>
    recordWaste(tx, {
      itemId: entityId(body.itemId, "Artículo"),
      qtyMilli: assertInt(body.qtyMilli, "Cantidad"),
      reason,
      note: optionalText(body.note),
      actorId: actor.id,
    }),
  );
  return c.json(result, 201);
});

app.patch("/api/waste/:id", async (c) => {
  const actor = await requireActor(c, "waste.record");
  const body = await readJson(c);
  const reason = text(body.reason, "Motivo");
  if (!isWasteReason(reason)) throw new AppError("Motivo de merma inválido");
  const result = await db.transaction((tx) =>
    updateWasteReason(tx, {
      wasteId: entityId(c.req.param("id"), "Merma"),
      reason,
      note: optionalText(body.note),
      actorId: actor.id,
    }),
  );
  return c.json(result);
});

app.get("/api/inventory/adjustments", async (c) => {
  await requireActor(c, "inventory.read");
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  const adjustments = await db.orm.public.InventoryAdjustment.include("item", (item) =>
    item.select("name", "sku", "unit"),
  )
    .orderBy((row) => row.createdAt.desc())
    .limit(limit)
    .all();
  return c.json({ adjustments });
});

app.post("/api/inventory/adjust", async (c) => {
  const actor = await requireActor(c, "inventory.adjust");
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    adjustInventory(tx, {
      itemId: entityId(body.itemId, "Artículo"),
      countedMilli: assertInt(body.countedMilli, "Existencia contada"),
      reason: text(body.reason, "Motivo"),
      note: optionalText(body.note),
      actorId: actor.id,
    }),
  );
  return c.json(result, 201);
});

app.get("/api/shifts/current", async (c) => {
  const actor = await requirePosActor(c, "shift.manage");
  const shift = await db.orm.public.CashShift.where({ cashierId: actor.id, status: "OPEN" }).first();
  const books = await trialBalance();
  const cajaCents = books.rows.find((row) => row.systemKey === "CAJA")?.balance ?? 0;
  const reservaCents = books.rows.find((row) => row.systemKey === "CAJA_INSUMOS")?.balance ?? 0;
  const expectedCents = shift ? await shiftExpectedCents(db, shift) : null;
  const cajaAccount = await db.orm.public.Account.where({ systemKey: "CAJA" }).first();
  const start = startOfBusinessDay();
  const entries = await db.orm.public.JournalEntry.where((row) => row.postedAt.gte(start))
    .orderBy((row) => row.postedAt.asc())
    .all();
  const unassignedMovements: {
    id: string;
    postedAt: string;
    description: string;
    debit: number;
    credit: number;
    net: number;
  }[] = [];
  let unassignedCents = 0;
  if (cajaAccount) {
    for (const entry of entries) {
      if (entry.shiftId) continue;
      const lines = await db.orm.public.JournalLine.where({ entryId: entry.id, accountId: cajaAccount.id }).all();
      if (!lines.length) continue;
      const debit = lines.reduce((sum, line) => sum + line.debit, 0);
      const credit = lines.reduce((sum, line) => sum + line.credit, 0);
      unassignedCents += debit - credit;
      unassignedMovements.push({
        id: entry.id,
        postedAt: entry.postedAt.toISOString(),
        description: entry.description,
        debit,
        credit,
        net: debit - credit,
      });
    }
  }
  return c.json({ shift, cajaCents, reservaCents, expectedCents, unassignedCents, unassignedMovements });
});

app.get("/api/pos/overview", async (c) => {
  await requireActor(c, "pos.read");
  const openShift = await db.orm.public.CashShift.where({ status: "OPEN" })
    .orderBy((row) => row.openedAt.desc())
    .first();
  const shift =
    openShift ??
    (await db.orm.public.CashShift.where({ status: "CLOSED" })
      .orderBy((row) => row.openedAt.desc())
      .first());
  const books = await trialBalance();
  const cajaCents = books.rows.find((row) => row.systemKey === "CAJA")?.balance ?? 0;
  const reservaCents = books.rows.find((row) => row.systemKey === "CAJA_INSUMOS")?.balance ?? 0;
  const expectedCents = shift
    ? shift.status === "OPEN"
      ? await shiftExpectedCents(db, shift)
      : shift.expectedCents
    : null;
  const cashier = shift ? await db.orm.public.Actor.where({ id: shift.cashierId }).first() : null;
  const start = startOfBusinessDay();
  const sales = shift
    ? await db.orm.public.Sale.where({ shiftId: shift.id })
      .include("lines", (line) => line.include("item", (item) => item.select("name")))
      .orderBy((sale) => sale.createdAt.desc())
      .limit(50)
      .all()
    : await db.orm.public.Sale.where((sale) => sale.createdAt.gte(start))
      .include("lines", (line) => line.include("item", (item) => item.select("name")))
      .orderBy((sale) => sale.createdAt.desc())
      .limit(50)
      .all();
  return c.json({
    shift,
    cashierName: cashier?.displayName ?? null,
    cajaCents,
    reservaCents,
    expectedCents,
    sales: sales.map((sale) => ({
      id: sale.id,
      number: sale.number,
      status: sale.status,
      payMethod: sale.payMethod,
      totalCents: sale.totalCents,
      createdAt: sale.createdAt,
      lines: sale.lines.map((line) => ({
        name: line.item?.name ?? "",
        qtyMilli: line.qtyMilli,
      })),
    })),
  });
});

app.post("/api/shifts/open", async (c) => {
  const actor = await requirePosActor(c, "shift.manage");
  const body = await readJson(c);
  const shift = await db.transaction((tx) =>
    openShift(tx, {
      cashierId: actor.id,
      openingFloatCents: assertInt(body.openingFloatCents, "Fondo"),
      note: optionalText(body.note),
    }),
  );
  return c.json({ shift }, 201);
});

app.post("/api/shifts/close", async (c) => {
  const actor = await requirePosActor(c, "shift.manage");
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    closeShift(tx, {
      shiftId: text(body.shiftId, "Turno"),
      cashierId: actor.id,
      countedCents: assertInt(body.countedCents, "Conteo"),
      note: optionalText(body.note),
    }),
  );
  return c.json(result);
});

async function profitRequest(c: Context) {
  await requireActor(c, "reports.profit");
  const today = mexicoDay();
  const from = c.req.query("from")?.trim() || `${today.slice(0, 7)}-01`;
  const to = c.req.query("to")?.trim() || today;
  const groupBy = (c.req.query("groupBy")?.trim() || "day") as GroupBy;
  try {
    return await profitReport({ from, to, groupBy });
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : "No se pudo generar el reporte", 400);
  }
}

app.get("/api/reports/profit", async (c) => c.json(await profitRequest(c)));

app.get("/api/projection", async (c) => {
  await requireActor(c, "reports.profit");
  const from = c.req.query("from")?.trim();
  const to = c.req.query("to")?.trim();
  try {
    return c.json(await projectionView({ from, to }));
  } catch (error) {
    throw new AppError(error instanceof Error ? error.message : "No se pudo calcular el periodo", 400);
  }
});

app.get("/api/reports/profit.csv", async (c) => {
  const report = await profitRequest(c);
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const rows: (string | number)[][] = [
    [
      "Fecha",
      "Ventas netas",
      "COGS",
      "Utilidad bruta",
      "Merma",
      "Gastos del puesto",
      "Faltante de caja",
      "Comisiones",
      "Ajuste inventario",
      "Depreciación",
      "Sobrante de caja",
      "Otros ingresos",
      "Cancelaciones",
      "Utilidad neta",
      "Margen %",
    ],
  ];
  for (const day of report.byDay) {
    rows.push([
      day.day,
      day.revenueCents / 100,
      day.cogsCents / 100,
      day.grossProfitCents / 100,
      day.wasteCents / 100,
      day.operatingExpensesCents / 100,
      day.shortageCents / 100,
      day.commissionsCents / 100,
      day.inventoryAdjustmentCents / 100,
      day.depreciationCents / 100,
      day.surplusCents / 100,
      day.otherCents / 100,
      day.cancellationIncomeCents / 100,
      day.netProfitCents / 100,
      day.marginPct,
    ]);
  }
  rows.push([
    "TOTAL",
    report.revenue.netCents / 100,
    report.cogsCents / 100,
    report.grossProfitCents / 100,
    report.waste.totalCents / 100,
    report.expenses.operatingCents / 100,
    report.expenses.shortageCents / 100,
    report.expenses.commissionsCents / 100,
    report.expenses.inventoryAdjustmentCents / 100,
    report.depreciationCents / 100,
    report.otherIncome.surplusCents / 100,
    report.otherIncome.otherCents / 100,
    report.otherIncome.cancellationCents / 100,
    report.netProfitCents / 100,
    report.netMarginPct,
  ]);
  const csv = `\uFEFF${rows.map((row) => row.map(esc).join(",")).join("\r\n")}\r\n`;
  const actor = await requireActor(c, "reports.profit");
  await db.transaction(async (tx) =>
    audit(tx, {
      actorId: actor.id,
      action: "reports.profit.export",
      entity: "ProfitReport",
      detail: { from: report.from, to: report.to },
    }),
  );
  return c.body(csv, 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="ganancias-${report.from}-${report.to}.csv"`,
  });
});

app.get("/api/sales", async (c) => {
  const actor = await requireActor(c, "sales.read");
  const showCost = can(actor.role, "ledger.read") || can(actor.role, "production.run");
  const scope = c.req.query("scope");
  const status = c.req.query("status");
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);
  const saleListQuery = () =>
    db.orm.public.Sale.include("cashier", (cashier) => cashier.select("displayName")).include("lines", (line) =>
      line.include("item", (item) => item.select("name", "sku", "unit")),
    );

  let sales;
  if (scope === "shift") {
    await requireCajaDid(actor);
    const shift = await db.orm.public.CashShift.where({ cashierId: actor.id, status: "OPEN" }).first();
    sales = shift
      ? await db.orm.public.Sale.where({ shiftId: shift.id })
        .include("lines", (line) => line.include("item", (item) => item.select("name", "sku", "unit")))
        .orderBy((sale) => sale.createdAt.desc())
        .limit(30)
        .all()
      : [];
  } else if (status === "PAID" || status === "VOID") {
    sales = await saleListQuery()
      .where({ status })
      .orderBy((sale) => sale.createdAt.desc())
      .offset(offset)
      .limit(limit)
      .all();
  } else {
    sales = await saleListQuery().orderBy((sale) => sale.createdAt.desc()).offset(offset).limit(limit).all();
  }
  const total =
    scope === "shift"
      ? sales.length
      : await (async () => {
          const base =
            status === "PAID" || status === "VOID"
              ? db.orm.public.Sale.where({ status })
              : db.orm.public.Sale;
          const row = await base.aggregate((agg) => ({ n: agg.count() }));
          return row.n ?? 0;
        })();
  return c.json({
    total,
    limit: scope === "shift" ? sales.length : limit,
    offset: scope === "shift" ? 0 : offset,
    sales: sales.map((sale) => ({
      id: sale.id,
      number: sale.number,
      status: sale.status,
      payMethod: sale.payMethod,
      channel: sale.channel,
      totalCents: sale.totalCents,
      feeCents: sale.feeCents,
      netCents: sale.totalCents - sale.feeCents,
      externalRef: sale.externalRef,
      createdAt: sale.createdAt,
      cashierName:
        (sale as typeof sale & { cashier?: { displayName: string } | null }).cashier?.displayName ?? null,
      latitude: sale.latitude,
      longitude: sale.longitude,
      accuracyMeters: sale.accuracyMeters,
      locationNote: sale.locationNote,
      voidedAt: sale.voidedAt,
      voidReason: sale.voidReason,
      lines: sale.lines.map((line) => ({
        name: line.item?.name ?? "",
        sku: line.item?.sku ?? "",
        unit: line.item?.unit ?? "",
        qtyMilli: line.qtyMilli,
        unitPriceCents: line.unitPriceCents,
        ...(showCost ? { unitCostCents: line.unitCostCents } : {}),
      })),
    })),
  });
});

app.post("/api/sales", async (c) => {
  const actor = await requirePosActor(c, "pos.sell");
  const body = await readJson(c);
  const payMethod = text(body.payMethod, "Pago");
  if (!PAY.has(payMethod)) throw new AppError("Forma de cobro inválida");
  const channel = body.channel ?? "RUTA";
  if (!isSalesChannel(channel) || channel === "UBER_EATS") {
    throw new AppError("Canal inválido: Uber Eats se registra desde su propio módulo");
  }
  const ticketLines = asRows(body.lines, "El ticket está vacío");
  const withoutGps = body.withoutGps === true;
  const sentGps = body.latitude != null || body.longitude != null;
  const latitude = sentGps ? coordinate(body.latitude, "Latitud", -90, 90) : null;
  const longitude = sentGps ? coordinate(body.longitude, "Longitud", -180, 180) : null;
  const accuracyMeters = !sentGps || body.accuracyMeters == null
    ? null
    : Math.max(0, Math.round(coordinate(body.accuracyMeters, "Precisión", 0, 100_000)));
  const peyLinkId = optionalText(body.peyLinkId);
  if (peyLinkId) {
    const existing = await db.orm.public.Sale.where({ externalRef: `pey_link:${peyLinkId}` }).first();
    if (existing) {
      return c.json({
        id: existing.id,
        number: existing.number,
        channel: existing.channel,
        totalCents: existing.totalCents,
        discountCents: existing.discountCents,
        latitude: existing.latitude,
        longitude: existing.longitude,
        locationNote: existing.locationNote,
        lines: [],
        loyalty: null,
      }, 201);
    }
  }
  const result = await db.transaction((tx) =>
    sell(tx, {
      cashierId: actor.id,
      payMethod: payMethod as "CASH" | "CARD" | "TRANSFER",
      channel,
      customerId: optionalText(body.customerId),
      latitude,
      longitude,
      accuracyMeters,
      locationNote: withoutGps ? CIGO_LOCATION_WAIVER : null,
      externalRef: peyLinkId ? `pey_link:${peyLinkId}` : null,
      lines: ticketLines.map((row) => ({
        itemId: text(row.itemId, "Producto"),
        qtyMilli: assertInt(row.qtyMilli, "Cantidad"),
      })),
    }),
  );
  return c.json(result, 201);
});

app.post("/api/sales/external", async (c) => {
  const actor = await requireActor(c, "sales.external");
  const body = await readJson(c);
  const lines = asRows(body.lines, "El ticket está vacío");
  const feeCents = Math.max(0, assertInt(body.feeCents ?? 0, "Comisión"));
  const externalRef = optionalText(body.externalRef);
  const soldAt = body.soldAt == null ? undefined : new Date(text(body.soldAt, "Fecha"));
  if (soldAt && Number.isNaN(soldAt.getTime())) throw new AppError("Fecha inválida");
  const result = await db.transaction((tx) =>
    recordExternalSale(tx, {
      actorId: actor.id,
      lines: lines.map((row) => ({
        itemId: text(row.itemId, "Producto"),
        qtyMilli: assertInt(row.qtyMilli, "Cantidad"),
      })),
      feeCents,
      ...(externalRef ? { externalRef } : {}),
      ...(soldAt ? { soldAt } : {}),
    }),
  );
  return c.json(result, 201);
});

app.post("/api/sales/:id/void", async (c) => {
  const actor = await requireActor(c, "pos.void");
  const body = await readJson(c);
  await db.transaction((tx) =>
    voidSale(tx, {
      saleId: c.req.param("id"),
      actorId: actor.id,
      actorRole: actor.role,
      reason: text(body.reason, "Motivo"),
    }),
  );
  return c.json({ ok: true });
});

app.get("/api/ledger/trial-balance", async (c) => {
  await requireActor(c, "ledger.read");
  return c.json(await trialBalance());
});

function dayBounds(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new AppError("Día inválido");
  const start = new Date(`${day}T00:00:00-06:00`);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

function presentEntry(entry: {
  id: string;
  number: number;
  postedAt: Date;
  description: string;
  sourceType: string;
  createdBy?: { displayName: string } | null;
  lines: { debit: number; credit: number; memo: string | null; account?: { code: string; name: string } | null }[];
}) {
  return {
    id: entry.id,
    number: entry.number,
    postedAt: entry.postedAt,
    description: entry.description,
    sourceType: entry.sourceType,
    createdBy: entry.createdBy?.displayName ?? "",
    lines: entry.lines.map((line) => ({
      code: line.account?.code ?? "",
      name: line.account?.name ?? "",
      debit: line.debit,
      credit: line.credit,
      memo: line.memo,
    })),
  };
}

app.get("/api/ledger/days", async (c) => {
  await requireActor(c, "ledger.read");
  const month = c.req.query("month") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError("Mes inválido");
  const { start, end } = monthBounds(month);
  const entries = await db.orm.public.JournalEntry
    .where((entry) => entry.postedAt.gte(start))
    .where((entry) => entry.postedAt.lt(end))
    .select("postedAt")
    .all();
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = mexicoDay(entry.postedAt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return c.json({ days: [...counts].map(([day, count]) => ({ day, count })) });
});

app.get("/api/ledger/entries", async (c) => {
  await requireActor(c, "ledger.read");
  const day = c.req.query("day");
  const bounds = day ? dayBounds(day) : null;
  const listed = bounds
    ? await db.orm.public.JournalEntry
      .where((entry) => entry.postedAt.gte(bounds.start))
      .where((entry) => entry.postedAt.lt(bounds.end))
      .include("lines", (line) => line.include("account", (account) => account.select("code", "name")))
      .include("createdBy", (person) => person.select("displayName"))
      .orderBy((entry) => entry.number.asc())
      .limit(200)
      .all()
    : await db.orm.public.JournalEntry
      .include("lines", (line) => line.include("account", (account) => account.select("code", "name")))
      .include("createdBy", (person) => person.select("displayName"))
      .orderBy((entry) => entry.number.desc())
      .limit(40)
      .all();
  return c.json({ entries: listed.map(presentEntry) });
});

app.post("/api/ledger/entries", async (c) => {
  const actor = await requireActor(c, "ledger.post");
  const body = await readJson(c);
  const journalLines = asRows(body.lines, "El asiento necesita líneas");
  if (journalLines.length < 2) throw new AppError("El asiento necesita líneas");
  const entry = await db.transaction(async (tx) => {
    const posted = await postJournal(tx, {
      description: text(body.description, "Descripción"),
      sourceType: "MANUAL",
      createdById: actor.id,
      lines: journalLines.map((row) => ({
        code: text(row.code, "Cuenta"),
        debit: assertInt(row.debit ?? 0, "Cargo"),
        credit: assertInt(row.credit ?? 0, "Abono"),
        memo: optionalText(row.memo),
      })),
    });
    await audit(tx, {
      actorId: actor.id,
      action: "ledger.post",
      entity: "JournalEntry",
      entityId: posted.id,
    });
    return posted;
  });
  return c.json({ number: entry.number }, 201);
});

app.get("/api/users", async (c) => {
  await requireActor(c, "users.read");
  const users = await db.orm.public.Actor.select(
    "id",
    "displayName",
    "email",
    "did",
    "address",
    "role",
    "status",
    "createdAt",
  )
    .orderBy((user) => user.displayName.asc())
    .all();
  return c.json({ users: users.filter((user) => user.role !== "CLIENTE") });
});

app.post("/api/users", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const role = text(body.role, "Rol");
  if (!isStaffRole(role)) throw new AppError("Rol de personal inválido");
  const displayName = text(body.displayName, "Nombre");
  const did =
    body.did !== undefined && String(body.did ?? "").trim() ? canonicalDid(String(body.did)) : null;
  const email = String(body.email ?? "").trim().toLowerCase() || null;
  const passwordRaw = String(body.password ?? "");
  if (!did && !email) throw new AppError("Vincula un DID o asigna un correo de respaldo");
  let passwordHash: string | null = null;
  if (passwordRaw.trim()) {
    const password = text(passwordRaw, "Contraseña");
    if (password.length < 12) throw new AppError("La contraseña necesita al menos 12 caracteres");
    passwordHash = await hashPassword(password);
  } else if (!did) {
    throw new AppError("Sin DID vinculado hace falta contraseña");
  }
  const user = await db.transaction(async (tx) => {
    if (did) {
      const takenDid = await tx.orm.public.Actor.where({ did }).first();
      if (takenDid) throw new AppError("Ese DID ya está vinculado");
    }
    if (email) {
      const taken = await tx.orm.public.Actor.where({ email }).first();
      if (taken) throw new AppError("Ese correo ya existe");
    }
    const created = await tx.orm.public.Actor.create({
      displayName,
      email,
      passwordHash,
      mustChangePassword: Boolean(passwordHash),
      role,
      did,
      address: did ? parseDid(did).address : null,
    });
    await audit(tx, {
      actorId: actor.id,
      action: "user.create",
      entity: "Actor",
      entityId: created.id,
      detail: { role, didFirst: Boolean(did) },
    });
    return created;
  });
  return c.json({ user: presentActor(user) }, 201);
});

app.patch("/api/users/:id", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const id = c.req.param("id");
  const updated = await db.transaction(async (tx) => {
    const target = await tx.orm.public.Actor.where({ id }).forUpdate().first();
    if (!target) throw new AppError("Persona no encontrada", 404);
    const role = body.role === undefined ? target.role : text(body.role, "Rol");
    if (!isStaffRole(role)) throw new AppError("Rol de personal inválido");
    const promoting = target.role === "CLIENTE" && isStaffRole(role);
    const status = body.status === undefined ? target.status : text(body.status, "Estado");
    if (status !== "ACTIVE" && status !== "SUSPENDED") throw new AppError("Estado inválido");
    if (target.role === "ADMIN" && (role !== "ADMIN" || status !== "ACTIVE")) {
      const admins = await tx.orm.public.Actor.where({ role: "ADMIN", status: "ACTIVE" }).all();
      if (admins.length <= 1) throw new AppError("Debe quedar al menos un administrador activo");
    }
    let did = target.did;
    if (body.did === null) did = null;
    if (typeof body.did === "string" && body.did.trim()) {
      did = canonicalDid(body.did);
      const taken = await tx.orm.public.Actor.where({ did }).first();
      if (taken && taken.id !== target.id) throw new AppError("Ese DID ya está vinculado");
    }
    if (did !== target.did) {
      await tx.orm.public.IssuedCredential.where({ actorId: id, status: "ACTIVE" }).updateAll({
        status: "REVOKED",
        revokedAt: new Date(),
        revokeReason: "El DID de la cuenta cambió",
      });
    }
    let email = target.email;
    if (body.email !== undefined) {
      const next = String(body.email ?? "").trim().toLowerCase();
      email = next || null;
    }
    let passwordHash = target.passwordHash;
    let passwordChanged = false;
    if (body.password !== undefined && String(body.password).trim()) {
      const password = text(body.password, "Contraseña");
      if (password.length < 12) throw new AppError("La contraseña necesita al menos 12 caracteres");
      passwordHash = await hashPassword(password);
      passwordChanged = true;
    }
    if (promoting) {
      const didLinked = Boolean((did ?? target.did)?.trim());
      if (!didLinked) {
        if (!email) throw new AppError("Sin DID: asigna un correo de respaldo");
        const taken = await tx.orm.public.Actor.where({ email }).first();
        if (taken && taken.id !== target.id) throw new AppError("Ese correo ya existe");
        if (!passwordHash) throw new AppError("Sin DID: define una contraseña de al menos 12 caracteres");
      } else if (email && email !== target.email) {
        const taken = await tx.orm.public.Actor.where({ email }).first();
        if (taken && taken.id !== target.id) throw new AppError("Ese correo ya existe");
      }
      await tx.orm.public.IssuedCredential.where({ actorId: id, status: "ACTIVE" }).updateAll({
        status: "REVOKED",
        revokedAt: new Date(),
        revokeReason: "Pasó a personal del puesto",
      });
    } else if (email && email !== target.email) {
      const taken = await tx.orm.public.Actor.where({ email }).first();
      if (taken && taken.id !== target.id) throw new AppError("Ese correo ya existe");
    }
    await tx.orm.public.Actor.where({ id }).update({
      displayName: body.displayName === undefined ? target.displayName : text(body.displayName, "Nombre"),
      email,
      passwordHash,
      passwordChangedAt: passwordChanged ? new Date() : target.passwordChangedAt,
      mustChangePassword: passwordChanged ? true : target.mustChangePassword,
      role,
      status,
      did,
      address: did ? parseDid(did).address : null,
    });
    if (passwordChanged) await tx.orm.public.Session.where({ actorId: id }).deleteAll();
    await audit(tx, {
      actorId: actor.id,
      action: promoting ? "user.promote" : "user.update",
      entity: "Actor",
      entityId: id,
      detail: { role, status, did, promoted: promoting, passwordChanged },
    });
    const next = await tx.orm.public.Actor.where({ id }).first();
    if (!next) throw new AppError("Persona no encontrada", 404);
    return next;
  });
  return c.json({ user: presentActor(updated) });
});

app.delete("/api/users/:id", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = c.req.param("id");
  await db.transaction(async (tx) => {
    const target = await tx.orm.public.Actor.where({ id }).forUpdate().first();
    if (!target) throw new AppError("Persona no encontrada", 404);
    if (target.id === actor.id) throw new AppError("No puedes eliminar tu propia cuenta");
    if (target.role === "ADMIN") {
      const admins = await tx.orm.public.Actor.where({ role: "ADMIN" }).all();
      if (admins.length <= 1) throw new AppError("Debe quedar al menos un administrador");
    }
    const movements = [
      await tx.orm.public.JournalEntry.where({ createdById: id }).first(),
      await tx.orm.public.Purchase.where({ createdById: id }).first(),
      await tx.orm.public.ProductionBatch.where({ createdById: id }).first(),
      await tx.orm.public.WasteRecord.where({ createdById: id }).first(),
      await tx.orm.public.CashShift.where({ cashierId: id }).first(),
      await tx.orm.public.Sale.where({ cashierId: id }).first(),
    ];
    if (movements.some(Boolean)) {
      throw new AppError("Esta persona ya anotó movimientos del puesto. Suspéndela: el historial se queda en los libros.");
    }
    await tx.orm.public.Session.where({ actorId: id }).deleteAll();
    await tx.orm.public.LoyaltyStamp.where({ actorId: id }).deleteAll();
    await tx.orm.public.LoyaltyRedemption.where({ actorId: id }).deleteAll();
    await tx.orm.public.Sale.where({ customerId: id }).updateAll({ customerId: null });
    await tx.orm.public.IssuedCredential.where({ actorId: id, status: "ACTIVE" }).updateAll({
      status: "REVOKED",
      revokedAt: new Date(),
      revokeReason: "La cuenta fue eliminada",
    });
    await tx.orm.public.IssuedCredential.where({ actorId: id }).updateAll({ actorId: null });
    await tx.orm.public.AuditLog.where({ actorId: id }).updateAll({ actorId: null });
    await tx.orm.public.Actor.where({ id }).delete();
    await audit(tx, {
      actorId: actor.id,
      action: "user.delete",
      entity: "Actor",
      entityId: id,
      detail: { displayName: target.displayName, did: target.did },
    });
  });
  return c.json({ ok: true });
});

app.post("/api/users/:id/sessions/revoke", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = c.req.param("id");
  const target = await db.orm.public.Actor.where({ id }).first();
  if (!target) throw new AppError("Persona no encontrada", 404);
  const sessions = await db.orm.public.Session.where({ actorId: id }).all();
  await db.transaction(async (tx) => {
    await tx.orm.public.Session.where({ actorId: id }).deleteAll();
    await audit(tx, {
      actorId: actor.id,
      action: "auth.sessions.revoked",
      entity: "Actor",
      entityId: id,
      detail: { count: sessions.length, target: target.displayName },
    });
  });
  return c.json({ revoked: sessions.length });
});

app.get("/api/audit", async (c) => {
  await requireActor(c, "audit.read");
  const category = c.req.query("category")?.trim() || "todo";
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 50) || 50));
  const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
  const { listAuditEvents } = await import("../domain/audit-report.ts");
  const result = await listAuditEvents(db, { category, limit, offset });
  return c.json(result);
});

app.get("/api/audit/access", async (c) => {
  await requireActor(c, "audit.read");
  return c.json(await accessOverview(db));
});

app.get("/api/audit/access/session/:id/ip", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = c.req.param("id");
  const ip = await sessionFullIp(db, id);
  if (!ip) throw new AppError("Sesión no encontrada", 404);
  await db.transaction((tx) =>
    audit(tx, {
      actorId: actor.id,
      action: "access.ip.view",
      entity: "Session",
      entityId: id,
      detail: { kind: "session" },
    }),
  );
  return c.json({ ip });
});

app.get("/api/audit/access/event/:id/ip", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = c.req.param("id");
  const ip = await eventFullIp(db, id);
  if (!ip) throw new AppError("Evento sin IP registrada", 404);
  await db.transaction((tx) =>
    audit(tx, {
      actorId: actor.id,
      action: "access.ip.view",
      entity: "AuditLog",
      entityId: id,
      detail: { kind: "event" },
    }),
  );
  return c.json({ ip });
});

app.get("/api/audit/reconcile", async (c) => {
  await requireActor(c, "audit.read");
  const itemId = c.req.query("itemId")?.trim();
  const sku = c.req.query("sku")?.trim();
  const item = itemId
    ? await db.orm.public.Item.where({ id: itemId }).first()
    : sku
      ? await db.orm.public.Item.where({ sku }).first()
      : null;
  if (!item) throw new AppError("Elige un artículo del catálogo");
  const { reconcileItemStock } = await import("../domain/audit-report.ts");
  const report = await reconcileItemStock(db, item.id);
  if (!report) throw new AppError("Artículo no encontrado");
  return c.json(report);
});

app.get("/api/admin/beta-interest", async (c) => {
  await requireActor(c, "users.read");
  const rows = await db.orm.public.BetaInterest.orderBy((row) => row.createdAt.desc()).all();
  return c.json({
    total: rows.length,
    leads: rows.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      displayName: row.displayName,
      email: row.email,
      phone: row.phone,
      consentEmail: row.consentEmail,
      consentWhatsapp: row.consentWhatsapp,
      status: row.status,
      source: row.source,
      consentVersion: row.consentVersion,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  });
});

app.get("/api/admin/reviews", async (c) => {
  await requireActor(c, "users.read");
  const rows = await db.orm.public.ItemReview
    .include("item", (item) => item.select("name", "sku"))
    .include("customer", (customer) => customer.select("displayName", "email", "nickname"))
    .orderBy((row) => row.createdAt.desc())
    .limit(300)
    .all();
  return c.json({
    total: rows.length,
    reviews: rows.map((row) => ({
      id: row.id,
      itemId: row.itemId,
      itemName: row.item?.name ?? "Producto",
      itemSku: row.item?.sku ?? "",
      orderId: row.orderId,
      customerName: row.customer?.displayName ?? "Cliente",
      customerNickname: row.customer?.nickname ?? null,
      customerEmail: row.customer?.email ?? null,
      rating: row.rating,
      comment: row.comment,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  });
});

app.post("/api/admin/reviews/:id/status", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = entityId(c.req.param("id"), "Reseña");
  const body = await readJson(c);
  const status = body.status === "HIDDEN" ? "HIDDEN" : body.status === "PUBLISHED" ? "PUBLISHED" : null;
  if (!status) throw new AppError("Estado de reseña inválido");
  await db.transaction(async (tx) => {
    const row = await tx.orm.public.ItemReview.where({ id }).update({ status });
    if (!row) throw new AppError("Reseña no encontrada", 404);
    await audit(tx, {
      actorId: actor.id,
      action: "review.status",
      entity: "ItemReview",
      entityId: id,
      detail: { status },
    });
  });
  return c.json({ ok: true });
});

app.delete("/api/admin/reviews/:id", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const id = entityId(c.req.param("id"), "Reseña");
  await db.transaction(async (tx) => {
    const row = await tx.orm.public.ItemReview.where({ id }).first();
    if (!row) throw new AppError("Reseña no encontrada", 404);
    await tx.orm.public.ItemReview.where({ id }).delete();
    await audit(tx, {
      actorId: actor.id,
      action: "review.delete",
      entity: "ItemReview",
      entityId: id,
      detail: { itemId: row.itemId, orderId: row.orderId, rating: row.rating },
    });
  });
  return c.json({ ok: true });
});

app.get("/api/permissions", async (c) => {
  await requireActor(c, "users.read");
  return c.json({ matrix: permissionMatrix() });
});

async function menuItems(customerId?: string) {
  const [items, pictured, promos, reviewRows, credentialRows] = await Promise.all([
    db.orm.public.Item.where({ kind: "PRODUCTO", active: true, publicVisible: true, component: false })
      .orderBy((item) => item.sortOrder.asc())
      .orderBy((item) => item.name.asc())
      .select("id", "sku", "name", "description", "portion", "kcal", "proteinDg", "fatDg", "carbsDg", "sodiumMg", "allergens", "priceCents", "deliveryPriceCents", "uberPriceCents", "seasonal", "eventOnly")
      .all(),
    picturedRevs(),
    activePromotionsByItem(db),
    db.orm.public.ItemReview.where({ status: "PUBLISHED" }).select("itemId", "rating").all(),
    db.orm.public.ItemCredentialPrice.select("itemId", "schemaKey", "label", "priceCents").all(),
  ]);
  const ratings = new Map<string, { sum: number; count: number }>();
  for (const row of reviewRows) {
    const current = ratings.get(row.itemId) ?? { sum: 0, count: 0 };
    current.sum += row.rating;
    current.count += 1;
    ratings.set(row.itemId, current);
  }
  const credentialByItem = credentialPriceRulesByItem(credentialRows);
  const customerSchemas = customerId ? await credentialSchemasForCustomer(db, customerId) : undefined;
  return items.map((item) => {
    const promo = promos.get(item.id);
    const basePriceCents = item.priceCents;
    const unitPriceCents = promo ? effectiveUnitPriceCents(basePriceCents, promo) : basePriceCents;
    const onPromo = promo && unitPriceCents < basePriceCents;
    const rating = ratings.get(item.id);
    const credentialRules = credentialByItem.get(item.id) ?? [];
    const eligibleRule = bestCredentialRule(credentialRules, customerSchemas);
    const teaserRule = bestCredentialTeaser(credentialRules);
    const shownRule = eligibleRule ?? teaserRule;
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      description: item.description,
      portion: item.portion,
      kcal: item.kcal,
      proteinDg: item.proteinDg,
      fatDg: item.fatDg,
      carbsDg: item.carbsDg,
      sodiumMg: item.sodiumMg,
      allergens: item.allergens,
      priceCents: unitPriceCents,
      deliveryPriceCents: item.deliveryPriceCents,
      uberPriceCents: item.uberPriceCents,
      seasonal: item.seasonal,
      eventOnly: item.eventOnly,
      credentialPriceCents: eligibleRule?.priceCents ?? null,
      credentialTeaserPriceCents: teaserRule?.priceCents ?? null,
      credentialLabel: shownRule ? shownRule.label || credentialPriceLabel(shownRule.schemaKey) : null,
      credentialSchemaKey: shownRule?.schemaKey ?? null,
      credentialEligible: Boolean(eligibleRule),
      ratingCount: rating?.count ?? 0,
      ratingAvg: rating ? Math.round((rating.sum / rating.count) * 10) / 10 : 0,
      listPriceCents: onPromo ? basePriceCents : null,
      promotion: promo ? presentPromotion(promo, basePriceCents) : null,
      hasImage: pictured.has(item.id),
      imageRev: pictured.get(item.id) ?? 0,
    };
  });
}

app.get("/api/public/menu", async (c) => {
  const [items, promotions] = await Promise.all([menuItems(), livePromotionSummaries(db)]);
  return c.json({ items, promotions, loyalty: null });
});

app.get("/api/public/items/:itemId/reviews", async (c) => {
  const itemId = entityId(c.req.param("itemId"), "Producto");
  const [reviews, ratings] = await Promise.all([
    db.orm.public.ItemReview.where({ itemId, status: "PUBLISHED" })
      .include("customer", (customer) => customer.select("displayName", "nickname"))
      .orderBy((row) => row.createdAt.desc())
      .limit(50)
      .all(),
    db.orm.public.ItemReview.where({ itemId, status: "PUBLISHED" }).select("rating").all(),
  ]);
  const count = ratings.length;
  const average = count ? Math.round((ratings.reduce((sum, row) => sum + row.rating, 0) / count) * 10) / 10 : 0;
  return c.json({
    summary: { count, average },
    reviews: reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      reviewer:
        review.customer?.nickname?.trim() ||
        (review.customer?.displayName ?? "Cliente").split(/\s+/)[0],
      createdAt: review.createdAt.toISOString(),
    })),
  });
});

// Configuración pública de la zona de entrega. Solo se expone si está configurada.
app.get("/api/public/coverage", (c) => {
  const { delivery } = env;
  if (!delivery.configured || delivery.lat == null || delivery.lng == null) return c.json({ coverage: null });
  return c.json({
    coverage: {
      center: { lat: delivery.lat, lng: delivery.lng },
      radiusMeters: delivery.radiusMeters,
      uberEatsUrl: delivery.uberEatsUrl,
      orderUrl: delivery.orderUrl,
      preview: delivery.preview,
    },
  });
});

app.get("/api/menu", async (c) => {
  const actor = await requireActor(c, "menu.read");
  const loyalty = actor.role === "CLIENTE" ? await db.transaction((tx) => loyaltyCard(tx, actor.id)) : null;
  const [items, promotions] = await Promise.all([
    menuItems(actor.role === "CLIENTE" ? actor.id : undefined),
    livePromotionSummaries(db),
  ]);
  return c.json({ items, promotions, loyalty });
});

function visitWhen(date: Date) {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

app.get("/api/me/checkout", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El checkout es de clientes", 403);
  const [addresses, beta, credentialSchemas] = await Promise.all([
    db.orm.public.CustomerAddress.where({ actorId: actor.id })
      .orderBy((row) => row.createdAt.asc())
      .all(),
    db.orm.public.BetaInterest.where({ actorId: actor.id }).first(),
    credentialSchemasForCustomer(db, actor.id),
  ]);
  const delivery = env.delivery;
  return c.json({
    customer: {
      id: actor.id,
      displayName: actor.displayName,
      email: actor.email,
      phone: actor.phone,
      did: actor.did,
    },
    addresses,
    beta: beta
      ? {
          consentEmail: beta.consentEmail,
          consentWhatsapp: beta.consentWhatsapp,
          status: beta.status,
          updatedAt: beta.updatedAt.toISOString(),
        }
      : null,
    credentialSchemas: [...credentialSchemas],
    coverage:
      delivery.configured && delivery.lat != null && delivery.lng != null
        ? {
            center: { lat: delivery.lat, lng: delivery.lng },
            radiusMeters: delivery.radiusMeters,
            preview: delivery.preview,
            uberEatsUrl: delivery.uberEatsUrl,
            orderUrl: delivery.orderUrl,
          }
        : null,
  });
});

app.put("/api/me/profile", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El perfil es de clientes", 403);
  const body = await readJson(c);
  const raw = optionalText(body.nickname);
  let nickname: string | null = null;
  if (raw) {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (clean.length < 2 || clean.length > 30) {
      throw new AppError("El apodo usa entre 2 y 30 caracteres");
    }
    if (!/^[\p{L}\p{N} ._-]+$/u.test(clean)) {
      throw new AppError("El apodo solo admite letras, números, espacios, punto, guion y guion bajo");
    }
    const taken = await db.orm.public.Actor.where({ nickname: clean }).first();
    if (taken && taken.id !== actor.id) throw new AppError("Ese apodo ya está en uso");
    nickname = clean;
  }
  await db.transaction(async (tx) => {
    await tx.orm.public.Actor.where({ id: actor.id }).update({ nickname });
    await audit(tx, {
      actorId: actor.id,
      action: "customer.nickname",
      entity: "Actor",
      entityId: actor.id,
      detail: { nickname },
    });
  });
  return c.json({ nickname });
});

app.put("/api/me/checkout", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El checkout es de clientes", 403);
  const body = await readJson(c);
  const phone = phoneField(body.phone);
  const email = emailField(body.email);
  const taken = await db.orm.public.Actor.where({ email }).first();
  if (taken && taken.id !== actor.id) throw new AppError("Ese correo ya está en otra cuenta");
  const updated = await db.transaction(async (tx) => {
    await tx.orm.public.Actor.where({ id: actor.id }).update({ phone, email });
    await audit(tx, {
      actorId: actor.id,
      action: "customer.checkout",
      entity: "Actor",
      entityId: actor.id,
      detail: { phone, email },
    });
    return tx.orm.public.Actor.where({ id: actor.id }).first();
  });
  return c.json({ actor: presentActor(updated!) });
});

app.post("/api/me/beta-interest", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("La beta de CiGo es para clientes", 403);
  const body = await readJson(c);
  const consentEmail = body.consentEmail === true;
  const consentWhatsapp = body.consentWhatsapp === true;
  const existingBeta = await db.orm.public.BetaInterest.where({ actorId: actor.id }).first();
  if (!consentEmail && !consentWhatsapp && !existingBeta) {
    throw new AppError("Elige al menos un canal para recibir novedades de la beta.");
  }
  let email: string | undefined;
  if (optionalText(body.email)) email = emailField(body.email);
  else if (consentEmail && actor.email) email = emailField(actor.email);
  let phone: string | undefined;
  if (optionalText(body.phone)) phone = phoneField(body.phone);
  else if (consentWhatsapp && actor.phone) phone = phoneField(actor.phone);
  if (consentEmail && !email) throw new AppError("Necesitamos tu correo para avisarte de la beta.");
  if (consentWhatsapp && !phone) throw new AppError("Necesitamos tu WhatsApp para avisarte de la beta.");
  if (email && email !== actor.email) {
    const taken = await db.orm.public.Actor.where({ email }).first();
    if (taken && taken.id !== actor.id) throw new AppError("Ese correo ya está en otra cuenta");
  }
  const optedOut = !consentEmail && !consentWhatsapp;
  const beta = await db.transaction(async (tx) => {
    if (email || phone) {
      await tx.orm.public.Actor.where({ id: actor.id }).update({
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
      });
    }
    const data = {
      displayName: optedOut ? null : actor.displayName,
      consentEmail,
      consentWhatsapp,
      consentVersion: BETA_CONSENT_VERSION,
      status: optedOut ? "OPTED_OUT" : "INTERESTED",
    };
    const row = existingBeta
      ? await tx.orm.public.BetaInterest.where({ id: existingBeta.id }).update({
          ...data,
          email: optedOut ? null : (email ?? existingBeta.email ?? null),
          phone: optedOut ? null : (phone ?? existingBeta.phone ?? null),
          ...(optedOut ? { notes: "Consentimiento de marketing revocado por la persona" } : {}),
        })
      : await tx.orm.public.BetaInterest.create({
          actorId: actor.id,
          source: "checkout",
          ...data,
          email: optedOut ? null : (email ?? null),
          phone: optedOut ? null : (phone ?? null),
        });
    if (!row) throw new AppError("No se pudo guardar tu interés en la beta", 500);
    await audit(tx, {
      actorId: actor.id,
      action: "beta.interest",
      entity: "BetaInterest",
      entityId: row.id,
      detail: { consentEmail, consentWhatsapp, consentVersion: BETA_CONSENT_VERSION, status: row.status },
    });
    return row;
  });
  return c.json({
    beta: {
      consentEmail: beta.consentEmail,
      consentWhatsapp: beta.consentWhatsapp,
      status: beta.status,
      updatedAt: beta.updatedAt.toISOString(),
    },
  });
});

const MAPS_SHORT_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);

function isMapsHost(host: string) {
  const value = host.toLowerCase();
  if (value === "maps.apple.com" || value === "maps.app.goo.gl" || value === "goo.gl") return true;
  return /^(?:www\.|maps\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(value);
}

function mapsCoordinates(text: string) {
  const patterns = [
    /\/(?:search|place|dir)\/(-?\d{1,3}(?:\.\d+)?),\+?(-?\d{1,3}(?:\.\d+)?)/,
    /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/,
    /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination)=(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180
    ) {
      return { latitude, longitude };
    }
  }
  return null;
}

function mapsAddressName(value: string) {
  const clean = value.replace(/\+/g, " ").trim();
  if (!clean) return null;
  try {
    const decoded = decodeURIComponent(clean).replace(/\s+/g, " ").trim();
    return decoded.length >= 3 && decoded.length <= 240 ? decoded : null;
  } catch {
    return clean.length >= 3 && clean.length <= 240 ? clean : null;
  }
}

function looksLikeCoordinates(value: string) {
  return /^-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?$/.test(value.trim());
}

function mapsAddressFromUrl(url: URL) {
  const place = url.pathname.match(/\/(?:place|search)\/([^/]+)/);
  if (place?.[1]) {
    const name = mapsAddressName(place[1]);
    if (name && !looksLikeCoordinates(name)) return name;
  }
  const query = url.searchParams.get("q") ?? url.searchParams.get("query");
  if (query) {
    const name = mapsAddressName(query);
    if (name && !looksLikeCoordinates(name)) return name;
  }
  return null;
}

async function reverseGeocode(latitude: number, longitude: number) {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));
    url.searchParams.set("accept-language", "es");
    const response = await fetch(url, {
      headers: { "user-agent": "ElIrlandes/1.0 (https://comida.peranto.app)" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { display_name?: string; address?: Record<string, string> };
    const row = data.address ?? {};
    const parts = [
      row.road,
      row.house_number,
      row.neighbourhood ?? row.suburb,
      row.city ?? row.town ?? row.village,
    ].filter(Boolean);
    const label = parts.length ? parts.join(", ") : data.display_name;
    return label ? label.slice(0, 240) : null;
  } catch {
    return null;
  }
}

async function forwardGeocode(address: string) {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("q", address);
    url.searchParams.set("limit", "1");
    url.searchParams.set("accept-language", "es");
    const response = await fetch(url, {
      headers: { "user-agent": "ElIrlandes/1.0 (https://comida.peranto.app)" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { lat?: string; lon?: string }[];
    const first = data[0];
    if (!first?.lat || !first?.lon) return null;
    const latitude = Number(first.lat);
    const longitude = Number(first.lon);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null;
    }
    return { latitude, longitude };
  } catch {
    return null;
  }
}

async function mapsResult(url: URL) {
  let coordinates = mapsCoordinates(url.toString());
  const address = mapsAddressFromUrl(url);
  if (!coordinates && address) coordinates = await forwardGeocode(address);
  if (!coordinates && !address) return null;
  const finalAddress =
    address ?? (coordinates ? await reverseGeocode(coordinates.latitude, coordinates.longitude) : null);
  return { ...(coordinates ?? {}), address: finalAddress, resolvedUrl: url.toString() };
}

async function resolveMapsLink(raw: string) {
  let current = new URL(raw.trim());
  if (!/^https?:$/.test(current.protocol) || !isMapsHost(current.hostname)) {
    throw new AppError("Pega un link de Google Maps o Apple Maps");
  }
  for (let step = 0; step < 6; step += 1) {
    const result = await mapsResult(current);
    if (result) return result;
    if (!MAPS_SHORT_HOSTS.has(current.hostname)) break;
    const response = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": "ElIrlandes/1.0 maps-link" },
      signal: AbortSignal.timeout(8_000),
    });
    const location = response.headers.get("location");
    if (!location) break;
    const next = new URL(location, current);
    if (!isMapsHost(next.hostname)) throw new AppError("Ese link lleva a otro sitio");
    current = next;
  }
  const result = await mapsResult(current);
  if (!result) {
    throw new AppError("No pude leer la dirección de ese link. Abre el mapa y usa Compartir → Copiar link.");
  }
  return result;
}

app.post("/api/me/addresses/parse-link", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Las direcciones son de clientes", 403);
  const body = await readJson(c);
  const url = text(body.url, "Link de Maps");
  const parsed = await resolveMapsLink(url);
  return c.json(parsed);
});

app.post("/api/me/addresses/reverse", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Las direcciones son de clientes", 403);
  const body = await readJson(c);
  const latitude = coordinate(body.latitude, "Latitud", -90, 90);
  const longitude = coordinate(body.longitude, "Longitud", -180, 180);
  const address = await reverseGeocode(latitude, longitude);
  return c.json({ address });
});

app.post("/api/me/addresses", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Las direcciones son de clientes", 403);
  const body = await readJson(c);
  const label = optionalText(body.label)?.slice(0, 40) || "Casa";
  const address = addressField(body.address);
  const latitude = optionalNumber(body.latitude);
  const longitude = optionalNumber(body.longitude);
  if (latitude !== null && (latitude < -90 || latitude > 90)) throw new AppError("Latitud inválida");
  if (longitude !== null && (longitude < -180 || longitude > 180)) throw new AppError("Longitud inválida");
  const existing = await db.orm.public.CustomerAddress.where({ actorId: actor.id }).all();
  if (existing.length >= 10) throw new AppError("Máximo 10 direcciones guardadas");
  const isDefault = body.isDefault === true || existing.length === 0;
  const created = await db.transaction(async (tx) => {
    if (isDefault) {
      await tx.orm.public.CustomerAddress.where({ actorId: actor.id }).update({ isDefault: false });
    }
    const row = await tx.orm.public.CustomerAddress.create({
      actorId: actor.id,
      label,
      address,
      latitude,
      longitude,
      isDefault,
    });
    await audit(tx, {
      actorId: actor.id,
      action: "customer.address.create",
      entity: "CustomerAddress",
      entityId: row.id,
      detail: { label, address, latitude, longitude, isDefault },
    });
    return row;
  });
  return c.json({ address: created }, 201);
});

app.patch("/api/me/addresses/:id", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Las direcciones son de clientes", 403);
  const body = await readJson(c);
  const id = entityId(c.req.param("id"), "Dirección");
  const current = await db.orm.public.CustomerAddress.where({ id }).first();
  if (!current || current.actorId !== actor.id) throw new AppError("Dirección no encontrada", 404);
  const patch: {
    label?: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    isDefault?: boolean;
  } = {};
  if (body.label !== undefined) patch.label = optionalText(body.label)?.slice(0, 40) || "Casa";
  if (body.address !== undefined) patch.address = addressField(body.address);
  if (body.latitude !== undefined) {
    const latitude = optionalNumber(body.latitude);
    if (latitude !== null && (latitude < -90 || latitude > 90)) throw new AppError("Latitud inválida");
    patch.latitude = latitude;
  }
  if (body.longitude !== undefined) {
    const longitude = optionalNumber(body.longitude);
    if (longitude !== null && (longitude < -180 || longitude > 180)) throw new AppError("Longitud inválida");
    patch.longitude = longitude;
  }
  if (body.isDefault !== undefined) patch.isDefault = body.isDefault === true;
  const updated = await db.transaction(async (tx) => {
    if (patch.isDefault) {
      await tx.orm.public.CustomerAddress.where({ actorId: actor.id }).update({ isDefault: false });
    }
    await tx.orm.public.CustomerAddress.where({ id }).update(patch);
    await audit(tx, {
      actorId: actor.id,
      action: "customer.address.update",
      entity: "CustomerAddress",
      entityId: id,
      detail: patch,
    });
    return tx.orm.public.CustomerAddress.where({ id }).first();
  });
  return c.json({ address: updated });
});

app.delete("/api/me/addresses/:id", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Las direcciones son de clientes", 403);
  const id = entityId(c.req.param("id"), "Dirección");
  const current = await db.orm.public.CustomerAddress.where({ id }).first();
  if (!current || current.actorId !== actor.id) throw new AppError("Dirección no encontrada", 404);
  await db.transaction(async (tx) => {
    await tx.orm.public.CustomerAddress.where({ id }).delete();
    if (current.isDefault) {
      const next = await tx.orm.public.CustomerAddress.where({ actorId: actor.id })
        .orderBy((row) => row.createdAt.asc())
        .first();
      if (next) await tx.orm.public.CustomerAddress.where({ id: next.id }).update({ isDefault: true });
    }
    await audit(tx, {
      actorId: actor.id,
      action: "customer.address.delete",
      entity: "CustomerAddress",
      entityId: id,
    });
  });
  return c.json({ ok: true });
});

app.get("/api/me/visits", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("El perfil de consumo es de quien viene a comer", 403);
  const [loyalty, promotions, cred, sales, catalog, stamps, orders, marketing] = await Promise.all([
    db.transaction((tx) => loyaltyCard(tx, actor.id)),
    livePromotionSummaries(db),
    db.orm.public.IssuedCredential.where({ actorId: actor.id, status: "ACTIVE" })
      .orderBy((row) => row.createdAt.desc())
      .first(),
    db.orm.public.Sale.where({ customerId: actor.id, status: "PAID" })
      .orderBy((sale) => sale.createdAt.desc())
      .limit(80)
      .all(),
    db.orm.public.Item.select("id", "name").all(),
    db.orm.public.LoyaltyStamp.where({ actorId: actor.id }).all(),
    db.orm.public.Order.where({ customerId: actor.id })
      .include("lines", (line) => line.include("item", (item) => item.select("name", "unit")))
      .include("payments")
      .orderBy((order) => order.createdAt.desc())
      .limit(50)
      .all(),
    db.orm.public.BetaInterest.where({ actorId: actor.id }).first(),
  ]);
  const names = new Map(catalog.map((item) => [item.id, item.name]));
  const starsBySale = new Map(stamps.map((stamp) => [stamp.saleId, stamp.stars]));
  const visits = await Promise.all(sales.map(async (sale) => {
    const lines = await db.orm.public.SaleLine.where({ saleId: sale.id }).all();
    const detailed = lines.map((line) => ({
      name: names.get(line.itemId) ?? "Papa",
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      lineCents: Math.round((line.qtyMilli / 1000) * line.unitPriceCents),
    }));
    return {
      id: sale.id,
      number: sale.number,
      when: visitWhen(sale.createdAt),
      totalCents: sale.totalCents,
      discountCents: sale.discountCents,
      payMethod: sale.payMethod,
      feeCents: sale.feeCents,
      pieces: detailed.reduce((sum, line) => sum + Math.round(line.qtyMilli / 1000), 0),
      stars: starsBySale.get(sale.id) ?? 0,
      lines: detailed,
    };
  }));
  const orderRows = orders.map((order) => ({
    id: order.id,
    number: order.number,
    status: order.status,
    fulfillment: order.fulfillment,
    scheduledFor: order.scheduledFor?.toISOString() ?? null,
    deliveryAddress: order.deliveryAddress,
    notes: order.notes,
    cancelReason: order.cancelReason,
    totalCents: order.totalCents,
    paidCents: order.paidCents,
    pendingCents: Math.max(0, order.totalCents - order.paidCents),
    createdAt: order.createdAt.toISOString(),
    lines: order.lines.map((line) => ({
      itemId: line.itemId,
      name: line.item?.name ?? "Producto",
      unit: line.item?.unit ?? "PZA",
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      totalCents: lineValue(line.qtyMilli, line.unitPriceCents),
    })),
    payments: order.payments.map((payment) => ({
      id: payment.id,
      kind: payment.kind,
      method: payment.method,
      status: payment.status,
      amountCents: payment.amountCents,
      feeCents: payment.feeCents,
      paidAt: payment.paidAt?.toISOString() ?? null,
      createdAt: payment.createdAt.toISOString(),
    })),
  }));
  const memberSince = new Intl.DateTimeFormat("es-MX", {
    dateStyle: "long",
    timeZone: "America/Mexico_City",
  }).format(actor.createdAt);
  return c.json({
    memberSince,
    phone: cred?.phone ?? null,
    nickname: actor.nickname ?? null,
    loyalty,
    promotions,
    totals: {
      visits: visits.length,
      spentCents: visits.reduce((sum, visit) => sum + visit.totalCents, 0),
      pieces: visits.reduce((sum, visit) => sum + visit.pieces, 0),
      discountCents: visits.reduce((sum, visit) => sum + visit.discountCents, 0),
    },
    visits,
    orders: orderRows,
    marketing: marketing
      ? {
          consentEmail: marketing.consentEmail,
          consentWhatsapp: marketing.consentWhatsapp,
          status: marketing.status,
          updatedAt: marketing.updatedAt.toISOString(),
        }
      : null,
  });
});

app.post("/api/me/merge/preview", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("La unificación de cuentas es para clientes", 403);
  if (actor.mergedAt) throw new AppError("Tu cuenta ya fue unificada", 409);
  const body = await readJson(c);
  const method = text(body.method, "Método de comprobación").toUpperCase();
  const ip = clientIp(c);
  const source = await db.transaction(async (tx) => {
    if (method === "GOOGLE") {
      const { email, sub } = await verifyGoogleCredential(
        text(body.credential, "Credencial de Google"),
        ip,
      );
      const bySub = await tx.orm.public.Actor.where({ googleSub: sub }).first();
      if (bySub) return bySub;
      const byEmail = await tx.orm.public.Actor.where({ email }).first();
      if (byEmail?.googleSub && byEmail.googleSub !== sub) {
        throw new AppError("Ese correo tiene otro acceso de Google vinculado", 409);
      }
      if (!byEmail) throw new AppError("Esa cuenta de Google no tiene historial aquí", 404);
      return byEmail;
    }
    if (method === "DID") {
      const challengeId = text(body.challengeId, "Reto");
      const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
      if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
        throw new AppError("El reto expiró. Pide otro.", 401);
      }
      if (challenge.purpose !== "merge") throw new AppError("Este reto no es para unificar cuentas", 401);
      const did = await didFromBody(body, challenge.nonce, challenge.origin, "merge");
      await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
      const found = await tx.orm.public.Actor.where({ did }).first();
      if (!found) throw new AppError("Ese DID no tiene una cuenta con historial aquí", 404);
      return found;
    }
    if (method === "PASSWORD") {
      const email = text(body.email, "Correo").toLowerCase();
      const password = text(body.password, "Contraseña");
      if ((await tooManyAttempts(email, 5)) || (ip && (await tooManyAttempts(`ip:${ip}`, 20)))) {
        throw new AppError("Demasiados intentos. Espera unos minutos.", 429);
      }
      const found = await tx.orm.public.Actor.where({ email }).first();
      const valid = found?.passwordHash ? await verifyPassword(password, found.passwordHash) : false;
      if (!found || !valid) {
        await tx.orm.public.LoginAttempt.create({ key: email });
        if (ip) await tx.orm.public.LoginAttempt.create({ key: `ip:${ip}` });
        throw new AppError("Correo o contraseña incorrectos", 401);
      }
      return found;
    }
    throw new AppError("Método de comprobación inválido", 400);
  });
  if (source.id === actor.id) {
    throw new AppError(
      "Esa es la cuenta con la que ya entraste. Comprueba tu otra cuenta para unificarla.",
      409,
    );
  }
  if (source.role !== "CLIENTE") throw new AppError("Solo se pueden unificar cuentas de cliente", 403);
  if (source.status !== "ACTIVE") throw new AppError("La cuenta que quieres unificar está suspendida", 409);
  if (source.mergedAt) throw new AppError("Esa cuenta ya fue unificada", 409);
  const preview = await db.transaction((tx) =>
    mergePreview(tx, { targetId: actor.id, sourceId: source.id }),
  );
  const proposal = await db.transaction(async (tx) => {
    await tx.orm.public.AccountMerge.where({ targetActorId: actor.id, status: "PREVIEW" }).updateAll({
      status: "EXPIRED",
    });
    const row = await tx.orm.public.AccountMerge.create({
      targetActorId: actor.id,
      sourceActorId: source.id,
      requestedById: actor.id,
      mode: "SELF",
      proofMethod: method,
      summary: JSON.stringify({
        counts: preview.counts,
        loyalty: preview.loyalty,
        access: preview.access,
      }),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await audit(tx, {
      actorId: actor.id,
      action: "account.merge.preview",
      entity: "Actor",
      entityId: actor.id,
      detail: { mode: "SELF", method, sourceId: source.id },
    });
    return row;
  });
  return c.json({
    merge: {
      id: proposal.id,
      expiresAt: proposal.expiresAt.toISOString(),
      preview,
    },
  });
});

app.post("/api/me/merge/:id/confirm", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("La unificación de cuentas es para clientes", 403);
  if (actor.mergedAt) throw new AppError("Tu cuenta ya fue unificada", 409);
  const body = await readJson(c);
  if (text(body.confirmation, "Confirmación").toUpperCase() !== "FUSIONAR") {
    throw new AppError("Escribe FUSIONAR para confirmar la unificación", 400);
  }
  const id = entityId(c.req.param("id"), "Unificación");
  const result = await db.transaction(async (tx) => {
    const proposal = await tx.orm.public.AccountMerge.where({ id }).forUpdate().first();
    if (!proposal || proposal.targetActorId !== actor.id || proposal.mode !== "SELF") {
      throw new AppError("No encontramos esa propuesta de unificación", 404);
    }
    if (proposal.status !== "PREVIEW") throw new AppError("Esa propuesta ya no está disponible", 409);
    if (proposal.expiresAt.getTime() < Date.now()) {
      await tx.orm.public.AccountMerge.where({ id }).update({ status: "EXPIRED" });
      throw new AppError("La propuesta expiró. Vuelve a comprobar la otra cuenta.", 409);
    }
    const merged = await mergeAccounts(tx, {
      targetId: actor.id,
      sourceId: proposal.sourceActorId,
      actorId: actor.id,
      mode: "SELF",
      proofMethod: proposal.proofMethod as MergeProofMethod,
    });
    await tx.orm.public.AccountMerge.where({ id }).update({
      status: "DONE",
      confirmedAt: new Date(),
      summary: JSON.stringify({
        counts: merged.counts,
        loyalty: merged.loyalty,
        access: merged.access,
        moved: merged.moved,
      }),
    });
    return merged;
  });
  const updated = await db.orm.public.Actor.where({ id: actor.id }).first();
  if (!updated) throw new AppError("No se encontró tu cuenta después de unificar", 500);
  return c.json({ ok: true, merge: result, actor: presentActor(updated, null) });
});

app.get("/api/me/export", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("La exportación es para clientes", 403);
  const [addresses, marketing, credentials, orders, reviews, stamps, redemptions, sales] = await Promise.all([
    db.orm.public.CustomerAddress.where({ actorId: actor.id }).orderBy((row) => row.createdAt.asc()).all(),
    db.orm.public.BetaInterest.where({ actorId: actor.id }).first(),
    db.orm.public.IssuedCredential.where({ actorId: actor.id }).all(),
    db.orm.public.Order.where({ customerId: actor.id }).orderBy((order) => order.createdAt.desc()).all(),
    db.orm.public.ItemReview.where({ customerId: actor.id }).all(),
    db.orm.public.LoyaltyStamp.where({ actorId: actor.id }).all(),
    db.orm.public.LoyaltyRedemption.where({ actorId: actor.id }).all(),
    db.orm.public.Sale.where({ customerId: actor.id }).all(),
  ]);
  const orderDetails = await Promise.all(orders.map(async (order) => ({
    ...order,
    lines: await db.orm.public.OrderLine.where({ orderId: order.id }).all(),
    payments: await db.orm.public.OrderPayment.where({ orderId: order.id }).all(),
    events: await db.orm.public.OrderEvent.where({ orderId: order.id }).all(),
  })));
  await db.orm.public.AuditLog.create({
    actorId: actor.id,
    action: "account.export",
    entity: "Actor",
    entityId: actor.id,
    detail: JSON.stringify({ orders: orders.length, addresses: addresses.length, reviews: reviews.length }),
  });
  c.header("Cache-Control", "no-store");
  c.header("Content-Disposition", 'attachment; filename="mis-datos-el-irlandes.json"');
  return c.json({
    exportedAt: new Date().toISOString(),
    account: {
      displayName: actor.displayName,
      email: actor.email,
      phone: actor.phone,
      did: actor.did,
      didName: actor.didName,
      googleName: actor.googleName,
      address: actor.address,
      nickname: actor.nickname,
      createdAt: actor.createdAt,
      authMethods: {
        password: Boolean(actor.passwordHash),
        google: Boolean(actor.googleSub),
        did: Boolean(actor.did),
      },
    },
    addresses,
    marketing,
    credentials: credentials.map((credential) => ({
      subjectDid: credential.subjectDid,
      fullName: credential.fullName,
      phone: credential.phone,
      schemaKey: credential.schemaKey,
      status: credential.status,
      createdAt: credential.createdAt,
      revokedAt: credential.revokedAt,
      revokeReason: credential.revokeReason,
    })),
    orders: orderDetails,
    reviews,
    loyalty: { stamps, redemptions },
    sales,
  });
});

app.delete("/api/me", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("La eliminación de cuenta es para clientes", 403);
  const body = await readJson(c);
  const confirmation = text(body.confirmation, "Confirmación");
  if (confirmation.toUpperCase() !== "ELIMINAR") {
    throw new AppError("Escribe ELIMINAR para confirmar la eliminación", 400);
  }
  const orders = await db.orm.public.Order.where({ customerId: actor.id }).all();
  const active = orders.find(
    (order) => !["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(order.status),
  );
  if (active) {
    throw new AppError(
      `Tienes el pedido #${active.number} en curso. Espera a que se cierre o pide a administración que elimine la cuenta.`,
      409,
    );
  }
  const email = actor.email;
  const did = actor.did;
  await db.transaction(async (tx) => {
    const current = await tx.orm.public.Actor.where({ id: actor.id }).forUpdate().first();
    if (!current) throw new AppError("La cuenta ya no existe", 404);
    const credentialCleanup = {
      actorId: null,
      subjectDid: "",
      fullName: "",
      phone: null,
      jwt: "",
      note: null,
    };
    await tx.orm.public.BetaInterest.where({ actorId: actor.id }).updateAll({
      actorId: null,
      displayName: null,
      email: null,
      phone: null,
      consentEmail: false,
      consentWhatsapp: false,
      status: "OPTED_OUT",
      notes: "Consentimiento de marketing revocado por eliminación de cuenta",
    });
    await tx.orm.public.CustomerAddress.where({ actorId: actor.id }).deleteAll();
    await tx.orm.public.ItemReview.where({ customerId: actor.id }).deleteAll();
    await tx.orm.public.LoyaltyStamp.where({ actorId: actor.id }).deleteAll();
    await tx.orm.public.LoyaltyRedemption.where({ actorId: actor.id }).deleteAll();
    await tx.orm.public.Session.where({ actorId: actor.id }).deleteAll();
    await tx.orm.public.IssuedCredential.where({ actorId: actor.id, status: "ACTIVE" }).updateAll({
      status: "REVOKED",
      revokedAt: new Date(),
      revokeReason: "La cuenta fue eliminada por su titular",
    });
    await tx.orm.public.IssuedCredential.where({ actorId: actor.id }).updateAll(credentialCleanup);
    if (did) {
      // También cubre credenciales que ya se habían desligado de la cuenta.
      await tx.orm.public.IssuedCredential.where({ subjectDid: did }).updateAll(credentialCleanup);
    }
    await tx.orm.public.Order.where({ customerId: actor.id }).updateAll({
      deliveryAddress: null,
      latitude: null,
      longitude: null,
      distanceMeters: null,
      deviceLatitude: null,
      deviceLongitude: null,
      deviceAccuracyMeters: null,
      gpsMismatchMeters: null,
      notes: null,
      cancelReason: null,
    });
    for (const order of orders) {
      await tx.orm.public.OrderLine.where({ orderId: order.id }).updateAll({ notes: null });
      await tx.orm.public.OrderEvent.where({ orderId: order.id }).updateAll({ note: null, detail: null });
      await tx.orm.public.OrderCancellation.where({ orderId: order.id }).updateAll({
        reason: "Detalle eliminado por el titular",
      });
    }
    await tx.orm.public.Sale.where({ customerId: actor.id }).updateAll({
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      locationNote: null,
    });
    await tx.orm.public.CustomerCharge.where({ customerId: actor.id }).updateAll({ note: null });
    await tx.orm.public.AuditLog.where({ actorId: actor.id }).updateAll({ detail: null });
    if (email) await tx.orm.public.LoginAttempt.where({ key: email }).deleteAll();
    await tx.orm.public.Actor.where({ id: actor.id }).update({
      displayName: "Cliente eliminado",
      email: null,
      passwordHash: null,
      mustChangePassword: false,
      passwordChangedAt: null,
      did: null,
      didName: null,
      nickname: null,
      googleSub: null,
      googleName: null,
      address: null,
      phone: null,
      status: "SUSPENDED",
    });
    // Se crea al final para que la limpieza de detalles no borre el rastro
    // de la propia eliminación. Solo conserva el conteo, sin datos personales.
    await audit(tx, {
      actorId: actor.id,
      action: "account.delete",
      entity: "Actor",
      entityId: actor.id,
      detail: { orders: orders.length },
    });
  });
  deleteCookie(c, COOKIE, {
    path: "/",
    secure: env.cookieSecure,
  });
  return c.json({ ok: true });
});

app.get("/api/loyalty/program", async (c) => {
  await requireActor(c, "catalog.read");
  const program = await db.transaction((tx) => ensureProgram(tx));
  return c.json({ program });
});

function promotionPayload(row: {
  id: string;
  name: string;
  itemId: string;
  kind: "PERCENT" | "PRICE";
  discountBps: number;
  priceCents: number;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  item?: { name: string; sku: string; priceCents: number } | null;
}) {
  const basePriceCents = row.item?.priceCents ?? 0;
  return {
    id: row.id,
    name: row.name,
    itemId: row.itemId,
    itemName: row.item?.name ?? "",
    itemSku: row.item?.sku ?? "",
    kind: row.kind,
    discountBps: row.discountBps,
    priceCents: row.priceCents,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    active: row.active,
    live: promotionLive(row),
    preview: presentPromotion(row, basePriceCents),
  };
}

app.get("/api/promotions", async (c) => {
  await requireActor(c, "catalog.read");
  const rows = await db.orm.public.Promotion.orderBy((row) => row.startsAt.desc())
    .include("item", (item) => item.select("name", "sku", "priceCents"))
    .all();
  return c.json({ promotions: rows.map((row) => promotionPayload(row)) });
});

app.post("/api/promotions", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  const name = text(body.name, "Nombre").trim();
  if (!name) throw new AppError("El nombre de la promoción es obligatorio");
  const itemId = entityId(body.itemId, "Producto");
  const item = await db.orm.public.Item.where({ id: itemId }).first();
  if (!item || item.kind !== "PRODUCTO") throw new AppError("La promoción va ligada a un producto del menú");
  const kind = text(body.kind, "Tipo de promoción");
  if (kind !== "PERCENT" && kind !== "PRICE") throw new AppError("Tipo de promoción inválido");
  const { startsAt, endsAt } = parsePromotionWindow(body.startsAt, body.endsAt);
  const discountBps =
    kind === "PERCENT" ? Math.min(10_000, Math.max(1, assertInt(body.discountBps, "Descuento"))) : 0;
  const priceCents = kind === "PRICE" ? Math.max(1, assertInt(body.priceCents, "Precio promocional")) : 0;
  if (kind === "PRICE" && priceCents >= item.priceCents) {
    throw new AppError("El precio promocional debe ser menor al precio de lista");
  }
  const created = await db.transaction(async (tx) => {
    const row = await tx.orm.public.Promotion.create({
      name,
      itemId,
      kind,
      discountBps,
      priceCents,
      startsAt,
      endsAt,
      active: body.active !== false,
    });
    await audit(tx, {
      actorId: actor.id,
      action: "promotion.create",
      entity: "Promotion",
      entityId: row.id,
      detail: { name, itemId, kind, startsAt, endsAt },
    });
    return tx.orm.public.Promotion.where({ id: row.id })
      .include("item", (item) => item.select("name", "sku", "priceCents"))
      .first();
  });
  if (!created) throw new AppError("No se pudo crear la promoción");
  return c.json({ promotion: promotionPayload(created) });
});

app.patch("/api/promotions/:id", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const id = entityId(c.req.param("id"), "Promoción");
  const body = await readJson(c);
  const current = await db.orm.public.Promotion.where({ id })
    .include("item", (item) => item.select("name", "sku", "priceCents", "kind"))
    .first();
  if (!current) throw new AppError("Promoción no encontrada", 404);
  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = text(body.name, "Nombre").trim();
    if (!name) throw new AppError("El nombre de la promoción es obligatorio");
    data.name = name;
  }
  if (body.itemId !== undefined) {
    const itemId = entityId(body.itemId, "Producto");
    const item = await db.orm.public.Item.where({ id: itemId }).first();
    if (!item || item.kind !== "PRODUCTO") throw new AppError("La promoción va ligada a un producto del menú");
    data.itemId = itemId;
  }
  const kind = (body.kind ?? current.kind) as "PERCENT" | "PRICE";
  if (body.kind !== undefined && kind !== "PERCENT" && kind !== "PRICE") throw new AppError("Tipo de promoción inválido");
  if (body.kind !== undefined) data.kind = kind;
  const itemForPrice =
    (body.itemId !== undefined
      ? await db.orm.public.Item.where({ id: data.itemId as string }).first()
      : current.item) ?? current.item;
  const basePrice = itemForPrice?.priceCents ?? 0;
  if (body.discountBps !== undefined || body.kind !== undefined) {
    data.discountBps =
      kind === "PERCENT"
        ? Math.min(10_000, Math.max(1, assertInt(body.discountBps ?? current.discountBps, "Descuento")))
        : 0;
  }
  if (body.priceCents !== undefined || body.kind !== undefined) {
    const priceCents =
      kind === "PRICE"
        ? Math.max(1, assertInt(body.priceCents ?? current.priceCents, "Precio promocional"))
        : 0;
    if (kind === "PRICE" && priceCents >= basePrice) {
      throw new AppError("El precio promocional debe ser menor al precio de lista");
    }
    data.priceCents = priceCents;
  }
  if (body.startsAt !== undefined || body.endsAt !== undefined) {
    const window = parsePromotionWindow(body.startsAt ?? current.startsAt, body.endsAt ?? current.endsAt);
    data.startsAt = window.startsAt;
    data.endsAt = window.endsAt;
  }
  if (body.active !== undefined) data.active = Boolean(body.active);
  const updated = await db.transaction(async (tx) => {
    await tx.orm.public.Promotion.where({ id }).update(data);
    await audit(tx, {
      actorId: actor.id,
      action: "promotion.update",
      entity: "Promotion",
      entityId: id,
      detail: data,
    });
    return tx.orm.public.Promotion.where({ id })
      .include("item", (item) => item.select("name", "sku", "priceCents"))
      .first();
  });
  if (!updated) throw new AppError("Promoción no encontrada", 404);
  return c.json({ promotion: promotionPayload(updated) });
});

app.delete("/api/promotions/:id", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const id = entityId(c.req.param("id"), "Promoción");
  await db.transaction(async (tx) => {
    const row = await tx.orm.public.Promotion.where({ id }).first();
    if (!row) throw new AppError("Promoción no encontrada", 404);
    await tx.orm.public.Promotion.where({ id }).deleteAll();
    await audit(tx, {
      actorId: actor.id,
      action: "promotion.delete",
      entity: "Promotion",
      entityId: id,
      detail: { name: row.name },
    });
  });
  return c.json({ ok: true });
});

app.put("/api/loyalty/program", async (c) => {
  const actor = await requireActor(c, "catalog.manage");
  const body = await readJson(c);
  const starsPerPiece = Math.max(1, assertInt(body.starsPerPiece, "Estrellas por papa"));
  const monthGoal = Math.max(1, assertInt(body.monthGoal, "Meta del mes"));
  const rewardKind = text(body.rewardKind, "Premio");
  if (rewardKind !== "DISCOUNT" && rewardKind !== "GIFT") throw new AppError("El premio es descuento o regalo");
  const discountBps = Math.min(10_000, Math.max(0, assertInt(body.discountBps ?? 0, "Descuento")));
  const giftName = text(body.giftName, "Regalo");
  const program = await db.transaction(async (tx) => {
    await ensureProgram(tx);
    await tx.orm.public.LoyaltyProgram.where({ id: "shop" }).update({
      starsPerPiece,
      monthGoal,
      rewardKind,
      discountBps,
      giftName,
    });
    await audit(tx, { actorId: actor.id, action: "loyalty.update", entity: "LoyaltyProgram", entityId: "shop" });
    const next = await tx.orm.public.LoyaltyProgram.where({ id: "shop" }).first();
    if (!next) throw new AppError("No está el programa de lealtad");
    return next;
  });
  return c.json({ program });
});

app.post("/api/loyalty/identify", async (c) => {
  await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const challengeId = text(body.challengeId, "Reto");
  const found = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError("El reto expiró. Pide otro.", 401);
    }
    if (challenge.purpose !== "customer") throw new AppError("Este reto no identifica a un cliente", 401);
    const did = await didFromBody(body, challenge.nonce, challenge.origin, "customer");
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
    const customer = await ensureCustomer(tx, did);
    if (customer.role !== "CLIENTE") throw new AppError("Ese DID pertenece a un puesto");
    return { customer: presentActor(customer), card: await loyaltyCard(tx, customer.id) };
  });
  return c.json(found);
});

async function rememberNode(address: string, name: string, txHash: string) {
  const canonical = address.toLowerCase();
  const existing = await db.orm.public.ShopNode.where({ address: canonical }).first();
  if (existing) {
    await db.orm.public.ShopNode.where({ id: existing.id }).update({ name, tx: txHash });
    return { ...existing, name, tx: txHash };
  }
  return db.orm.public.ShopNode.create({ address: canonical, name, tx: txHash });
}

async function shopProfile() {
  const row = await db.orm.public.ShopBrand.where({ id: "shop" }).first();
  const transferClabe = row?.transferClabe?.trim() || "";
  const transferBeneficiary = row?.transferBeneficiary?.trim() || "";
  const acceptCard = row?.acceptCard ?? false;
  return {
    name: row?.name?.trim() || "El Irlandés",
    mark: row?.mark ?? "",
    transferClabe,
    transferBeneficiary,
    transferClabeFormatted: transferClabe ? formatClabe(transferClabe) : "",
    transferQr: "",
    acceptCard,
    appEnv: env.appEnv,
    instance: env.instance,
  };
}

async function speiPayUrl(c: Context, totalCents?: number) {
  return `${deliveryOrigin(c)}${speiPayPath(totalCents)}`;
}

async function speiQrBundle(c: Context, totalCents?: number) {
  const profile = await shopProfile();
  if (!profile.transferClabe) return null;
  const url = await speiPayUrl(c, totalCents);
  return {
    url,
    qr: await codeImage(url),
    transferClabe: profile.transferClabe,
    transferClabeFormatted: profile.transferClabeFormatted,
    transferBeneficiary: profile.transferBeneficiary,
    totalCents: totalCents ?? null,
    amountLabel: totalCents != null && totalCents > 0 ? pesosLabel(totalCents) : null,
  };
}

async function brandForCredential() {
  const row = await db.orm.public.ShopBrand.where({ id: "shop" }).first();
  return {
    logo: row?.logo ?? undefined,
    brandInk: row?.ink,
    brandAccent: row?.accent,
    place: row?.name?.trim() || "El Irlandés",
  };
}

app.get("/spei", async (c) => {
  const profile = await shopProfile();
  if (!profile.transferClabe) {
    return c.html(
      "<!DOCTYPE html><html lang=\"es-MX\"><body style=\"font-family:system-ui;padding:1.5rem\">Este local aún no tiene CLABE configurada.</body></html>",
      404,
    );
  }
  const raw = Math.max(0, Number(c.req.query("m")) || 0);
  const totalCents = raw > 0 ? Math.min(50_000_000, Math.round(raw)) : null;
  const html = speiPayHtml({
    place: profile.name,
    beneficiary: profile.transferBeneficiary,
    clabe: profile.transferClabe,
    totalCents,
  });
  return c.html(html);
});

app.get("/api/shop/spei-qr", async (c) => {
  const raw = Math.max(0, Number(c.req.query("totalCents")) || 0);
  const totalCents = raw > 0 ? Math.min(50_000_000, Math.round(raw)) : undefined;
  const bundle = await speiQrBundle(c, totalCents);
  if (!bundle) throw new AppError("Configura la CLABE en Admin → El local", 404);
  return c.json(bundle);
});

function orderLinesFromBody(value: unknown) {
  if (!Array.isArray(value) || value.length === 0) throw new AppError("El carrito está vacío");
  return value.map((row) => {
    if (!row || typeof row !== "object") throw new AppError("Línea de pedido inválida");
    const line = row as Record<string, unknown>;
    return {
      itemId: text(line.itemId, "Producto"),
      qtyMilli: assertInt(line.qtyMilli, "Cantidad"),
      ...(optionalText(line.notes) ? { notes: optionalText(line.notes) } : {}),
    };
  });
}

function optionalNumber(value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function telegramEscape(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function moneyText(cents: number): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

function whatsappDigits(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `52${digits}`;
  if (digits.length === 13 && digits.startsWith("521")) return `52${digits.slice(3)}`;
  return digits;
}

function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
}

/** Secreto estable para setWebhook y para validar callbacks. No se imprime. */
function telegramWebhookSecret(botToken: string) {
  return createHash("sha256").update(`telegram-webhook:${botToken}`).digest("hex").slice(0, 32);
}

async function telegramCredentials() {
  const secrets = await loadSecrets();
  return {
    botToken: env.telegramBotToken || secrets.telegramBotToken || "",
    chatId: env.telegramChatId || secrets.telegramChatId || "",
  };
}

async function telegramApi(method: string, payload: Record<string, unknown>) {
  const { botToken } = await telegramCredentials();
  if (!botToken) return null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    return (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  } catch (error) {
    console.error("Telegram API", method, error);
    return null;
  }
}

function orderNotificationWhen(value: string | null): string {
  if (!value) return "sin hora";
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function notifyOrderEvent(
  orderId: string,
  event: "requested" | "quoted" | "accepted" | "paid" | "cancelled" | "fulfilled" | "status",
  originOverride?: string,
) {
  try {
    const view = await orderView(db, orderId);
    const profile = await shopProfile();
    const origin = originOverride || env.publicOrigin || "https://comida.peranto.app";
    const title =
      event === "requested"
        ? "🛒 Nuevo pedido en línea"
        : event === "quoted"
          ? "📝 Cotización enviada"
          : event === "accepted"
            ? "✅ Cliente aceptó la cotización"
            : event === "paid"
              ? "💳 Pago de pedido"
              : event === "cancelled"
                ? "❌ Pedido cancelado"
                : event === "fulfilled"
                  ? "📦 Pedido entregado"
                  : `🔄 Pedido ${view.status}`;
    const items = view.lines
      .map(
        (line) =>
          `• ${line.qtyMilli / 1000} × ${telegramEscape(line.name)} — ${moneyText(line.totalCents)}`,
      )
      .join("\n");
    const mapHref =
      view.latitude != null && view.longitude != null
        ? `https://www.google.com/maps/search/?api=1&query=${view.latitude},${view.longitude}`
        : null;
    const gpsMismatch =
      view.gpsMismatchMeters != null && view.gpsMismatchMeters > 300 ? view.gpsMismatchMeters : null;
    const fulfillment =
      view.fulfillment === "DELIVERY"
        ? `Entrega: ${telegramEscape(view.deliveryAddress || "sin dirección")}${
            view.distanceMeters != null ? ` · ${view.distanceMeters} m` : ""
          }${gpsMismatch != null ? ` · GPS a ${gpsMismatch} m de la dirección` : ""}${
            mapHref ? ` · <a href="${telegramEscape(mapHref)}">ver mapa</a>` : ""
          }`
        : "Recoger en el puesto";
    const contactLines = [
      `<b>Cliente:</b> ${telegramEscape(view.customer.name)}`,
      view.customer.phone
        ? `WhatsApp: ${telegramEscape(view.customer.phone)}`
        : "WhatsApp: <b>sin dato</b>",
      view.customer.email ? `Correo: ${telegramEscape(view.customer.email)}` : "Correo: <b>sin dato</b>",
    ];
    const contactText =
      event === "fulfilled"
        ? `¡Gracias por tu compra, ${view.customer.name}! Esperamos que disfrutes tu pedido #${view.number} de ${profile.name}. Si quieres, déjanos una reseña de tu producto aquí: ${origin}/mis-pedidos/${view.id}`
        : gpsMismatch != null
          ? `Hola ${view.customer.name}, tu pedido #${view.number} en ${profile.name} tiene la dirección "${view.deliveryAddress ?? ""}", pero la ubicación GPS con la que se hizo está a ${gpsMismatch} m de esa dirección. ¿Nos confirmas la dirección correcta?`
          : event === "quoted"
            ? `Hola ${view.customer.name}, tu pedido #${view.number} está cotizado por ${moneyText(view.totalCents)}. Entra directo a tu pedido para revisarlo y pagar: ${origin}/mis-pedidos/${view.id}`
            : event === "requested"
              ? `Hola ${view.customer.name}, recibimos tu pedido #${view.number} en ${profile.name}. Te avisamos cuando esté cotizado.`
              : `Hola ${view.customer.name}, te contactamos de ${profile.name} por tu pedido #${view.number}.`;
    const contactLink = view.customer.phone ? whatsappLink(view.customer.phone, contactText) : null;
    const buttons: TelegramButton[][] = [];
    const firstRow: TelegramButton[] = [];
    if (contactLink) firstRow.push({ text: "💬 Contactar", url: contactLink });
    firstRow.push({ text: "📋 Seguimiento", url: `${origin}/pedidos` });
    buttons.push(firstRow);
    buttons.push([{ text: "✅ Cerrar aviso", callback_data: `order:close:${view.id}` }]);
    const message = [
      `<b>${title}</b>`,
      `Pedido <b>#${view.number}</b> · ${telegramEscape(view.serviceType)}`,
      ...contactLines,
      fulfillment,
      `Hora: ${orderNotificationWhen(view.scheduledFor)}`,
      "",
      items,
      "",
      `Total: <b>${moneyText(view.totalCents)}</b> · Pagado: ${moneyText(view.paidCents)}`,
      `Panel: ${origin}/pedidos`,
    ].join("\n");
    await notifyTelegram(message, buttons);
  } catch (error) {
    console.error("No se pudo notificar el pedido", orderId, error);
  }
}

app.get("/api/orders/catalog", async (c) => {
  await requireActor(c, "menu.read");
  const config = await orderConfig();
  return c.json({
    services: config.services.filter((service) => service.active),
    settings: config.settings,
    schedule: config.schedule,
  });
});

app.get("/api/orders/config", async (c) => {
  await requireActor(c, "orders.settings.read");
  return c.json(await orderConfig());
});

app.put("/api/orders/config", async (c) => {
  const actor = await requireActor(c, "orders.settings");
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    updateOrderConfig(tx, {
      actorId: actor.id,
      ...(body.settings && typeof body.settings === "object" ? { settings: body.settings as never } : {}),
      ...(Array.isArray(body.hours) ? { hours: body.hours as never } : {}),
      ...(Array.isArray(body.services) ? { services: body.services as never } : {}),
      ...(Array.isArray(body.rules) ? { rules: body.rules as never } : {}),
    }),
  );
  return c.json(result);
});

app.get("/api/orders", async (c) => {
  await requireActor(c, "orders.read");
  await expireUnpaidOrders();
  const status = c.req.query("status")?.trim();
  const orders = await ordersList(db, status);
  const config = await orderConfig();
  return c.json({
    orders,
    store: {
      enabled: config.settings.enabled,
      hoursEnabled: config.settings.hoursEnabled,
      openNow: config.schedule.openNow,
      nextOpenAt: config.schedule.nextOpenAt,
    },
  });
});

app.post("/api/orders/store", async (c) => {
  const actor = await requireActor(c, "orders.settings");
  const body = await readJson(c);
  const enabled = body.enabled;
  if (typeof enabled !== "boolean") throw new AppError("Indica si la tienda queda activa");
  const config = await db.transaction((tx) =>
    updateOrderConfig(tx, {
      actorId: actor.id,
      settings: { enabled },
    }),
  );
  return c.json({
    store: {
      enabled: config.settings.enabled,
      hoursEnabled: config.settings.hoursEnabled,
      openNow: config.schedule.openNow,
      nextOpenAt: config.schedule.nextOpenAt,
    },
  });
});

app.get("/api/orders/mine", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Ese historial es de clientes", 403);
  await expireUnpaidOrders();
  return c.json({ orders: await customerOrders(db, actor.id) });
});

app.get("/api/orders/:id", async (c) => {
  const actor = await requireActor(c, "menu.read");
  await expireUnpaidOrders();
  const view = await orderView(db, c.req.param("id"));
  if (actor.role === "CLIENTE" && view.customerId !== actor.id) throw new AppError("Pedido no encontrado", 404);
  if (actor.role !== "CLIENTE" && !can(actor.role, "orders.read")) throw new AppError("No tienes permiso", 403);
  return c.json(view);
});

app.post("/api/orders", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Los pedidos en línea son de clientes", 403);
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    createOrderRequest(tx, {
      customerId: actor.id,
      serviceType: optionalText(body.serviceType),
      fulfillment: optionalText(body.fulfillment),
      lines: orderLinesFromBody(body.lines),
      scheduledFor: scheduledDate(body.scheduledFor, "La hora del pedido"),
      deliveryAddress: optionalText(body.deliveryAddress),
      latitude: optionalNumber(body.latitude),
      longitude: optionalNumber(body.longitude),
      deviceLatitude: optionalNumber(body.deviceLatitude),
      deviceLongitude: optionalNumber(body.deviceLongitude),
      deviceAccuracyMeters: optionalNumber(body.deviceAccuracyMeters),
      notes: optionalText(body.notes),
    }),
  );
  await notifyOrderEvent(result.id, "requested", requestOrigin(c));
  return c.json(result, 201);
});

app.post("/api/orders/:id/quote", async (c) => {
  const actor = await requireActor(c, "orders.manage");
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    quoteOrder(tx, {
      orderId: c.req.param("id"),
      actorId: actor.id,
      ...(Array.isArray(body.lines) ? { lines: orderLinesFromBody(body.lines) } : {}),
      ...(body.scheduledFor !== undefined ? { scheduledFor: scheduledDate(body.scheduledFor, "La hora del pedido") } : {}),
      ...(body.deliveryFeeCents !== undefined ? { deliveryFeeCents: assertInt(body.deliveryFeeCents, "Envío") } : {}),
      ...(body.notes !== undefined ? { notes: optionalText(body.notes) } : {}),
    }),
  );
  await notifyOrderEvent(c.req.param("id"), "quoted", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/accept", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Solo el cliente puede aceptar", 403);
  const result = await db.transaction((tx) =>
    acceptOrderQuote(tx, { orderId: c.req.param("id"), customerId: actor.id }),
  );
  await notifyOrderEvent(c.req.param("id"), "accepted", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/confirm", async (c) => {
  const actor = await requireActor(c, "orders.manage");
  const view = await orderView(db, c.req.param("id"));
  const result = await db.transaction((tx) =>
    acceptOrderQuote(tx, {
      orderId: view.id,
      customerId: view.customerId,
      actorId: actor.id,
      note: "Confirmado por el puesto",
    }),
  );
  await notifyOrderEvent(view.id, "accepted", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/items/:itemId/review", async (c) => {
  const actor = await requireActor(c, "menu.read");
  if (actor.role !== "CLIENTE") throw new AppError("Solo el cliente puede calificar", 403);
  const orderId = entityId(c.req.param("id"), "Pedido");
  const itemId = entityId(c.req.param("itemId"), "Producto");
  const order = await db.orm.public.Order.where({ id: orderId, customerId: actor.id }).first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (!["DELIVERED", "PICKED_UP", "CLOSED"].includes(order.status)) {
    throw new AppError("Solo puedes calificar pedidos entregados o recogidos");
  }
  const line = await db.orm.public.OrderLine.where({ orderId, itemId }).first();
  if (!line) throw new AppError("Ese producto no está en el pedido");
  const body = await readJson(c);
  const rating = assertInt(body.rating, "Calificación");
  if (rating < 1 || rating > 5) throw new AppError("La calificación va de 1 a 5");
  const comment = noteField(body.comment ?? "", "Comentario", 1000);
  const review = await db.transaction(async (tx) => {
    const existing = await tx.orm.public.ItemReview.where({ orderId, itemId }).first();
    const row = existing
      ? await tx.orm.public.ItemReview.where({ id: existing.id }).update({
          rating,
          comment,
          status: existing.status === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
        })
      : await tx.orm.public.ItemReview.create({ itemId, orderId, customerId: actor.id, rating, comment });
    if (!row) throw new AppError("No se pudo guardar la reseña", 500);
    await audit(tx, {
      actorId: actor.id,
      action: "review.save",
      entity: "ItemReview",
      entityId: row.id,
      detail: { orderId, itemId, rating },
    });
    return row;
  });
  return c.json({
    review: {
      id: review.id,
      itemId: review.itemId,
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      createdAt: review.createdAt.toISOString(),
      updatedAt: review.updatedAt.toISOString(),
    },
  });
});

app.post("/api/orders/:id/payment-link", async (c) => {
  const actor = await requireActor(c, "menu.read");
  const view = await orderView(db, c.req.param("id"));
  if (actor.role === "CLIENTE" && view.customerId !== actor.id) throw new AppError("Pedido no encontrado", 404);
  if (actor.role !== "CLIENTE" && !can(actor.role, "orders.collect")) throw new AppError("No tienes permiso", 403);
  const body = await readJson(c);
  const kind = text(body.kind, "Tipo de cargo");
  if (kind !== "DEPOSIT" && kind !== "BALANCE") throw new AppError("Tipo de cargo inválido");
  const result = await db.transaction((tx) =>
    createOrderPaymentLink(tx, { orderId: c.req.param("id"), kind, actorId: actor.id }),
  );
  return c.json(result);
});

app.post("/api/orders/:id/payment-qr", async (c) => {
  const actor = await requireActor(c, "menu.read");
  const view = await orderView(db, c.req.param("id"));
  if (actor.role === "CLIENTE" && view.customerId !== actor.id) throw new AppError("Pedido no encontrado", 404);
  if (actor.role !== "CLIENTE" && !can(actor.role, "orders.collect")) throw new AppError("No tienes permiso", 403);
  const body = await readJson(c);
  const kind = text(body.kind, "Tipo de cargo");
  if (kind !== "DEPOSIT" && kind !== "BALANCE") throw new AppError("Tipo de cargo inválido");
  const result = await db.transaction((tx) =>
    createOrderPaymentQr(tx, { orderId: c.req.param("id"), kind, actorId: actor.id }),
  );
  const qr = result.qrImage
    ? `data:image/png;base64,${result.qrImage}`
    : await codeImage(result.qrString);
  return c.json({ ...result, qr });
});

app.post("/api/orders/:id/advance", async (c) => {
  const actor = await requireActor(c, "orders.read");
  if (!can(actor.role, "orders.kitchen") && !can(actor.role, "orders.manage")) {
    throw new AppError("No tienes permiso para mover la cocina", 403);
  }
  const body = await readJson(c);
  const status = text(body.status, "Estado");
  if (status !== "IN_KITCHEN" && status !== "READY" && status !== "OUT_FOR_DELIVERY") {
    throw new AppError("Estado inválido");
  }
  const result = await db.transaction((tx) =>
    advanceOrder(tx, { orderId: c.req.param("id"), status, actorId: actor.id }),
  );
  await notifyOrderEvent(c.req.param("id"), "status", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/fulfill", async (c) => {
  const actor = await requireActor(c, "orders.read");
  if (!can(actor.role, "orders.collect") && !can(actor.role, "orders.deliver")) {
    throw new AppError("No tienes permiso para entregar", 403);
  }
  const result = await db.transaction((tx) =>
    fulfillOrder(tx, { orderId: c.req.param("id"), actorId: actor.id }),
  );
  await notifyOrderEvent(c.req.param("id"), "fulfilled", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/collect", async (c) => {
  const actor = await requireActor(c, "orders.collect");
  const body = await readJson(c);
  const kind = text(body.kind, "Tipo de cargo");
  if (kind !== "DEPOSIT" && kind !== "BALANCE") throw new AppError("Tipo de cargo inválido");
  const result = await db.transaction((tx) =>
    collectOrderCash(tx, { orderId: c.req.param("id"), kind, actorId: actor.id }),
  );
  await notifyOrderEvent(c.req.param("id"), "paid", requestOrigin(c));
  return c.json(result);
});

app.post("/api/orders/:id/cancel", async (c) => {
  const actor = await requireActor(c, "menu.read");
  const view = await orderView(db, c.req.param("id"));
  const customer = actor.role === "CLIENTE";
  if (customer && view.customerId !== actor.id) throw new AppError("Pedido no encontrado", 404);
  if (!customer && !can(actor.role, "orders.manage")) throw new AppError("No tienes permiso", 403);
  const body = await readJson(c);
  const result = await db.transaction((tx) =>
    cancelOrder(tx, {
      orderId: c.req.param("id"),
      actorId: actor.id,
      actor: customer ? "CUSTOMER" : actor.role === "ADMIN" ? "ADMIN" : "OPERATOR",
      reason: optionalText(body.reason) ?? "",
      ...(body.penaltyPct !== undefined ? { penaltyPctOverride: assertInt(body.penaltyPct, "Penalización") } : {}),
    }),
  );
  await notifyOrderEvent(c.req.param("id"), "cancelled", requestOrigin(c));
  return c.json(result);
});

app.get("/api/orders/charges", async (c) => {
  await requireActor(c, "orders.manage");
  const charges = await db.orm.public.CustomerCharge.where({ status: "PENDING" }).all();
  const customers = await db.orm.public.Actor.where((row) => row.role.eq("CLIENTE")).all();
  const names = new Map(customers.map((row) => [row.id, row.displayName]));
  return c.json({
    charges: charges.map((charge) => ({
      ...charge,
      customerName: names.get(charge.customerId) ?? "Cliente",
    })),
  });
});

app.post("/api/orders/:id/charges/:chargeId/waive", async (c) => {
  const actor = await requireActor(c, "orders.manage");
  const body = await readJson(c);
  return c.json(
    await db.transaction((tx) =>
      waiveCustomerCharge(tx, {
        chargeId: c.req.param("chargeId"),
        actorId: actor.id,
        note: optionalText(body.note),
      }),
    ),
  );
});

function peyEventMetadata(event: Record<string, unknown>): Record<string, unknown> {
  const raw = event.metadata;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const metadata = raw as Record<string, unknown>;
  const external = metadata.externalMetadata;
  return external && typeof external === "object" && !Array.isArray(external)
    ? { ...metadata, ...(external as Record<string, unknown>) }
    : metadata;
}

function peyAuditDetail(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

type PeyPosSaleContext = {
  cashierId: string;
  customerId: string;
  channel: SalesChannel;
  lines: { itemId: string; qtyMilli: number }[];
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationNote: string | null;
};

function peyPosSaleContext(value: unknown): PeyPosSaleContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const cashierId = typeof row.cashierId === "string" ? row.cashierId : "";
  const customerId = typeof row.customerId === "string" ? row.customerId : "";
  if (!UUID_RE.test(cashierId) || !UUID_RE.test(customerId)) return null;
  if (!isSalesChannel(row.channel) || row.channel === "UBER_EATS") return null;
  if (!Array.isArray(row.lines) || row.lines.length === 0) return null;
  const lines: { itemId: string; qtyMilli: number }[] = [];
  for (const item of row.lines) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const line = item as Record<string, unknown>;
    const itemId = typeof line.itemId === "string" ? line.itemId : "";
    const qtyMilli = typeof line.qtyMilli === "number" ? line.qtyMilli : Number.NaN;
    if (!UUID_RE.test(itemId) || !Number.isInteger(qtyMilli) || qtyMilli <= 0) return null;
    lines.push({ itemId, qtyMilli });
  }
  const nullableNumber = (input: unknown) =>
    typeof input === "number" && Number.isFinite(input) ? input : null;
  return {
    cashierId,
    customerId,
    channel: row.channel,
    lines,
    latitude: nullableNumber(row.latitude),
    longitude: nullableNumber(row.longitude),
    accuracyMeters: nullableNumber(row.accuracyMeters),
    locationNote: typeof row.locationNote === "string" ? row.locationNote : null,
  };
}

async function peyPaymentStatus(action: string, id: string) {
  const row = await db.orm.public.AuditLog.where({ action, entityId: id }).first();
  const detail = peyAuditDetail(row?.detail ?? null);
  const saleId = typeof detail.saleId === "string" ? detail.saleId : "";
  return {
    paid: Boolean(row),
    paidAt: row?.createdAt?.toISOString() ?? null,
    amountCents: Number(detail.amountCents ?? 0),
    transactionId: String(detail.transactionId ?? ""),
    sale: saleId
      ? {
          id: saleId,
          number: Number(detail.saleNumber ?? 0),
          totalCents: Number(detail.saleTotalCents ?? detail.amountCents ?? 0),
          discountCents: Number(detail.saleDiscountCents ?? 0),
          loyalty: detail.saleLoyalty ?? null,
        }
      : null,
  };
}

app.get("/api/pey/status", async (c) => {
  await requireActor(c, "pos.sell");
  const config = await peyConfig();
  return c.json({
    configured: Boolean(config.apiKey && config.webhookSecret),
    bankAccountId: Boolean(config.bankAccountId),
  });
});

app.post("/api/pey/qr", async (c) => {
  const actor = await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const totalCents = Math.max(0, Math.round(Number(body.totalCents) || 0));
  if (totalCents <= 0) throw new AppError("Monto inválido");
  const ticket = String(body.ticket ?? "").slice(0, 100);
  const shiftId = String(body.shiftId ?? "").slice(0, 100);
  const qr = await createCodiQr({ totalCents, ticket, shiftId });
  const qrImage = qr.qrImage ? `data:image/png;base64,${qr.qrImage}` : await codeImage(qr.qrString);
  await db.transaction(async (tx) => {
    await audit(tx, {
      actorId: actor.id,
      action: "pey.qr.created",
      entity: "PeyQr",
      entityId: qr.id,
      detail: { amountCents: totalCents, ticket, shiftId },
    });
  });
  return c.json({ id: qr.id, qrString: qr.qrString, qr: qrImage, expiresIn: 900 });
});

app.post("/api/pey/payment-link", async (c) => {
  const actor = await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const totalCents = Math.max(0, Math.round(Number(body.totalCents) || 0));
  if (totalCents <= 0) throw new AppError("Monto inválido");
  const ticket = String(body.ticket ?? "").slice(0, 100);
  const shiftId = String(body.shiftId ?? "").slice(0, 100);
  const customerId = optionalText(body.customerId);
  let posSale: PeyPosSaleContext | undefined;
  if (customerId) {
    const channel = body.channel ?? "RUTA";
    if (!isSalesChannel(channel) || channel === "UBER_EATS") {
      throw new AppError("Canal inválido: Uber Eats se registra desde su propio módulo");
    }
    const ticketLines = asRows(body.lines, "El ticket está vacío");
    const withoutGps = body.withoutGps === true;
    const sentGps = body.latitude != null || body.longitude != null;
    const latitude = sentGps ? coordinate(body.latitude, "Latitud", -90, 90) : null;
    const longitude = sentGps ? coordinate(body.longitude, "Longitud", -180, 180) : null;
    const accuracyMeters = !sentGps || body.accuracyMeters == null
      ? null
      : Math.max(0, Math.round(coordinate(body.accuracyMeters, "Precisión", 0, 100_000)));
    posSale = {
      cashierId: actor.id,
      customerId,
      channel,
      lines: ticketLines.map((row) => ({
        itemId: text(row.itemId, "Producto"),
        qtyMilli: assertInt(row.qtyMilli, "Cantidad"),
      })),
      latitude,
      longitude,
      accuracyMeters,
      locationNote: withoutGps ? CIGO_LOCATION_WAIVER : null,
    };
  }
  const link = await createPaymentLink({ totalCents, ticket, shiftId, clientReferenceId: ticket });
  await db.transaction(async (tx) => {
    await audit(tx, {
      actorId: actor.id,
      action: "pey.link.created",
      entity: "PeyLink",
      entityId: link.id,
      detail: { amountCents: totalCents, ticket, shiftId, ...(posSale ? { posSale } : {}) },
    });
  });
  return c.json(link);
});

app.get("/api/pey/qr/:id", async (c) => {
  await requireActor(c, "sales.read");
  return c.json(await peyPaymentStatus("pey.qr.paid", c.req.param("id")));
});

app.get("/api/pey/link/:id", async (c) => {
  await requireActor(c, "sales.read");
  return c.json(await peyPaymentStatus("pey.link.paid", c.req.param("id")));
});

app.post("/api/webhooks/pey", async (c) => {
  const raw = await c.req.text();
  const verified = await verifyPeyWebhook(raw, {
    id: c.req.header("webhook-id") ?? undefined,
    timestamp: c.req.header("webhook-timestamp") ?? undefined,
    signature: c.req.header("webhook-signature") ?? undefined,
  });
  const event = JSON.parse(raw) as Record<string, unknown>;
  const type = String(event.type ?? "");
  const transactionId = String(event.transactionId ?? "");
  const eventMeta = peyEventMetadata(event);
  const eventEnvironment =
    typeof eventMeta.environment === "string" ? eventMeta.environment.toLowerCase() : "";
  if (env.isProduction && eventEnvironment && eventEnvironment !== "production") {
    if (!env.peyForwardWebhookUrl) {
      console.warn("Evento Pey de otro entorno sin URL de reenvío", eventEnvironment, type);
      return c.json({ ok: true, ignored: true });
    }
    try {
      const forwarded = await fetch(env.peyForwardWebhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "webhook-id": c.req.header("webhook-id") ?? "",
          "webhook-timestamp": c.req.header("webhook-timestamp") ?? "",
          "webhook-signature": c.req.header("webhook-signature") ?? "",
        },
        body: raw,
        signal: AbortSignal.timeout(10_000),
      });
      return c.json({ ok: true, forwarded: forwarded.ok }, forwarded.ok ? 200 : 502);
    } catch (error) {
      console.error("No se pudo reenviar el webhook de Pey a ensayo", error);
      return c.json({ ok: false, forwarded: false }, 502);
    }
  }
  if (!env.isProduction && eventEnvironment === "production") {
    return c.json({ ok: true, ignored: true });
  }
  const seen = await db.orm.public.AuditLog.where({
    action: "pey.webhook",
    entityId: verified.id,
  }).first();
  if (seen) return c.json({ ok: true, duplicate: true });
  let webhookFeeCents: number | undefined;
  const settledOrderIds: string[] = [];

  await db.transaction(async (tx) => {
    await tx.orm.public.AuditLog.create({
      actorId: null,
      action: "pey.webhook",
      entity: "PeyEvent",
      entityId: verified.id,
      detail: JSON.stringify({ type, transactionId }),
    });
    if (type === "codi.qr.payment_received") {
      const amountCents = Math.round(Number(event.amount ?? 0) * 100);
      await tx.orm.public.AuditLog.create({
        actorId: null,
        action: "pey.qr.paid",
        entity: "PeyQr",
        entityId: String(event.codiQrId ?? ""),
        detail: JSON.stringify({ amountCents, transactionId, datePaid: Number(event.datePaid ?? 0) }),
      });
    }
    if (type === "payment_link.status_updated" && event.status === "PAID") {
      const transactions = Array.isArray(event.transactions) ? event.transactions : [];
      const amountCents = transactions.reduce(
        (sum, item) => sum + Math.round(Number((item as Record<string, unknown>).amount ?? 0) * 100),
        0,
      );
      webhookFeeCents = transactions.reduce((sum, item) => {
        const breakdown = (item as Record<string, unknown>).amountBreakdown;
        const fee =
          breakdown && typeof breakdown === "object"
            ? Number((breakdown as Record<string, unknown>).fee ?? 0)
            : 0;
        return sum + Math.round(fee * 100);
      }, 0);
      const linkId = String(event.paymentLinkId ?? "");
      let autoSale: { id: string; number: number; totalCents: number; discountCents: number; loyalty: unknown } | null = null;
      if (linkId) {
        const created = await tx.orm.public.AuditLog.where({
          action: "pey.link.created",
          entityId: linkId,
        }).first();
        const context = peyPosSaleContext(peyAuditDetail(created?.detail ?? null).posSale);
        if (context) {
          const ref = `pey_link:${linkId}`;
          const existing = await tx.orm.public.Sale.where({ externalRef: ref }).first();
          if (existing) {
            autoSale = {
              id: existing.id,
              number: existing.number,
              totalCents: existing.totalCents,
              discountCents: existing.discountCents,
              loyalty: null,
            };
          } else {
            const sold = await sell(tx, {
              cashierId: context.cashierId,
              payMethod: "TRANSFER",
              customerId: context.customerId,
              channel: context.channel,
              lines: context.lines,
              latitude: context.latitude,
              longitude: context.longitude,
              accuracyMeters: context.accuracyMeters,
              locationNote: context.locationNote,
              externalRef: ref,
            });
            autoSale = {
              id: sold.id,
              number: sold.number,
              totalCents: sold.totalCents,
              discountCents: sold.discountCents,
              loyalty: sold.loyalty,
            };
          }
        }
      }
      await tx.orm.public.AuditLog.create({
        actorId: null,
        action: "pey.link.paid",
        entity: "PeyLink",
        entityId: linkId,
        detail: JSON.stringify({
          amountCents,
          clientReferenceId: String(event.clientReferenceId ?? ""),
          transactionIds: transactions.map((item) =>
            String((item as Record<string, unknown>).transactionId ?? ""),
          ),
          ...(autoSale
            ? {
                saleId: autoSale.id,
                saleNumber: autoSale.number,
                saleTotalCents: autoSale.totalCents,
                saleDiscountCents: autoSale.discountCents,
                saleLoyalty: autoSale.loyalty,
              }
            : {}),
        }),
      });
    }
    const providerRef = String(event.paymentLinkId ?? event.codiQrId ?? "");
    let payment = providerRef
      ? await tx.orm.public.OrderPayment.where({ providerRef, status: "PENDING" }).first()
      : null;
    if (!payment) {
      const orderId = String(eventMeta.orderId ?? "");
      const paymentType = String(eventMeta.paymentType ?? "");
      if (orderId && UUID_RE.test(orderId)) {
        const pending = await tx.orm.public.OrderPayment.where({
          orderId,
          status: "PENDING",
          method: "PEY",
        }).all();
        payment = pending.find((row) => !paymentType || row.kind === paymentType) ?? pending[0] ?? null;
      }
    }
    if (payment && type === "codi.qr.payment_received") {
      const amountCents = Math.round(Number(event.amount ?? 0) * 100);
      if (amountCents > 0 && amountCents !== payment.amountCents) {
        console.warn("Pago CoDi con monto distinto al cargo pendiente", {
          paymentId: payment.id,
          expected: payment.amountCents,
          received: amountCents,
          orderId: payment.orderId,
        });
        payment = null;
      }
    }
    const feeCents = type === "codi.qr.payment_received" ? 0 : webhookFeeCents;
    if (payment) {
      const settled = await settleOrderPayment(tx, {
        paymentId: payment.id,
        transactionId,
        ...(feeCents !== undefined ? { feeCents } : {}),
      });
      if (settled) settledOrderIds.push(settled.orderId);
    }
  });

  if (settledOrderIds.length) {
    for (const orderId of new Set(settledOrderIds)) {
      await notifyOrderEvent(orderId, "paid");
    }
  }

  const isPayment =
    type === "codi.qr.payment_received" ||
    (type === "payment_link.status_updated" && event.status === "PAID");
  if (isPayment && settledOrderIds.length === 0) {
    try {
      const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
      const amount = Number(event.amount ?? 0);
      await notify(
        notifyMessage(
          "Pago CoDi recibido",
          `Tipo: ${type}\nMonto: $${amount.toFixed(2)} MXN\nTransacción: ${transactionId || "—"}`,
        ),
        settings?.notifyChannel ?? env.notifyChannel,
      );
    } catch {
      // El aviso es secundario: Pey ya recibió el acuse y el pago quedó registrado.
    }
  }
  return c.json({ ok: true });
});

app.get("/api/legal", (c) => c.json(env.legal));

app.get("/api/shop", async (c) => {
  const profile = await shopProfile();
  if (profile.transferClabe) {
    const url = await speiPayUrl(c);
    profile.transferQr = await codeImage(url);
  }
  return c.json(profile);
});

app.put("/api/shop", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const name = shopName(String(body.name ?? ""));
  const mark = body.mark ? pageLogo(String(body.mark)) : null;
  let transferClabe: string | null | undefined;
  if (body.transferClabe === undefined) transferClabe = undefined;
  else {
    const raw = String(body.transferClabe ?? "").trim();
    transferClabe = raw ? parseClabe(raw) : null;
  }
  let transferBeneficiary: string | null | undefined;
  if (body.transferBeneficiary === undefined) transferBeneficiary = undefined;
  else transferBeneficiary = String(body.transferBeneficiary ?? "").trim().slice(0, 80) || null;
  const acceptCard = body.acceptCard === undefined ? undefined : body.acceptCard === true;
  const existing = await db.orm.public.ShopBrand.where({ id: "shop" }).first();
  const patch = {
    name,
    mark,
    ...(transferClabe !== undefined ? { transferClabe } : {}),
    ...(transferBeneficiary !== undefined ? { transferBeneficiary } : {}),
    ...(acceptCard !== undefined ? { acceptCard } : {}),
  };
  if (existing) await db.orm.public.ShopBrand.where({ id: "shop" }).update(patch);
  else
    await db.orm.public.ShopBrand.create({
      id: "shop",
      ...patch,
      transferClabe: transferClabe ?? null,
      transferBeneficiary: transferBeneficiary ?? null,
      acceptCard: acceptCard ?? false,
    });
  await db.orm.public.AuditLog.create({
    actorId: actor.id,
    action: "shop.profile",
    entity: "ShopBrand",
    entityId: "shop",
    detail: JSON.stringify({
      name,
      mark: Boolean(mark),
      transferClabe: transferClabe ? "set" : transferClabe === null ? "clear" : "keep",
      acceptCard: acceptCard ?? "keep",
    }),
  });
  const saved = await shopProfile();
  if (saved.transferClabe) saved.transferQr = await codeImage(await speiPayUrl(c));
  return c.json(saved);
});

app.get("/api/settings", async (c) => {
  await requireActor(c, "users.read");
  const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
  const secrets = await loadSecrets();
  const channel = settings?.notifyChannel ?? env.notifyChannel;
  const stored = Object.fromEntries(
    SECRET_KEYS.map((key) => [key, Boolean(secrets[key])]),
  ) as Record<SecretKey, boolean>;
  const safeSettings = settings
    ? {
        id: settings.id,
        closeTime: settings.closeTime,
        timeZone: settings.timeZone,
        notifyOpenShift: settings.notifyOpenShift,
        notifyChannel: settings.notifyChannel,
        maintenanceMode: settings.maintenanceMode,
        lastOpenShiftNotice: settings.lastOpenShiftNotice,
        lastBackupNotice: settings.lastBackupNotice,
      }
    : { id: "shop" };
  return c.json({
    settings: safeSettings,
    instance: env.instance,
    publicOrigin: env.publicOrigin,
    notifications: {
      channel,
      telegram: Boolean(
        (env.telegramBotToken || secrets.telegramBotToken) &&
          (env.telegramChatId || secrets.telegramChatId),
      ),
      resend: Boolean(
        (env.resendApiKey || secrets.resendApiKey) &&
          (env.resendFrom || secrets.resendFrom) &&
          (env.resendTo || secrets.resendTo),
      ),
      stored,
    },
    pey: {
      configured: Boolean(
        (env.peyApiKey || secrets.peyApiKey) && (env.peyWebhookSecret || secrets.peyWebhookSecret),
      ),
      bankAccountId: env.peyBankAccountId || secrets.peyBankAccountId || "",
      stored: Object.fromEntries(PEY_SECRET_KEYS.map((key) => [key, Boolean(secrets[key])])),
    },
  });
});

app.patch("/api/settings", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const patch: Record<string, unknown> = {};
  if (body.closeTime !== undefined) {
    const value = text(body.closeTime, "Hora de cierre");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new AppError("Hora inválida");
    patch.closeTime = value;
  }
  if (body.timeZone !== undefined) patch.timeZone = text(body.timeZone, "Zona horaria");
  if (body.notifyOpenShift !== undefined) patch.notifyOpenShift = Boolean(body.notifyOpenShift);
  if (body.notifyChannel !== undefined) {
    const value = text(body.notifyChannel, "Canal");
    if (!["none", "telegram", "resend", "both"].includes(value)) throw new AppError("Canal inválido");
    patch.notifyChannel = value;
  }
  if (body.maintenanceMode !== undefined) patch.maintenanceMode = Boolean(body.maintenanceMode);
  const secretPatch: SecretPatch = {};
  for (const key of SECRET_KEYS) {
    if (body[key] === undefined) continue;
    const value = body[key];
    if (value !== null && typeof value !== "string") throw new AppError("Credencial inválida");
    secretPatch[key] = value;
  }
  const secretAudit = Object.fromEntries(
    Object.entries(secretPatch).map(([key, value]) => [key, value ? "set" : "cleared"]),
  );
  const settings = await db.transaction(async (tx) => {
    let row = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
    if (!row) row = await tx.orm.public.ShopSettings.create({ id: "shop" });
    const updated = await tx.orm.public.ShopSettings.where({ id: "shop" }).update(patch);
    await audit(tx, {
      actorId: actor.id,
      action: "settings.update",
      entity: "ShopSettings",
      entityId: "shop",
      detail: { ...patch, ...secretAudit },
    });
    return updated ?? row;
  });
  if (Object.keys(secretPatch).length) await saveSecrets(secretPatch);
  if (typeof patch.maintenanceMode === "boolean") maintenanceMode = patch.maintenanceMode;
  return c.json({ settings });
});

app.post("/api/settings/test-notification", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
  const result = await notify(
    notifyMessage("Prueba de avisos", `Enviado por ${actor.displayName} desde Comida by Peranto.`),
    settings?.notifyChannel ?? env.notifyChannel,
  );
  return c.json({ ok: true, result });
});

app.post("/api/settings/telegram-webhook", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const { botToken, chatId } = await telegramCredentials();
  if (!botToken) throw new AppError("Configura el token del bot de Telegram");
  if (!chatId) throw new AppError("Configura el chat ID de Telegram");
  const url = `${(env.publicOrigin || requestOrigin(c)).replace(/\/$/, "")}/api/telegram/webhook`;
  const result = await telegramApi("setWebhook", {
    url,
    secret_token: telegramWebhookSecret(botToken),
    allowed_updates: ["callback_query", "message"],
  });
  if (!result?.ok) throw new AppError(result?.description ?? "Telegram no aceptó el webhook", 502);
  await db.transaction(async (tx) => {
    await audit(tx, {
      actorId: actor.id,
      action: "settings.telegram_webhook",
      entity: "ShopSettings",
      entityId: "shop",
      detail: { url },
    });
  });
  return c.json({ ok: true, url, description: result.description ?? "Webhook configurado" });
});

const TELEGRAM_OPEN_ORDERS = new Set([
  "REQUESTED",
  "QUOTED",
  "ACCEPTED",
  "PENDING_DEPOSIT",
  "CONFIRMED",
  "IN_KITCHEN",
  "READY",
  "OUT_FOR_DELIVERY",
]);

function telegramWhen(date = new Date()): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function telegramMinutes(value: number): string {
  const total = Math.max(0, Math.round(value));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours <= 0) return `${minutes} min`;
  return `${hours} h ${minutes} min`;
}

async function telegramStatusReply(): Promise<string> {
  const orderConfigResult = await orderConfig().catch(() => null);
  const dbOk = await db.orm.public.Account.first().then(() => true).catch(() => false);
  let orders: { status: string }[] = [];
  try {
    orders = await db.orm.public.Order.all();
  } catch {
    orders = [];
  }
  const active = orders.filter((order) => TELEGRAM_OPEN_ORDERS.has(order.status)).length;
  const schedule = orderConfigResult?.schedule;
  const storeOpen = Boolean(orderConfigResult?.settings.enabled && schedule?.openNow);
  const storeLine = !orderConfigResult?.settings.enabled
    ? "cerrada (pedidos desactivados)"
    : schedule?.openNow
      ? "abierta"
      : `cerrada (${schedule?.nextOpenAt ? `abre ${telegramWhen(new Date(schedule.nextOpenAt))}` : "fuera de horario"})`;
  const uptimeSeconds = Math.round(process.uptime());
  return [
    `${dbOk && storeOpen ? "🟢" : "🟡"} <b>Estado de producción</b>`,
    `App/BD: ${dbOk ? "OK" : "❌ sin respuesta"}`,
    `Tienda: ${storeLine}`,
    `Pedidos activos: <b>${active}</b>`,
    `Instancia: ${telegramEscape(env.instance)} · commit ${telegramEscape(process.env.APP_COMMIT || "—")}`,
    `Proceso arriba: ${telegramMinutes(uptimeSeconds / 60)}`,
    `Hora: ${telegramWhen()}`,
  ].join("\n");
}

async function telegramTodayReply(): Promise<string> {
  const start = startOfBusinessDay();
  const [sales, orders, batches, wastes, customers] = await Promise.all([
    db.orm.public.Sale.where({ status: "PAID" })
      .where((sale) => sale.createdAt.gte(start))
      .include("lines", (line) => line.select("qtyMilli"))
      .all(),
    db.orm.public.Order.where((order) => order.createdAt.gte(start)).all(),
    db.orm.public.ProductionBatch.where((batch) => batch.createdAt.gte(start)).all(),
    db.orm.public.WasteRecord.where((row) => row.createdAt.gte(start)).all(),
    db.orm.public.Actor.where({ role: "CLIENTE" }).where((row) => row.createdAt.gte(start)).all(),
  ]);
  const salesCents = sales.reduce((sum, sale) => sum + sale.totalCents, 0);
  const tickets = sales.length;
  const average = tickets ? Math.round(salesCents / tickets) : 0;
  const pieces = sales.reduce(
    (sum, sale) => sum + sale.lines.reduce((lineSum, line) => lineSum + line.qtyMilli / 1000, 0),
    0,
  );
  const activeOrders = orders.filter((order) => TELEGRAM_OPEN_ORDERS.has(order.status)).length;
  const produced = batches.reduce((sum, batch) => sum + batch.qtyMilli / 1000, 0);
  const wasteCents = wastes.reduce((sum, row) => sum + lineValue(row.qtyMilli, row.unitCostCents), 0);
  const newCustomers = customers.filter((person) => !person.mergedAt).length;
  return [
    `📊 <b>Hoy</b> · ${telegramWhen()}`,
    `Ventas: <b>${moneyText(salesCents)}</b> · ${tickets} tickets · promedio ${moneyText(average)}`,
    `Piezas vendidas: ${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(pieces)}`,
    `Pedidos: ${orders.length} creados · <b>${activeOrders}</b> activos`,
    `Clientes nuevos: ${newCustomers}`,
    `Producción: ${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(produced)} pza · merma ${moneyText(wasteCents)}`,
  ].join("\n");
}

async function telegramCustomersReply(): Promise<string> {
  const today = mexicoDay();
  const weekStart = new Date(`${shiftDay(today, -6)}T00:00:00-06:00`);
  const monthStart = monthBounds(monthKey()).start;
  const dayStart = startOfBusinessDay();
  const cutoff30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [people, sessions, sales, orders] = await Promise.all([
    db.orm.public.Actor.where({ role: "CLIENTE" }).all(),
    db.orm.public.Session.where((row) => row.lastSeenAt.gte(new Date(Date.now() - 10 * 60_000))).all(),
    db.orm.public.Sale.where({ status: "PAID" }).where((row) => row.createdAt.gte(cutoff30)).all(),
    db.orm.public.Order.where((row) => row.createdAt.gte(cutoff30)).all(),
  ]);
  const customers = people.filter((person) => !person.mergedAt);
  const ids = new Set(customers.map((person) => person.id));
  const online = new Set(sessions.map((session) => session.actorId).filter((id) => ids.has(id))).size;
  const active = new Set([
    ...sales.map((sale) => sale.customerId).filter((id): id is string => Boolean(id && ids.has(id))),
    ...orders.map((order) => order.customerId).filter((id) => ids.has(id)),
  ]).size;
  const newSince = (start: Date) =>
    customers.filter((person) => person.createdAt.getTime() >= start.getTime()).length;
  return [
    "👥 <b>Clientes</b>",
    `Total: <b>${customers.length}</b> · activos: ${customers.filter((person) => person.status === "ACTIVE").length}`,
    `Nuevos: hoy ${newSince(dayStart)} · 7 días ${newSince(weekStart)} · mes ${newSince(monthStart)}`,
    `En línea (10 min): <b>${online}</b>`,
    `Con compra o pedido en 30 días: ${active}`,
  ].join("\n");
}

const TELEGRAM_HELP = [
  "🤖 <b>Comandos del puesto</b>",
  "/status — app, base, tienda y pedidos activos",
  "/hoy — ventas, tickets, pedidos y producción de hoy",
  "/clientes — totales, nuevos, en línea y activos",
  "/ayuda — esta lista",
].join("\n");

async function telegramCommandReply(text: string): Promise<string> {
  const command = text.trim().split(/\s+/)[0]?.toLowerCase().replace(/@.*$/, "") ?? "";
  if (command === "/status") return telegramStatusReply();
  if (command === "/hoy") return telegramTodayReply();
  if (command === "/clientes") return telegramCustomersReply();
  if (command === "/ayuda" || command === "/start" || command === "/help") return TELEGRAM_HELP;
  return `${TELEGRAM_HELP}\n\nNo reconocí <code>${telegramEscape(command || "eso")}</code>.`;
}

app.post("/api/telegram/webhook", async (c) => {
  const { botToken, chatId } = await telegramCredentials();
  if (!botToken) return c.json({ ok: true });
  if (c.req.header("x-telegram-bot-api-secret-token") !== telegramWebhookSecret(botToken)) {
    return c.json({ ok: false }, 401);
  }
  let update: Record<string, unknown>;
  try {
    update = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ ok: true });
  }
  const incoming = update.message as Record<string, unknown> | undefined;
  if (incoming) {
    const chat = incoming.chat as Record<string, unknown> | undefined;
    const chatValue = String(chat?.id ?? "");
    if (!chatId || chatValue !== String(chatId)) return c.json({ ok: true });
    const text = String(incoming.text ?? "").trim();
    if (!text.startsWith("/")) return c.json({ ok: true });
    const reply = await telegramCommandReply(text);
    await telegramApi("sendMessage", {
      chat_id: chatValue,
      text: reply,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    await db.orm.public.AuditLog.create({
      actorId: null,
      action: "telegram.command",
      entity: "Telegram",
      entityId: chatValue,
      detail: JSON.stringify({ command: text.split(/\s+/)[0] }),
    });
    return c.json({ ok: true });
  }
  const callback = update.callback_query as Record<string, unknown> | undefined;
  if (!callback) return c.json({ ok: true });
  const message = callback.message as Record<string, unknown> | undefined;
  const chat = message?.chat as Record<string, unknown> | undefined;
  const chatValue = String(chat?.id ?? "");
  if (chatId && chatValue !== String(chatId)) return c.json({ ok: true });
  const callbackId = String(callback.id ?? "");
  const data = String(callback.data ?? "");
  if (!data.startsWith("order:close:")) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: "Acción no reconocida",
    });
    return c.json({ ok: true });
  }
  const orderId = data.slice("order:close:".length);
  if (!UUID_RE.test(orderId)) {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: "Pedido no válido",
    });
    return c.json({ ok: true });
  }
  const messageId = Number(message?.message_id ?? 0);
  await Promise.all([
    telegramApi("answerCallbackQuery", { callback_query_id: callbackId, text: "Aviso cerrado" }),
    messageId
      ? telegramApi("editMessageReplyMarkup", {
          chat_id: chatValue,
          message_id: messageId,
          reply_markup: { inline_keyboard: [] },
        })
      : Promise.resolve(null),
  ]);
  await db.orm.public.AuditLog.create({
    actorId: null,
    action: "order.telegram.close",
    entity: "Order",
    entityId: orderId,
    detail: JSON.stringify({ chatId: chatValue }),
  });
  return c.json({ ok: true });
});

app.get("/api/admin/backup", async (c) => {
  await requireActor(c, "users.read");
  const backup = await shopBackup();
  const day = backup.exportedAt.slice(0, 10);
  return c.body(JSON.stringify(backup), 200, {
    "content-type": "application/json; charset=utf-8",
    "content-disposition": `attachment; filename="el-irlandes-${day}.json"`,
  });
});

app.post("/api/admin/reset", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  assertResetWord(body.confirm);
  await db.transaction((tx) => emptyShop(tx, actor.id));
  return c.json({ ok: true });
});

app.post("/api/admin/restore", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  if (body.confirm !== RESTORE_WORD) throw new AppError("Escribe CARGAR para subir el respaldo");
  const backup = readShopBackup(body.backup);
  const result = await db.transaction((tx) => restoreShop(tx, actor.id, backup));
  return c.json(result);
});

app.get("/api/issuer", async (c) => {
  await requireActor(c, "users.read");
  let account: { did: string; address: string; pas: string; mxnz: string } | null = null;
  try {
    account = await serviceTreasury();
  } catch {
    account = null;
  }
  try {
    const profile = await shopProfile();
    const found = await discoveredNodes();
    for (const node of found) {
      if ((node.name === profile.name || node.name === "El Irlandés") && node.tx) {
        await rememberNode(node.address, node.name, node.tx);
      }
    }
  } catch {
    /* la lista guardada sigue disponible */
  }
  const nodes = await db.orm.public.ShopNode.orderBy((node) => node.createdAt.desc()).all();
  let did = account?.did ?? "";
  if (!did) {
    try {
      did = serviceDid();
    } catch {
      did = "";
    }
  }
  return c.json({
    serviceDid: did,
    address: account?.address ?? (did.includes("0x") ? did.slice(did.lastIndexOf("0x")) : ""),
    pas: account?.pas ?? "",
    mxnz: account?.mxnz ?? "",
    nodes,
  });
});

app.post("/api/issuer/nodes", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const created = await createNode(text(body.name, "Nombre"));
  const node = await rememberNode(created.address, created.name, created.tx);
  await db.orm.public.AuditLog.create({
    actorId: actor.id,
    action: "issuer.node",
    entity: "ShopNode",
    entityId: node.id,
    detail: JSON.stringify({ tx: created.tx }),
  });
  return c.json({ node }, 201);
});

app.post("/api/issuer/nodes/prepare", async (c) => {
  await requireActor(c, "users.manage");
  const body = await readJson(c);
  return c.json(await prepareNode(text(body.name, "Nombre"), text(body.payer, "Cuenta")));
});

app.post("/api/issuer/nodes/confirm", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const created = await nodeFromReceipt(text(body.hash, "Transacción"));
  const node = await rememberNode(created.address, created.name, created.tx);
  await db.orm.public.AuditLog.create({
    actorId: actor.id,
    action: "issuer.node",
    entity: "ShopNode",
    entityId: node.id,
    detail: JSON.stringify({ tx: created.tx, via: "aura" }),
  });
  return c.json({ node });
});

app.get("/api/issuer/brand", async (c) => {
  await requireActor(c, "users.read");
  const row = await db.orm.public.ShopBrand.where({ id: "shop" }).first();
  return c.json({
    logo: row?.logo ?? "",
    ink: row?.ink ?? "#143126",
    accent: row?.accent ?? "#C4622D",
    saved: Boolean(row),
  });
});

app.put("/api/issuer/brand", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const ink = brandColor(String(body.ink ?? ""));
  const accent = brandColor(String(body.accent ?? ""));
  const logo = body.logo ? credentialLogo(String(body.logo)) : null;
  const existing = await db.orm.public.ShopBrand.where({ id: "shop" }).first();
  if (existing) await db.orm.public.ShopBrand.where({ id: "shop" }).update({ logo, ink, accent });
  else await db.orm.public.ShopBrand.create({ id: "shop", logo, ink, accent });
  await db.orm.public.AuditLog.create({
    actorId: actor.id,
    action: "issuer.brand",
    entity: "ShopBrand",
    entityId: "shop",
    detail: JSON.stringify({ ink, accent, logo: Boolean(logo) }),
  });
  return c.json({ logo: logo ?? "", ink, accent, saved: true });
});

app.post("/api/issuer/credentials", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  const fullName = text(body.fullName, "Nombre");
  const subjectDid = canonicalDid(text(body.subjectDid, "DID"));
  const nodeAddress = optionalText(body.nodeAddress);
  const node = nodeAddress
    ? await db.orm.public.ShopNode.where({ address: nodeAddress.toLowerCase() }).first()
    : null;
  if (nodeAddress && !node) throw new AppError("Ese nodo no está en el puesto");
  let nodeLabel = node?.name;
  if (node && !nodeLabel) {
    try {
      nodeLabel = await readNodeName(node.address);
    } catch {
      nodeLabel = node.name;
    }
  }
  const key = serviceKey();
  const issued = buildMemberCredential({
    issuerKey: key,
    subjectDid,
    fullName,
    nodeAddress: node?.address,
    nodeName: nodeLabel,
    ...(await brandForCredential()),
  });
  const published = await publishCredential(
    key,
    {
      credHash: issued.credHash,
      schemaKey: issued.schemaKey,
      subject: issued.subject,
      validUntil: issued.validUntil,
    },
    node?.address,
  );
    const saved = await db.transaction(async (tx) => {
    const customer = await ensureCustomer(tx, subjectDid, fullName);
    const row = await tx.orm.public.IssuedCredential.create({
      actorId: customer.role === "CLIENTE" ? customer.id : null,
      subjectDid: issued.subjectDid,
      fullName,
      credHash: issued.credHash,
      schemaKey: issued.schemaKey,
      jwt: issued.jwt,
      nodeAddress: node?.address ?? null,
      tx: published.tx || null,
      note: published.note,
      status: "ACTIVE",
      attesterDid: serviceDid(),
    });
    await audit(tx, {
      actorId: actor.id,
      action: "issuer.credential",
      entity: "IssuedCredential",
      entityId: row.id,
      detail: { subjectDid: issued.subjectDid },
    });
    return row;
  });
  return c.json({
    id: saved.id,
    credHash: issued.credHash,
    jwt: issued.jwt,
    link: issued.link,
    tx: published.tx,
    note: published.note,
  }, 201);
});

app.post("/api/pos/cigo/challenge", async (c) => {
  await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const kind = text(body.kind, "Tipo");
  if (kind !== "present" && kind !== "enroll") throw new AppError("El código es de presentación o de alta");
  const nonce = newChallengeHex();
  const row = await db.orm.public.DidChallenge.create({
    nonce,
    origin: requestOrigin(c),
    purpose: kind === "present" ? "cigo-present" : "cigo-enroll",
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
  });
  const place = (await shopProfile()).name;
  const link = kind === "present" ? retoLink(nonce, place) : altaLink(nonce);
  return c.json({ challengeId: row.id, link, qr: await codeImage(link), place, kind });
});

app.post("/api/pos/cigo/present", async (c) => {
  const actor = await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const challengeId = text(body.challengeId, "Reto");
  const parsed = parseShareQr(text(body.code, "Código"));
  if (!parsed) throw new AppError("Ese código no es la respuesta de CiGo");
  const found = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError("El reto expiró. Muestra otro código.", 401);
    }
    if (challenge.purpose !== "cigo-present") throw new AppError("Este código no es para presentar", 401);
    let signer: string;
    try {
      signer = await recoverShare(challenge.nonce, parsed.credHash, parsed.signature);
    } catch {
      throw new AppError("La firma de CiGo no cuadra", 401);
    }
    const cred = await tx.orm.public.IssuedCredential.where({ credHash: parsed.credHash }).first();
    if (!cred) throw new AppError(`Esa credencial no es de ${(await shopProfile()).name}`);
    if (cred.status !== "ACTIVE") throw new AppError("Esa credencial está revocada");
    if (!addressesEqual(signer, parseDid(cred.subjectDid).address)) {
      throw new AppError("La firma no es del titular", 401);
    }
    const { customer, releasedName } = await assignCustomer(tx, cred.subjectDid, parsed.name || cred.fullName);
    if (cred.actorId !== customer.id) {
      await tx.orm.public.IssuedCredential.where({ id: cred.id }).update({ actorId: customer.id });
    }
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
    if (releasedName) {
      await audit(tx, {
        actorId: actor.id,
        action: "customer.enroll",
        entity: "Actor",
        entityId: customer.id,
        detail: { did: customer.did, released: releasedName },
      });
    }
    return { customer: presentActor(customer), card: await loyaltyCard(tx, customer.id) };
  });
  return c.json(found);
});

app.post("/api/pos/cigo/enroll", async (c) => {
  const actor = await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const challengeId = text(body.challengeId, "Reto");
  const fullName = memberName(body.fullName);
  const phone = memberPhone(body.phone);
  const parsed = parseIdentityQr(text(body.code, "Código"));
  if (!parsed) throw new AppError("Ese código no es la identidad de CiGo");
  const prepared = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError("El reto expiró. Muestra otro código.", 401);
    }
    if (challenge.purpose !== "cigo-enroll") throw new AppError("Este código no es de alta", 401);
    let signer: string;
    try {
      signer = await recoverEnroll(challenge.nonce, parsed.address, parsed.signature);
    } catch {
      throw new AppError("La firma de CiGo no cuadra", 401);
    }
    if (!addressesEqual(signer, parsed.address)) throw new AppError("La firma no es de ese DID", 401);
    const did = canonicalDid(`did:peranto:paseo:${parsed.address}`);
    const { customer, releasedName } = await assignCustomer(tx, did, fullName);
    if (releasedName) {
      await audit(tx, {
        actorId: actor.id,
        action: "customer.enroll",
        entity: "Actor",
        entityId: customer.id,
        detail: { did: customer.did, released: releasedName },
      });
    }
    const active = await tx.orm.public.IssuedCredential.where({ actorId: customer.id, status: "ACTIVE" }).first();
    if (active) {
      if (phone && phone !== active.phone) {
        await tx.orm.public.IssuedCredential.where({ id: active.id }).update({ phone, fullName });
      }
      await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
      return { customer, card: await loyaltyCard(tx, customer.id), existing: active, challengeId: "", releasedName };
    }
    return { customer, card: await loyaltyCard(tx, customer.id), existing: null, challengeId: challenge.id, releasedName };
  });
  if (prepared.existing) {
    const delivery = await credentialDelivery(c, prepared.existing.jwt, prepared.existing.subjectDid);
    return c.json({
      customer: presentActor(prepared.customer),
      card: prepared.card,
      reused: true,
      ...delivery,
      qr: delivery.deliveryQr,
      credHash: prepared.existing.credHash,
      attesterDid: prepared.existing.attesterDid,
      note: customerHandoff(prepared.releasedName, "Ya tenía credencial. Puede guardarla otra vez en CiGo."),
    });
  }
  if (!prepared.customer.did) throw new AppError("El cliente no quedó con DID");
  const key = serviceKey();
  const attesterDid = serviceDid();
  const profile = await shopProfile();
  const named = await db.orm.public.ShopNode.where({ name: profile.name }).orderBy((row) => row.createdAt.desc()).first();
  const node = named ?? (profile.name === "El Irlandés"
    ? null
    : await db.orm.public.ShopNode.where({ name: "El Irlandés" }).orderBy((row) => row.createdAt.desc()).first());
  const issued = buildMemberCredential({
    issuerKey: key,
    subjectDid: prepared.customer.did,
    fullName,
    phone: phone ?? undefined,
    nodeAddress: node?.address,
    nodeName: node?.name,
    ...(await brandForCredential()),
  });
  const published = await publishCredential(key, {
    credHash: issued.credHash,
    schemaKey: issued.schemaKey,
    subject: issued.subject,
    validUntil: issued.validUntil,
  }, node?.address);
  const saved = await db.transaction(async (tx) => {
    const challenge = await tx.orm.public.DidChallenge.where({ id: prepared.challengeId }).forUpdate().first();
    if (!challenge || challenge.consumedAt) throw new AppError("El reto expiró. Muestra otro código.", 401);
    const again = await tx.orm.public.IssuedCredential.where({ actorId: prepared.customer.id, status: "ACTIVE" }).first();
    if (again) {
      await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
      return again;
    }
    const row = await tx.orm.public.IssuedCredential.create({
      actorId: prepared.customer.id,
      subjectDid: issued.subjectDid,
      fullName,
      phone,
      credHash: issued.credHash,
      schemaKey: issued.schemaKey,
      jwt: issued.jwt,
      nodeAddress: node?.address ?? null,
      tx: published.tx || null,
      note: published.note,
      status: "ACTIVE",
      attesterDid,
    });
    await tx.orm.public.DidChallenge.where({ id: challenge.id }).update({ consumedAt: new Date() });
    await audit(tx, {
      actorId: actor.id,
      action: "issuer.credential",
      entity: "IssuedCredential",
      entityId: row.id,
      detail: { subjectDid: issued.subjectDid, via: "pos" },
    });
    return row;
  });
  const reused = saved.credHash !== issued.credHash;
  const delivery = await credentialDelivery(c, saved.jwt, saved.subjectDid);
  return c.json({
    customer: presentActor(prepared.customer),
    card: prepared.card,
    reused,
    ...delivery,
    qr: delivery.deliveryQr,
    credHash: saved.credHash,
    attesterDid: saved.attesterDid || attesterDid,
    tx: published.tx,
    note: customerHandoff(
      prepared.releasedName,
      reused ? "Ya tenía credencial. Puede guardarla otra vez en CiGo." : published.note,
    ),
  }, reused ? 200 : 201);
});

app.post("/api/pos/cigo/deliver", async (c) => {
  await requireActor(c, "pos.sell");
  const body = await readJson(c);
  const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
  const cred = customerId
    ? await credentialForCustomer(customerId)
    : (await db.orm.public.IssuedCredential.where({ status: "ACTIVE" }).orderBy((row) => row.createdAt.desc()).all())[0];
  if (!cred) throw new AppError("No hay una credencial vigente para entregar");
  return c.json({ ...(await credentialDelivery(c, cred.jwt, cred.subjectDid)), fullName: cred.fullName });
});

app.post("/api/entrega/recibir", async (c) => {
  const body = await readJson(c);
  const token = deliveryToken(body.token);
  const jwt = await readDelivery(token, text(body.signature, "Firma"));
  return c.json({ jwt });
});

app.post("/api/entrega/lista", async (c) => {
  const body = await readJson(c);
  await finishDelivery(deliveryToken(body.token), text(body.signature, "Firma"));
  return c.json({ ok: true });
});

app.get("/api/crm", async (c) => {
  await requireActor(c, "users.read");
  const key = monthKey();
  const [people, credentials, sales, stamps] = await Promise.all([
    db.orm.public.Actor.where({ role: "CLIENTE" }).orderBy((person) => person.displayName.asc()).all(),
    db.orm.public.IssuedCredential.orderBy((row) => row.createdAt.desc()).all(),
    db.orm.public.Sale.where({ status: "PAID" }).all(),
    db.orm.public.LoyaltyStamp.where({ monthKey: key }).all(),
  ]);
  const stars = new Map<string, number>();
  for (const stamp of stamps) stars.set(stamp.actorId, (stars.get(stamp.actorId) ?? 0) + stamp.stars);
  const visits = new Map<string, { count: number; cents: number }>();
  for (const sale of sales) {
    if (!sale.customerId) continue;
    const row = visits.get(sale.customerId) ?? { count: 0, cents: 0 };
    row.count += 1;
    row.cents += sale.totalCents;
    visits.set(sale.customerId, row);
  }
  return c.json({
    monthKey: key,
    customers: people.filter((person) => !person.mergedAt).map((person) => {
      const own = credentials.filter((row) => row.actorId === person.id || row.subjectDid === person.did);
      const visit = visits.get(person.id) ?? { count: 0, cents: 0 };
      return {
        id: person.id,
        displayName: person.displayName,
        email: person.email,
        did: person.did,
        didName: person.didName ?? null,
        googleName: person.googleName ?? null,
        status: person.status,
        stars: stars.get(person.id) ?? 0,
        visits: visit.count,
        spentCents: visit.cents,
        phone: person.phone ?? own.find((row) => row.phone)?.phone ?? null,
        googleLinked: Boolean(person.googleSub),
        hasPassword: Boolean(person.passwordHash),
        mergedAt: null,
        credentials: own.map((row) => ({
          id: row.id,
          credHash: row.credHash,
          fullName: row.fullName,
          phone: row.phone,
          status: row.status,
          attesterDid: row.attesterDid,
          createdAt: row.createdAt,
          revokedAt: row.revokedAt,
          revokeReason: row.revokeReason,
          note: row.note,
        })),
      };
    }),
  });
});

app.post("/api/crm/credentials/:id/revoke", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const reason = text((await readJson(c)).reason, "Motivo");
  if (reason.length < 3 || reason.length > 120) throw new AppError("El motivo usa entre 3 y 120 caracteres");
  const row = await db.orm.public.IssuedCredential.where({ id: c.req.param("id") }).first();
  if (!row) throw new AppError("No está esa credencial", 404);
  if (row.status === "REVOKED") throw new AppError("Esa credencial ya está revocada");
  let chain = { tx: "", note: "Sin llave de servicio. El puesto ya no la acepta." };
  if (/^0x[0-9a-fA-F]{64}$/.test(row.credHash)) {
    try {
      chain = await revokeOnChain(serviceKey(), row.credHash as Hex, reason);
    } catch (error) {
      chain = { tx: "", note: error instanceof Error ? error.message : "Sin llave de servicio" };
    }
  }
  await db.transaction(async (tx) => {
    await tx.orm.public.IssuedCredential.where({ id: row.id }).update({
      status: "REVOKED",
      revokedAt: new Date(),
      revokeReason: reason,
      note: chain.note,
      tx: chain.tx || row.tx,
    });
    await audit(tx, {
      actorId: actor.id,
      action: "issuer.revoke",
      entity: "IssuedCredential",
      entityId: row.id,
      detail: { reason, tx: chain.tx },
    });
  });
  return c.json({ status: "REVOKED", note: chain.note, tx: chain.tx });
});

app.post("/api/crm/merge/preview", async (c) => {
  await requireActor(c, "users.read");
  const body = await readJson(c);
  const targetId = entityId(body.targetId, "Cuenta que se conserva");
  const sourceId = entityId(body.sourceId, "Cuenta que se integra");
  const preview = await db.transaction((tx) => mergePreview(tx, { targetId, sourceId }));
  return c.json({ preview });
});

app.post("/api/crm/merge", async (c) => {
  const actor = await requireActor(c, "users.manage");
  const body = await readJson(c);
  if (text(body.confirmation, "Confirmación").toUpperCase() !== "FUSIONAR") {
    throw new AppError("Escribe FUSIONAR para confirmar la unificación", 400);
  }
  const targetId = entityId(body.targetId, "Cuenta que se conserva");
  const sourceId = entityId(body.sourceId, "Cuenta que se integra");
  const result = await db.transaction(async (tx) => {
    const merged = await mergeAccounts(tx, {
      targetId,
      sourceId,
      actorId: actor.id,
      mode: "ADMIN",
      proofMethod: "ADMIN",
    });
    await tx.orm.public.AccountMerge.create({
      targetActorId: targetId,
      sourceActorId: sourceId,
      requestedById: actor.id,
      mode: "ADMIN",
      proofMethod: "ADMIN",
      status: "DONE",
      summary: JSON.stringify({
        counts: merged.counts,
        loyalty: merged.loyalty,
        access: merged.access,
        moved: merged.moved,
      }),
      expiresAt: new Date(),
      confirmedAt: new Date(),
    });
    return merged;
  });
  return c.json({ ok: true, merge: result });
});

app.get("/api/stats", async (c) => {
  const actor = env.isProduction
    ? await requirePlatformDid(c)
    : await requireActor(c, "tablero.read");
  const today = mexicoDay();
  const key = monthKey();
  const requestedFrom = c.req.query("from")?.trim() || `${key}-01`;
  const requestedTo = c.req.query("to")?.trim() || today;
  if (!isDayKey(requestedFrom) || !isDayKey(requestedTo)) throw new AppError("Fecha inválida");
  if (requestedTo < requestedFrom) throw new AppError("El rango debe terminar después de empezar");
  const days = dayRange(requestedFrom, requestedTo);
  if (days.length > 366) throw new AppError("El rango máximo es 366 días");
  const previous = previousRange(requestedFrom, requestedTo);
  const boundsOf = (from: string, to: string) => ({
    start: new Date(`${from}T00:00:00-06:00`),
    end: new Date(`${shiftDay(to, 1)}T00:00:00-06:00`),
  });
  const currentBounds = boundsOf(requestedFrom, requestedTo);
  const previousBounds = boundsOf(previous.from, previous.to);
  const canSeeProfit = can(actor.role, "reports.profit");

  async function salesFor(start: Date, end: Date) {
    const rows = await db.orm.public.Sale.where((sale) => sale.createdAt.gte(start))
      .where((sale) => sale.createdAt.lt(end))
      .include("lines", (line) => line.include("item", (item) => item.select("name")))
      .all();
    const byDay = new Map<
      string,
      { salesCents: number; salesCount: number; pieces: number; discountCents: number }
    >();
    const payments = new Map<string, { count: number; cents: number }>();
    const channels = new Map<string, { count: number; cents: number }>();
    const products = new Map<string, { name: string; units: number; salesCents: number }>();
    let salesCents = 0;
    let salesCount = 0;
    let pieces = 0;
    let discountCents = 0;
    for (const sale of rows) {
      if (sale.status !== "PAID") continue;
      const day = mexicoDay(sale.createdAt);
      const dayRow = byDay.get(day) ?? { salesCents: 0, salesCount: 0, pieces: 0, discountCents: 0 };
      dayRow.salesCents += sale.totalCents;
      dayRow.salesCount += 1;
      dayRow.discountCents += sale.discountCents;
      salesCents += sale.totalCents;
      salesCount += 1;
      discountCents += sale.discountCents;
      const payment = payments.get(sale.payMethod) ?? { count: 0, cents: 0 };
      payment.count += 1;
      payment.cents += sale.totalCents;
      payments.set(sale.payMethod, payment);
      const channel = channels.get(sale.channel) ?? { count: 0, cents: 0 };
      channel.count += 1;
      channel.cents += sale.totalCents;
      channels.set(sale.channel, channel);
      for (const line of sale.lines) {
        const linePieces = line.qtyMilli / 1000;
        dayRow.pieces += linePieces;
        pieces += linePieces;
        const itemName = line.item?.name ?? "Producto";
        const product = products.get(line.itemId) ?? { name: itemName, units: 0, salesCents: 0 };
        product.units += linePieces;
        product.salesCents += lineValue(line.qtyMilli, line.unitPriceCents);
        products.set(line.itemId, product);
      }
      byDay.set(day, dayRow);
    }
    return { salesCents, salesCount, pieces, discountCents, byDay, payments, channels, products };
  }

  async function wasteFor(start: Date, end: Date) {
    const rows = await db.orm.public.WasteRecord.where((row) => row.createdAt.gte(start))
      .where((row) => row.createdAt.lt(end))
      .all();
    const byDay = new Map<string, number>();
    let totalCents = 0;
    for (const row of rows) {
      const value = lineValue(row.qtyMilli, row.unitCostCents);
      totalCents += value;
      const day = mexicoDay(row.createdAt);
      byDay.set(day, (byDay.get(day) ?? 0) + value);
    }
    return { totalCents, byDay };
  }

  async function productionFor(start: Date, end: Date) {
    const rows = await db.orm.public.ProductionBatch.where((row) => row.createdAt.gte(start))
      .where((row) => row.createdAt.lt(end))
      .all();
    const byDay = new Map<string, number>();
    let units = 0;
    for (const row of rows) {
      const value = row.qtyMilli / 1000;
      units += value;
      const day = mexicoDay(row.createdAt);
      byDay.set(day, (byDay.get(day) ?? 0) + value);
    }
    return { units, byDay };
  }

  const [
    currentSales,
    previousSales,
    currentWaste,
    previousWaste,
    currentProduction,
    previousProduction,
    actors,
    credentials,
    books,
    profit,
    previousProfit,
  ] = await Promise.all([
    salesFor(currentBounds.start, currentBounds.end),
    salesFor(previousBounds.start, previousBounds.end),
    wasteFor(currentBounds.start, currentBounds.end),
    wasteFor(previousBounds.start, previousBounds.end),
    productionFor(currentBounds.start, currentBounds.end),
    productionFor(previousBounds.start, previousBounds.end),
    db.orm.public.Actor.all(),
    db.orm.public.IssuedCredential.all(),
    trialBalance(),
    canSeeProfit
      ? profitReport({ from: requestedFrom, to: requestedTo, groupBy: "day" })
      : Promise.resolve(null),
    canSeeProfit
      ? profitReport({ from: previous.from, to: previous.to, groupBy: "day" })
      : Promise.resolve(null),
  ]);

  const newCustomers = (start: Date, end: Date) =>
    actors.filter(
      (person) =>
        person.role === "CLIENTE" &&
        !person.mergedAt &&
        person.createdAt.getTime() >= start.getTime() &&
        person.createdAt.getTime() < end.getTime(),
    ).length;

  type SalesData = Awaited<ReturnType<typeof salesFor>>;
  type WasteData = Awaited<ReturnType<typeof wasteFor>>;
  type ProductionData = Awaited<ReturnType<typeof productionFor>>;
  type ProfitData = { grossProfitCents: number; grossMarginPct: number; netProfitCents: number; netMarginPct: number; expensesCents: number; waste: { totalCents: number } };

  function summaryOf(
    sales: SalesData,
    waste: WasteData,
    production: ProductionData,
    customersNew: number,
    report: ProfitData | null,
  ) {
    return {
      salesCents: sales.salesCents,
      salesCount: sales.salesCount,
      averageTicketCents: sales.salesCount ? Math.round(sales.salesCents / sales.salesCount) : 0,
      pieces: sales.pieces,
      discountCents: sales.discountCents,
      wasteCents: report?.waste.totalCents ?? waste.totalCents,
      producedUnits: production.units,
      customersNew,
      grossProfitCents: report?.grossProfitCents ?? null,
      grossMarginPct: report?.grossMarginPct ?? null,
      netProfitCents: report?.netProfitCents ?? null,
      netMarginPct: report?.netMarginPct ?? null,
      expensesCents: report?.expensesCents ?? null,
    };
  }

  const summary = summaryOf(
    currentSales,
    currentWaste,
    currentProduction,
    newCustomers(currentBounds.start, currentBounds.end),
    profit,
  );
  const previousSummary = summaryOf(
    previousSales,
    previousWaste,
    previousProduction,
    newCustomers(previousBounds.start, previousBounds.end),
    previousProfit,
  );

  const change = {
    salesCents: percentChange(summary.salesCents, previousSummary.salesCents),
    salesCount: percentChange(summary.salesCount, previousSummary.salesCount),
    averageTicketCents: percentChange(summary.averageTicketCents, previousSummary.averageTicketCents),
    pieces: percentChange(summary.pieces, previousSummary.pieces),
    wasteCents: percentChange(summary.wasteCents, previousSummary.wasteCents),
    producedUnits: percentChange(summary.producedUnits, previousSummary.producedUnits),
    customersNew: percentChange(summary.customersNew, previousSummary.customersNew),
    grossProfitCents:
      summary.grossProfitCents === null || previousSummary.grossProfitCents === null
        ? null
        : percentChange(summary.grossProfitCents, previousSummary.grossProfitCents),
    netProfitCents:
      summary.netProfitCents === null || previousSummary.netProfitCents === null
        ? null
        : percentChange(summary.netProfitCents, previousSummary.netProfitCents),
  };

  const profitDays = new Map(profit?.byDay.map((row) => [row.day, row]) ?? []);
  const daily = days.map((day) => {
    const sale = currentSales.byDay.get(day);
    const report = profitDays.get(day);
    return {
      day,
      salesCents: sale?.salesCents ?? 0,
      salesCount: sale?.salesCount ?? 0,
      averageTicketCents: sale?.salesCount ? Math.round(sale.salesCents / sale.salesCount) : 0,
      pieces: sale?.pieces ?? 0,
      discountCents: sale?.discountCents ?? 0,
      wasteCents: report?.wasteCents ?? currentWaste.byDay.get(day) ?? 0,
      producedUnits: currentProduction.byDay.get(day) ?? 0,
      grossProfitCents: report?.grossProfitCents ?? null,
      netProfitCents: report?.netProfitCents ?? null,
      marginPct: report?.marginPct ?? null,
    };
  });

  const paymentLabels: Record<string, string> = {
    CASH: "Efectivo",
    CARD: "Tarjeta",
    TRANSFER: "Transferencia",
  };
  const channelLabels: Record<string, string> = {
    RUTA: "Puesto",
    DOMICILIO: "Domicilio",
    UBER_EATS: "Uber Eats",
  };
  const payments = Object.entries(paymentLabels).map(([method, label]) => {
    const row = currentSales.payments.get(method) ?? { count: 0, cents: 0 };
    return { method, label, salesCount: row.count, salesCents: row.cents };
  });
  const channels = Object.entries(channelLabels).map(([channel, label]) => {
    const row = currentSales.channels.get(channel) ?? { count: 0, cents: 0 };
    return { channel, label, salesCount: row.count, salesCents: row.cents };
  });

  const products = profit
    ? profit.byProduct
        .filter((row) => row.revenueCents > 0)
        .slice(0, 10)
        .map((row) => ({
          itemId: row.itemId,
          name: row.name,
          units: row.unitsMilli / 1000,
          salesCents: row.revenueCents,
          grossProfitCents: row.grossProfitCents,
          marginPct: row.marginPct,
        }))
    : [...currentSales.products.entries()]
        .sort((a, b) => b[1].salesCents - a[1].salesCents)
        .slice(0, 10)
        .map(([itemId, row]) => ({
          itemId,
          name: row.name,
          units: row.units,
          salesCents: row.salesCents,
          grossProfitCents: null,
          marginPct: null,
        }));

  const staff = actors.filter((person) => person.role !== "CLIENTE");
  const customers = actors.filter((person) => person.role === "CLIENTE" && !person.mergedAt);
  const activeCreds = credentials.filter((row) => row.status === "ACTIVE" && row.actorId);
  const byRole = { ADMIN: 0, CONTADOR: 0, OPERADOR: 0, CAJERO: 0 };
  for (const person of staff) {
    if (person.status === "ACTIVE" && person.role in byRole) byRole[person.role as keyof typeof byRole] += 1;
  }
  const caja = books.rows.find((row) => row.systemKey === "CAJA");
  const reserva = books.rows.find((row) => row.systemKey === "CAJA_INSUMOS");

  return c.json({
    from: requestedFrom,
    to: requestedTo,
    today,
    range: { from: requestedFrom, to: requestedTo, dayCount: days.length, previous },
    summary,
    previousSummary,
    change,
    days: daily,
    payments,
    channels,
    products,
    canSeeProfit,
    users: {
      total: staff.length,
      active: staff.filter((person) => person.status === "ACTIVE").length,
      byRole,
    },
    customers: {
      total: customers.length,
      active: customers.filter((person) => person.status === "ACTIVE").length,
      withCredential: new Set(activeCreds.map((row) => row.actorId).filter(Boolean)).size,
      revoked: credentials.filter((row) => row.status === "REVOKED").length,
    },
    cash: {
      cajaCents: caja?.balance ?? 0,
      reservaCents: reserva?.balance ?? 0,
      totalCents: (caja?.balance ?? 0) + (reserva?.balance ?? 0),
    },
    booksBalanced: books.balanced,
  });
});

app.get("/.well-known/did-configuration.json", (c) => {
  const published = fileURLToPath(new URL("../../well-known/did-configuration.json", import.meta.url));
  const local = fileURLToPath(new URL("../../well-known/did-configuration.local.json", import.meta.url));
  const path = !env.isProduction && existsSync(local) ? local : published;
  if (!existsSync(path)) return c.json({ error: "Este origen todavía no publica domain linkage" }, 404);
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Cache-Control", "no-cache");
  const raw = readFileSync(path, "utf8");
  if (!env.isProduction && path === local) {
    try {
      const doc = JSON.parse(raw) as { linked_dids?: { credentialSubject?: { origin?: string } }[] };
      const list = Array.isArray(doc.linked_dids) ? doc.linked_dids : [];
      const originHeader = c.req.header("origin")?.trim();
      const host = c.req.header("host")?.trim();
      const forwardedProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
      const hostname = host?.split(":")[0];
      const localHost = !hostname || hostname === "localhost" || isPrivateAddress(hostname);
      const proto = forwardedProto || (localHost ? "http" : "https");
      const pageOrigin = originHeader || (host ? `${proto}://${host}` : "");
      const index = pageOrigin ? list.findIndex((entry) => entry.credentialSubject?.origin === pageOrigin) : -1;
      if (index > 0) {
        const [match] = list.splice(index, 1);
        list.unshift(match);
        doc.linked_dids = list;
        return c.body(JSON.stringify(doc), 200, { "Content-Type": "application/json" });
      }
    } catch {
      /* si el archivo local no es JSON, se sirve tal cual */
    }
  }
  return c.body(raw, 200, { "Content-Type": "application/json" });
});

const dist = fileURLToPath(new URL("../../web/dist", import.meta.url));
// En el dominio de ensayo la raíz muestra la landing; la app sigue disponible en
// /login, /menu, /pedir, etc. Producción conserva su portada operativa.
function isDevLandingRoot(c: Context) {
  if (env.isProduction) return false;
  const host = c.req.header("host")?.split(":")[0]?.trim().toLowerCase() ?? "";
  if (!host) return false;
  try {
    const publicHost = new URL(env.publicOrigin).hostname.toLowerCase();
    return publicHost !== "localhost" && host === publicHost;
  } catch {
    return host === "ensayo-comida.peranto.app";
  }
}
if (existsSync(dist)) {
  const shopHtml = async (path = "/", origin = "") => {
    const html = readFileSync(`${dist}/index.html`, "utf8");
    const profile = await shopProfile();
    const isPromos = path === "/promos" || path.startsWith("/promos/");
    const title = isPromos ? `Promociones · ${profile.name}` : profile.name;
    const description = isPromos
      ? `Promociones y productos de ${profile.name}. Pide en línea con CoDi sin comisión.`
      : `${profile.name} · Pedidos en línea, menú y entrega.`;
    let ogImage = "";
    if (isPromos) {
      const hero =
        (await db.orm.public.Item.where({
          sku: "PAPADECEMBRI",
          kind: "PRODUCTO",
          active: true,
          publicVisible: true,
        }).first()) ??
        (await db.orm.public.Item.where({ kind: "PRODUCTO", active: true, publicVisible: true })
          .where((row) => row.imageData.isNotNull())
          .first());
      if (hero?.imageData && origin) {
        ogImage = `${origin.replace(/\/$/, "")}/api/items/${hero.id}/image?v=${hero.imageRev}`;
      }
    }
    const meta = [
      `<meta property="og:title" content="${htmlEscape(title)}" />`,
      `<meta property="og:description" content="${htmlEscape(description)}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="${htmlEscape(profile.name)}" />`,
      ...(ogImage ? [`<meta property="og:image" content="${htmlEscape(ogImage)}" />`] : []),
    ].join("\n    ");
    return html
      .replace(/<title>.*?<\/title>/, `<title>${htmlEscape(title)}</title>`)
      .replace(
        /<meta name="description" content="[^"]*"\s*\/?>/,
        `<meta name="description" content="${htmlEscape(description)}" />`,
      )
      .replace("</head>", `    ${meta}\n  </head>`);
  };
  app.get("/", async (c) => {
    if (isDevLandingRoot(c)) return c.redirect("/landing/", 302);
    return c.html(await shopHtml("/", env.publicOrigin || requestOrigin(c)));
  });
  app.get("/index.html", async (c) => c.html(await shopHtml("/", env.publicOrigin || requestOrigin(c))));
  // Sin barra final, los activos relativos de la landing se resolverían contra
  // la raíz del dominio y Safari/Chrome mostrarían la página sin estilos.
  app.get("/landing", (c) => c.redirect("/landing/", 301));
  app.use("/*", serveStatic({ root: dist }));
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/api") || c.req.path.startsWith("/.well-known")) return c.notFound();
    return c.html(await shopHtml(c.req.path, env.publicOrigin || requestOrigin(c)));
  });
}

const port = env.port;
await ensureChart();
await ensureCounters();
await ensureOrderDefaults();
await ensureOtrosInsumo();

async function runAccessCleanup() {
  try {
    const result = await cleanupAccessData(db);
    if (result.expiredSessions || result.oldLoginAttempts || result.expiredChallenges || result.oldAccessEvents) {
      console.log("access cleanup", result);
    }
  } catch (error) {
    console.error("access cleanup:", error);
  }
}

void runAccessCleanup();
const accessCleanupTimer = setInterval(runAccessCleanup, 24 * 60 * 60 * 1000);
accessCleanupTimer.unref();

const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
if (!settings) await db.orm.public.ShopSettings.create({ id: "shop" });
else maintenanceMode = env.maintenanceMode || settings.maintenanceMode;
const expiryTimer = setInterval(() => {
  expireUnpaidOrders().catch((error) => console.error("expire orders:", error));
}, 30_000);
expiryTimer.unref();
serve({ fetch: app.fetch, hostname: env.host, port }, () => {
  console.log(`Comida by Peranto API http://${env.host}:${port}`);
});
