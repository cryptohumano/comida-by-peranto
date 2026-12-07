import assert from "node:assert/strict";
import test from "node:test";
import { channelPriceCents, isSalesChannel, netCents } from "./sales-channel.ts";

const item = { priceCents: 3500, deliveryPriceCents: 4200, uberPriceCents: 4800 };

test("cada canal toma su precio", () => {
  assert.equal(channelPriceCents(item, "RUTA"), 3500);
  assert.equal(channelPriceCents(item, "DOMICILIO"), 4200);
  assert.equal(channelPriceCents(item, "UBER_EATS"), 4800);
});

test("un precio de canal sin capturar cae al de ruta", () => {
  assert.equal(channelPriceCents({ priceCents: 3500, deliveryPriceCents: 0 }, "DOMICILIO"), 3500);
  assert.equal(channelPriceCents({ priceCents: 3500, uberPriceCents: null }, "UBER_EATS"), 3500);
});

test("solo se aceptan los tres canales", () => {
  assert.ok(isSalesChannel("RUTA"));
  assert.ok(isSalesChannel("DOMICILIO"));
  assert.ok(isSalesChannel("UBER_EATS"));
  assert.ok(!isSalesChannel("OTRO"));
});

test("el neto es el bruto menos la comisión", () => {
  assert.equal(netCents(4800, 720), 4080);
  assert.equal(netCents(4800, 0), 4800);
});
