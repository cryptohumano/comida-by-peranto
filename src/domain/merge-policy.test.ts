import assert from "node:assert/strict";
import test from "node:test";
import { mergedMarketingStatus, starsKeptForMonth } from "./merge-policy.ts";

test("la lealtad del mes conserva el mayor saldo, nunca la suma", () => {
  assert.equal(starsKeptForMonth(3, 7), 7);
  assert.equal(starsKeptForMonth(9, 2), 9);
  assert.equal(starsKeptForMonth(0, 0), 0);
});

test("una baja de marketing se respeta al unificar cuentas", () => {
  assert.equal(mergedMarketingStatus("INTERESTED", "OPTED_OUT"), "OPTED_OUT");
  assert.equal(mergedMarketingStatus("OPTED_OUT", "INTERESTED"), "OPTED_OUT");
  assert.equal(mergedMarketingStatus(null, "OPTED_OUT"), "OPTED_OUT");
});

test("el interés de cualquiera de las cuentas se conserva", () => {
  assert.equal(mergedMarketingStatus("INTERESTED", null), "INTERESTED");
  assert.equal(mergedMarketingStatus("CONTACTED", "INTERESTED"), "INTERESTED");
  assert.equal(mergedMarketingStatus(null, null), null);
});

test("sin baja ni interés se queda el estado de la cuenta que se conserva", () => {
  assert.equal(mergedMarketingStatus("CONTACTED", "NEW"), "CONTACTED");
  assert.equal(mergedMarketingStatus(null, "CONTACTED"), "CONTACTED");
});
