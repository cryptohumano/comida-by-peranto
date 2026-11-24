import { env } from "../config/env.ts";
import { db } from "../prisma/db.ts";
import { CHART, postJournal } from "../domain/ledger.ts";
import { nextNumber } from "../domain/ledger.ts";
import { produce, receivePurchase } from "../domain/ops.ts";
import { hashPassword } from "../domain/password.ts";

if (env.isProduction || process.env.SEED_ALLOW !== "YES") {
  throw new Error("El seed solo corre en desarrollo con SEED_ALLOW=YES");
}
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 12) {
  throw new Error("SEED_PASSWORD debe tener al menos 12 caracteres");
}

const existing = await db.orm.public.Actor.where({ email: "admin@elirlandes.mx" }).first();
if (existing) {
  console.log("El Irlandés ya tiene datos. No volví a sembrar.");
  await db.close();
  process.exit(0);
}

const passwordHash = await hashPassword(password);

await db.transaction(async (tx) => {
  for (const account of CHART) {
    await tx.orm.public.Account.create({ ...account });
  }

  const admin = await tx.orm.public.Actor.create({
    displayName: "Administrador",
    email: "admin@elirlandes.mx",
    passwordHash,
    mustChangePassword: true,
    role: "ADMIN",
  });
  await tx.orm.public.Actor.create({
    displayName: "Contabilidad",
    email: "cuentas@elirlandes.mx",
    passwordHash,
    mustChangePassword: true,
    role: "CONTADOR",
  });
  await tx.orm.public.Actor.create({
    displayName: "Horno",
    email: "horno@elirlandes.mx",
    passwordHash,
    mustChangePassword: true,
    role: "OPERADOR",
  });
  await tx.orm.public.Actor.create({
    displayName: "Caja",
    email: "caja@elirlandes.mx",
    passwordHash,
    mustChangePassword: true,
    role: "CAJERO",
  });

  if (process.env.RAILWAY_PROJECT_ID) return;

  await postJournal(tx, {
    description: "Apertura de caja",
    sourceType: "OPENING",
    createdById: admin.id,
    lines: [
      { systemKey: "CAJA", debit: 300_000 },
      { systemKey: "CAPITAL", credit: 300_000 },
    ],
  });

  const supplier = await tx.orm.public.Supplier.create({
    name: "Central de Abastos",
    phone: "55 0000 0000",
    notes: "Papa, lácteos y desechables",
  });

  const items = {
    papa: await tx.orm.public.Item.create({
      sku: "PAPA",
      name: "Papa blanca",
      kind: "INSUMO",
      unit: "KG",
      costCents: 1800,
      minStockMilli: 5000,
    }),
    mantequilla: await tx.orm.public.Item.create({
      sku: "MANTE",
      name: "Mantequilla",
      kind: "INSUMO",
      unit: "KG",
      costCents: 12_000,
      minStockMilli: 200,
    }),
    queso: await tx.orm.public.Item.create({
      sku: "QUESO",
      name: "Queso cheddar",
      kind: "INSUMO",
      unit: "KG",
      costCents: 18_000,
      minStockMilli: 200,
    }),
    crema: await tx.orm.public.Item.create({
      sku: "CREMA",
      name: "Crema ácida",
      kind: "INSUMO",
      unit: "L",
      costCents: 4500,
      minStockMilli: 300,
    }),
    tocino: await tx.orm.public.Item.create({
      sku: "TOCINO",
      name: "Tocino",
      kind: "INSUMO",
      unit: "KG",
      costCents: 16_000,
      minStockMilli: 200,
    }),
    cebollin: await tx.orm.public.Item.create({
      sku: "CEBOLL",
      name: "Cebollín",
      kind: "INSUMO",
      unit: "PZA",
      costCents: 1500,
      minStockMilli: 2000,
    }),
    sal: await tx.orm.public.Item.create({
      sku: "SAL",
      name: "Sal",
      kind: "INSUMO",
      unit: "KG",
      costCents: 800,
      minStockMilli: 100,
    }),
    charola: await tx.orm.public.Item.create({
      sku: "CHAROLA",
      name: "Charola",
      kind: "INSUMO",
      unit: "PZA",
      costCents: 150,
      minStockMilli: 20_000,
    }),
    servilleta: await tx.orm.public.Item.create({
      sku: "SERV",
      name: "Servilleta",
      kind: "INSUMO",
      unit: "PZA",
      costCents: 20,
      minStockMilli: 40_000,
    }),
    clasica: await tx.orm.public.Item.create({
      sku: "CLASICA",
      name: "Papa al horno clásica",
      kind: "PRODUCTO",
      unit: "PZA",
      priceCents: 6500,
      minStockMilli: 4000,
    }),
    irlandesa: await tx.orm.public.Item.create({
      sku: "IRLANDESA",
      name: "Papa irlandesa",
      kind: "PRODUCTO",
      unit: "PZA",
      priceCents: 9500,
      minStockMilli: 3000,
    }),
    conCrema: await tx.orm.public.Item.create({
      sku: "CONCREMA",
      name: "Papa con crema",
      kind: "PRODUCTO",
      unit: "PZA",
      priceCents: 8000,
      minStockMilli: 3000,
    }),
  };

  const recipes: Record<string, [string, number][]> = {
    [items.clasica.id]: [
      [items.papa.id, 350],
      [items.mantequilla.id, 20],
      [items.sal.id, 2],
      [items.charola.id, 1000],
      [items.servilleta.id, 2000],
    ],
    [items.irlandesa.id]: [
      [items.papa.id, 350],
      [items.queso.id, 40],
      [items.tocino.id, 30],
      [items.crema.id, 30],
      [items.cebollin.id, 100],
      [items.charola.id, 1000],
      [items.servilleta.id, 2000],
    ],
    [items.conCrema.id]: [
      [items.papa.id, 350],
      [items.crema.id, 50],
      [items.queso.id, 20],
      [items.cebollin.id, 50],
      [items.charola.id, 1000],
      [items.servilleta.id, 2000],
    ],
  };
  for (const [productId, lines] of Object.entries(recipes)) {
    for (const [ingredientId, qtyMilli] of lines) {
      await tx.orm.public.RecipeLine.create({ productId, ingredientId, qtyMilli });
    }
  }

  const purchaseLines = [
    [items.papa.id, 20_000, 1800],
    [items.mantequilla.id, 1000, 12_000],
    [items.queso.id, 1000, 18_000],
    [items.crema.id, 2000, 4500],
    [items.tocino.id, 1000, 16_000],
    [items.cebollin.id, 10_000, 1500],
    [items.sal.id, 1000, 800],
    [items.charola.id, 80_000, 150],
    [items.servilleta.id, 200_000, 20],
  ] as const;
  const number = await nextNumber(tx, "purchase");
  const purchase = await tx.orm.public.Purchase.create({
    number,
    supplierId: supplier.id,
    status: "ORDERED",
    payWith: "CAJA",
    createdById: admin.id,
    note: "Compra de apertura",
  });
  for (const [itemId, qtyMilli, unitCostCents] of purchaseLines) {
    await tx.orm.public.PurchaseLine.create({
      purchaseId: purchase.id,
      itemId,
      qtyMilli,
      unitCostCents,
    });
  }
  await receivePurchase(tx, purchase.id, admin.id);
  await produce(tx, { productId: items.clasica.id, qtyMilli: 12_000, actorId: admin.id, note: "Lote de apertura" });
  await produce(tx, { productId: items.irlandesa.id, qtyMilli: 8000, actorId: admin.id, note: "Lote de apertura" });
  await produce(tx, { productId: items.conCrema.id, qtyMilli: 8000, actorId: admin.id, note: "Lote de apertura" });
});

if (process.env.RAILWAY_PROJECT_ID) {
  console.log("Listo. Puesto vacío, sin insumos de ejemplo.");
} else {
  console.log("Listo. Contraseña de desarrollo:", password);
  console.log("admin@elirlandes.mx  cuentas@elirlandes.mx  horno@elirlandes.mx  caja@elirlandes.mx");
}
await db.close();
