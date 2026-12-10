/**
 * Fixtures de desarrollo para probar la unificación de cuentas.
 *
 * Uso: npm run dev:merge-fixtures
 *
 * Crea dos pares de cuentas de prueba:
 *  - Par A (autoservicio con correo y contraseña)
 *  - Par B (asistido desde el CRM)
 *
 * No toca cuentas reales. Al volver a ejecutarlo reemplaza los pares
 * anteriores: los pedidos y direcciones se borran y las ventas se dejan
 * sin cliente para no alterar la contabilidad.
 */
import { randomBytes } from "node:crypto";
import { db } from "../prisma/db.ts";
import { hashPassword } from "../domain/password.ts";
import { nextNumber } from "../domain/ledger.ts";
import { closeShift, openShift, sell, shiftExpectedCents } from "../domain/ops.ts";
import { monthKey } from "../domain/loyalty.ts";

const EMAILS = {
  a: "fusion.a@peranto.test",
  b: "fusion.b@peranto.test",
  c: "fusion.c@peranto.test",
  d: "fusion.d@peranto.test",
};

const PASSWORD = {
  a: "Fusion.A.2026",
  b: "Fusion.B.2026",
  c: "Fusion.C.2026",
  d: "Fusion.D.2026",
};

const adminEmail = "admin@elirlandes.mx";
const adminPassword = "Irlandes.2026";

async function cleanup() {
  const actors = await db.orm.public.Actor.where((a) => a.email.in(Object.values(EMAILS))).all();
  for (const actor of actors) {
    await db.transaction(async (tx) => {
      await tx.orm.public.AccountMerge.where({ targetActorId: actor.id }).deleteAll();
      await tx.orm.public.AccountMerge.where({ sourceActorId: actor.id }).deleteAll();
      await tx.orm.public.ItemReview.where({ customerId: actor.id }).deleteAll();
      const orders = await tx.orm.public.Order.where({ customerId: actor.id }).select("id").all();
      for (const order of orders) {
        await tx.orm.public.OrderCancellation.where({ orderId: order.id }).deleteAll();
        await tx.orm.public.OrderEvent.where({ orderId: order.id }).deleteAll();
        await tx.orm.public.OrderPayment.where({ orderId: order.id }).deleteAll();
        await tx.orm.public.OrderLine.where({ orderId: order.id }).deleteAll();
        await tx.orm.public.Order.where({ id: order.id }).delete();
      }
      await tx.orm.public.LoyaltyRedemption.where({ actorId: actor.id }).deleteAll();
      await tx.orm.public.LoyaltyStamp.where({ actorId: actor.id }).deleteAll();
      await tx.orm.public.Sale.where({ customerId: actor.id }).updateAll({ customerId: null });
      await tx.orm.public.Session.where({ actorId: actor.id }).deleteAll();
      await tx.orm.public.BetaInterest.where({ actorId: actor.id }).deleteAll();
      await tx.orm.public.CustomerAddress.where({ actorId: actor.id }).deleteAll();
      await tx.orm.public.IssuedCredential.where({ actorId: actor.id }).deleteAll();
      if (actor.did) await tx.orm.public.IssuedCredential.where({ subjectDid: actor.did }).deleteAll();
      await tx.orm.public.LoginAttempt.where({ key: actor.email ?? "" }).deleteAll();
      await tx.orm.public.Actor.where({ id: actor.id }).delete();
    });
  }
}

function didFor(seed: string) {
  return `did:peranto:paseo:0x${randomBytes(20).toString("hex")}${seed}`.slice(0, 60);
}

