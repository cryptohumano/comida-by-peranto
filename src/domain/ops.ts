import { AppError } from "./errors.ts";
import { accountBalance, nextNumber, postJournal, type SystemKey, type Tx } from "./ledger.ts";
import { WASTE_LABELS, type WasteReason } from "./waste.ts";
import { commitLoyalty, planLoyalty, releaseLoyalty } from "./loyalty.ts";
import { blendCost, lineValue } from "./money.ts";
import { activePromotionsByItem, effectiveUnitPriceCents } from "./promotions.ts";

type ActorId = string;

function businessDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export async function audit(
  tx: Tx,
  input: {
    actorId: string;
    action: string;
    entity: string;
    entityId?: string;
    detail?: unknown;
  },
) {
  await tx.orm.public.AuditLog.create({
    actorId: input.actorId,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId ?? null,
    detail: input.detail === undefined ? null : JSON.stringify(input.detail),
  });
}

async function lockItem(tx: Tx, id: string) {
  const item = await tx.orm.public.Item.where({ id }).forUpdate().first();
  if (!item || !item.active) throw new AppError("Artículo no disponible");
  return item;
}

function consume(
  item: { id: string; name: string; stockMilli: number; costCents: number },
  qtyMilli: number,
) {
  if (qtyMilli <= 0) throw new AppError("La cantidad debe ser mayor a cero");
  if (item.stockMilli < qtyMilli) {
    throw new AppError(`Stock insuficiente de ${item.name}`);
  }
  return {
    stockMilli: item.stockMilli - qtyMilli,
    value: lineValue(qtyMilli, item.costCents),
  };
}

export async function receivePurchase(tx: Tx, purchaseId: string, actorId: ActorId) {
  const purchase = await tx.orm.public.Purchase.where({ id: purchaseId }).forUpdate().first();
  if (!purchase) throw new AppError("Compra no encontrada", 404);
  if (purchase.status === "RECEIVED") throw new AppError("La compra ya fue recibida");
  if (purchase.status === "CANCELLED") throw new AppError("La compra está cancelada");
  const lines = await tx.orm.public.PurchaseLine.where({ purchaseId }).all();
  if (!lines.length) throw new AppError("La compra no tiene líneas");

  // Defensivo: although the API rejects duplicates, older purchases may have them.
  const grouped = new Map<string, { qtyMilli: number; value: number }>();
  for (const line of lines) {
    const value = line.valueCents > 0 ? line.valueCents : lineValue(line.qtyMilli, line.unitCostCents);
    const previous = grouped.get(line.itemId) ?? { qtyMilli: 0, value: 0 };
    grouped.set(line.itemId, { qtyMilli: previous.qtyMilli + line.qtyMilli, value: previous.value + value });
  }

  let total = 0;
  const valued: { id: string; stockMilli: number; costCents: number; qtyMilli: number; value: number }[] = [];
  const ordered = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [itemId, line] of ordered) {
    const item = await lockItem(tx, itemId);
    if (item.kind !== "INSUMO") throw new AppError(`${item.name} no es un insumo`);
    if (line.value <= 0 || line.qtyMilli <= 0) throw new AppError(`Línea inválida en ${item.name}`);
    total += line.value;
    valued.push({ id: item.id, stockMilli: item.stockMilli, costCents: item.costCents, qtyMilli: line.qtyMilli, value: line.value });
  }

  const creditKey: SystemKey =
    purchase.payWith === "CAJA" ? "CAJA" : purchase.payWith === "BANCO" ? "BANCO" : "CXP";
  if (creditKey !== "CXP") {
    const available = await accountBalance(tx, creditKey);
    if (available < total) {
      const place = creditKey === "CAJA" ? "caja" : "el banco";
      throw new AppError(`En ${place} hay ${pesos(available)} y esta compra son ${pesos(total)}. Mete la diferencia o márcala a crédito.`);
    }
  }
  for (const row of valued) {
    await tx.orm.public.Item.where({ id: row.id }).update({
      stockMilli: row.stockMilli + row.qtyMilli,
      costCents: blendCost(row.stockMilli, row.costCents, row.qtyMilli, row.value),
    });
  }
  const entry = await postJournal(tx, {
    description: `Recepción de compra #${purchase.number}`,
    sourceType: "PURCHASE",
    sourceId: purchase.id,
    createdById: actorId,
    shiftId: await openShiftIdFor(tx, actorId),
    lines: [
      { systemKey: "INV_INSUMOS", debit: total },
      { systemKey: creditKey, credit: total },
    ],
  });
  await tx.orm.public.Purchase.where({ id: purchase.id }).update({
    status: "RECEIVED",
    receivedAt: new Date(),
  });
  await audit(tx, {
    actorId,
    action: "purchase.receive",
    entity: "Purchase",
    entityId: purchase.id,
    detail: { total, journal: entry.number },
  });
  return { total, journalNumber: entry.number };
}

