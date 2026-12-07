import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.ts";
import { AppError } from "./errors.ts";
import { loadSecrets } from "./notification-secrets.ts";

const BASE = "https://api.pey.mx";
const MAX_CENTS = 50_000_000; // $500,000 MXN, mismo límite del QR SPEI local.

type PeyMetadata = Record<string, string | number | boolean | null>;

export type PeyConfig = {
  apiKey: string;
  webhookSecret: string;
  bankAccountId: string;
  successUrl: string;
  backUrl: string;
};

export async function peyConfig(): Promise<PeyConfig> {
  const secrets = await loadSecrets();
  return {
    apiKey: env.peyApiKey || secrets.peyApiKey || "",
    webhookSecret: env.peyWebhookSecret || secrets.peyWebhookSecret || "",
    bankAccountId: env.peyBankAccountId || secrets.peyBankAccountId || "",
    successUrl: env.peySuccessUrl || secrets.peySuccessUrl || "",
    backUrl: env.peyBackUrl || secrets.peyBackUrl || "",
  };
}

async function request<T>(path: string, body: Record<string, unknown>, apiKey: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new AppError("No se pudo conectar con Pey", 502);
  }
  const data = (await response.json().catch(() => null)) as
    | { error?: { message?: string }; message?: string }
    | null;
  if (!response.ok) {
    throw new AppError(data?.error?.message || data?.message || `Pey respondió ${response.status}`, 502);
  }
  return data as T;
}

function amountMx(totalCents: number): number {
  if (!Number.isFinite(totalCents) || totalCents <= 0 || totalCents > MAX_CENTS) {
    throw new AppError("Monto fuera del rango permitido");
  }
  return Math.round((totalCents / 100) * 100) / 100;
}

function metadata(input: {
  ticket?: string;
  shiftId?: string;
  source?: string;
  orderId?: string;
  customerId?: string;
  paymentType?: string;
}): PeyMetadata {
  const result: PeyMetadata = {
    source: input.source ?? "el-irlandes",
    environment: env.appEnv,
  };
  if (input.ticket) result.ticket = input.ticket.slice(0, 100);
  if (input.shiftId) result.shiftId = input.shiftId.slice(0, 100);
  if (input.orderId) result.orderId = input.orderId.slice(0, 100);
  if (input.customerId) result.customerId = input.customerId.slice(0, 100);
  if (input.paymentType) result.paymentType = input.paymentType.slice(0, 20);
  return result;
}

function numRef(ticket?: string): string {
  const digits = (ticket ?? "").replace(/\D/g, "").slice(-7);
  return digits || "0";
}

export type PeyQr = {
  id: string;
  qrString: string;
  qrImage: string | null;
};

export async function createCodiQr(input: {
  totalCents: number;
  concept?: string;
  ticket?: string;
  shiftId?: string;
  orderId?: string;
  customerId?: string;
  paymentType?: string;
}): Promise<PeyQr> {
  const config = await peyConfig();
  if (!config.apiKey) throw new AppError("Falta la API key de Pey; configúrala en Administración", 400);
  const body: Record<string, unknown> = {
    amount: amountMx(input.totalCents),
    concept: (input.concept || "Comida by Peranto").slice(0, 40),
    expiration: 900,
    numRef: numRef(input.ticket),
    generateImage: true,
    metadata: metadata(input),
  };
  if (config.bankAccountId) body.bankAccountId = config.bankAccountId;
  const result = await request<{ id?: string; qrString?: string; qrImage?: string | null }>(
    "/codi/qr",
    body,
    config.apiKey,
  );
  if (!result.id || !result.qrString) throw new AppError("Pey no devolvió un QR válido", 502);
  return { id: result.id, qrString: result.qrString, qrImage: result.qrImage ?? null };
}

export type PeyPaymentLink = { id: string; url: string };

export async function createPaymentLink(input: {
  totalCents: number;
  clientReferenceId?: string;
  ticket?: string;
  shiftId?: string;
  orderId?: string;
  customerId?: string;
  paymentType?: string;
}): Promise<PeyPaymentLink> {
  const config = await peyConfig();
  if (!config.apiKey) throw new AppError("Falta la API key de Pey; configúrala en Administración", 400);
  const origin = /^https:\/\//.test(env.publicOrigin) ? env.publicOrigin.replace(/\/$/, "") : "";
  const successUrl = config.successUrl || (origin ? `${origin}/?pey=success` : "");
  const backUrl = config.backUrl || (origin ? `${origin}/?pey=cancelled` : "");
  if (!successUrl || !backUrl) {
    throw new AppError("Configura las URLs de retorno de Pey en Administración", 400);
  }
  const result = await request<{ id?: string; url?: string }>(
    "/payment-link/create",
    {
      amount: amountMx(input.totalCents),
      successUrl,
      backUrl,
      hasTip: false,
      isMultiplePayments: false,
      clientReferenceId: (input.clientReferenceId || input.ticket || `el-irlandes-${Date.now()}`).slice(0, 255),
      metadata: metadata(input),
    },
    config.apiKey,
  );
  if (!result.id || !result.url) throw new AppError("Pey no devolvió un link válido", 502);
  return { id: result.id, url: result.url };
}

/** Verifica la firma Standard Webhooks y devuelve el id (clave de idempotencia). */
export async function verifyPeyWebhook(
  rawBody: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  secretOverride?: string,
): Promise<{ id: string; timestamp: number }> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) throw new AppError("Faltan cabeceras del webhook", 400);
  const secret = secretOverride ?? (await peyConfig()).webhookSecret;
  if (!secret) throw new AppError("Falta el secreto del webhook de Pey", 400);
  const encoded = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(encoded, "base64");
  if (!key.length) throw new AppError("El secreto del webhook no es válido", 400);
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) {
    throw new AppError("El webhook está fuera de tiempo", 401);
  }
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");
  const valid = signature.split(/\s+/).some((part) => {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    const wanted = Buffer.from(expected, "base64");
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  });
  if (!valid) throw new AppError("Firma del webhook inválida", 401);
  return { id, timestamp: seconds };
}
