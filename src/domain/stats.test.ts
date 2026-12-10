import assert from "node:assert/strict";
import test from "node:test";
import { dayRange, isDayKey, mexicoDay, monthBounds, monthDays, percentChange, previousRange, shiftDay } from "./stats.ts";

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

test("los rangos diarios cruzan meses y años", () => {
  assert.deepEqual(dayRange("2026-12-30", "2027-01-02"), [
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(isDayKey("2026-02-30"), false);
});

test("el periodo anterior tiene la misma duración", () => {
  assert.deepEqual(previousRange("2026-12-01", "2026-12-10"), {
    from: "2026-11-21",
    to: "2026-11-30",
  });
  assert.deepEqual(previousRange("2027-01-01", "2027-01-01"), {
    from: "2026-12-31",
    to: "2026-12-31",
  });
});

test("la variación porcentual maneja el periodo anterior en cero", () => {
  assert.equal(percentChange(150, 100), 50);
  assert.equal(percentChange(50, 100), -50);
  assert.equal(percentChange(0, 100), -100);
  assert.equal(percentChange(0, 0), 0);
  assert.equal(percentChange(100, 0), null);
});
