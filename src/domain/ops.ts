import { AppError } from "./errors.ts";
import { accountBalance, nextNumber, postJournal, type SystemKey, type Tx } from "./ledger.ts";
import { db } from "../prisma/db.ts";
import { WASTE_LABELS, type WasteReason } from "./waste.ts";
import { commitLoyalty, planLoyalty, releaseLoyalty } from "./loyalty.ts";
import { blendCost, lineValue } from "./money.ts";
import { allocateRecipeOptions } from "./recipes.ts";
import { activePromotionsByItem, effectiveUnitPriceCents } from "./promotions.ts";
import { channelPriceCents, netCents, type SalesChannel } from "./sales-channel.ts";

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
  if (!item) throw new AppError("Artículo no disponible");
  if (!item.active) {
    throw new AppError(`${item.name} está desactivado. Para gastos sueltos usa Finanzas > Gasto.`);
  }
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

export async function receivePurchase(
  tx: Tx,
  purchaseId: string,
  actorId: ActorId,
  receivedAt?: Date,
) {
  const purchase = await tx.orm.public.Purchase.where({ id: purchaseId }).forUpdate().first();
  if (!purchase) throw new AppError("Compra no encontrada", 404);
  if (purchase.status === "RECEIVED") throw new AppError("La compra ya fue recibida");
  if (purchase.status === "CANCELLED") throw new AppError("La compra está cancelada");
  const when = receivedAt ?? new Date();
  if (when.getTime() < purchase.orderedAt.getTime()) {
    throw new AppError("La fecha de recepción no puede ser anterior a la del pedido");
  }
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
    purchase.payWith === "CAJA"
      ? "CAJA"
      : purchase.payWith === "BANCO"
        ? "BANCO"
        : purchase.payWith === "RESERVA"
          ? "CAJA_INSUMOS"
          : "CXP";
  if (creditKey !== "CXP") {
    const available = await accountBalance(tx, creditKey);
    if (available < total) {
      const place =
        creditKey === "CAJA"
          ? "la caja de cambio"
          : creditKey === "CAJA_INSUMOS"
            ? "la reserva de insumos"
            : "el banco";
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
    shiftId: await openShiftIdFor(tx, actorId, when),
    postedAt: when,
    lines: [
      { systemKey: "INV_INSUMOS", debit: total },
      { systemKey: creditKey, credit: total },
    ],
  });
  await tx.orm.public.Purchase.where({ id: purchase.id }).update({
    status: "RECEIVED",
    receivedAt: when,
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

/**
 * Cancela una orden pedida o revierte una compra ya recibida.
 * En una compra recibida devuelve la cantidad al almacén, corrige el costo
 * promedio y asienta el reverso del pago, sin pasar por un ajuste manual.
 */
export async function cancelPurchase(
  tx: Tx,
  input: { purchaseId: string; actorId: ActorId },
) {
  const purchase = await tx.orm.public.Purchase.where({ id: input.purchaseId }).forUpdate().first();
  if (!purchase) throw new AppError("Compra no encontrada", 404);
  if (purchase.status === "CANCELLED") throw new AppError("La compra ya está cancelada");
  if (purchase.status !== "RECEIVED") {
    await tx.orm.public.Purchase.where({ id: purchase.id }).update({ status: "CANCELLED" });
    await audit(tx, {
      actorId: input.actorId,
      action: "purchase.cancel",
      entity: "Purchase",
      entityId: purchase.id,
      detail: { reversed: false },
    });
    return { reversed: false, total: 0 };
  }

  const lines = await tx.orm.public.PurchaseLine.where({ purchaseId: purchase.id }).all();
  if (!lines.length) throw new AppError("La compra no tiene líneas");

  const grouped = new Map<string, { qtyMilli: number; value: number }>();
  for (const line of lines) {
    const value = line.valueCents > 0 ? line.valueCents : lineValue(line.qtyMilli, line.unitCostCents);
    const previous = grouped.get(line.itemId) ?? { qtyMilli: 0, value: 0 };
    grouped.set(line.itemId, { qtyMilli: previous.qtyMilli + line.qtyMilli, value: previous.value + value });
  }

  const ordered = [...grouped.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const staged: { id: string; name: string; unit: string; stockMilli: number; costCents: number; qtyMilli: number; value: number }[] = [];
  let total = 0;
  for (const [itemId, line] of ordered) {
    const item = await tx.orm.public.Item.where({ id: itemId }).forUpdate().first();
    if (!item) throw new AppError("El insumo de esta compra ya no existe");
    if (line.qtyMilli <= 0 || line.value <= 0) throw new AppError(`Línea inválida en ${item.name}`);
    if (item.stockMilli < line.qtyMilli) {
      throw new AppError(
        `Ya no queda completo ${item.name} en el almacén (hay ${formatStock(item.stockMilli, item.unit)} y esta compra fue ${formatStock(line.qtyMilli, item.unit)}). No se puede anular; corrige con un ajuste.`,
      );
    }
    total += line.value;
    staged.push({
      id: item.id,
      name: item.name,
      unit: item.unit,
      stockMilli: item.stockMilli,
      costCents: item.costCents,
      qtyMilli: line.qtyMilli,
      value: line.value,
    });
  }

  const inventory = await accountBalance(tx, "INV_INSUMOS");
  if (inventory < total) {
    throw new AppError(
      `El almacén en libros ya no cubre el valor de esta compra (hay ${pesos(inventory)} y la compra fue ${pesos(total)}). Parte de lo comprado ya se usó; corrige con un ajuste.`,
    );
  }

  for (const row of staged) {
    const newStock = row.stockMilli - row.qtyMilli;
    const remainingValue = lineValue(row.stockMilli, row.costCents) - row.value;
    const newCost = newStock > 0 ? Math.max(0, Math.round((remainingValue * 1000) / newStock)) : 0;
    await tx.orm.public.Item.where({ id: row.id }).update({
      stockMilli: newStock,
      costCents: newCost,
    });
  }

  const creditKey: SystemKey =
    purchase.payWith === "CAJA" ? "CAJA" : purchase.payWith === "BANCO" ? "BANCO" : "CXP";
  const entry = await postJournal(tx, {
    description: `Anulación de compra #${purchase.number}`,
    sourceType: "PURCHASE",
    sourceId: purchase.id,
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
    lines: [
      { systemKey: creditKey, debit: total },
      { systemKey: "INV_INSUMOS", credit: total },
    ],
  });
  await tx.orm.public.Purchase.where({ id: purchase.id }).update({ status: "CANCELLED" });
  await audit(tx, {
    actorId: input.actorId,
    action: "purchase.cancel",
    entity: "Purchase",
    entityId: purchase.id,
    detail: { reversed: true, total, journal: entry.number },
  });
  return { reversed: true, total, journalNumber: entry.number };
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
  input: {
    productId: string;
    qtyMilli: number;
    actorId: ActorId;
    note?: string;
    choices?: Record<string, string>;
  },
) {
  if (input.qtyMilli <= 0 || input.qtyMilli % 1000 !== 0) {
    throw new AppError("La producción se registra en piezas enteras");
  }
  const units = input.qtyMilli / 1000;
  const product = await lockItem(tx, input.productId);
  if (product.kind !== "PRODUCTO") throw new AppError("Solo se producen productos terminados");
  const recipe = await tx.orm.public.RecipeLine.where({ productId: product.id }).all();
  if (!recipe.length) throw new AppError("El producto no tiene receta");
  const alternatives = await tx.orm.public.RecipeAlternative.where((row) =>
    row.recipeLineId.in(recipe.map((line) => line.id)),
  )
    .orderBy((row) => row.sortOrder.asc())
    .all();
  const alternativesByLine = new Map<string, string[]>();
  for (const alternative of alternatives) {
    const list = alternativesByLine.get(alternative.recipeLineId) ?? [];
    list.push(alternative.ingredientId);
    alternativesByLine.set(alternative.recipeLineId, list);
  }

  const groups = recipe
    .map((line) => ({
      primaryId: line.ingredientId,
      qtyMilli: line.qtyMilli * units,
      options: [line.ingredientId, ...(alternativesByLine.get(line.id) ?? [])],
    }))
    .sort((a, b) => a.options[0].localeCompare(b.options[0]));
  if (input.choices) {
    const known = new Set(groups.map((group) => group.primaryId));
    for (const key of Object.keys(input.choices)) {
      if (!known.has(key)) throw new AppError("La selección de ingredientes no corresponde a la receta");
    }
  }
  const optionIds = [...new Set(groups.flatMap((group) => group.options))].sort();
  const locked = new Map<string, Awaited<ReturnType<typeof lockItem>>>();
  for (const id of optionIds) locked.set(id, await lockItem(tx, id));

  const shortages: string[] = [];
  const allocations: { ingredient: Awaited<ReturnType<typeof lockItem>>; qtyMilli: number }[] = [];
  for (const group of groups) {
    const options = group.options.map((id) => locked.get(id)!).filter(Boolean);
    if (!options.length) continue;
    const available = options.reduce((sum, ingredient) => sum + ingredient.stockMilli, 0);
    const unit = options[0].unit;
    const requested = input.choices?.[group.primaryId];
    if (requested) {
      if (!group.options.includes(requested)) {
        throw new AppError("La opción elegida no pertenece a la receta");
      }
      const chosen = locked.get(requested);
      if (!chosen) throw new AppError("No se encontró el ingrediente elegido");
      if (chosen.stockMilli < group.qtyMilli) {
        shortages.push(
          `${chosen.name} (hay ${formatStock(chosen.stockMilli, chosen.unit)}, se necesitan ${formatStock(group.qtyMilli, chosen.unit)})`,
        );
      } else {
        allocations.push({ ingredient: chosen, qtyMilli: group.qtyMilli });
      }
      continue;
    }
    const allocation = allocateRecipeOptions(
      group.qtyMilli,
      options.map((ingredient) => ({ id: ingredient.id, stockMilli: ingredient.stockMilli })),
    );
    if (!allocation) {
      const names = options.map((ingredient) => ingredient.name).join(" o ");
      shortages.push(
        `${names} (hay ${formatStock(available, unit)}, se necesitan ${formatStock(group.qtyMilli, unit)})`,
      );
      continue;
    }
    for (const row of allocation) {
      const ingredient = locked.get(row.id);
      if (ingredient) allocations.push({ ingredient, qtyMilli: row.qtyMilli });
    }
  }
  if (shortages.length) {
    const head =
      units === 1 ? "No alcanza el inventario para hornear 1 pieza" : `No alcanza el inventario para ${units} piezas`;
    throw new AppError(`${head}: ${shortages.join("; ")}`);
  }

  let cost = 0;
  const consumptions: { itemId: string; qtyMilli: number; unitCostCents: number }[] = [];
  for (const { ingredient, qtyMilli } of allocations) {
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

export async function updateWasteReason(
  tx: Tx,
  input: {
    wasteId: string;
    reason: WasteReason;
    note?: string;
    actorId: ActorId;
  },
) {
  const record = await tx.orm.public.WasteRecord.where({ id: input.wasteId }).forUpdate().first();
  if (!record) throw new AppError("Merma no encontrada", 404);
  const item = await tx.orm.public.Item.where({ id: record.itemId }).first();
  const note = input.note?.trim() ? input.note.trim().slice(0, 240) : null;
  await tx.orm.public.WasteRecord.where({ id: record.id }).update({
    reason: input.reason,
    note,
  });
  const entry = await tx.orm.public.JournalEntry.where({
    sourceType: "WASTE",
    sourceId: record.id,
  }).first();
  if (entry) {
    await tx.orm.public.JournalEntry.where({ id: entry.id }).update({
      description: `Merma #${record.number} (${WASTE_LABELS[input.reason]}) ${item?.name ?? "Artículo"}`,
    });
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "waste.update",
    entity: "WasteRecord",
    entityId: record.id,
    detail: { before: record.reason, after: input.reason, note },
  });
  return { id: record.id, reason: input.reason, note };
}

export async function adjustInventory(
  tx: Tx,
  input: {
    itemId: string;
    countedMilli: number;
    reason: string;
    note?: string;
    actorId: ActorId;
  },
) {
  if (!Number.isInteger(input.countedMilli) || input.countedMilli < 0) {
    throw new AppError("La existencia contada no es válida");
  }
  const item = await lockItem(tx, input.itemId);
  if (item.unit === "PZA" && input.countedMilli % 1000 !== 0) {
    throw new AppError("Las piezas se ajustan en enteros");
  }
  const beforeMilli = item.stockMilli;
  const deltaMilli = input.countedMilli - beforeMilli;
  if (deltaMilli === 0) throw new AppError("La existencia contada coincide con el sistema");
  const valueCents = lineValue(Math.abs(deltaMilli), item.costCents);
  const reason = input.reason.trim().slice(0, 80);
  if (!reason) throw new AppError("Elige el motivo del ajuste");
  await tx.orm.public.Item.where({ id: item.id }).update({ stockMilli: input.countedMilli });
  const number = await nextNumber(tx, "inventory_adjustment");
  const adjustment = await tx.orm.public.InventoryAdjustment.create({
    number,
    itemId: item.id,
    beforeMilli,
    countedMilli: input.countedMilli,
    deltaMilli,
    unitCostCents: item.costCents,
    valueCents,
    reason,
    createdById: input.actorId,
    ...(input.note?.trim() ? { note: input.note.trim().slice(0, 240) } : {}),
  });
  if (valueCents > 0) {
    const inventoryKey: SystemKey = item.kind === "PRODUCTO" ? "INV_PT" : "INV_INSUMOS";
    await postJournal(tx, {
      description: `Ajuste de inventario #${number} ${item.name}`,
      sourceType: "INVENTORY_ADJUSTMENT",
      sourceId: adjustment.id,
      createdById: input.actorId,
      lines:
        deltaMilli > 0
          ? [
              { systemKey: inventoryKey, debit: valueCents },
              { systemKey: "AJUSTE_INVENTARIO", credit: valueCents },
            ]
          : [
              { systemKey: "AJUSTE_INVENTARIO", debit: valueCents },
              { systemKey: inventoryKey, credit: valueCents },
            ],
    });
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "inventory.adjust",
    entity: "InventoryAdjustment",
    entityId: adjustment.id,
    detail: {
      itemId: item.id,
      beforeMilli,
      countedMilli: input.countedMilli,
      deltaMilli,
      valueCents,
      reason,
    },
  });
  return {
    id: adjustment.id,
    number,
    beforeMilli,
    countedMilli: input.countedMilli,
    deltaMilli,
    valueCents,
  };
}

export async function openShiftIdFor(tx: Tx, actorId: ActorId, at?: Date): Promise<string | null> {
  const shift = await tx.orm.public.CashShift.where({ cashierId: actorId, status: "OPEN" }).first();
  if (!shift) return null;
  // Un movimiento con fecha anterior al turno no debe alterar el conteo de este turno.
  if (at && at.getTime() < shift.openedAt.getTime()) return null;
  return shift.id;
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

export async function shiftExpectedCents(
  tx: Tx | typeof db,
  shift: { id: string; openingFloatCents: number },
) {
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
  return shift.openingFloatCents + cashIn - cashOut;
}

export async function closeShift(
  tx: Tx,
  input: { shiftId: string; cashierId: ActorId; countedCents: number; note?: string },
) {
  if (input.countedCents < 0) throw new AppError("El conteo no puede ser negativo");
  const shift = await tx.orm.public.CashShift.where({ id: input.shiftId }).forUpdate().first();
  if (!shift || shift.status !== "OPEN") throw new AppError("El turno no está abierto");
  if (shift.cashierId !== input.cashierId) throw new AppError("El turno es de otra persona", 403);
  const expected = await shiftExpectedCents(tx, shift);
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
    channel?: SalesChannel;
    externalRef?: string | null;
  },
) {
  const channel = input.channel ?? "RUTA";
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
    if (item.component) throw new AppError(`${item.name} es un componente y no se vende en caja`);
    const channelPrice = channelPriceCents(item, channel);
    if (channelPrice <= 0) throw new AppError(`${item.name} no tiene precio`);
    const promo = channel === "RUTA" ? promos.get(item.id) : undefined;
    const unitPriceCents = promo ? effectiveUnitPriceCents(channelPrice, promo) : channelPrice;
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
    channel,
    totalCents: charged,
    discountCents,
    externalRef: input.externalRef ?? null,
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
      channel,
      customerId: input.customerId ?? null,
      latitude: sale.latitude,
      longitude: sale.longitude,
      locationNote: sale.locationNote,
    },
  });
  return {
    id: sale.id,
    number,
    channel,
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

/** Venta de Uber Eats: no hay turno ni GPS; el cobro entra a Banco y la comisión se contabiliza aparte. */
export async function recordExternalSale(
  tx: Tx,
  input: {
    actorId: ActorId;
    lines: { itemId: string; qtyMilli: number }[];
    feeCents: number;
    externalRef?: string;
    soldAt?: Date;
  },
) {
  if (!Number.isInteger(input.feeCents) || input.feeCents < 0) {
    throw new AppError("La comisión debe ser centavos enteros");
  }
  const merged = new Map<string, number>();
  for (const line of input.lines) {
    if (line.qtyMilli <= 0 || line.qtyMilli % 1000 !== 0) {
      throw new AppError("La venta se registra en piezas enteras");
    }
    merged.set(line.itemId, (merged.get(line.itemId) ?? 0) + line.qtyMilli);
  }
  if (!merged.size) throw new AppError("El ticket está vacío");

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
    if (item.component) throw new AppError(`${item.name} es un componente y no se vende en Uber Eats`);
    const unitPriceCents = channelPriceCents(item, "UBER_EATS");
    if (unitPriceCents <= 0) throw new AppError(`${item.name} no tiene precio de Uber Eats`);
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

  const feeCents = input.feeCents;
  if (feeCents > revenue) throw new AppError("La comisión no puede ser mayor que el total de la venta");
  const received = netCents(revenue, feeCents);
  const number = await nextNumber(tx, "sale");
  const sale = await tx.orm.public.Sale.create({
    number,
    cashierId: input.actorId,
    status: "PAID",
    payMethod: "TRANSFER",
    channel: "UBER_EATS",
    totalCents: revenue,
    feeCents,
    externalRef: input.externalRef?.trim() || null,
    ...(input.soldAt ? { createdAt: input.soldAt } : {}),
  });
  for (const line of priced) {
    await tx.orm.public.SaleLine.create({
      saleId: sale.id,
      itemId: line.itemId,
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
    });
  }
  const journal: { systemKey: SystemKey; debit?: number; credit?: number }[] = [];
  if (received > 0) journal.push({ systemKey: "BANCO", debit: received });
  if (feeCents > 0) journal.push({ systemKey: "COMISIONES", debit: feeCents });
  journal.push({ systemKey: "VENTAS", credit: revenue });
  if (cogs > 0) {
    journal.push({ systemKey: "COGS", debit: cogs }, { systemKey: "INV_PT", credit: cogs });
  }
  await postJournal(tx, {
    description: `Venta Uber Eats #${number}`,
    sourceType: "SALE",
    sourceId: sale.id,
    createdById: input.actorId,
    lines: journal,
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "sale.external",
    entity: "Sale",
    entityId: sale.id,
    detail: {
      channel: "UBER_EATS",
      revenue,
      feeCents,
      netCents: received,
      cogs,
      externalRef: sale.externalRef,
    },
  });
  return {
    id: sale.id,
    number,
    totalCents: revenue,
    feeCents,
    netCents: received,
    lines: priced,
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

async function recipeDependsOn(tx: Tx, productId: string, targetId: string, seen = new Set<string>()): Promise<boolean> {
  if (productId === targetId) return true;
  if (seen.has(productId)) return false;
  seen.add(productId);
  const rows = await tx.orm.public.RecipeLine.where({ productId }).all();
  const alternatives = rows.length
    ? await tx.orm.public.RecipeAlternative.where((row) => row.recipeLineId.in(rows.map((line) => line.id))).all()
    : [];
  for (const row of rows) {
    const ids = [row.ingredientId, ...alternatives.filter((alt) => alt.recipeLineId === row.id).map((alt) => alt.ingredientId)];
    for (const id of ids) {
      const ingredient = await tx.orm.public.Item.where({ id }).first();
      if (ingredient?.kind === "PRODUCTO" && (await recipeDependsOn(tx, ingredient.id, targetId, seen))) {
        return true;
      }
    }
  }
  return false;
}

export async function replaceRecipe(
  tx: Tx,
  input: {
    productId: string;
    actorId: ActorId;
    lines: { ingredientId: string; qtyMilli: number; alternatives?: string[] }[];
  },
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
    const valid = ingredient?.kind === "INSUMO" || (ingredient?.kind === "PRODUCTO" && ingredient.component);
    if (!ingredient || !valid) {
      throw new AppError("La receta solo usa insumos o productos componente");
    }
    if (ingredient.kind === "PRODUCTO" && (await recipeDependsOn(tx, ingredient.id, product.id))) {
      throw new AppError("La receta se referencia a sí misma");
    }
    for (const alternativeId of line.alternatives ?? []) {
      if (alternativeId === product.id) throw new AppError("Un producto no puede llevarse a sí mismo");
      if (seen.has(alternativeId)) throw new AppError("Ingrediente o alternativa repetida en la receta");
      seen.add(alternativeId);
      const alternative = await tx.orm.public.Item.where({ id: alternativeId }).first();
      const alternativeValid =
        alternative?.kind === "INSUMO" || (alternative?.kind === "PRODUCTO" && alternative.component);
      if (!alternative || !alternativeValid) {
        throw new AppError("Las alternativas solo usan insumos o productos componente");
      }
      if (alternative.unit !== ingredient.unit) {
        throw new AppError("La alternativa debe usar la misma unidad que el ingrediente");
      }
      if (alternative.kind === "PRODUCTO" && (await recipeDependsOn(tx, alternative.id, product.id))) {
        throw new AppError("La receta se referencia a sí misma");
      }
    }
  }
  await tx.orm.public.RecipeLine.where({ productId: product.id }).deleteAll();
  for (const line of input.lines) {
    const created = await tx.orm.public.RecipeLine.create({
      productId: product.id,
      ingredientId: line.ingredientId,
      qtyMilli: line.qtyMilli,
    });
    for (const [index, alternativeId] of (line.alternatives ?? []).entries()) {
      await tx.orm.public.RecipeAlternative.create({
        recipeLineId: created.id,
        ingredientId: alternativeId,
        sortOrder: index,
      });
    }
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "catalog.recipe",
    entity: "Item",
    entityId: product.id,
    detail: {
      lines: input.lines.length,
      alternatives: input.lines.reduce((sum, line) => sum + (line.alternatives?.length ?? 0), 0),
    },
  });
}
