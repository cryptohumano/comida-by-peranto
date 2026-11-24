import assert from "node:assert/strict";
import test from "node:test";
import { notify, notifyMessage } from "./notifications.ts";

test("el mensaje de aviso lleva título y detalle", () => {
  const message = notifyMessage("Turno abierto", "Cajero: Caja");
  assert.equal(message, "Turno abierto\nCajero: Caja");
});

test("sin canales configurados no se intenta enviar", async () => {
  const result = await notify("prueba", "none");
  assert.deepEqual(result, { telegram: "skipped", resend: "skipped" });
});

test("un mensaje vacío no se envía", async () => {
  const result = await notify("   ", "both");
  assert.deepEqual(result, { telegram: "skipped", resend: "skipped" });
});
