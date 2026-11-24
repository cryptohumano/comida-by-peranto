import assert from "node:assert/strict";
import test from "node:test";
import { profitReport } from "./profit.ts";

test("rechaza fechas inválidas antes de consultar la base", async () => {
  await assert.rejects(() => profitReport({ from: "24-11-2026", to: "2026-11-24" }), /Fecha inválida/);
});

test("rechaza un rango invertido", async () => {
  await assert.rejects(
    () => profitReport({ from: "2026-11-25", to: "2026-11-24" }),
    /rango debe terminar después/,
  );
});

test("rechaza rangos mayores a 366 días", async () => {
  await assert.rejects(
    () => profitReport({ from: "2025-01-01", to: "2026-12-31" }),
    /366 días/,
  );
});
