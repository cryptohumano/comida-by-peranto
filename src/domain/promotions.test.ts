import test from "node:test";
import assert from "node:assert/strict";
import { effectiveUnitPriceCents, promotionLive } from "./promotions.ts";

test("promoción vive solo dentro de la ventana", () => {
  const starts = new Date("2026-03-01T10:00:00-06:00");
  const ends = new Date("2026-03-07T23:59:00-06:00");
  const row = { active: true, startsAt: starts, endsAt: ends };
  assert.equal(promotionLive(row, new Date("2026-03-05T12:00:00-06:00")), true);
  assert.equal(promotionLive(row, new Date("2026-03-08T00:00:00-06:00")), false);
  assert.equal(promotionLive({ ...row, active: false }, new Date("2026-03-05T12:00:00-06:00")), false);
});

test("precio en promoción por porcentaje o precio fijo", () => {
  assert.equal(effectiveUnitPriceCents(10_000, { kind: "PERCENT", discountBps: 2000, priceCents: 0 }), 8_000);
  assert.equal(effectiveUnitPriceCents(10_000, { kind: "PRICE", discountBps: 0, priceCents: 7_500 }), 7_500);
});
