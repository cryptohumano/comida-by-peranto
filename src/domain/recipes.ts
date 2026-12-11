import { lineValue } from "./money.ts";

export type RecipeOptionStock = {
  id: string;
  stockMilli: number;
};

/**
 * Reparte una necesidad entre las opciones de una línea de receta.
 * Usa primero el ingrediente principal y luego las alternativas, en orden.
 * Devuelve null si sumando todas las existencias no alcanza.
 */
export function allocateRecipeOptions(
  needMilli: number,
  options: RecipeOptionStock[],
): { id: string; qtyMilli: number }[] | null {
  const available = options.reduce((sum, option) => sum + option.stockMilli, 0);
  if (needMilli <= 0 || available < needMilli) return null;
  let remaining = needMilli;
  const allocations: { id: string; qtyMilli: number }[] = [];
  for (const option of options) {
    if (remaining <= 0) break;
    const take = Math.min(option.stockMilli, remaining);
    if (take <= 0) continue;
    allocations.push({ id: option.id, qtyMilli: take });
    remaining -= take;
  }
  return allocations;
}

/** Costo de referencia de una línea: siempre toma la opción más cara. */
export function referenceLineCost(qtyMilli: number, costs: number[]): number {
  if (!costs.length) return 0;
  return Math.max(...costs.map((costCents) => lineValue(qtyMilli, costCents)));
}
