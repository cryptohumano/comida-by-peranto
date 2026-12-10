import { SCHEMA_KEYS } from "@peranto/sdk";

type Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isAura?: boolean;
  providers?: Provider[];
};

const NETWORKS = ["paseo", "hardhat", "localhost", "baseSepolia", "arbitrumSepolia"] as const;
const NEEDS_APPROVAL = "AURA_NEEDS_APPROVAL";
const APPROVAL_WAIT_MS = 90_000;
/** Reintentos lentos: cada `request` sensible puede abrir UI en la extensión. */
const APPROVAL_POLL_INITIAL_MS = 3_000;
const APPROVAL_POLL_MAX_MS = 8_000;

export type AuraWaitCallback = (hint: string) => void;

let auraFlowTail: Promise<void> = Promise.resolve();

function withAuraFlowLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = auraFlowTail.then(fn);
  auraFlowTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function isAndroidBrowser(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

export function auraAndroidUrl(origin?: string): string {
  const page = origin ?? (typeof window !== "undefined" ? window.location.origin : "https://peranto.app");
  const params = new URLSearchParams({
    method: "peranto_requestSession",
    origin: page,
  });
  return `https://peranto.app/aura/request?${params.toString()}`;
}

export class AuraOpenAppError extends Error {
  readonly url: string;
  constructor(url: string) {
    super("Aura Wallet no está en este navegador. Ábrela en el teléfono.");
    this.name = "AuraOpenAppError";
    this.url = url;
  }
}

export function getProvider(): Provider | null {
  const w = window as Window & { aura?: Provider; ethereum?: Provider };
  if (w.aura?.request) return w.aura;
  const fromList = w.ethereum?.providers?.find((provider) => provider.isAura);
  if (fromList) return fromList;
  if (w.ethereum?.isAura) return w.ethereum;
  return null;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

function needsApproval(e: unknown) {
  return errMsg(e).includes(NEEDS_APPROVAL);
}

function needsUnlock(e: unknown) {
  const msg = errMsg(e).toLowerCase();
  return (
    msg.includes("aura_locked") ||
    msg.includes("wallet bloqueada") ||
    msg.includes("aura está bloqueada") ||
    msg.includes("vault is locked") ||
    msg.includes("wallet is locked")
  );
}

function approvalUserMessage(_e: unknown): string {
  return "En la ventana de Aura desbloquea el vault y pulsa «Aprobar» para autorizar este sitio (solo una vez). Si no ves la ventana, abre el icono de Aura.";
}

async function requestWithApproval(
  provider: Provider,
  method: string,
  params: unknown[] = [],
  onWaiting?: AuraWaitCallback
): Promise<unknown> {
  const start = Date.now();
  let last: unknown;
  let notified = false;
  let pollMs = APPROVAL_POLL_INITIAL_MS;
  while (Date.now() - start < APPROVAL_WAIT_MS) {
    try {
      return await provider.request({ method, params });
    } catch (e) {
      last = e;
      if (!needsApproval(e)) throw e;
      if (!notified) {
        notified = true;
        onWaiting?.(approvalUserMessage(e));
      }
      await sleep(pollMs);
      pollMs = Math.min(pollMs + 1_000, APPROVAL_POLL_MAX_MS);
    }
  }
  throw last instanceof Error
    ? last
    : new Error("Aura: tiempo agotado. Aprueba el sitio en la extensión y vuelve a intentar.");
}

/** Firma esperando a que el usuario desbloquee Aura si el vault está cerrado. */
async function personalSignWithUnlock(
  provider: Provider,
  message: string,
  address: string,
  onWaiting?: AuraWaitCallback
): Promise<string> {
  const start = Date.now();
  let last: unknown;
  let notified = false;
  let pollMs = 2_000;
  while (Date.now() - start < APPROVAL_WAIT_MS) {
    try {
      return (await provider.request({ method: "personal_sign", params: [message, address] })) as string;
    } catch (e) {
      last = e;
      if (!needsUnlock(e)) throw e;
      if (!notified) {
        notified = true;
        onWaiting?.(
          "Aura está bloqueada. Desbloquéala en la extensión; seguimos intentando y no cierres esta ventana."
        );
      }
      await sleep(pollMs);
      pollMs = Math.min(pollMs + 1_000, 6_000);
    }
  }
  throw last instanceof Error
    ? last
    : new Error("Aura sigue bloqueada. Desbloquéala y vuelve a intentar.");
}

async function auraProvider(): Promise<Provider> {
  const started = Date.now();
  while (Date.now() - started < 2500) {
    const provider = getProvider();
    if (provider) return provider;
    await sleep(120);
  }
  const provider = getProvider();
  if (!provider) {
    if (isAndroidBrowser()) throw new AuraOpenAppError(auraAndroidUrl());
    throw new Error("Aura no está en este navegador. Instálala o entra con correo.");
  }
  return provider;
}

type SessionPayload = {
  holderDid?: string;
  holderAddress?: string;
};

async function requestSession(
  provider: Provider,
  onWaiting?: AuraWaitCallback
): Promise<SessionPayload | null> {
  try {
    return (await requestWithApproval(provider, "peranto_requestSession", [], onWaiting)) as SessionPayload | null;
  } catch (e) {
    if (needsApproval(e)) {
      throw new Error(`${approvalUserMessage(e)} Si ya aprobaste, pulsa de nuevo «Entrar».`);
    }
    const msg = errMsg(e);
    if (msg.includes("domain linkage")) {
      throw new Error(`${msg} Confirma que el sitio publica /.well-known/did-configuration.json.`);
    }
    return null;
  }
}

async function resolveHolderDid(provider: Provider, network: string, address: string): Promise<string> {
  try {
    const identity = (await provider.request({ method: "peranto_getDid" })) as { did?: string };
    if (identity?.did) return identity.did;
  } catch {
    /* cuenta → DID derivado */
  }
  return `did:peranto:${network}:${address}`;
}

export async function signDid(
  purpose: "login" | "link" | "customer" | "merge",
  network: string,
  onWaiting?: AuraWaitCallback
) {
  return withAuraFlowLock(async () => {
    const provider = await auraProvider();
    if (!NETWORKS.includes(network as (typeof NETWORKS)[number])) {
      throw new Error("Red no reconocida");
    }
    const challenge = await fetch("/api/auth/did/challenge", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ purpose }),
    }).then(async (res) => {
      const data = (await res.json()) as { error?: string; challengeId: string; nonce: string; origin: string };
      if (!res.ok) throw new Error(data.error || "No se pudo pedir el reto");
      return data;
    });

    const session = await requestSession(provider, onWaiting);
    let did = session?.holderDid?.trim() ?? "";
    let address = session?.holderAddress?.trim() ?? "";

    if (!address) {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      address = accounts[0] ?? "";
    }
    if (!address) throw new Error("La cartera no devolvió una cuenta");
    if (!did) did = await resolveHolderDid(provider, network, address);

    const head =
      purpose === "link"
        ? "el-irlandes.link.v1"
        : purpose === "customer"
          ? "el-irlandes.customer.v1"
          : purpose === "merge"
            ? "el-irlandes.merge.v1"
            : "el-irlandes.auth.v1";
    const message = `${head}\norigin:${challenge.origin}\nchallenge:${challenge.nonce}\ndid:${did}`;
    const signature = await personalSignWithUnlock(provider, message, address, onWaiting);
    return { ...challenge, did, signature, purpose };
  });
}

