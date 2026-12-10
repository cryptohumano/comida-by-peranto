import { buildClaimsShareMessage, buildCredentialShareMessage, verifyPresentation } from "@peranto/sdk";
import { getAddress, isAddress, recoverMessageAddress, type Hex } from "viem";
import { AppError } from "./errors.ts";

const NETWORKS = [
  "hardhat",
  "localhost",
  "paseo",
  "base",
  "baseSepolia",
  "arbitrum",
  "arbitrumSepolia",
] as const;

export type PerantoNetwork = (typeof NETWORKS)[number];

const DID_RE =
  /^did:peranto:(hardhat|localhost|paseo|base|baseSepolia|arbitrum|arbitrumSepolia):(0x[a-fA-F0-9]{40})$/;

export function parseDid(did: string): { network: PerantoNetwork; address: `0x${string}` } {
  const match = DID_RE.exec(did.trim());
  if (!match) throw new AppError("DID did:peranto inválido");
  return {
    network: match[1] as PerantoNetwork,
    address: getAddress(match[2] as `0x${string}`),
  };
}

export function canonicalDid(did: string): string {
  const parsed = parseDid(did);
  return `did:peranto:${parsed.network}:${parsed.address}`;
}

export type AuthPurpose = "login" | "link" | "customer" | "merge";

export function authMessage(
  purpose: AuthPurpose,
  origin: string,
  nonce: string,
  did: string,
): string {
  const head =
    purpose === "link"
      ? "el-irlandes.link.v1"
      : purpose === "customer"
        ? "el-irlandes.customer.v1"
        : purpose === "merge"
          ? "el-irlandes.merge.v1"
          : "el-irlandes.auth.v1";
  return `${head}\norigin:${origin}\nchallenge:${nonce}\ndid:${did}`;
}

export async function recoverSigner(message: string, signature: string): Promise<`0x${string}`> {
  if (!isHexSignature(signature)) throw new AppError("Firma inválida");
  try {
    return await recoverMessageAddress({ message, signature });
  } catch {
    throw new AppError("No se pudo recuperar la firma");
  }
}

function isHexSignature(value: string): value is Hex {
  return /^0x[0-9a-fA-F]+$/.test(value);
}

type Proof = {
  proofValue?: string;
  message?: string;
  challenge?: string;
};

function objectOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Algunas versiones de Aura devuelven la presentación dentro de un sobre o
 * repiten el reto dentro de proof. Normalizamos sin aceptar credenciales sin
 * firma del holder: si no hay proof verificable, verifyPresentation la rechaza.
 */
function normalizePresentation(value: unknown): unknown {
  let current = value;
  if (typeof current === "string") {
    try {
      current = JSON.parse(current);
    } catch {
      return current;
    }
  }
  for (const key of ["presentation", "verifiablePresentation", "vp", "data"]) {
    const outer = objectOf(current);
    if (!outer) break;
    const nested = objectOf(outer[key]);
    if (nested && (nested.holderDid || nested.proof || nested.credential)) {
      current = nested;
      break;
    }
  }
  const body = objectOf(current);
  if (!body) return current;
  const proof = objectOf(body.proof) ?? objectOf((body.proofs as unknown[] | undefined)?.[0]);
  if (!proof) return current;
  const credential = objectOf(body.credential);
  const holderDid =
    textOf(body.holderDid) ??
    textOf(objectOf(body.holder)?.did) ??
    textOf(objectOf(body.holder)?.id) ??
    textOf(objectOf(body.credentialSubject)?.id) ??
    textOf(credential?.subjectDid);
  const challenge = textOf(body.challenge) ?? textOf(proof.challenge);
  const credHash = textOf(credential?.credHash) ?? textOf(body.credHash);
  const mode = body.mode === "claims" || objectOf(body.disclosedClaims) ? "claims" : "credential";
  const rawProofValue = textOf(proof.proofValue) ?? textOf(proof.signature);
  const proofValue = rawProofValue && /^0x[0-9a-fA-F]+$/.test(rawProofValue) ? rawProofValue : null;
  const message =
    textOf(proof.message) ??
    (challenge && credHash
      ? mode === "claims"
        ? buildClaimsShareMessage(challenge, credHash, objectOf(body.disclosedClaims) ?? {})
        : buildCredentialShareMessage(challenge, credHash)
      : null);
  if (
    holderDid === textOf(body.holderDid) &&
    challenge === textOf(body.challenge) &&
    proofValue === textOf(proof.proofValue) &&
    message === textOf(proof.message)
  ) {
    return current;
  }
  return {
    ...body,
    ...(holderDid ? { holderDid } : {}),
    ...(challenge ? { challenge } : {}),
    proof: {
      ...proof,
      ...(proofValue ? { proofValue } : {}),
      ...(message ? { message } : {}),
    },
  };
}

export async function holderFromPresentation(
  presentation: unknown,
  expectedChallenge: string,
  expectedOrigin: string,
): Promise<string> {
  const normalized = normalizePresentation(presentation);
  const verified = await verifyPresentation(normalized, {
    expectedChallenge,
    expectedOrigin,
  });
  if (!verified.ok || !verified.holderDid) {
    throw new AppError(verified.error ?? "Presentación inválida");
  }
  const holderDid = canonicalDid(verified.holderDid);
  if (normalized && typeof normalized === "object") {
    const body = normalized as Record<string, unknown>;
    const proof = body.proof as Proof | undefined;
    if (proof?.proofValue && proof.message) {
      const recovered = await recoverSigner(proof.message, proof.proofValue);
      const holder = parseDid(holderDid);
      if (recovered.toLowerCase() !== holder.address.toLowerCase()) {
        throw new AppError("La firma no corresponde al DID");
      }
      if (body.holderAddress && !addressesEqual(String(body.holderAddress), recovered)) {
        throw new AppError("holderAddress no coincide con la firma");
      }
    }
  }
  return holderDid;
}

export function addressesEqual(left: string, right: string): boolean {
  if (!isAddress(left) || !isAddress(right)) return false;
  return getAddress(left).toLowerCase() === getAddress(right).toLowerCase();
}

