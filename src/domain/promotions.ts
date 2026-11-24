import { AppError } from "./errors.ts";
import { discountOf } from "./loyalty.ts";
import type { Tx } from "./ledger.ts";
import type { db } from "../prisma/db.ts";

type DbClient = typeof db;

export type PromotionRow = {
  id: string;
  name: string;
  itemId: string;
  kind: "PERCENT" | "PRICE";
  discountBps: number;
  priceCents: number;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
};

export function promotionLive(row: Pick<PromotionRow, "active" | "startsAt" | "endsAt">, when = new Date()) {
  if (!row.active) return false;
  const t = when.getTime();
  return t >= row.startsAt.getTime() && t < row.endsAt.getTime();
}

export function effectiveUnitPriceCents(
  basePriceCents: number,
  promo: Pick<PromotionRow, "kind" | "discountBps" | "priceCents">,
) {
  if (basePriceCents <= 0) return basePriceCents;
  if (promo.kind === "PRICE") {
    const fixed = Math.max(0, Math.floor(promo.priceCents));
    return Math.min(basePriceCents, fixed);
  }
  const off = discountOf(basePriceCents, promo.discountBps);
  return Math.max(0, basePriceCents - off);
}

export async function activePromotionsByItem(client: DbClient | Tx, when = new Date()): Promise<
  Map<string, PromotionRow & { basePriceCents: number }>
> {
  const rows = await client.orm.public.Promotion.where({ active: true })
    .include("item", (item) => item.select("priceCents", "kind", "active"))
    .all();
  const map = new Map<string, PromotionRow & { basePriceCents: number }>();
  for (const row of rows) {
    if (!promotionLive(row, when)) continue;
    if (!row.item?.active || row.item.kind !== "PRODUCTO") continue;
    const existing = map.get(row.itemId);
    if (existing) {
      const cur = effectiveUnitPriceCents(existing.basePriceCents, existing);
      const next = effectiveUnitPriceCents(row.item.priceCents, row);
      if (next >= cur) continue;
    }
    map.set(row.itemId, {
      id: row.id,
      name: row.name,
      itemId: row.itemId,
      kind: row.kind,
      discountBps: row.discountBps,
      priceCents: row.priceCents,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      active: row.active,
      basePriceCents: row.item.priceCents,
    });
  }
  return map;
}

export function presentPromotion(
  row: PromotionRow & { basePriceCents?: number },
  basePriceCents: number,
  when = new Date(),
) {
  const live = promotionLive(row, when);
  const unitPriceCents = live ? effectiveUnitPriceCents(basePriceCents, row) : basePriceCents;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    discountBps: row.discountBps,
    priceCents: row.priceCents,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    active: row.active,
    live,
    basePriceCents,
    unitPriceCents,
  };
}

export type LivePromotionSummary = ReturnType<typeof presentPromotion> & {
  itemId: string;
  itemName: string;
};

/** Promociones vigentes con nombre de producto (menú y perfil del cliente). */
export async function livePromotionSummaries(client: DbClient, when = new Date()): Promise<LivePromotionSummary[]> {
  const map = await activePromotionsByItem(client, when);
  const rows: LivePromotionSummary[] = [];
  for (const [itemId, promo] of map) {
    const item = await client.orm.public.Item.where({ id: itemId }).select("name", "priceCents", "active", "kind").first();
    if (!item?.active || item.kind !== "PRODUCTO") continue;
    rows.push({
      itemId,
      itemName: item.name,
      ...presentPromotion(promo, item.priceCents, when),
    });
  }
  return rows.sort((a, b) => a.itemName.localeCompare(b.itemName, "es"));
}

export function parsePromotionWindow(startsAt: unknown, endsAt: unknown) {
  const start = startsAt instanceof Date ? startsAt : new Date(String(startsAt ?? ""));
  const end = endsAt instanceof Date ? endsAt : new Date(String(endsAt ?? ""));
  if (Number.isNaN(start.getTime())) throw new AppError("Fecha de inicio inválida");
  if (Number.isNaN(end.getTime())) throw new AppError("Fecha de fin inválida");
  if (end.getTime() <= start.getTime()) throw new AppError("La promoción debe terminar después de empezar");
  return { startsAt: start, endsAt: end };
}
