import "../config/env.ts";
import { db } from "../prisma/db.ts";
import { trialBalance } from "../domain/ledger.ts";
import { openShift, produce, recordWaste, sell } from "../domain/ops.ts";

const admin = await db.orm.public.Actor.where({ email: "admin@elirlandes.mx" }).first();
const clasica = await db.orm.public.Item.where({ sku: "CLASICA" }).first();
const sal = await db.orm.public.Item.where({ sku: "SAL" }).first();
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

const books = await trialBalance();
if (!books.balanced || books.debit !== books.credit) {
  throw new Error(`Libros descuadrados: cargo ${books.debit} abono ${books.credit}`);
}

console.log("Ciclo correcto", movement);
console.log(`Balanza ${books.debit} = ${books.credit}`);
await db.close();