async function main() {
  await cleanup();

  const admin = await db.orm.public.Actor.where({ email: adminEmail }).first();
  if (!admin) throw new Error("Falta el administrador de desarrollo");
  const existingItem = await db.orm.public.Item.where({ sku: "MERGE-FIXTURE" }).first();
  const targetItem = existingItem
    ? await db.orm.public.Item.where({ id: existingItem.id }).update({
        stockMilli: Math.max(existingItem.stockMilli, 100_000),
        priceCents: 100,
        costCents: 0,
        active: true,
        publicVisible: false,
      })
    : await db.orm.public.Item.create({
        sku: "MERGE-FIXTURE",
        name: "Papa de prueba (fusión)",
        kind: "PRODUCTO",
        unit: "PZA",
        priceCents: 100,
        costCents: 0,
        stockMilli: 100_000,
        publicVisible: false,
      });
  if (!targetItem) throw new Error("No se pudo preparar el producto de prueba");
  const item = targetItem;
  const adminActor = admin;

  const [passA, passB, passC, passD] = await Promise.all([
    hashPassword(PASSWORD.a),
    hashPassword(PASSWORD.b),
    hashPassword(PASSWORD.c),
    hashPassword(PASSWORD.d),
  ]);

  const existingShift = await db.orm.public.CashShift.where({ cashierId: adminActor.id, status: "OPEN" }).first();

  const result = await db.transaction(async (tx) => {
    const a = await tx.orm.public.Actor.create({
      displayName: "Cliente Fusión A",
      email: EMAILS.a,
      passwordHash: passA,
      nickname: "fusion-a",
      role: "CLIENTE",
      status: "ACTIVE",
    });
    const sourceDid = didFor("b");
    const b = await tx.orm.public.Actor.create({
      displayName: "Cliente Fusión B",
      email: EMAILS.b,
      passwordHash: passB,
      did: sourceDid,
      didName: "Cliente Fusión B (Aura)",
      address: sourceDid.split(":").pop() ?? null,
      nickname: "fusion-b",
      role: "CLIENTE",
      status: "ACTIVE",
    });
    const c = await tx.orm.public.Actor.create({
      displayName: "Cliente Fusión C",
      email: EMAILS.c,
      passwordHash: passC,
      nickname: "fusion-c",
      role: "CLIENTE",
      status: "ACTIVE",
    });
    const d = await tx.orm.public.Actor.create({
      displayName: "Cliente Fusión D",
      email: EMAILS.d,
      passwordHash: passD,
      nickname: "fusion-d",
      role: "CLIENTE",
      status: "ACTIVE",
    });

    await tx.orm.public.CustomerAddress.create({
      actorId: a.id,
      label: "Casa",
      address: "Calle Destino 100, Colonia Centro",
      isDefault: true,
    });
    await tx.orm.public.CustomerAddress.create({
      actorId: b.id,
      label: "Trabajo",
      address: "Calle Origen 200, Colonia Roma",
      isDefault: true,
    });
    await tx.orm.public.CustomerAddress.create({
      actorId: c.id,
      label: "Casa",
      address: "Calle CRM Destino 300",
      isDefault: true,
    });
    await tx.orm.public.CustomerAddress.create({
      actorId: d.id,
      label: "Casa",
      address: "Calle CRM Origen 400",
      isDefault: true,
    });

    await tx.orm.public.BetaInterest.create({
      actorId: b.id,
      displayName: "Cliente Fusión B",
      email: EMAILS.b,
      consentEmail: true,
      consentWhatsapp: false,
      status: "INTERESTED",
    });

    await tx.orm.public.IssuedCredential.create({
      actorId: b.id,
      subjectDid: sourceDid,
      fullName: "Cliente Fusión B",
      phone: null,
      credHash: `0x${randomBytes(32).toString("hex")}`,
      schemaKey: "peranto.member.v1",
      jwt: "dev.merge.fixture.jwt",
      attesterDid: "did:peranto:paseo:0xfixture",
    });

    // Un pedido en curso para la cuenta origen: debe migrar al confirmar.
    const openNumber = await nextNumber(tx, "order");
    const openOrder = await tx.orm.public.Order.create({
      number: openNumber,
      customerId: b.id,
      fulfillment: "PICKUP",
      status: "REQUESTED",
      subtotalCents: item.priceCents,
      totalCents: item.priceCents,
      notes: "Pedido de prueba del par autoservicio",
    });
    await tx.orm.public.OrderLine.create({
      orderId: openOrder.id,
      itemId: item.id,
      qtyMilli: 1000,
      unitPriceCents: item.priceCents,
      unitCostCents: item.costCents,
    });

    // Un pedido cerrado con reseña, para ver que también migra el historial.
    async function deliveredWithReview(customerId: string, note: string) {
      const number = await nextNumber(tx, "order");
      const order = await tx.orm.public.Order.create({
        number,
        customerId,
        fulfillment: "PICKUP",
        status: "PICKED_UP",
        subtotalCents: item.priceCents,
        totalCents: item.priceCents,
        notes: note,
      });
      await tx.orm.public.OrderLine.create({
        orderId: order.id,
        itemId: item.id,
        qtyMilli: 1000,
        unitPriceCents: item.priceCents,
        unitCostCents: item.costCents,
      });
      await tx.orm.public.ItemReview.create({
        itemId: item.id,
        orderId: order.id,
        customerId,
        rating: 5,
        comment: note,
      });
      return order;
    }
    await deliveredWithReview(a.id, "Reseña de la cuenta destino A");
    await deliveredWithReview(b.id, "Reseña de la cuenta origen B");
    await deliveredWithReview(c.id, "Reseña de la cuenta destino C");
    await deliveredWithReview(d.id, "Reseña de la cuenta origen D");

    return { a, b, c, d, sourceDid };
  });

  // Ventas reales para que la lealtad salga del mes en curso.
  const shiftId = existingShift?.id ?? (await db.transaction((tx) =>
    openShift(tx, { cashierId: adminActor.id, openingFloatCents: 0, note: "Fixtures de fusión" }),
  )).id;

  async function sellTo(customerId: string, pieces: number, label: string) {
    await db.transaction((tx) =>
      sell(tx, {
        cashierId: adminActor.id,
        payMethod: "CASH",
        lines: [{ itemId: item.id, qtyMilli: pieces * 1000 }],
        customerId,
        locationNote: "Permisos nativos de CiGo",
      }).then(() => undefined),
    );
    console.log(`  venta: ${pieces} pieza(s) para ${label}`);
  }

  console.log("Ventas de lealtad:");
  await sellTo(result.a.id, 1, "destino A");
  await sellTo(result.b.id, 2, "origen B");
  await sellTo(result.c.id, 1, "destino C");
  await sellTo(result.d.id, 2, "origen D");

  if (!existingShift) {
    await db.transaction(async (tx) => {
      const shift = await tx.orm.public.CashShift.where({ id: shiftId }).first();
      if (!shift) return;
      const expected = await shiftExpectedCents(tx, shift);
      await closeShift(tx, {
        shiftId,
        cashierId: admin.id,
        countedCents: expected,
        note: "Cierre de fixtures de fusión",
      });
    });
  }

  const stars = await db.orm.public.LoyaltyStamp.where((row) => row.monthKey.eq(monthKey())).all();
  const starsOf = (id: string) =>
    stars.filter((row) => row.actorId === id).reduce((sum, row) => sum + row.stars, 0);

  console.log("");
  console.log("=== Par A · autoservicio (contraseña) ===");
  console.log(`Conserva:  ${EMAILS.a} / ${PASSWORD.a}  (${starsOf(result.a.id)} estrellas)`);
  console.log(`Se integra:${EMAILS.b} / ${PASSWORD.b}  (${starsOf(result.b.id)} estrellas, DID y credencial)`);
  console.log("");
  console.log("=== Par B · administración (CRM) ===");
  console.log(`Conserva:  ${EMAILS.c} / ${PASSWORD.c}  (${starsOf(result.c.id)} estrellas)`);
  console.log(`Se integra:${EMAILS.d} / ${PASSWORD.d}  (${starsOf(result.d.id)} estrellas)`);
  console.log("");
  console.log(`Admin dev: ${adminEmail} / ${adminPassword}`);
  console.log("");
  console.log("La lealtad del mes debe quedar en el MAYOR saldo, no en la suma.");
  console.log("Instrucciones: docs/fusion-cuentas-dev.md");
}

await main();
