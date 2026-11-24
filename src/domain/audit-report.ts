import type { db } from "../prisma/db.ts";

type DbClient = typeof db;

const CATEGORY_ACTIONS: Record<string, string[]> = {
  todo: [],
  horno: ["production.run", "waste.record"],
  compras: ["purchase.create", "purchase.update", "purchase.receive", "purchase.cancel", "supplier.create", "supplier.pay"],
  ventas: ["sale.pay", "sale.void"],
  caja: ["shift.open", "shift.close", "cash.fund", "cash.withdraw", "cash.expense", "cash.income", "cash.undo"],
  catalogo: ["catalog.create", "catalog.update", "catalog.delete", "catalog.recipe", "promotion.create", "promotion.update", "promotion.delete"],
  personal: ["user.create", "user.update", "user.promote", "user.delete", "auth.did", "auth.link", "auth.cigo"],
  sistema: ["shop.reset", "shop.restore", "shop.profile", "loyalty.update", "ledger.post", "issuer.credential", "issuer.revoke", "issuer.node", "issuer.brand", "customer.enroll"],
};

export function auditCategoryActions(category: string) {
  return CATEGORY_ACTIONS[category] ?? CATEGORY_ACTIONS.todo;
}

export async function listAuditEvents(
  client: DbClient,
  input: { category: string; limit: number; offset: number },
) {
  const poolSize = Math.min(800, input.limit + input.offset + 200);
  const pool = await client.orm.public.AuditLog.orderBy((event) => event.createdAt.desc()).limit(poolSize).all();
  const actions = auditCategoryActions(input.category);
  const filtered = actions.length === 0 ? pool : pool.filter((event) => actions.includes(event.action));
  const slice = filtered.slice(input.offset, input.offset + input.limit);
  const actorIds = [...new Set(slice.map((event) => event.actorId).filter(Boolean))] as string[];
  const actors = (
    await Promise.all(actorIds.map((id) => client.orm.public.Actor.where({ id }).select("id", "displayName").first()))
  ).filter((row): row is NonNullable<typeof row> => !!row);
  const names = new Map(actors.map((row) => [row.id, row.displayName]));
  return {
    events: slice.map((event) => ({
      id: event.id,
      action: event.action,
      entity: event.entity,
      entityId: event.entityId,
      detail: event.detail,
      createdAt: event.createdAt,
      actorName: event.actorId ? names.get(event.actorId) ?? "—" : "Sistema",
    })),
    total: filtered.length,
    hasMore: input.offset + input.limit < filtered.length,
  };
}

export async function reconcileItemStock(client: DbClient, itemId: string) {
  const item = await client.orm.public.Item.where({ id: itemId }).first();
  if (!item) return null;

  const purchaseLines = await client.orm.public.PurchaseLine.where({ itemId }).all();
  const purchases = await Promise.all(
    [...new Set(purchaseLines.map((line) => line.purchaseId))].map((id) =>
      client.orm.public.Purchase.where({ id }).first(),
    ),
  );
  const purchaseById = new Map(purchases.filter(Boolean).map((p) => [p!.id, p!]));
  const receivedMilli = purchaseLines
    .filter((line) => purchaseById.get(line.purchaseId)?.status === "RECEIVED")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const prodOut = await client.orm.public.ProductionLine.where({ itemId }).all();
  const prodOutMilli = prodOut.reduce((sum, line) => sum + line.qtyMilli, 0);

  const prodIn = await client.orm.public.ProductionBatch.where({ productId: itemId }).all();
  const prodInMilli = prodIn.reduce((sum, batch) => sum + batch.qtyMilli, 0);

  const wastes = await client.orm.public.WasteRecord.where({ itemId }).all();
  const wasteMilli = wastes.reduce((sum, row) => sum + row.qtyMilli, 0);

  const saleLines = await client.orm.public.SaleLine.where({ itemId }).all();
  const sales = await Promise.all(
    [...new Set(saleLines.map((line) => line.saleId))].map((id) => client.orm.public.Sale.where({ id }).first()),
  );
  const saleById = new Map(sales.filter(Boolean).map((s) => [s!.id, s!]));
  const soldMilli = saleLines
    .filter((line) => saleById.get(line.saleId)?.status === "PAID")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const voidedMilli = saleLines
    .filter((line) => saleById.get(line.saleId)?.status === "VOID")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const inflow = receivedMilli + prodInMilli;
  const outflow = prodOutMilli + wasteMilli + soldMilli;
  const gapMilli = inflow - outflow - item.stockMilli;

  const batchIds = [...new Set(prodOut.map((line) => line.batchId))];
  const batches = await Promise.all(batchIds.map((id) => client.orm.public.ProductionBatch.where({ id }).first()));
  const batchById = new Map(batches.filter(Boolean).map((b) => [b!.id, b!]));

  const consumptionRows = prodOut
    .map((line) => {
      const batch = batchById.get(line.batchId);
      return {
        batchNumber: batch?.number ?? 0,
        at: batch?.createdAt ?? null,
        qtyMilli: line.qtyMilli,
      };
    })
    .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
    .slice(0, 25);

  return {
    item: {
      id: item.id,
      sku: item.sku,
      name: item.name,
      kind: item.kind,
      unit: item.unit,
      stockMilli: item.stockMilli,
    },
    receivedMilli,
    prodInMilli,
    prodOutMilli,
    wasteMilli,
    soldMilli,
    voidedMilli,
    inflowMilli: inflow,
    outflowMilli: outflow,
    gapMilli,
    balanced: gapMilli === 0,
    recentConsumption: consumptionRows,
    recentWaste: wastes
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 10)
      .map((row) => ({
        number: row.number,
        reason: row.reason,
        qtyMilli: row.qtyMilli,
        createdAt: row.createdAt,
        note: row.note,
      })),
  };
}
