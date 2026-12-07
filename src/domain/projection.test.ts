import assert from "node:assert/strict";
import test from "node:test";
import {
  breakEvenCents,
  capitalMilestonesCents,
  contributionMarginPct,
  cushionGoalCents,
  dailySalesCents,
  monthlyRate,
  monthsToTarget,
  requiredMonthlySalesCents,
  reserveGoalCents,
  unitContributionFromMix,
  unitsNeeded,
  wasteSavingsCents,
} from "./projection.ts";

test("el margen de contribución es lo que queda después del costo variable", () => {
  assert.equal(contributionMarginPct(0.4), 0.6);
  assert.equal(contributionMarginPct(1), 0);
  assert.equal(contributionMarginPct(-0.2), 1);
  assert.equal(contributionMarginPct(1.2), 0);
});

test("las ventas necesarias cubren fijos, sueldo y utilidad", () => {
  assert.equal(
    requiredMonthlySalesCents({
      fixedCostsCents: 100_000,
      salaryCents: 50_000,
      profitCents: 50_000,
      variableCostPct: 0.5,
    }),
    400_000,
  );
  assert.equal(
    requiredMonthlySalesCents({ fixedCostsCents: 100_000, variableCostPct: 0.4 }),
    166_667,
  );
  assert.equal(
    requiredMonthlySalesCents({ fixedCostsCents: 100_000, variableCostPct: 1 }),
    null,
  );
});

test("el punto de equilibrio es sin sueldo ni utilidad", () => {
  assert.equal(breakEvenCents({ fixedCostsCents: 200_000, variableCostPct: 0.5 }), 400_000);
});

test("las metas diarias dividen entre los días de operación", () => {
  assert.equal(dailySalesCents(300_000, 30), 10_000);
  assert.equal(dailySalesCents(300_000, 0), null);
  assert.equal(dailySalesCents(null, 30), null);
});

test("las metas de capital avanzan en 25, 50, 75 y 100%", () => {
  assert.deepEqual(capitalMilestonesCents(19_146_000), [
    { pct: 0.25, cents: 4_786_500 },
    { pct: 0.5, cents: 9_573_000 },
    { pct: 0.75, cents: 14_359_500 },
    { pct: 1, cents: 19_146_000 },
  ]);
});

test("el colchón y la reserva se calculan por meses y días", () => {
  assert.equal(cushionGoalCents(100_000, 2), 200_000);
  assert.equal(cushionGoalCents(100_000, 0), 0);
  assert.equal(reserveGoalCents(10_000, 15), 150_000);
  assert.equal(reserveGoalCents(10_000, 0), 0);
});

test("el ahorro por merma usa la diferencia contra la meta", () => {
  assert.equal(
    wasteSavingsCents({
      monthlySalesCents: 679_375,
      currentWastePct: 0.1124,
      targetWastePct: 0.05,
    }),
    42_393,
  );
  assert.equal(
    wasteSavingsCents({
      monthlySalesCents: 100_000,
      currentWastePct: 0.05,
      targetWastePct: 0.1,
    }),
    0,
  );
});

test("el margen de la mezcla es el promedio ponderado por unidades", () => {
  assert.equal(unitContributionFromMix({ contributionCents: 10_000, unitsMilli: 2_000 }), 5_000);
  assert.equal(unitContributionFromMix({ contributionCents: 30_000, unitsMilli: 10_000 }), 3_000);
  assert.equal(unitContributionFromMix({ contributionCents: 30_000, unitsMilli: 0 }), null);
});

test("las unidades necesarias se redondean hacia arriba", () => {
  assert.equal(unitsNeeded({ profitCents: 100_000, unitContributionCents: 3_389 }), 30);
  assert.equal(unitsNeeded({ profitCents: 90_000, unitContributionCents: 3_000 }), 30);
  assert.equal(unitsNeeded({ profitCents: 100_000, unitContributionCents: 0 }), null);
});

test("el ritmo mensual lleva un periodo de días a 30 días", () => {
  assert.equal(monthlyRate(543_500, 24), 679_375);
  assert.equal(monthlyRate(100_000, 0), 0);
});

test("los meses para una meta usan la utilidad mensual y lo que falta", () => {
  assert.equal(
    monthsToTarget({ targetCents: 100_000, currentCents: 20_000, monthlyProfitCents: 10_000 }),
    8,
  );
  assert.equal(
    monthsToTarget({ targetCents: 100_000, currentCents: 0, monthlyProfitCents: 30_000 }),
    3.4,
  );
  assert.equal(
    monthsToTarget({ targetCents: 100_000, currentCents: 120_000, monthlyProfitCents: 10_000 }),
    0,
  );
  assert.equal(
    monthsToTarget({ targetCents: 100_000, currentCents: 0, monthlyProfitCents: 0 }),
    null,
  );
});
