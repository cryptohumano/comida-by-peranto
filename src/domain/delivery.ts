import { randomBytes } from "node:crypto";
import { getAddress, recoverMessageAddress, type Hex } from "viem";
import { AppError } from "./errors.ts";

const TTL_MS = 10 * 60 * 1000;

type Parked = { jwt: string; holder: string; until: number };

const box = new Map<string, Parked>();

export function deliveryMessage(token: string) {
  return `peranto:door:entrega:${token}`;
}

function sweep() {
  const now = Date.now();
  for (const [token, row] of box) {
    if (row.until < now) box.delete(token);
  }
}

export function parkDelivery(input: { jwt: string; holder: string }) {
  sweep();
  const token = randomBytes(16).toString("hex");
  box.set(token, {
    jwt: input.jwt,
    holder: getAddress(input.holder),
    until: Date.now() + TTL_MS,
  });
  return { token, seconds: TTL_MS / 1000 };
}

export async function readDelivery(token: string, signature: string) {
  sweep();
  const row = box.get(token);
  if (!row) throw new AppError("Ese enlace ya no está. Pide uno nuevo.", 404);
  let recovered: string;
  try {
    recovered = await recoverMessageAddress({
      message: deliveryMessage(token),
      signature: asSignature(signature),
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("La firma no cuadra", 401);
  }
  if (getAddress(recovered) !== row.holder) throw new AppError("Esta entrega es de otra cartera", 401);
  return row.jwt;
}

export async function finishDelivery(token: string, signature: string) {
  await readDelivery(token, signature);
  box.delete(token);
}

function asSignature(value: string): Hex {
  const clean = value.trim();
  const hex = clean.startsWith("0x") ? clean : `0x${clean}`;
  if (!/^0x[0-9a-fA-F]{130}$/.test(hex)) throw new AppError("La firma no cuadra", 401);
  return hex as Hex;
}
