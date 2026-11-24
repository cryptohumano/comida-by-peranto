import { verifyPresentation } from "@peranto/sdk";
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

export type AuthPurpose = "login" | "link" | "customer";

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

export async function holderFromPresentation(
  presentation: unknown,
  expectedChallenge: string,
  expectedOrigin: string,
): Promise<string> {
  const verified = await verifyPresentation(presentation, {
    expectedChallenge,
    expectedOrigin,
  });
  if (!verified.ok || !verified.holderDid) {
    throw new AppError(verified.error ?? "Presentación inválida");
  }
  const holderDid = canonicalDid(verified.holderDid);
  if (presentation && typeof presentation === "object") {
    const body = presentation as Record<string, unknown>;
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

