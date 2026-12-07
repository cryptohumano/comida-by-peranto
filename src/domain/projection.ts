function clampPct(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Margen que queda después de costos variables (insumos + merma). */
export function contributionMarginPct(variableCostPct: number) {
  return 1 - clampPct(variableCostPct);
}

/**
 * Ventas mensuales necesarias para cubrir los costos fijos, el sueldo y la
 * utilidad objetivo. Devuelve null si el margen de contribución es cero.
 */
export function requiredMonthlySalesCents(input: {
  fixedCostsCents: number;
  salaryCents?: number;
  profitCents?: number;
  variableCostPct: number;
}) {
  const margin = contributionMarginPct(input.variableCostPct);
  if (margin <= 0) return null;
  const target =
    Math.max(0, input.fixedCostsCents) +
    Math.max(0, input.salaryCents ?? 0) +
    Math.max(0, input.profitCents ?? 0);
  return Math.round(target / margin);
}

export function dailySalesCents(monthlyCents: number | null, operatingDays: number) {
  if (monthlyCents === null || operatingDays <= 0) return null;
  return Math.round(monthlyCents / operatingDays);
}

export function breakEvenCents(input: { fixedCostsCents: number; variableCostPct: number }) {
  return requiredMonthlySalesCents({ ...input, salaryCents: 0, profitCents: 0 });
}

export function capitalMilestonesCents(capitalCents: number) {
  return [0.25, 0.5, 0.75, 1].map((pct) => ({
    pct,
    cents: Math.max(0, Math.round(capitalCents * pct)),
  }));
}

export function cushionGoalCents(fixedCostsCents: number, months: number) {
  if (months <= 0) return 0;
  return Math.max(0, Math.round(fixedCostsCents * months));
}

export function reserveGoalCents(dailyConsumptionCents: number, days: number) {
  if (days <= 0 || dailyConsumptionCents <= 0) return 0;
  return Math.round(dailyConsumptionCents * days);
}

export function wasteSavingsCents(input: {
  monthlySalesCents: number;
  currentWastePct: number;
  targetWastePct: number;
}) {
  const current = clampPct(input.currentWastePct);
  const target = clampPct(input.targetWastePct);
  return Math.max(0, Math.round(Math.max(0, input.monthlySalesCents) * Math.max(0, current - target)));
}

export function unitsNeeded(input: { profitCents: number; unitContributionCents: number }) {
  if (input.unitContributionCents <= 0 || input.profitCents <= 0) return null;
  return Math.ceil(input.profitCents / input.unitContributionCents);
}

/** Margen promedio por unidad de una mezcla de productos. */
export function unitContributionFromMix(input: { contributionCents: number; unitsMilli: number }) {
  if (input.unitsMilli <= 0) return null;
  return Math.max(0, Math.round((input.contributionCents * 1000) / input.unitsMilli));
}

/**
 * Meses estimados para llegar a una meta de capital, al ritmo de utilidad
 * mensual indicado. Devuelve null si la utilidad es cero o negativa.
 */
export function monthsToTarget(input: {
  targetCents: number;
  currentCents: number;
  monthlyProfitCents: number;
}) {
  const remaining = Math.max(0, input.targetCents - input.currentCents);
  if (remaining <= 0) return 0;
  if (input.monthlyProfitCents <= 0) return null;
  return Math.ceil((remaining / input.monthlyProfitCents) * 10) / 10;
}

/** Lleva un total de un periodo de `days` días a un mes de 30 días. */
export function monthlyRate(totalCents: number, days: number) {
  if (days <= 0) return 0;
  return Math.round((totalCents / days) * 30);
}
