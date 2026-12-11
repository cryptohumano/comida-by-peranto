import { db } from "../prisma/db.ts";
import { AppError } from "./errors.ts";
import type { Tx } from "./ledger.ts";
import { audit } from "./ops.ts";
import { WASTE_REASONS } from "./waste.ts";

export const RESET_WORD = "BORRAR";

export function assertResetWord(value: unknown) {
  if (value !== RESET_WORD) throw new AppError("Escribe BORRAR para eliminar los datos");
}

export async function shopBackup() {
  const [
    actors,
    accounts,
    journalEntries,
    journalLines,
    suppliers,
    items,
    recipes,
    recipeAlternatives,
    purchases,
    purchaseLines,
    batches,
    batchLines,
    shifts,
    sales,
    saleLines,
    wastes,
    credentials,
    stamps,
    redemptions,
    program,
    nodes,
    brand,
    counters,
    auditLog,
    assets,
  ] = await Promise.all([
    db.orm.public.Actor.select("id", "displayName", "email", "did", "address", "role", "status", "createdAt").all(),
    db.orm.public.Account.all(),
    db.orm.public.JournalEntry.all(),
    db.orm.public.JournalLine.all(),
    db.orm.public.Supplier.all(),
    db.orm.public.Item.all(),
    db.orm.public.RecipeLine.all(),
    db.orm.public.RecipeAlternative.all(),
    db.orm.public.Purchase.all(),
    db.orm.public.PurchaseLine.all(),
    db.orm.public.ProductionBatch.all(),
    db.orm.public.ProductionLine.all(),
    db.orm.public.CashShift.all(),
    db.orm.public.Sale.all(),
    db.orm.public.SaleLine.all(),
    db.orm.public.WasteRecord.all(),
    db.orm.public.IssuedCredential.all(),
    db.orm.public.LoyaltyStamp.all(),
    db.orm.public.LoyaltyRedemption.all(),
    db.orm.public.LoyaltyProgram.all(),
    db.orm.public.ShopNode.all(),
    db.orm.public.ShopBrand.all(),
    db.orm.public.Counter.all(),
    db.orm.public.AuditLog.all(),
    db.orm.public.Asset.all(),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    actors,
    accounts,
    journalEntries,
    journalLines,
    suppliers,
    items,
    recipes,
    recipeAlternatives,
    purchases,
    purchaseLines,
    batches,
    batchLines,
    shifts,
    sales,
    saleLines,
    wastes,
    credentials,
    stamps,
    redemptions,
    program,
    nodes,
    brand,
    counters,
    auditLog,
    assets,
  };
}

export async function emptyShop(tx: Tx, actorId: string) {
  await tx.orm.public.Asset.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.LoyaltyRedemption.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.LoyaltyStamp.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.SaleLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Sale.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.CashShift.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.WasteRecord.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.ProductionLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.ProductionBatch.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.PurchaseLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Purchase.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.RecipeAlternative.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.RecipeLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Item.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Supplier.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.JournalLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.JournalEntry.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.IssuedCredential.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.DidChallenge.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.LoginAttempt.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.AuditLog.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Counter.where((row) => row.key.isNotNull()).deleteAll();
  await tx.orm.public.Actor.where({ role: "CLIENTE" }).deleteAll();
  await audit(tx, {
    actorId,
    action: "shop.reset",
    entity: "Shop",
    entityId: "shop",
    detail: { kept: "personal, local, nodos, cuentas contables" },
  });
}

export const RESTORE_WORD = "CARGAR";

type Row = Record<string, unknown>;

export function readShopBackup(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AppError("Ese archivo no es un respaldo del puesto");
  const body = value as Row;
  if (typeof body.exportedAt !== "string" || !Array.isArray(body.items) || !Array.isArray(body.recipes)) {
    throw new AppError("Ese archivo no es un respaldo del puesto");
  }
  return body;
}

function list(body: Row, key: string): Row[] {
  const value = body[key];
  if (!Array.isArray(value)) throw new AppError(`El respaldo no trae ${key}`);
  return value.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new AppError(`El respaldo trae ${key} incompleto`);
    return row as Row;
  });
}

