import assert from "node:assert/strict";
import test from "node:test";
import { quoteFinalPrice, quotePurchase, replayPurchaseLine } from "./measure.ts";

test("1000 ml a precio por litro no se multiplican por mil", () => {
  const quote = quotePurchase({ qty: 1000, qtyUnit: "ML", pricePesos: 47, priceUnit: "L", stockUnit: "ML" });
  assert.equal(quote.inPriceUnit, 1);
  assert.equal(quote.totalCents, 4700);
  assert.equal(quote.qtyMilli, 1_000_000);
});

test("el precio por mililitro sí multiplica los 1000 ml", () => {
  const quote = quotePurchase({ qty: 1000, qtyUnit: "ML", pricePesos: 27, priceUnit: "ML", stockUnit: "ML" });
  assert.equal(quote.totalCents, 2_700_000);
});

test("1000 g a precio por kilogramo quedan en un kilo", () => {
  const quote = quotePurchase({ qty: 1000, qtyUnit: "G", pricePesos: 47, priceUnit: "KG", stockUnit: "G" });
  assert.equal(quote.inPriceUnit, 1);
  assert.equal(quote.totalCents, 4700);
});

test("1000 ml con precio final de 47 quedan en 47", () => {
  const quote = quoteFinalPrice({ qty: 1000, qtyUnit: "ML", totalPesos: 47, stockUnit: "ML" });
  assert.equal(quote.inStock, 1000);
  assert.equal(quote.totalCents, 4700);
  assert.equal(quote.qtyMilli, 1_000_000);
});

test("1 litro con precio final de 47 entra como 1000 ml", () => {
  const quote = quoteFinalPrice({ qty: 1, qtyUnit: "L", totalPesos: 47, stockUnit: "ML" });
  assert.equal(quote.inStock, 1000);
  assert.equal(quote.totalCents, 4700);
  assert.equal(quote.qtyMilli, 1_000_000);
});

test("una línea guardada vuelve con la cantidad y el precio final", () => {
  const quote = quoteFinalPrice({ qty: 1000, qtyUnit: "ML", totalPesos: 47, stockUnit: "ML" });
  const replay = replayPurchaseLine({
    qtyMilli: quote.qtyMilli,
    valueCents: quote.totalCents,
    unitCostCents: quote.unitCostCents,
    stockUnit: "ML",
  });
  assert.equal(replay.qty, "1");
  assert.equal(replay.qtyUnit, "L");
  assert.equal(replay.total, "47");
  const again = quoteFinalPrice({
    qty: Number(replay.qty),
    qtyUnit: replay.qtyUnit,
    totalPesos: Number(replay.total),
    stockUnit: "ML",
  });
  assert.equal(again.totalCents, 4700);
  assert.equal(again.qtyMilli, quote.qtyMilli);
});

test("una cantidad menor a un kilo vuelve en gramos", () => {
  const replay = replayPurchaseLine({ qtyMilli: 100_000, valueCents: 4000, unitCostCents: 40, stockUnit: "G" });
  assert.equal(replay.qty, "100");
  assert.equal(replay.qtyUnit, "G");
  assert.equal(replay.total, "40");
});
