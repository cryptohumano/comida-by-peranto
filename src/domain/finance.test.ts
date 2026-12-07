import assert from "node:assert/strict";
import test from "node:test";
import { inventoryCoverage, withdrawableAmount } from "./finance.ts";

test("la utilidad retirable se topa por la utilidad acumulada", () => {
  const result = withdrawableAmount({
    profitCents: 50_000,
    alreadyTakenCents: 0,
    cajaCents: 100_000,
    cushionCents: 30_000,
  });
  assert.deepEqual(result, {
    remainingProfitCents: 50_000,
    availableCents: 70_000,
    suggestedCents: 50_000,
  });
});

test("la utilidad retirable se topa por la caja menos el colchón", () => {
  const result = withdrawableAmount({
    profitCents: 50_000,
    alreadyTakenCents: 0,
    cajaCents: 40_000,
    cushionCents: 30_000,
  });
  assert.equal(result.availableCents, 10_000);
  assert.equal(result.suggestedCents, 10_000);
});

test("lo ya retirado descuenta de la utilidad", () => {
  const result = withdrawableAmount({
    profitCents: 50_000,
    alreadyTakenCents: 30_000,
    cajaCents: 100_000,
    cushionCents: 30_000,
  });
  assert.equal(result.remainingProfitCents, 20_000);
  assert.equal(result.suggestedCents, 20_000);
});

test("sin utilidad acumulada o con la caja bajo el colchón no hay retiro", () => {
  assert.equal(
    withdrawableAmount({
      profitCents: -5_000,
      alreadyTakenCents: 0,
      cajaCents: 100_000,
      cushionCents: 30_000,
    }).suggestedCents,
    0,
  );
  assert.equal(
    withdrawableAmount({
      profitCents: 50_000,
      alreadyTakenCents: 50_000,
      cajaCents: 100_000,
      cushionCents: 30_000,
    }).suggestedCents,
    0,
  );
  assert.equal(
    withdrawableAmount({
      profitCents: 50_000,
      alreadyTakenCents: 0,
      cajaCents: 20_000,
      cushionCents: 30_000,
    }).suggestedCents,
    0,
  );
});

test("la cobertura de inventario usa el consumo diario reciente", () => {
  const result = inventoryCoverage({
    inventoryCents: 116_954,
    consumptionCents: 243_909,
    windowDays: 24,
  });
  assert.equal(result.dailyConsumptionCents, 10_163);
  assert.equal(result.coverageDays, 11.5);
  assert.equal(result.low, false);
});

test("la cobertura avisa cuando quedan menos de 7 días", () => {
  const result = inventoryCoverage({
    inventoryCents: 50_000,
    consumptionCents: 300_000,
    windowDays: 30,
  });
  assert.equal(result.dailyConsumptionCents, 10_000);
  assert.equal(result.coverageDays, 5);
  assert.equal(result.low, true);
});

test("sin consumo reciente la cobertura queda sin datos", () => {
  const result = inventoryCoverage({
    inventoryCents: 50_000,
    consumptionCents: 0,
    windowDays: 30,
  });
  assert.equal(result.coverageDays, null);
  assert.equal(result.low, false);
});

test("sin inventario la cobertura es cero y está baja", () => {
  const result = inventoryCoverage({
    inventoryCents: 0,
    consumptionCents: 300_000,
    windowDays: 30,
  });
  assert.equal(result.coverageDays, 0);
  assert.equal(result.low, true);
});
