import assert from "node:assert/strict";
import test from "node:test";
import {
  EXPENSE_CATEGORIES,
  expenseCategoryLabel,
  expenseCategoryOf,
} from "./expense-categories.ts";

test("las categorías de gasto existen con etiqueta", () => {
  assert.deepEqual(
    EXPENSE_CATEGORIES.map((category) => category.id),
    ["INSUMOS", "TRANSPORTE", "SERVICIOS", "OTROS"],
  );
  assert.equal(expenseCategoryLabel("TRANSPORTE"), "Transporte");
  assert.equal(expenseCategoryLabel("OTROS"), "Otros gastos");
  assert.equal(expenseCategoryLabel(null), "Gasto");
});

test("la categoría se normaliza y lo desconocido cae en Otros", () => {
  assert.equal(expenseCategoryOf("transporte"), "TRANSPORTE");
  assert.equal(expenseCategoryOf(" Servicios "), "SERVICIOS");
  assert.equal(expenseCategoryOf("cualquier cosa"), "OTROS");
  assert.equal(expenseCategoryOf(undefined), "OTROS");
});
