import { AppError } from "./errors.ts";
import type { Tx } from "./ledger.ts";
import { cleanSku, skuFromName, uniqueSku } from "./sku.ts";
import { audit } from "./ops.ts";
import { db } from "../prisma/db.ts";

const UNITS = new Set(["KG", "G", "L", "ML", "PZA"]);

export async function ensureOtrosInsumo() {
  const found = await db.orm.public.Item.where({ sku: "OTROS" }).first();
  if (found) return found;
  return db.orm.public.Item.create({
    sku: "OTROS",
    name: "Otros gastos",
    kind: "INSUMO",
    unit: "PZA",
    costCents: 0,
    priceCents: 0,
    minStockMilli: 0,
  });
}

export async function createPurchaseInsumo(
  tx: Tx,
  input: { name: string; unit: string; actorId: string },
) {
  const name = input.name.trim();
  if (name.length < 2) throw new AppError("El nombre usa al menos 2 caracteres");
  if (!UNITS.has(input.unit)) throw new AppError("Unidad inválida");
  const sku = await uniqueSku(tx, cleanSku(skuFromName(name)));
  if (await tx.orm.public.Item.where({ sku }).first()) {
    throw new AppError("Ya hay un insumo con una clave parecida");
  }
  const created = await tx.orm.public.Item.create({
    sku,
    name,
    kind: "INSUMO",
    unit: input.unit as "KG" | "G" | "L" | "ML" | "PZA",
    costCents: 0,
    priceCents: 0,
    minStockMilli: 0,
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "catalog.create",
    entity: "Item",
    entityId: created.id,
    detail: { from: "compras" },
  });
  return created;
}
