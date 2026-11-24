import assert from "node:assert/strict";
import test from "node:test";
import { discountOf, monthKey } from "./loyalty.ts";

test("el descuento de lealtad sale del porcentaje", () => {
  assert.equal(discountOf(6500, 1000), 650);
  assert.equal(discountOf(6500, 0), 0);
  assert.equal(discountOf(100, 10_000), 100);
});

test("el mes de lealtad usa el calendario de la ciudad", () => {
  assert.equal(monthKey(new Date("2026-11-01T06:30:00.000Z")), "2026-11");
  assert.equal(monthKey(new Date("2026-11-01T04:30:00.000Z")), "2026-10");
});
