import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { verifyPeyWebhook } from "./pey.ts";

const secret = `whsec_${Buffer.from("secreto-de-prueba").toString("base64")}`;

function signed(body: string, id: string, timestamp: string) {
  const key = Buffer.from("secreto-de-prueba").toString("base64");
  const signature = createHmac("sha256", Buffer.from(key, "base64"))
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
  return { id, timestamp, signature: `v1,${signature}` };
}

test("acepta un webhook de Pey con firma válida", async () => {
  const body = JSON.stringify({ type: "codi.qr.payment_received", amount: 10 });
  const headers = signed(body, "evt_1", String(Math.floor(Date.now() / 1000)));
  const result = await verifyPeyWebhook(body, headers, secret);
  assert.equal(result.id, "evt_1");
});

test("rechaza un webhook con el cuerpo alterado", async () => {
  const body = JSON.stringify({ type: "codi.qr.payment_received", amount: 10 });
  const headers = signed(body, "evt_2", String(Math.floor(Date.now() / 1000)));
  await assert.rejects(() => verifyPeyWebhook(`${body} `, headers, secret));
});

test("rechaza un webhook fuera de tiempo", async () => {
  const body = JSON.stringify({ type: "codi.qr.payment_received", amount: 10 });
  const headers = signed(body, "evt_3", String(Math.floor(Date.now() / 1000) - 600));
  await assert.rejects(() => verifyPeyWebhook(body, headers, secret));
});
