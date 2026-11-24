import { getAddress, isAddress, type Address } from "viem";
import { SCHEMA_KEYS } from "./schemas";

export const JOIN_REQUEST_TYPE = "peranto.joinRequest";
export const CREDENTIAL_REQUEST_TYPE = "peranto.credentialRequest";

export type OffchainRequestType =
  | typeof JOIN_REQUEST_TYPE
  | typeof CREDENTIAL_REQUEST_TYPE;

export type ParsedOffchainRequest = {
  type?: string;
  schemaKey: string;
  subjectAddress: Address;
  subjectDid?: string;
  subjectName?: string;
  note?: string;
  claims: Record<string, unknown>;
  disco?: { name?: string; address?: Address } | null;
  createdAt?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function parseDisco(
  value: unknown
): { name?: string; address?: Address } | null {
  const disco = asRecord(value);
  if (!disco) return null;
  const addr = optionalString(disco.address);
  if (addr && !isAddress(addr)) {
    throw new Error("disco.address no es una address válida (0x…)");
  }
  return {
    name: optionalString(disco.name),
    address: addr ? getAddress(addr) : undefined,
  };
}

/** Parse `peranto.joinRequest` or `peranto.credentialRequest` JSON. */
export function parseOffchainRequest(raw: string): ParsedOffchainRequest {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("JSON inválido — pega el cuerpo completo de la solicitud");
  }
  const o = asRecord(data);
  if (!o) throw new Error("La solicitud no es un objeto JSON");

  const type = optionalString(o.type);
  const schemaKey =
    optionalString(o.schemaKey) ||
    optionalString(o.schema) ||
    (type === JOIN_REQUEST_TYPE ? SCHEMA_KEYS.Member : "") ||
    "";
  if (!schemaKey) throw new Error("Falta schemaKey en la solicitud");

  const subject = asRecord(o.subject) ?? {};
  const subjectRaw =
    optionalString(subject.address) ||
    optionalString(o.subjectAddress) ||
    (typeof o.subject === "string" ? o.subject : undefined) ||
    "";
  if (!subjectRaw || !isAddress(subjectRaw)) {
    throw new Error("Subject sin address válida (0x…)");
  }

  const claimsHint = asRecord(o.claimsHint);
  const claimsBody = asRecord(o.claims);
  const claims = { ...(claimsHint ?? claimsBody ?? {}) };

  return {
    type,
    schemaKey,
    subjectAddress: getAddress(subjectRaw),
    subjectDid: optionalString(subject.did),
    subjectName: optionalString(subject.name),
    note: optionalString(o.note),
    claims,
    disco: parseDisco(o.disco),
    createdAt: optionalString(o.createdAt),
  };
}

export function buildJoinRequest(opts: {
  disco: { name: string; address: Address };
  subject: { did: string; address: Address; name?: string };
  schemaKey?: string;
  note?: string;
  createdAt?: string;
}): Record<string, unknown> {
  return {
    type: JOIN_REQUEST_TYPE,
    disco: { name: opts.disco.name, address: getAddress(opts.disco.address) },
    subject: {
      did: opts.subject.did,
      address: getAddress(opts.subject.address),
      ...(opts.subject.name ? { name: opts.subject.name } : {}),
    },
    schemaKey: opts.schemaKey ?? SCHEMA_KEYS.Member,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    ...(opts.note ? { note: opts.note } : {}),
  };
}

export function isMemberSchemaKey(schemaKey: string): boolean {
  return schemaKey.includes("Member");
}