function pesos(cents: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

const UNIT_SHORT: Record<string, string> = { PZA: "pza", KG: "kg", G: "g", L: "L", ML: "ml" };

function formatStock(milli: number, unit: string) {
  const amount = milli / 1000;
  const shown =
    unit === "PZA"
      ? String(Math.round(amount))
      : new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 }).format(amount);
  return `${shown} ${UNIT_SHORT[unit] ?? unit}`;
}

export async function produce(
  tx: Tx,
  input: { productId: string; qtyMilli: number; actorId: ActorId; note?: string },
) {
  if (input.qtyMilli <= 0 || input.qtyMilli % 1000 !== 0) {
    throw new AppError("La producción se registra en piezas enteras");
  }
  const units = input.qtyMilli / 1000;
  const product = await lockItem(tx, input.productId);
  if (product.kind !== "PRODUCTO") throw new AppError("Solo se producen productos terminados");
  const recipe = await tx.orm.public.RecipeLine.where({ productId: product.id }).all();
  if (!recipe.length) throw new AppError("El producto no tiene receta");

  const needs = recipe
    .map((line) => ({ itemId: line.ingredientId, qtyMilli: line.qtyMilli * units }))
    .sort((a, b) => a.itemId.localeCompare(b.itemId));

  const staged: { ingredient: Awaited<ReturnType<typeof lockItem>>; qtyMilli: number }[] = [];
  const shortages: string[] = [];
  for (const need of needs) {
    const ingredient = await lockItem(tx, need.itemId);
    staged.push({ ingredient, qtyMilli: need.qtyMilli });
    if (ingredient.stockMilli < need.qtyMilli) {
      shortages.push(
        `${ingredient.name} (hay ${formatStock(ingredient.stockMilli, ingredient.unit)}, se necesitan ${formatStock(need.qtyMilli, ingredient.unit)})`,
      );
    }
  }
  if (shortages.length) {
    const head =
      units === 1 ? "No alcanza el inventario para hornear 1 pieza" : `No alcanza el inventario para ${units} piezas`;
    throw new AppError(`${head}: ${shortages.join("; ")}`);
  }

  let cost = 0;
  const consumptions: { itemId: string; qtyMilli: number; unitCostCents: number }[] = [];
  for (const { ingredient, qtyMilli } of staged) {
    const taken = consume(ingredient, qtyMilli);
    cost += taken.value;
    await tx.orm.public.Item.where({ id: ingredient.id }).update({ stockMilli: taken.stockMilli });
    consumptions.push({
      itemId: ingredient.id,
      qtyMilli,
      unitCostCents: ingredient.costCents,
    });
  }

  await tx.orm.public.Item.where({ id: product.id }).update({
    stockMilli: product.stockMilli + input.qtyMilli,
    costCents: blendCost(product.stockMilli, product.costCents, input.qtyMilli, cost),
  });
  const number = await nextNumber(tx, "production");
  const batch = await tx.orm.public.ProductionBatch.create({
    number,
    productId: product.id,
    qtyMilli: input.qtyMilli,
    createdById: input.actorId,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  });
  for (const line of consumptions) {
    await tx.orm.public.ProductionLine.create({ batchId: batch.id, ...line });
  }
  if (cost > 0) {
    await postJournal(tx, {
      description: `Producción #${number} ${product.name}`,
      sourceType: "PRODUCTION",
      sourceId: batch.id,
      createdById: input.actorId,
      lines: [
        { systemKey: "INV_PT", debit: cost },
        { systemKey: "INV_INSUMOS", credit: cost },
      ],
    });
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "production.run",
    entity: "ProductionBatch",
    entityId: batch.id,
    detail: { qtyMilli: input.qtyMilli, cost },
  });
  return { id: batch.id, number, cost };
}

