/**
 * Reglas puras de unificación de cuentas.
 * La lealtad del mes en curso conserva el mayor saldo, nunca la suma.
 */
export function starsKeptForMonth(targetStars: number, sourceStars: number): number {
  return Math.max(targetStars, sourceStars);
}

/**
 * Si cualquiera de las cuentas se dio de baja de marketing, la cuenta
 * unificada respeta esa baja. Si alguna mostró interés, se conserva.
 */
export function mergedMarketingStatus(
  target: string | null | undefined,
  source: string | null | undefined,
): string | null {
  if (!target && !source) return null;
  if (target === "OPTED_OUT" || source === "OPTED_OUT") return "OPTED_OUT";
  if (target === "INTERESTED" || source === "INTERESTED") return "INTERESTED";
  return target ?? source ?? null;
}
