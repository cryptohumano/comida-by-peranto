import "../config/env.ts";
import { db } from "../prisma/db.ts";
import { ensureChart, trialBalance } from "../domain/ledger.ts";
import { closeDepreciation, paybackReport, registerAssetPurchase } from "../domain/assets.ts";
import { mexicoDay } from "../domain/stats.ts";
import { openShift, produce, recordWaste, sell } from "../domain/ops.ts";

const admin = await db.orm.public.Actor.where({ email: "admin@elirlandes.mx" }).first();
const clasica = await db.orm.public.Item.where({ kind: "PRODUCTO", active: true }).first();
const sal = await db.orm.public.Item.where({ kind: "INSUMO", active: true }).first();
if (!admin || !clasica || !sal) {
  throw new Error("Faltan datos. Corre npm run seed");
}

const movement = await db.transaction(async (tx) => {
  const batch = await produce(tx, {
    productId: clasica.id,
    qtyMilli: 1000,
    actorId: admin.id,
    note: "smoke",
  });
  const open = await tx.orm.public.CashShift.where({ cashierId: admin.id, status: "OPEN" }).first();
  if (!open) await openShift(tx, { cashierId: admin.id, openingFloatCents: 50_000 });
  const sale = await sell(tx, {
    cashierId: admin.id,
    payMethod: "CASH",
    lines: [{ itemId: clasica.id, qtyMilli: 1000 }],
    latitude: 19.432608,
    longitude: -99.133209,
    accuracyMeters: 20,
  });
  const waste = await recordWaste(tx, {
    itemId: sal.id,
    qtyMilli: 10,
    reason: "PREP_LOSS",
    actorId: admin.id,
    note: "smoke",
  });
  return { batch: batch.number, sale: sale.number, waste: waste.number };
});

await ensureChart();
const asset = await db.transaction(async (tx) =>
  registerAssetPurchase(tx, {
    actorId: admin.id,
    lines: [{ name: "Activo smoke", category: "OTRO", costCents: 10_000, usefulLifeMonths: 12 }],
    freightCents: 100,
    acquiredAt: new Date(`${mexicoDay()}T00:00:00-06:00`),
    fundedBy: "CAPITAL",
  }),
);
const depreciation = await db.transaction(async (tx) =>
  closeDepreciation(tx, { actorId: admin.id, month: mexicoDay().slice(0, 7) }),
);
const payback = await paybackReport();

const books = await trialBalance();
if (!books.balanced || books.debit !== books.credit) {
  throw new Error(`Libros descuadrados: cargo ${books.debit} abono ${books.credit}`);
}

console.log("Ciclo correcto", movement);
console.log("Activo correcto", { asiento: asset.number, depreciacion: depreciation.totalCents });
console.log(`Recuperación ${payback.cashProgressPct}% de ${payback.investedCents}`);
console.log(`Balanza ${books.debit} = ${books.credit}`);
await db.close();