function textOf(row: Row, key: string) {
  const value = row[key];
  if (typeof value !== "string" || !value.trim()) throw new AppError(`El respaldo trae ${key} incompleto`);
  return value;
}

function textOr(row: Row, key: string, fallback = "") {
  const value = row[key];
  return typeof value === "string" ? value : fallback;
}

function textOrNull(row: Row, key: string) {
  const value = row[key];
  return typeof value === "string" && value ? value : null;
}

function intOf(row: Row, key: string) {
  const value = row[key];
  if (typeof value !== "number" || !Number.isInteger(value)) throw new AppError(`El respaldo trae ${key} inválido`);
  return value;
}

function intOr(row: Row, key: string, fallback = 0) {
  const value = row[key];
  return typeof value === "number" && Number.isInteger(value) ? value : fallback;
}

function flag(row: Row, key: string, fallback: boolean) {
  const value = row[key];
  return typeof value === "boolean" ? value : fallback;
}

function when(value: unknown, key: string) {
  const date = value instanceof Date ? value : new Date(typeof value === "string" || typeof value === "number" ? value : "");
  if (Number.isNaN(date.getTime())) throw new AppError(`El respaldo trae ${key} inválido`);
  return date;
}

function whenOrNull(row: Row, key: string) {
  const value = row[key];
  if (value == null || value === "") return null;
  return when(value, key);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], key: string): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  throw new AppError(`El respaldo trae ${key} inválido`);
}

const ITEM_KIND = ["INSUMO", "PRODUCTO"] as const;
const ITEM_UNIT = ["KG", "G", "L", "ML", "PZA"] as const;
const PURCHASE_STATUS = ["DRAFT", "ORDERED", "RECEIVED", "CANCELLED"] as const;
const PAY_WITH = ["CAJA", "BANCO", "CREDITO"] as const;
const SHIFT_STATUS = ["OPEN", "CLOSED"] as const;
const SALE_STATUS = ["PAID", "VOID"] as const;
const PAY_METHOD = ["CASH", "CARD", "TRANSFER"] as const;
const WASTE_REASON = WASTE_REASONS;
const SOURCE_TYPE = ["OPENING", "PURCHASE", "PRODUCTION", "SALE", "WASTE", "MANUAL", "SHIFT", "PAYMENT", "FINANCE", "ASSET_PURCHASE", "DEPRECIATION", "ASSET_DISPOSAL"] as const;
const ACCOUNT_KIND = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

async function clearOperations(tx: Tx) {
  await tx.orm.public.Asset.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.LoyaltyRedemption.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.LoyaltyStamp.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.SaleLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Sale.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.CashShift.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.WasteRecord.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.ProductionLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.ProductionBatch.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.PurchaseLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Purchase.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.RecipeAlternative.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.RecipeLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Item.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Supplier.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.JournalLine.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.JournalEntry.where((row) => row.id.isNotNull()).deleteAll();
  await tx.orm.public.Counter.where((row) => row.key.isNotNull()).deleteAll();
}

