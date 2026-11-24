import { AppError } from "./errors.ts";

export const MILLI = 1000;

export function lineValue(qtyMilli: number, unitCents: number): number {
  return Math.round((qtyMilli * unitCents) / MILLI);
}

export function blendCost(
  oldQtyMilli: number,
  oldUnitCents: number,
  addQtyMilli: number,
  addValueCents: number,
): number {
  const newQty = oldQtyMilli + addQtyMilli;
  if (newQty <= 0) return oldUnitCents;
  return Math.round((oldQtyMilli * oldUnitCents + addValueCents * MILLI) / newQty);
}

export function assertInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new AppError(`${label} debe ser un entero`);
  }
  return value;
}
