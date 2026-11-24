import assert from "node:assert/strict";
import test from "node:test";
import { mexicoDay, monthBounds, monthDays } from "./stats.ts";

test("el mes civil de Ciudad de México", () => {
  assert.equal(monthDays("2026-11").length, 30);
  assert.equal(monthDays("2026-11")[0], "2026-11-01");
  assert.equal(monthDays("2026-11")[29], "2026-11-30");
  assert.equal(monthDays("2026-02").length, 28);
  const bounds = monthBounds("2026-11");
  assert.equal(bounds.start.toISOString(), "2026-11-01T06:00:00.000Z");
  assert.equal(bounds.end.toISOString(), "2026-12-01T06:00:00.000Z");
});

test("el cambio de día es a la medianoche de México", () => {
  assert.equal(mexicoDay(new Date("2026-11-01T05:30:00Z")), "2026-10-31");
  assert.equal(mexicoDay(new Date("2026-11-01T06:30:00Z")), "2026-11-01");
});
