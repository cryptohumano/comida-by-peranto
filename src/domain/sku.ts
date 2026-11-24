import { AppError } from "./errors.ts";
import type { Tx } from "./ledger.ts";

export function skuFromName(name: string) {
  const clean = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const base = (clean || "ART").slice(0, 12);
  return base.length >= 2 ? base : `${base}1`;
}

export function cleanSku(value: string) {
  const sku = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (sku.length < 2 || sku.length > 16) throw new AppError("La clave usa de 2 a 16 letras o números");
  return sku;
}

export async function uniqueSku(tx: Tx, wanted: string, exceptId?: string) {
  let sku = wanted;
  for (let n = 2; n < 100; n += 1) {
    const found = await tx.orm.public.Item.where({ sku }).first();
    if (!found || found.id === exceptId) return sku;
    sku = `${wanted.slice(0, 12)}${n}`;
  }
  throw new AppError("No quedó una clave libre");
}
