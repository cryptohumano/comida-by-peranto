import assert from "node:assert/strict";
import test from "node:test";
import { monthlyDepreciationCents, prorateFreight } from "./assets.ts";

test("el flete se reparte sin perder ni inventar centavos", () => {
  const shares = prorateFreight([10_000, 20_000, 30_000], 1_001);
  assert.equal(shares.reduce((sum, value) => sum + value, 0), 1_001);
  assert.deepEqual(shares, [167, 334, 500]);
});

test("un flete de cero no reparte nada", () => {
  assert.deepEqual(prorateFreight([100, 200], 0), [0, 0]);
});

test("rechaza costos inválidos", () => {
  assert.throws(() => prorateFreight([0, 100], 10), /mayor a cero/);
  assert.throws(() => prorateFreight([100], -1), /flete/);
});

test("la depreciación nunca rebasa el valor por depreciar", () => {
  const input = {
    costCents: 10_000,
    freightCents: 500,
    salvageCents: 500,
    usefulLifeMonths: 10,
  };
  assert.equal(monthlyDepreciationCents({ ...input, monthsElapsed: 1, postedCents: 0 }), 1_000);
  assert.equal(monthlyDepreciationCents({ ...input, monthsElapsed: 10, postedCents: 9_000 }), 1_000);
  assert.equal(monthlyDepreciationCents({ ...input, monthsElapsed: 11, postedCents: 10_000 }), 0);
});

test("la depreciación no se duplica al cerrar el mismo mes", () => {
  const props = {
    costCents: 6_000,
    freightCents: 0,
    salvageCents: 0,
    usefulLifeMonths: 6,
    monthsElapsed: 3,
  };
  const first = monthlyDepreciationCents({ ...props, postedCents: 0 });
  assert.equal(monthlyDepreciationCents({ ...props, postedCents: first }), 0);
});

test("una vida útil inválida no deprecia", () => {
  assert.equal(
    monthlyDepreciationCents({
      costCents: 1_000,
      freightCents: 0,
      salvageCents: 0,
      usefulLifeMonths: 0,
      monthsElapsed: 1,
      postedCents: 0,
    }),
    0,
  );
});