export async function recordWaste(
  tx: Tx,
  input: {
    itemId: string;
    qtyMilli: number;
    reason: WasteReason;
    note?: string;
    actorId: ActorId;
  },
) {
  const item = await lockItem(tx, input.itemId);
  const taken = consume(item, input.qtyMilli);
  await tx.orm.public.Item.where({ id: item.id }).update({ stockMilli: taken.stockMilli });
  const number = await nextNumber(tx, "waste");
  const record = await tx.orm.public.WasteRecord.create({
    number,
    itemId: item.id,
    qtyMilli: input.qtyMilli,
    unitCostCents: item.costCents,
    reason: input.reason,
    createdById: input.actorId,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  });
  if (taken.value > 0) {
    const credit: SystemKey = item.kind === "PRODUCTO" ? "INV_PT" : "INV_INSUMOS";
    await postJournal(tx, {
      description: `Merma #${number} (${WASTE_LABELS[input.reason]}) ${item.name}`,
      sourceType: "WASTE",
      sourceId: record.id,
      createdById: input.actorId,
      lines: [
        { systemKey: "MERMA", debit: taken.value },
        { systemKey: credit, credit: taken.value },
      ],
    });
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "waste.record",
    entity: "WasteRecord",
    entityId: record.id,
    detail: { qtyMilli: input.qtyMilli, value: taken.value, reason: input.reason },
  });
  return { id: record.id, number, value: taken.value };
}

export async function openShiftIdFor(tx: Tx, actorId: ActorId): Promise<string | null> {
  const shift = await tx.orm.public.CashShift.where({ cashierId: actorId, status: "OPEN" }).first();
  return shift?.id ?? null;
}

export async function openShift(
  tx: Tx,
  input: { cashierId: ActorId; openingFloatCents: number; note?: string },
) {
  if (input.openingFloatCents < 0) throw new AppError("El fondo inicial no puede ser negativo");
  const existing = await tx.orm.public.CashShift.where({
    cashierId: input.cashierId,
    status: "OPEN",
  }).first();
  if (existing) throw new AppError("Ya hay un turno abierto");
  const shift = await tx.orm.public.CashShift.create({
    cashierId: input.cashierId,
    status: "OPEN",
    openingFloatCents: input.openingFloatCents,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  });
  await audit(tx, {
    actorId: input.cashierId,
    action: "shift.open",
    entity: "CashShift",
    entityId: shift.id,
    detail: { openingFloatCents: input.openingFloatCents },
  });
  return shift;
}