async function requestMemberCredential(
  purpose: "login" | "link",
  onWaiting?: AuraWaitCallback,
) {
  return withAuraFlowLock(async () => {
    const provider = await auraProvider();
    await requestSession(provider, onWaiting);

    const challenge = await fetch("/api/auth/did/challenge", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ purpose }),
    }).then(async (res) => {
      const data = (await res.json()) as { error?: string; challengeId: string; nonce: string };
      if (!res.ok) throw new Error(data.error || "No se pudo pedir el reto");
      return data;
    });

    onWaiting?.("Elige la credencial Member en la ventana de Aura.");
    const credParams = [
      {
        challenge: challenge.nonce,
        schemaKeys: [SCHEMA_KEYS.Member],
        mode: "credential",
      },
    ] as const;
    let presentation: unknown;
    try {
      presentation = await provider.request({
        method: "peranto_requestCredential",
        params: [...credParams],
      });
    } catch (e) {
      if (!needsApproval(e)) throw e;
      presentation = await requestWithApproval(
        provider,
        "peranto_requestCredential",
        [...credParams],
        onWaiting
      );
    }
    return { challengeId: challenge.challengeId, presentation, purpose };
  });
}

export async function presentCredential(onWaiting?: AuraWaitCallback) {
  return requestMemberCredential("login", onWaiting);
}

export async function presentCredentialForLink(onWaiting?: AuraWaitCallback) {
  return requestMemberCredential("link", onWaiting);
}

export async function holderDid(network: string) {
  const provider = await auraProvider();
  const session = await requestSession(provider);
  if (session?.holderDid) return session.holderDid;
  try {
    const identity = (await provider.request({ method: "peranto_getDid" })) as { did?: string };
    if (identity?.did) return identity.did;
  } catch {
    /* seguimos con la cuenta */
  }
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  const address = accounts[0];
  if (!address) throw new Error("La cartera no devolvió una cuenta");
  return `did:peranto:${network}:${address}`;
}

export async function sendTransaction(tx: { to: string; data: string; gas: string }, onWaiting?: AuraWaitCallback) {
  const provider = await auraProvider();
  const hash = await requestWithApproval(
    provider,
    "eth_sendTransaction",
    [{ to: tx.to, data: tx.data, gas: tx.gas }],
    onWaiting
  );
  if (typeof hash !== "string" || !hash.startsWith("0x")) throw new Error("Aura no devolvió la transacción");
  return hash;
}

export async function saveCredential(jwt: string, label = "El Irlandés", onWaiting?: AuraWaitCallback) {
  const provider = await auraProvider();
  await requestWithApproval(
    provider,
    "peranto_saveCredential",
    [{ jwt, schemaKey: SCHEMA_KEYS.Member, label }],
    onWaiting
  );
}