export async function restoreShop(tx: Tx, actorId: string, backup: Row) {
  const items = list(backup, "items");
  const recipes = list(backup, "recipes");
  const recipeAlternatives = list(backup, "recipeAlternatives");
  const suppliers = list(backup, "suppliers");
  const accounts = list(backup, "accounts");
  const actors = list(backup, "actors");
  const purchases = list(backup, "purchases");
  const purchaseLines = list(backup, "purchaseLines");
  const batches = list(backup, "batches");
  const batchLines = list(backup, "batchLines");
  const shifts = list(backup, "shifts");
  const sales = list(backup, "sales");
  const saleLines = list(backup, "saleLines");
  const wastes = list(backup, "wastes");
  const journalEntries = list(backup, "journalEntries");
  const journalLines = list(backup, "journalLines");
  const counters = list(backup, "counters");
  const assets = list(backup, "assets");

  const staff = await tx.orm.public.Actor.select("id", "email").all();
  const staffByEmail = new Map(staff.flatMap((row) => (row.email ? [[row.email, row.id] as const] : [])));
  const actorOf = (id: unknown) => {
    const source = actors.find((row) => row.id === id);
    const email = typeof source?.email === "string" ? source.email : "";
    return (email && staffByEmail.get(email)) || actorId;
  };
  const customerOf = (id: unknown) => {
    if (typeof id !== "string" || !id) return null;
    const source = actors.find((row) => row.id === id);
    const email = typeof source?.email === "string" ? source.email : "";
    return email ? staffByEmail.get(email) ?? null : null;
  };

  await clearOperations(tx);

  const existingAccounts = await tx.orm.public.Account.select("id", "code", "systemKey").all();
  const accountByCode = new Map(existingAccounts.map((row) => [row.code, row.id]));
  const accountByKey = new Map(existingAccounts.flatMap((row) => (row.systemKey ? [[row.systemKey, row.id] as const] : [])));
  for (const account of accounts) {
    const code = textOf(account, "code");
    const systemKey = textOrNull(account, "systemKey");
    if (accountByCode.has(code)) continue;
    if (systemKey && accountByKey.has(systemKey)) {
      accountByCode.set(code, accountByKey.get(systemKey)!);
      continue;
    }
    const created = await tx.orm.public.Account.create({
      code,
      name: textOr(account, "name", code),
      kind: oneOf(account.kind, ACCOUNT_KIND, "kind"),
      systemKey,
      active: flag(account, "active", true),
    });
    accountByCode.set(code, created.id);
    if (systemKey) accountByKey.set(systemKey, created.id);
  }
  const accountOf = (id: unknown) => {
    const source = accounts.find((row) => row.id === id);
    const code = typeof source?.code === "string" ? source.code : "";
    const mapped = code ? accountByCode.get(code) : undefined;
    if (!mapped) throw new AppError("El respaldo trae un movimiento de una cuenta que aquí no existe");
    return mapped;
  };

  for (const supplier of suppliers) {
    await tx.orm.public.Supplier.create({
      id: textOf(supplier, "id"),
      name: textOf(supplier, "name"),
      rfc: textOrNull(supplier, "rfc"),
      phone: textOrNull(supplier, "phone"),
      notes: textOrNull(supplier, "notes"),
      active: flag(supplier, "active", true),
      createdAt: when(supplier.createdAt, "createdAt"),
    });
  }

  for (const item of items) {
    await tx.orm.public.Item.create({
      id: textOf(item, "id"),
      sku: textOf(item, "sku"),
      name: textOf(item, "name"),
      description: textOr(item, "description"),
      portion: textOr(item, "portion"),
      kcal: intOr(item, "kcal"),
      proteinDg: intOr(item, "proteinDg"),
      fatDg: intOr(item, "fatDg"),
      carbsDg: intOr(item, "carbsDg"),
      sodiumMg: intOr(item, "sodiumMg"),
      allergens: textOr(item, "allergens"),
      kind: oneOf(item.kind, ITEM_KIND, "kind"),
      unit: oneOf(item.unit, ITEM_UNIT, "unit"),
      costCents: intOr(item, "costCents"),
      priceCents: intOr(item, "priceCents"),
      deliveryPriceCents: intOr(item, "deliveryPriceCents"),
      uberPriceCents: intOr(item, "uberPriceCents"),
      stockMilli: intOr(item, "stockMilli"),
      minStockMilli: intOr(item, "minStockMilli"),
      active: flag(item, "active", true),
      publicVisible: flag(item, "publicVisible", true),
      seasonal: flag(item, "seasonal", false),
      eventOnly: flag(item, "eventOnly", false),
      component: flag(item, "component", false),
      sortOrder: intOr(item, "sortOrder"),
      imageData: textOrNull(item, "imageData"),
      imageRev: intOr(item, "imageRev"),
      createdAt: when(item.createdAt, "createdAt"),
    });
  }

  for (const recipe of recipes) {
    await tx.orm.public.RecipeLine.create({
      id: textOf(recipe, "id"),
      productId: textOf(recipe, "productId"),
      ingredientId: textOf(recipe, "ingredientId"),
      qtyMilli: intOf(recipe, "qtyMilli"),
    });
  }

  for (const alternative of recipeAlternatives) {
    await tx.orm.public.RecipeAlternative.create({
      id: textOf(alternative, "id"),
      recipeLineId: textOf(alternative, "recipeLineId"),
      ingredientId: textOf(alternative, "ingredientId"),
      sortOrder: intOf(alternative, "sortOrder"),
    });
  }

  for (const purchase of purchases) {
    await tx.orm.public.Purchase.create({
      id: textOf(purchase, "id"),
      number: intOf(purchase, "number"),
      supplierId: textOf(purchase, "supplierId"),
      status: oneOf(purchase.status, PURCHASE_STATUS, "status"),
      payWith: oneOf(purchase.payWith, PAY_WITH, "payWith"),
      note: textOrNull(purchase, "note"),
      orderedAt: when(purchase.orderedAt, "orderedAt"),
      receivedAt: whenOrNull(purchase, "receivedAt"),
      createdById: actorOf(purchase.createdById),
    });
  }

  for (const line of purchaseLines) {
    await tx.orm.public.PurchaseLine.create({
      id: textOf(line, "id"),
      purchaseId: textOf(line, "purchaseId"),
      itemId: textOf(line, "itemId"),
      description: textOrNull(line, "description"),
      qtyMilli: intOf(line, "qtyMilli"),
      unitCostCents: intOf(line, "unitCostCents"),
      valueCents: intOr(line, "valueCents"),
    });
  }

  for (const batch of batches) {
    await tx.orm.public.ProductionBatch.create({
      id: textOf(batch, "id"),
      number: intOf(batch, "number"),
      productId: textOf(batch, "productId"),
      qtyMilli: intOf(batch, "qtyMilli"),
      note: textOrNull(batch, "note"),
      createdById: actorOf(batch.createdById),
      createdAt: when(batch.createdAt, "createdAt"),
    });
  }

  for (const line of batchLines) {
    await tx.orm.public.ProductionLine.create({
      id: textOf(line, "id"),
      batchId: textOf(line, "batchId"),
      itemId: textOf(line, "itemId"),
      qtyMilli: intOf(line, "qtyMilli"),
      unitCostCents: intOf(line, "unitCostCents"),
    });
  }

  for (const shift of shifts) {
    await tx.orm.public.CashShift.create({
      id: textOf(shift, "id"),
      cashierId: actorOf(shift.cashierId),
      status: oneOf(shift.status, SHIFT_STATUS, "status"),
      openingFloatCents: intOr(shift, "openingFloatCents"),
      expectedCents: intOr(shift, "expectedCents", 0) || null,
      countedCents: intOr(shift, "countedCents", 0) || null,
      note: textOrNull(shift, "note"),
      openedAt: when(shift.openedAt, "openedAt"),
      closedAt: whenOrNull(shift, "closedAt"),
    });
  }

  for (const sale of sales) {
    await tx.orm.public.Sale.create({
      id: textOf(sale, "id"),
      number: intOf(sale, "number"),
      shiftId: textOrNull(sale, "shiftId"),
      cashierId: actorOf(sale.cashierId),
      customerId: customerOf(sale.customerId),
      status: oneOf(sale.status, SALE_STATUS, "status"),
      payMethod: oneOf(sale.payMethod, PAY_METHOD, "payMethod"),
      totalCents: intOf(sale, "totalCents"),
      discountCents: intOr(sale, "discountCents"),
      latitude: typeof sale.latitude === "number" ? sale.latitude : null,
      longitude: typeof sale.longitude === "number" ? sale.longitude : null,
      accuracyMeters: typeof sale.accuracyMeters === "number" && Number.isInteger(sale.accuracyMeters) ? sale.accuracyMeters : null,
      locationNote: textOrNull(sale, "locationNote"),
      createdAt: when(sale.createdAt, "createdAt"),
      voidedAt: whenOrNull(sale, "voidedAt"),
      voidedById: customerOf(sale.voidedById),
      voidReason: textOrNull(sale, "voidReason"),
    });
  }

  for (const line of saleLines) {
    await tx.orm.public.SaleLine.create({
      id: textOf(line, "id"),
      saleId: textOf(line, "saleId"),
      itemId: textOf(line, "itemId"),
      qtyMilli: intOf(line, "qtyMilli"),
      unitPriceCents: intOf(line, "unitPriceCents"),
      unitCostCents: intOf(line, "unitCostCents"),
    });
  }

  for (const waste of wastes) {
    await tx.orm.public.WasteRecord.create({
      id: textOf(waste, "id"),
      number: intOf(waste, "number"),
      itemId: textOf(waste, "itemId"),
      qtyMilli: intOf(waste, "qtyMilli"),
      unitCostCents: intOf(waste, "unitCostCents"),
      reason: oneOf(waste.reason, WASTE_REASON, "reason"),
      note: textOrNull(waste, "note"),
      createdById: actorOf(waste.createdById),
      createdAt: when(waste.createdAt, "createdAt"),
    });
  }

  const entryIds = new Set(journalEntries.map((entry) => textOf(entry, "id")));
  for (const entry of [...journalEntries].sort((a, b) => intOf(a, "number") - intOf(b, "number"))) {
    const reversesId = textOrNull(entry, "reversesId");
    await tx.orm.public.JournalEntry.create({
      id: textOf(entry, "id"),
      number: intOf(entry, "number"),
      postedAt: when(entry.postedAt, "postedAt"),
      description: textOr(entry, "description", "Movimiento"),
      sourceType: oneOf(entry.sourceType, SOURCE_TYPE, "sourceType"),
      sourceId: textOrNull(entry, "sourceId"),
      createdById: actorOf(entry.createdById),
      reversesId: reversesId && entryIds.has(reversesId) ? reversesId : null,
    });
  }

  for (const line of journalLines) {
    await tx.orm.public.JournalLine.create({
      id: textOf(line, "id"),
      entryId: textOf(line, "entryId"),
      accountId: accountOf(line.accountId),
      debit: intOr(line, "debit"),
      credit: intOr(line, "credit"),
      memo: textOrNull(line, "memo"),
    });
  }

  for (const counter of counters) {
    await tx.orm.public.Counter.create({
      key: textOf(counter, "key"),
      value: intOf(counter, "value"),
    });
  }

  const assetEntryIds = new Set(journalEntries.map((entry) => textOf(entry, "id")));
  for (const asset of assets) {
    const entryId = textOrNull(asset, "journalEntryId");
    await tx.orm.public.Asset.create({
      id: textOf(asset, "id"),
      name: textOr(asset, "name", "Equipo"),
      category: textOr(asset, "category", "OTRO"),
      costCents: intOf(asset, "costCents"),
      freightCents: intOr(asset, "freightCents"),
      acquiredAt: when(asset.acquiredAt, "acquiredAt"),
      usefulLifeMonths: intOr(asset, "usefulLifeMonths", 12),
      salvageCents: intOr(asset, "salvageCents"),
      status: oneOf(asset.status, ["ACTIVE", "DISPOSED"] as const, "status"),
      fundedBy: oneOf(asset.fundedBy, ["CAPITAL", "CAJA", "BANCO"] as const, "fundedBy"),
      note: textOrNull(asset, "note"),
      journalEntryId: entryId && assetEntryIds.has(entryId) ? entryId : null,
      createdById: actorOf(asset.createdById),
      createdAt: when(asset.createdAt, "createdAt"),
      disposedAt: whenOrNull(asset, "disposedAt"),
      disposalNote: textOrNull(asset, "disposalNote"),
    });
  }

  await audit(tx, {
    actorId,
    action: "shop.restore",
    entity: "Shop",
    entityId: "shop",
    detail: { items: items.length, recipes: recipes.length, purchases: purchases.length, sales: sales.length },
  });
  return { items: items.length, recipes: recipes.length, purchases: purchases.length, sales: sales.length };
}