export async function closeShift(
  tx: Tx,
  input: { shiftId: string; cashierId: ActorId; countedCents: number; note?: string },
) {
  if (input.countedCents < 0) throw new AppError("El conteo no puede ser negativo");
  const shift = await tx.orm.public.CashShift.where({ id: input.shiftId }).forUpdate().first();
  if (!shift || shift.status !== "OPEN") throw new AppError("El turno no está abierto");
  if (shift.cashierId !== input.cashierId) throw new AppError("El turno es de otra persona", 403);
  // El esperado es del turno, no el saldo global de CAJA (que incluye capital y turnos anteriores).
  const caja = await tx.orm.public.Account.where({ systemKey: "CAJA" }).first();
  if (!caja) throw new AppError("Falta la cuenta de caja");
  const entries = await tx.orm.public.JournalEntry.where({ shiftId: shift.id }).select("id").all();
  let cashIn = 0;
  let cashOut = 0;
  for (const entry of entries) {
    const lines = await tx.orm.public.JournalLine.where({ entryId: entry.id, accountId: caja.id }).all();
    cashIn += lines.reduce((sum, line) => sum + line.debit, 0);
    cashOut += lines.reduce((sum, line) => sum + line.credit, 0);
  }
  const expected = shift.openingFloatCents + cashIn - cashOut;
  const difference = input.countedCents - expected;
  if (difference > 0) {
    await postJournal(tx, {
      description: "Sobrante de caja al cierre",
      sourceType: "SHIFT",
      sourceId: shift.id,
      shiftId: shift.id,
      createdById: input.cashierId,
      lines: [
        { systemKey: "CAJA", debit: difference },
        { systemKey: "SOBRANTE", credit: difference },
      ],
    });
  } else if (difference < 0) {
    await postJournal(tx, {
      description: "Faltante de caja al cierre",
      sourceType: "SHIFT",
      sourceId: shift.id,
      shiftId: shift.id,
      createdById: input.cashierId,
      lines: [
        { systemKey: "FALTANTE", debit: -difference },
        { systemKey: "CAJA", credit: -difference },
      ],
    });
  }
  await tx.orm.public.CashShift.where({ id: shift.id }).update({
    status: "CLOSED",
    closedAt: new Date(),
    expectedCents: expected,
    countedCents: input.countedCents,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  });
  await audit(tx, {
    actorId: input.cashierId,
    action: "shift.close",
    entity: "CashShift",
    entityId: shift.id,
    detail: { expected, counted: input.countedCents, difference },
  });
  return { expected, counted: input.countedCents, difference };
}

export const CIGO_LOCATION_WAIVER = "Permisos nativos de CiGo";

