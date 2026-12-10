import type { db } from "../prisma/db.ts";
import { ACCESS_ACTIONS, maskIp } from "./access.ts";

type DbClient = typeof db;

const ACCESS_ACTION_SET = new Set<string>(ACCESS_ACTIONS);

function maskAccessDetail(action: string, detail: string | null): string | null {
  if (!detail || !ACCESS_ACTION_SET.has(action)) return detail;
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && typeof parsed.ip === "string") {
      return JSON.stringify({ ...parsed, ip: maskIp(parsed.ip) });
    }
  } catch {
    /* deja el detalle como estaba */
  }
  return detail;
}

const CATEGORY_ACTIONS: Record<string, string[]> = {
  todo: [],
  horno: ["production.run", "waste.record"],
  compras: ["purchase.create", "purchase.update", "purchase.receive", "purchase.cancel", "supplier.create", "supplier.pay"],
  ventas: ["sale.pay", "sale.void"],
  caja: ["shift.open", "shift.close", "cash.fund", "cash.withdraw", "cash.withdraw_profit", "cash.expense", "cash.income", "cash.transfer", "cash.undo"],
  catalogo: ["catalog.create", "catalog.update", "catalog.delete", "catalog.recipe", "promotion.create", "promotion.update", "promotion.delete"],
  personal: ["user.create", "user.update", "user.promote", "user.delete", "auth.did", "auth.link", "auth.cigo", "auth.google.link", "auth.google.create", "auth.password.change", "auth.password.create", "auth.login", "auth.logout", "auth.login.failed", "auth.session.expired", "auth.sessions.revoked", "access.ip.view"],
  sistema: ["shop.reset", "shop.restore", "shop.profile", "loyalty.update", "ledger.post", "issuer.credential", "issuer.revoke", "issuer.node", "issuer.brand", "customer.enroll"],
};

export function auditCategoryActions(category: string) {
  return CATEGORY_ACTIONS[category] ?? CATEGORY_ACTIONS.todo;
}

export async function listAuditEvents(
  client: DbClient,
  input: { category: string; limit: number; offset: number },
) {
  const actions = auditCategoryActions(input.category);
  const base = actions.length
    ? client.orm.public.AuditLog.where((event) => event.action.in(actions))
    : client.orm.public.AuditLog;
  const totalRow = await base.aggregate((agg) => ({ n: agg.count() }));
  const total = totalRow.n ?? 0;
  const slice = await base.orderBy((event) => event.createdAt.desc()).limit(input.limit).offset(input.offset).all();
  const actors = await client.orm.public.Actor.select("id", "displayName").all();
  const names = new Map(actors.map((row) => [row.id, row.displayName]));
  return {
    events: slice.map((event) => ({
      id: event.id,
      action: event.action,
      entity: event.entity,
      entityId: event.entityId,
      detail: maskAccessDetail(event.action, event.detail),
      createdAt: event.createdAt,
      actorName: event.actorId ? names.get(event.actorId) ?? "—" : "Sistema",
    })),
    total,
    hasMore: input.offset + input.limit < total,
  };
}

export async function reconcileItemStock(client: DbClient, itemId: string) {
  const item = await client.orm.public.Item.where({ id: itemId }).first();
  if (!item) return null;

  const purchaseLines = await client.orm.public.PurchaseLine.where({ itemId })
    .include("purchase", (purchase) => purchase.select("status"))
    .all();
  const receivedMilli = purchaseLines
    .filter((line) => line.purchase?.status === "RECEIVED")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const prodOut = await client.orm.public.ProductionLine.where({ itemId })
    .include("batch", (batch) => batch.select("number", "createdAt"))
    .all();
  const prodOutMilli = prodOut.reduce((sum, line) => sum + line.qtyMilli, 0);

  const prodIn = await client.orm.public.ProductionBatch.where({ productId: itemId }).all();
  const prodInMilli = prodIn.reduce((sum, batch) => sum + batch.qtyMilli, 0);

  const wastes = await client.orm.public.WasteRecord.where({ itemId }).all();
  const wasteMilli = wastes.reduce((sum, row) => sum + row.qtyMilli, 0);

  const saleLines = await client.orm.public.SaleLine.where({ itemId })
    .include("sale", (sale) => sale.select("status"))
    .all();
  const soldMilli = saleLines
    .filter((line) => line.sale?.status === "PAID")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const voidedMilli = saleLines
    .filter((line) => line.sale?.status === "VOID")
    .reduce((sum, line) => sum + line.qtyMilli, 0);

  const inflow = receivedMilli + prodInMilli;
  const outflow = prodOutMilli + wasteMilli + soldMilli;
  const gapMilli = inflow - outflow - item.stockMilli;

  const consumptionRows = prodOut
    .map((line) => ({
      batchNumber: line.batch?.number ?? 0,
      at: line.batch?.createdAt ?? null,
      qtyMilli: line.qtyMilli,
    }))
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
