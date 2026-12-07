import { db } from "../prisma/db.ts";
import { trialBalance } from "./ledger.ts";
import { lineValue } from "./money.ts";
import { mexicoDay } from "./stats.ts";
import { WASTE_LABELS, WASTE_REASONS, type WasteReason } from "./waste.ts";

export type GroupBy = "day" | "month" | "product";

export type ProfitOptions = {
  from: string;
  to: string;
  groupBy?: GroupBy;
};

function dayStart(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Fecha inválida");
  return new Date(`${value}T00:00:00-06:00`);
}

function bounds(from: string, to: string) {
  const start = dayStart(from);
  const end = new Date(dayStart(to).getTime() + 86_400_000);
  if (end <= start) throw new Error("El rango debe terminar después de empezar");
  if ((end.getTime() - start.getTime()) / 86_400_000 > 366) throw new Error("El rango máximo es 366 días");
  return { start, end };
}

function percent(part: number, total: number) {
  return total ? Math.round((part / total) * 10_000) / 100 : 0;
}

function add(map: Map<string, number>, key: string, value: number) {
  map.set(key, (map.get(key) ?? 0) + value);
}

type LedgerTotals = {
  VENTAS: number;
  COGS: number;
  MERMA: number;
  GASTOS: number;
  FALTANTE: number;
  COMISIONES: number;
  AJUSTE_INVENTARIO: number;
  SOBRANTE: number;
  OTROS_INGRESOS: number;
  INGRESOS_CANCELACION: number;
  DEPRECIACION: number;
};

export const LEDGER_KEYS: (keyof LedgerTotals)[] = [
  "VENTAS",
  "COGS",
  "MERMA",
  "GASTOS",
  "FALTANTE",
  "COMISIONES",
  "AJUSTE_INVENTARIO",
  "SOBRANTE",
  "OTROS_INGRESOS",
  "INGRESOS_CANCELACION",
  "DEPRECIACION",
];

function emptyLedger(): LedgerTotals {
  return {
    VENTAS: 0,
    COGS: 0,
    MERMA: 0,
    GASTOS: 0,
    FALTANTE: 0,
    COMISIONES: 0,
    AJUSTE_INVENTARIO: 0,
    SOBRANTE: 0,
    OTROS_INGRESOS: 0,
    INGRESOS_CANCELACION: 0,
    DEPRECIACION: 0,
  };
}

