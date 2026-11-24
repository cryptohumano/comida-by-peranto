import assert from "node:assert/strict";
import test from "node:test";
import { blendCost, lineValue } from "./money.ts";

test("el valor de una línea redondea a centavos", () => {
  assert.equal(lineValue(350, 1800), 630);
  assert.equal(lineValue(1000, 6500), 6500);
});

test("el costo promedio pondera el valor que entra", () => {
  assert.equal(blendCost(0, 0, 1000, 1800), 1800);
  assert.equal(blendCost(1000, 1800, 1000, 2200), 2000);
});