export async function sell(
  tx: Tx,
  input: {
    cashierId: ActorId;
    payMethod: "CASH" | "CARD" | "TRANSFER";
    lines: { itemId: string; qtyMilli: number }[];
    customerId?: string;
    latitude?: number | null;
    longitude?: number | null;
    accuracyMeters?: number | null;
    locationNote?: string | null;
  },
) {
  const waived = input.locationNote === CIGO_LOCATION_WAIVER;
  const latitude = input.latitude;
  const longitude = input.longitude;
  const hasGps = latitude != null || longitude != null;
  if (hasGps) {
    if (latitude == null || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      throw new AppError("Falta la latitud del dispositivo");
    }
    if (longitude == null || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new AppError("Falta la longitud del dispositivo");
    }
  } else if (!waived) {
    throw new AppError("Falta el GPS de este dispositivo");
  }
  const shift = await tx.orm.public.CashShift.where({
    cashierId: input.cashierId,
    status: "OPEN",
  }).first();
  if (!shift) throw new AppError("Abre un turno antes de cobrar");
  const merged = new Map<string, number>();
  for (const line of input.lines) {
    if (line.qtyMilli <= 0 || line.qtyMilli % 1000 !== 0) {
      throw new AppError("La venta se cobra en piezas enteras");
    }
    merged.set(line.itemId, (merged.get(line.itemId) ?? 0) + line.qtyMilli);
  }
  if (!merged.size) throw new AppError("El ticket está vacío");

  const promos = await activePromotionsByItem(tx);

  const priced: {
    itemId: string;
    name: string;
    qtyMilli: number;
    unitPriceCents: number;
    unitCostCents: number;
  }[] = [];
  let revenue = 0;
  let cogs = 0;
  for (const itemId of [...merged.keys()].sort()) {
    const qtyMilli = merged.get(itemId)!;
    const item = await lockItem(tx, itemId);
    if (item.kind !== "PRODUCTO") throw new AppError(`${item.name} no se vende en caja`);
    if (item.priceCents <= 0) throw new AppError(`${item.name} no tiene precio`);
    const promo = promos.get(item.id);
    const unitPriceCents = promo ? effectiveUnitPriceCents(item.priceCents, promo) : item.priceCents;
    const taken = consume(item, qtyMilli);
    revenue += lineValue(qtyMilli, unitPriceCents);
    cogs += taken.value;
    await tx.orm.public.Item.where({ id: item.id }).update({ stockMilli: taken.stockMilli });
    priced.push({
      itemId: item.id,
      name: item.name,
      qtyMilli,
      unitPriceCents,
      unitCostCents: item.costCents,
    });
  }

  const pieces = [...merged.values()].reduce((sum, qtyMilli) => sum + qtyMilli / 1000, 0);
  const plan = input.customerId
    ? await planLoyalty(tx, { customerId: input.customerId, pieces, grossCents: revenue })
    : null;
  const discountCents = plan?.discountCents ?? 0;
  const charged = revenue - discountCents;
  const number = await nextNumber(tx, "sale");
  const sale = await tx.orm.public.Sale.create({
    number,
    shiftId: shift.id,
    cashierId: input.cashierId,
    customerId: input.customerId ?? null,
    status: "PAID",
    payMethod: input.payMethod,
    totalCents: charged,
    discountCents,
    latitude: hasGps && latitude != null ? Math.round(latitude * 1e6) / 1e6 : null,
    longitude: hasGps && longitude != null ? Math.round(longitude * 1e6) / 1e6 : null,
    accuracyMeters: hasGps && input.accuracyMeters != null ? Math.max(0, Math.round(input.accuracyMeters)) : null,
    locationNote: hasGps ? null : CIGO_LOCATION_WAIVER,
  });
  if (plan) await commitLoyalty(tx, sale.id, plan);
  for (const line of priced) {
    await tx.orm.public.SaleLine.create({
      saleId: sale.id,
      itemId: line.itemId,
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
    });
  }
  const cashKey: SystemKey = input.payMethod === "CASH" ? "CAJA" : "BANCO";
  const journal: { systemKey: SystemKey; debit?: number; credit?: number }[] = [];
  if (charged > 0) {
    journal.push({ systemKey: cashKey, debit: charged }, { systemKey: "VENTAS", credit: charged });
  }
  if (cogs > 0) {
    journal.push({ systemKey: "COGS", debit: cogs }, { systemKey: "INV_PT", credit: cogs });
  }
  if (journal.length) {
    await postJournal(tx, {
      description: `Venta #${number}`,
      sourceType: "SALE",
      sourceId: sale.id,
      shiftId: shift.id,
      createdById: input.cashierId,
      lines: journal,
    });
  }
  await audit(tx, {
    actorId: input.cashierId,
    action: "sale.pay",
    entity: "Sale",
    entityId: sale.id,
    detail: {
      revenue: charged,
      discountCents,
      cogs,
      payMethod: input.payMethod,
      customerId: input.customerId ?? null,
      latitude: sale.latitude,
      longitude: sale.longitude,
      locationNote: sale.locationNote,
    },
  });
  return {
    id: sale.id,
    number,
    totalCents: charged,
    discountCents,
    latitude: sale.latitude,
    longitude: sale.longitude,
    locationNote: sale.locationNote,
    lines: priced,
    loyalty: plan
      ? {
          starsAdded: plan.stars,
          starsMonth: plan.starsMonth,
          goal: plan.goal,
          gift: plan.gift,
        }
      : null,
  };
}