export async function profitReport(options: ProfitOptions) {
  const { start, end } = bounds(options.from, options.to);
  const groupBy = options.groupBy ?? "day";
  if (!["day", "month", "product"].includes(groupBy)) throw new Error("Agrupación inválida");

  const [sales, wastes, entries, books] = await Promise.all([
    db.orm.public.Sale.where((sale) => sale.createdAt.gte(start))
      .where((sale) => sale.createdAt.lt(end))
      .include("lines", (line) => line.include("item", (item) => item.select("name", "sku")))
      .all(),
    db.orm.public.WasteRecord.where((row) => row.createdAt.gte(start))
      .where((row) => row.createdAt.lt(end))
      .include("item", (item) => item.select("name", "sku"))
      .all(),
    db.orm.public.JournalEntry.where((entry) => entry.postedAt.gte(start))
      .where((entry) => entry.postedAt.lt(end))
      .include("lines", (line) => line.include("account", (account) => account.select("systemKey", "kind")))
      .all(),
    trialBalance(),
  ]);

  const paid = sales.filter((sale) => sale.status === "PAID");
  const revenueGross = paid.reduce((sum, sale) => sum + sale.totalCents + sale.discountCents, 0);
  const discounts = paid.reduce((sum, sale) => sum + sale.discountCents, 0);
  const revenueNet = paid.reduce((sum, sale) => sum + sale.totalCents, 0);

  const ledger = emptyLedger();
  const ledgerByDay = new Map<string, LedgerTotals>();
  const inventory = {
    purchasesCents: 0,
    consumedCents: 0,
    producedCents: 0,
    adjustmentsCents: 0,
  };
  const cash = { insumosPaidCents: 0 };
  for (const entry of entries) {
    const day = mexicoDay(entry.postedAt);
    if (!ledgerByDay.has(day)) ledgerByDay.set(day, emptyLedger());
    const isAdjustment = entry.sourceType === "INVENTORY_ADJUSTMENT";
    const paidFromTill =
      entry.sourceType === "PURCHASE" &&
      entry.lines.some((line) =>
        (line.account?.systemKey === "CAJA" || line.account?.systemKey === "BANCO") && line.credit > 0,
      );
    for (const line of entry.lines) {
      if (paidFromTill && line.account?.systemKey === "INV_INSUMOS" && line.debit > 0) {
        cash.insumosPaidCents += line.debit;
      }
      const systemKey = line.account?.systemKey;
      if (systemKey === "INV_INSUMOS") {
        if (isAdjustment) {
          inventory.adjustmentsCents += line.debit - line.credit;
        } else {
          if (line.debit > 0) inventory.purchasesCents += line.debit;
          if (line.credit > 0) inventory.consumedCents += line.credit;
        }
      }
      if (systemKey === "INV_PT") {
        if (isAdjustment) {
          inventory.adjustmentsCents += line.debit - line.credit;
        } else if (line.debit > 0) {
          inventory.producedCents += line.debit;
        }
      }
      const key = systemKey as keyof LedgerTotals | undefined;
      if (!key || !LEDGER_KEYS.includes(key)) continue;
      const amount = line.debit > 0 ? line.debit : line.credit;
      const isIncome = line.account?.kind === "INCOME";
      const sign = isIncome ? (line.credit > 0 ? 1 : -1) : line.debit > 0 ? 1 : -1;
      const value = amount * sign;
      ledger[key] += value;
      ledgerByDay.get(day)![key] += value;
    }
  }

  const wasteByReason = new Map<WasteReason, number>(WASTE_REASONS.map((reason) => [reason, 0]));
  const wasteByProduct = new Map<string, number>();
  const wasteByDay = new Map<string, number>();
  let wasteTotal = 0;
  for (const row of wastes) {
    const value = lineValue(row.qtyMilli, row.unitCostCents);
    const key = row.itemId;
    wasteByReason.set(row.reason, (wasteByReason.get(row.reason) ?? 0) + value);
    wasteByProduct.set(key, (wasteByProduct.get(key) ?? 0) + value);
    add(wasteByDay, mexicoDay(row.createdAt), value);
    wasteTotal += value;
  }

  const cogsByProduct = new Map<string, number>();
  const revenueByProduct = new Map<string, number>();
  const unitsByProduct = new Map<string, number>();
  let cogs = 0;
  for (const sale of paid) {
    const grossLine = sale.lines.reduce((sum, line) => sum + lineValue(line.qtyMilli, line.unitPriceCents), 0);
    const discount = sale.discountCents;
    for (const line of sale.lines) {
      const key = line.itemId;
      const lineGross = lineValue(line.qtyMilli, line.unitPriceCents);
      const share = grossLine ? lineGross / grossLine : 0;
      add(revenueByProduct, key, Math.round(lineGross - discount * share));
      const cost = lineValue(line.qtyMilli, line.unitCostCents);
      add(cogsByProduct, key, cost);
      add(unitsByProduct, key, line.qtyMilli);
      cogs += cost;
    }
  }

  // La depreciación es gasto contable, no salida de efectivo: se excluye de la
  // utilidad de caja pero sí se considera en la utilidad neta del periodo.
  const expenses = {
    operatingCents: ledger.GASTOS,
    shortageCents: ledger.FALTANTE,
    commissionsCents: ledger.COMISIONES,
    inventoryAdjustmentCents: ledger.AJUSTE_INVENTARIO,
    totalCents: ledger.GASTOS + ledger.FALTANTE + ledger.COMISIONES + ledger.AJUSTE_INVENTARIO,
  };
  const otherIncome = {
    surplusCents: ledger.SOBRANTE,
    otherCents: ledger.OTROS_INGRESOS,
    cancellationCents: ledger.INGRESOS_CANCELACION,
    totalCents: ledger.SOBRANTE + ledger.OTROS_INGRESOS + ledger.INGRESOS_CANCELACION,
  };
  const cashExpenses = ledger.GASTOS + ledger.FALTANTE + ledger.COMISIONES;
  const cashOtherIncome = ledger.SOBRANTE + ledger.OTROS_INGRESOS;
  const grossProfit = revenueNet - cogs;
  const netProfit =
    grossProfit - wasteTotal - expenses.totalCents - ledger.DEPRECIACION + otherIncome.totalCents;

  const names = new Map<string, string>();
  for (const sale of paid) {
    for (const line of sale.lines) names.set(line.itemId, line.item?.name ?? line.itemId);
  }
  for (const row of wastes) names.set(row.itemId, row.item?.name ?? row.itemId);

  const days = new Set<string>();
  for (const day of mexicoBoundsDays(options.from, options.to)) days.add(day);
  for (const sale of paid) days.add(mexicoDay(sale.createdAt));
  for (const day of ledgerByDay.keys()) days.add(day);
  for (const day of wasteByDay.keys()) days.add(day);

  const byDay = [...days].sort().map((day) => {
    const rows = paid.filter((sale) => mexicoDay(sale.createdAt) === day);
    const revenue = rows.reduce((sum, sale) => sum + sale.totalCents, 0);
    const dayCogs = rows.reduce(
      (sum, sale) => sum + sale.lines.reduce((lineSum, line) => lineSum + lineValue(line.qtyMilli, line.unitCostCents), 0),
      0,
    );
    const dayLedger = ledgerByDay.get(day) ?? emptyLedger();
    const dayWaste = wasteByDay.get(day) ?? 0;
    const dayExpenses =
      dayLedger.GASTOS + dayLedger.FALTANTE + dayLedger.COMISIONES + dayLedger.AJUSTE_INVENTARIO;
    const dayOther = dayLedger.SOBRANTE + dayLedger.OTROS_INGRESOS + dayLedger.INGRESOS_CANCELACION;
    const dayNet = revenue - dayCogs - dayWaste - dayExpenses - dayLedger.DEPRECIACION + dayOther;
    return {
      day,
      salesCount: rows.length,
      revenueCents: revenue,
      cogsCents: dayCogs,
      grossProfitCents: revenue - dayCogs,
      wasteCents: dayWaste,
      expensesCents: dayExpenses,
      operatingExpensesCents: dayLedger.GASTOS,
      shortageCents: dayLedger.FALTANTE,
      commissionsCents: dayLedger.COMISIONES,
      inventoryAdjustmentCents: dayLedger.AJUSTE_INVENTARIO,
      depreciationCents: dayLedger.DEPRECIACION,
      otherIncomeCents: dayOther,
      surplusCents: dayLedger.SOBRANTE,
      otherCents: dayLedger.OTROS_INGRESOS,
      cancellationIncomeCents: dayLedger.INGRESOS_CANCELACION,
      netProfitCents: dayNet,
      marginPct: percent(dayNet, revenue),
    };
  });

  const productIds = new Set([...revenueByProduct.keys(), ...cogsByProduct.keys(), ...wasteByProduct.keys()]);
  const byProduct = [...productIds].map((id) => {
    const revenue = revenueByProduct.get(id) ?? 0;
    const cost = cogsByProduct.get(id) ?? 0;
    const waste = wasteByProduct.get(id) ?? 0;
    const gross = revenue - cost;
    return {
      itemId: id,
      name: names.get(id) ?? id,
      revenueCents: revenue,
      cogsCents: cost,
      grossProfitCents: gross,
      wasteCents: waste,
      contributionCents: gross - waste,
      unitsMilli: unitsByProduct.get(id) ?? 0,
      marginPct: percent(gross, revenue),
    };
  }).sort((a, b) => b.revenueCents - a.revenueCents);

  const wasteBreakdown = WASTE_REASONS.map((reason) => ({
    reason,
    label: WASTE_LABELS[reason],
    qtyMilli: wastes.filter((row) => row.reason === reason).reduce((sum, row) => sum + row.qtyMilli, 0),
    cents: wasteByReason.get(reason) ?? 0,
  })).filter((row) => row.cents > 0 || row.qtyMilli > 0);

  const balanceOf = (key: string) => books.rows.find((row) => row.systemKey === key)?.balance ?? 0;
  const cashOperatingProfitCents =
    revenueNet - cash.insumosPaidCents - cashExpenses + cashOtherIncome;

  return {
    from: options.from,
    to: options.to,
    groupBy,
    revenue: {
      grossCents: revenueGross,
      discountsCents: discounts,
      netCents: revenueNet,
      salesCount: paid.length,
    },
    cogsCents: cogs,
    grossProfitCents: grossProfit,
    grossMarginPct: percent(grossProfit, revenueNet),
    waste: { totalCents: wasteTotal, byReason: wasteBreakdown },
    expensesCents: expenses.totalCents,
    expenses: expenses,
    depreciationCents: ledger.DEPRECIACION,
    otherIncomeCents: otherIncome.totalCents,
    otherIncome: otherIncome,
    inventory: {
      ...inventory,
      insumosBalanceCents: balanceOf("INV_INSUMOS"),
      productoBalanceCents: balanceOf("INV_PT"),
    },
    cashFlow: {
      insumosPaidCents: cash.insumosPaidCents,
      otherExpensesCents: ledger.GASTOS,
      commissionsCents: ledger.COMISIONES,
      shortageCents: ledger.FALTANTE,
      surplusCents: ledger.SOBRANTE,
      otherIncomeCents: ledger.OTROS_INGRESOS,
      operatingProfitCents: cashOperatingProfitCents,
    },
    netProfitCents: netProfit,
    netMarginPct: percent(netProfit, revenueNet),
    byDay,
    byProduct,
    reconciliation: {
      ledgerSalesCents: ledger.VENTAS,
      salesCents: revenueNet,
      salesDiff: ledger.VENTAS - revenueNet,
      ledgerCogsCents: ledger.COGS,
      cogsCents: cogs,
      cogsDiff: ledger.COGS - cogs,
      ledgerWasteCents: ledger.MERMA,
      wasteCents: wasteTotal,
      wasteDiff: ledger.MERMA - wasteTotal,
      ledgerCommissionsCents: ledger.COMISIONES,
      commissionsCents: ledger.COMISIONES,
      commissionsDiff: 0,
      ledgerInventoryAdjustmentCents: ledger.AJUSTE_INVENTARIO,
      inventoryAdjustmentCents: ledger.AJUSTE_INVENTARIO,
      inventoryAdjustmentDiff: 0,
      ledgerCancellationIncomeCents: ledger.INGRESOS_CANCELACION,
      cancellationIncomeCents: ledger.INGRESOS_CANCELACION,
      cancellationIncomeDiff: 0,
      ledgerExpensesCents: expenses.totalCents,
      expensesCents: expenses.totalCents,
      expensesDiff: 0,
    },
  };
}

function mexicoBoundsDays(from: string, to: string) {
  const start = dayStart(from);
  const end = dayStart(to);
  const days: string[] = [];
  for (let cursor = start.getTime(); cursor <= end.getTime(); cursor += 86_400_000) {
    days.push(mexicoDay(new Date(cursor)));
  }
  return days;
}
