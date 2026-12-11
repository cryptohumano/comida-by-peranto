import assert from "node:assert/strict";
import test from "node:test";
import { allocateRecipeOptions, referenceLineCost } from "./recipes.ts";

test("la producción usa primero el ingrediente principal", () => {
  assert.deepEqual(
    allocateRecipeOptions(1000, [
      { id: "blanca", stockMilli: 800 },
      { id: "russel", stockMilli: 900 },
    ]),
    [
      { id: "blanca", qtyMilli: 800 },
      { id: "russel", qtyMilli: 200 },
    ],
  );
});

test("la producción puede completar con la alternativa", () => {
  assert.deepEqual(
    allocateRecipeOptions(1000, [
      { id: "blanca", stockMilli: 0 },
      { id: "russel", stockMilli: 2000 },
    ]),
    [{ id: "russel", qtyMilli: 1000 }],
  );
});

test("si sumando las opciones no alcanza, no hay asignación", () => {
  assert.equal(
    allocateRecipeOptions(1000, [
      { id: "blanca", stockMilli: 300 },
      { id: "russel", stockMilli: 300 },
    ]),
    null,
  );
  assert.equal(allocateRecipeOptions(1000, []), null);
});

test("el costo de referencia toma la opción más cara", () => {
  assert.equal(referenceLineCost(1000, [829, 900]), 900);
  assert.equal(referenceLineCost(1000, [1000]), 1000);
  assert.equal(referenceLineCost(500, [800, 900]), 450);
});
