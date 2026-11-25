import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../config/env.ts";
import { db } from "../prisma/db.ts";

export const SECRET_KEYS = [
  "telegramBotToken",
  "telegramChatId",
  "resendApiKey",
  "resendFrom",
  "resendTo",
  "peyApiKey",
  "peyWebhookSecret",
  "peyBankAccountId",
  "peySuccessUrl",
  "peyBackUrl",
] as const;

export const NOTIFICATION_SECRET_KEYS = SECRET_KEYS.slice(0, 5);
export const PEY_SECRET_KEYS = SECRET_KEYS.slice(5);

export type SecretKey = (typeof SECRET_KEYS)[number];
export type Secrets = Partial<Record<SecretKey, string>>;
export type SecretPatch = Partial<Record<SecretKey, string | null>>;

type Envelope = { v: 1; iv: string; tag: string; data: string };

// La clave maestra ya existe en el servidor; no se versiona ni se escribe en la base.
// Debe ser igual dentro del contenedor y en el host (scripts de avisos), por eso se
// deriva de PERANTO_SERVICE_KEY y no de DATABASE_URL, que cambia según el origen.
function masterKey(): Buffer {
  const material = process.env.PERANTO_SERVICE_KEY?.trim() || env.databaseUrl;
  return createHash("sha256").update(`notify-secrets:${material}`).digest();
}

export function encodeSecrets(secrets: Secrets): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(secrets), "utf8"),
    cipher.final(),
  ]);
  const envelope: Envelope = {
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
  return JSON.stringify(envelope);
}

export function decodeSecrets(raw: string | null | undefined): Secrets {
  if (!raw?.trim()) return {};
  try {
    const envelope = JSON.parse(raw) as Envelope;
    if (envelope?.v !== 1 || !envelope.iv || !envelope.tag || !envelope.data) return {};
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(envelope.iv, "base64"));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    const parsed: unknown = JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(envelope.data, "base64")),
        decipher.final(),
      ]).toString("utf8"),
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Secrets = {};
    for (const key of SECRET_KEYS) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === "string" && value.trim()) result[key] = value.trim();
    }
    return result;
  } catch {
    return {};
  }
}

export async function loadSecrets(): Promise<Secrets> {
  const row = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
  return decodeSecrets(row?.notifyTarget);
}

export async function saveSecrets(patch: SecretPatch): Promise<Secrets> {
  const current = await loadSecrets();
  const next: Secrets = { ...current };
  for (const key of SECRET_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value === null || !value.trim()) delete next[key];
    else next[key] = value.trim();
  }
  const encoded = Object.keys(next).length ? encodeSecrets(next) : "";
  const row = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
  if (row) await db.orm.public.ShopSettings.where({ id: "shop" }).update({ notifyTarget: encoded });
  else await db.orm.public.ShopSettings.create({ id: "shop", notifyTarget: encoded });
  return next;
}
