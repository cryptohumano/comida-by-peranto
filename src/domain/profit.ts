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
  SOBRANTE: number;
  OTROS_INGRESOS: number;
};

const LEDGER_KEYS: (keyof LedgerTotals)[] = [
  "VENTAS",
  "COGS",
  "MERMA",
  "GASTOS",
  "FALTANTE",
  "SOBRANTE",
  "OTROS_INGRESOS",
];

function emptyLedger(): LedgerTotals {
  return {
    VENTAS: 0,
    COGS: 0,
    MERMA: 0,
    GASTOS: 0,
    FALTANTE: 0,
    SOBRANTE: 0,
    OTROS_INGRESOS: 0,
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
  const inventory = { purchasesCents: 0, consumedCents: 0, producedCents: 0 };
  const cash = { insumosPaidCents: 0 };
  for (const entry of entries) {
    const day = mexicoDay(entry.postedAt);
    if (!ledgerByDay.has(day)) ledgerByDay.set(day, emptyLedger());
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
        if (line.debit > 0) inventory.purchasesCents += line.debit;
        if (line.credit > 0) inventory.consumedCents += line.credit;
      }
      if (systemKey === "INV_PT" && line.debit > 0) inventory.producedCents += line.debit;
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
      cogs += cost;
    }
  }

  const operationsExpenses = ledger.GASTOS + ledger.FALTANTE;
  const otherIncome = ledger.SOBRANTE + ledger.OTROS_INGRESOS;
  const grossProfit = revenueNet - cogs;
  const netProfit = grossProfit - wasteTotal - operationsExpenses + otherIncome;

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
    const dayExpenses = dayLedger.GASTOS + dayLedger.FALTANTE;
    const dayOther = dayLedger.SOBRANTE + dayLedger.OTROS_INGRESOS;
    return {
      day,
      salesCount: rows.length,
      revenueCents: revenue,
      cogsCents: dayCogs,
      grossProfitCents: revenue - dayCogs,
      wasteCents: dayWaste,
      expensesCents: dayExpenses,
      otherIncomeCents: dayOther,
      netProfitCents: revenue - dayCogs - dayWaste - dayExpenses + dayOther,
      marginPct: percent(revenue - dayCogs - dayWaste - dayExpenses + dayOther, revenue),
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
    revenueNet - cash.insumosPaidCents - operationsExpenses + otherIncome;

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
    expensesCents: operationsExpenses,
    otherIncomeCents: otherIncome,
    inventory: {
      ...inventory,
      insumosBalanceCents: balanceOf("INV_INSUMOS"),
      productoBalanceCents: balanceOf("INV_PT"),
    },
    cashFlow: {
      insumosPaidCents: cash.insumosPaidCents,
      otherExpensesCents: operationsExpenses,
      shortageCents: ledger.FALTANTE,
      surplusCents: ledger.SOBRANTE,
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
      ledgerExpensesCents: operationsExpenses,
      expensesCents: operationsExpenses,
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
