import { SCHEMA_KEYS } from "@peranto/sdk";
import { randomBytes } from "node:crypto";
import { getAddress, recoverMessageAddress, type Hex } from "viem";
import { AppError } from "./errors.ts";

export const PLACE = "El Irlandés";
export const MEMBER_SCHEMA = SCHEMA_KEYS.Member;

export function newChallengeHex() {
  return randomBytes(16).toString("hex");
}

export function retoLink(hex: string, place = PLACE) {
  return `aura://cigo/reto?c=${cleanHex(hex)}&place=${encodeURIComponent(place)}`;
}

export function altaLink(hex: string) {
  return `aura://cigo/alta?schema=${encodeURIComponent(MEMBER_SCHEMA)}&c=${cleanHex(hex)}`;
}

export function shareMessage(challengeHex: string, credHash: string) {
  const hash = credHash.toLowerCase().startsWith("0x") ? credHash.toLowerCase() : `0x${credHash.toLowerCase()}`;
  return `peranto:share:0x${cleanHex(challengeHex)}:${hash}`;
}

export function enrollMessage(challengeHex: string, address: string) {
  return `peranto:enroll:0x${cleanHex(challengeHex)}:${address.toLowerCase()}`;
}

export function parseShareQr(raw: string) {
  const head = String(raw || "").trim().split("|")[0]?.trim() ?? "";
  const match = /^cigo:ok:([0-9a-fA-F]{64}):([0-9a-fA-F]{130})(?::([A-Za-z,]{0,255}))?(?:~([^~\s]{1,240}))?$/.exec(head);
  if (!match?.[1] || !match[2]) return null;
  return {
    credHash: `0x${match[1].toLowerCase()}` as Hex,
    signature: `0x${match[2].toLowerCase()}` as Hex,
    show: match[3] === undefined ? null : match[3].split(",").filter(Boolean),
    name: personName(match[4] || ""),
  };
}

export function parseIdentityQr(raw: string) {
  const match = /^cigo:id:([0-9a-fA-F]{40}):([0-9a-fA-F]{130})$/.exec(String(raw || "").trim());
  if (!match?.[1] || !match[2]) return null;
  return {
    address: getAddress(`0x${match[1]}`),
    signature: `0x${match[2].toLowerCase()}` as Hex,
  };
}

export async function recoverShare(challengeHex: string, credHash: string, signature: Hex) {
  return recoverMessageAddress({ message: shareMessage(challengeHex, credHash), signature });
}

export async function recoverEnroll(challengeHex: string, address: string, signature: Hex) {
  return recoverMessageAddress({ message: enrollMessage(challengeHex, address), signature });
}

function cleanHex(hex: string) {
  const clean = hex.replace(/^0x/, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(clean)) throw new AppError("El reto no está listo");
  return clean;
}

function personName(raw: string) {
  let text = raw.replace(/\+/g, " ");
  try {
    text = decodeURIComponent(text);
  } catch {
    return "";
  }
  text = text.replace(/\s+/g, " ").trim();
  if (!text || text.length > 80 || /[\u0000-\u001f]/.test(text)) return "";
  return text;
}
