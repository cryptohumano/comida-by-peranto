import { AppError } from "./errors.ts";

/** CLABE interbancaria (18 dígitos) para cobros SPEI. */
export function parseClabe(value: unknown): string | null {
  const raw = String(value ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!raw) return null;
  if (!/^\d{18}$/.test(raw)) throw new AppError("La CLABE debe tener 18 dígitos");
  if (!clabeChecksum(raw)) throw new AppError("La CLABE no pasa la verificación de dígito");
  return raw;
}

function clabeChecksum(clabe: string): boolean {
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += Number(clabe[i]!) * weights[i % 3]!;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(clabe[17]);
}

export function formatClabe(clabe: string): string {
  return `${clabe.slice(0, 3)} ${clabe.slice(3, 6)} ${clabe.slice(6, 17)} ${clabe.slice(17)}`;
}