export async function voidSale(
  tx: Tx,
  input: { saleId: string; actorId: ActorId; actorRole?: string; reason: string },
) {
  const reason = input.reason.trim();
  if (reason.length < 3) throw new AppError("Escribe el motivo de la cancelación");
  const sale = await tx.orm.public.Sale.where({ id: input.saleId }).forUpdate().first();
  if (!sale) throw new AppError("Venta no encontrada", 404);
  if (sale.status !== "PAID") throw new AppError("La venta ya está cancelada");
  if (businessDay(sale.createdAt) !== businessDay(new Date())) {
    throw new AppError("Solo se pueden anular ventas del mismo día");
  }
  const shift = sale.shiftId ? await tx.orm.public.CashShift.where({ id: sale.shiftId }).first() : null;
  if (!shift || shift.status !== "OPEN") {
    throw new AppError("La venta pertenece a un turno cerrado; usa un asiento de ajuste");
  }
  const manager = input.actorRole === "ADMIN" || input.actorRole === "CONTADOR";
  if (!manager && shift.cashierId !== input.actorId) {
    throw new AppError("La venta es de otro cajero", 403);
  }
  const lines = await tx.orm.public.SaleLine.where({ saleId: sale.id }).all();
  for (const line of [...lines].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    const item = await lockItem(tx, line.itemId);
    const value = lineValue(line.qtyMilli, line.unitCostCents);
    await tx.orm.public.Item.where({ id: item.id }).update({
      stockMilli: item.stockMilli + line.qtyMilli,
      costCents: blendCost(item.stockMilli, item.costCents, line.qtyMilli, value),
    });
  }
  const revenue = sale.totalCents;
  const cogs = lines.reduce((sum, line) => sum + lineValue(line.qtyMilli, line.unitCostCents), 0);
  const cashKey: SystemKey = sale.payMethod === "CASH" ? "CAJA" : "BANCO";
  const journal: { systemKey: SystemKey; debit?: number; credit?: number }[] = [];
  if (revenue > 0) {
    journal.push({ systemKey: "VENTAS", debit: revenue }, { systemKey: cashKey, credit: revenue });
  }
  if (cogs > 0) {
    journal.push({ systemKey: "INV_PT", debit: cogs }, { systemKey: "COGS", credit: cogs });
  }
  if (journal.length) {
    await postJournal(tx, {
      description: `Reverso de venta #${sale.number}`,
      sourceType: "SALE",
      sourceId: sale.id,
      shiftId: sale.shiftId,
      createdById: input.actorId,
      lines: journal,
    });
  }
  await releaseLoyalty(tx, sale.id);
  await tx.orm.public.Sale.where({ id: sale.id }).update({
    status: "VOID",
    voidedAt: new Date(),
    voidedById: input.actorId,
    voidReason: reason,
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "sale.void",
    entity: "Sale",
    entityId: sale.id,
    detail: { reason },
  });
}

export async function replaceRecipe(
  tx: Tx,
  input: { productId: string; actorId: ActorId; lines: { ingredientId: string; qtyMilli: number }[] },
) {
  const product = await lockItem(tx, input.productId);
  if (product.kind !== "PRODUCTO") throw new AppError("La receta es de un producto");
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (line.qtyMilli <= 0) throw new AppError("La receta tiene una cantidad inválida");
    if (line.ingredientId === product.id) throw new AppError("Un producto no puede llevarse a sí mismo");
    if (seen.has(line.ingredientId)) throw new AppError("Ingrediente repetido en la receta");
    seen.add(line.ingredientId);
    const ingredient = await tx.orm.public.Item.where({ id: line.ingredientId }).first();
    if (!ingredient || ingredient.kind !== "INSUMO") throw new AppError("La receta solo usa insumos");
  }
  await tx.orm.public.RecipeLine.where({ productId: product.id }).deleteAll();
  for (const line of input.lines) {
    await tx.orm.public.RecipeLine.create({
      productId: product.id,
      ingredientId: line.ingredientId,
      qtyMilli: line.qtyMilli,
    });
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "catalog.recipe",
    entity: "Item",
    entityId: product.id,
    detail: { lines: input.lines.length },
  });
}
