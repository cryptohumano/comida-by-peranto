import { db } from "../prisma/db.ts";
import { trialBalance } from "./ledger.ts";
import { profitReport } from "./profit.ts";
import { withdrawableProfit } from "./finance.ts";
import { mexicoDay } from "./stats.ts";
import { EXPENSE_CATEGORIES } from "./expense-categories.ts";
import { monthlyRate, unitContributionFromMix } from "./projection.ts";

const DAY_MS = 86_400_000;

function dayStart(day: string) {
  return new Date(`${day}T00:00:00-06:00`);
}

async function businessStartDay() {
  const [entry, sale, waste] = await Promise.all([
    db.orm.public.JournalEntry.orderBy((row) => row.postedAt.asc()).limit(1).first(),
    db.orm.public.Sale.orderBy((row) => row.createdAt.asc()).limit(1).first(),
    db.orm.public.WasteRecord.orderBy((row) => row.createdAt.asc()).limit(1).first(),
  ]);
  const dates = [entry?.postedAt, sale?.createdAt, waste?.createdAt]
    .filter((value): value is Date => value instanceof Date)
    .sort((a, b) => a.getTime() - b.getTime());
  return dates[0] ? mexicoDay(dates[0]) : null;
}

/** Datos reales del periodo solicitado (o de los últimos 30 días) para la calculadora de metas. */
export async function projectionView(options?: { from?: string; to?: string }) {
  const today = mexicoDay();
  const start = await businessStartDay();
  const thirtyDaysAgo = mexicoDay(new Date(dayStart(today).getTime() - 29 * DAY_MS));
  const fallbackFrom = start && start > thirtyDaysAgo ? start : thirtyDaysAgo;
  const requestedFrom = options?.from?.trim() || fallbackFrom;
  const requestedTo = options?.to?.trim() || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(requestedTo)) {
    throw new Error("La fecha del periodo no es válida");
  }
  if (requestedFrom > requestedTo) {
    throw new Error("El periodo debe terminar después de empezar");
  }
  const from = start && requestedFrom < start ? start : requestedFrom;
  const to = requestedTo > today ? today : requestedTo;
  if (from > to) throw new Error("No hay datos en ese periodo");
  const days = Math.max(1, Math.round((dayStart(to).getTime() - dayStart(from).getTime()) / DAY_MS) + 1);

  const [report, books, withdrawable, expenseEntries] = await Promise.all([
    profitReport({ from, to, groupBy: "day" }),
    trialBalance(),
    withdrawableProfit(),
    db.orm.public.JournalEntry
      .where((entry) => entry.category.isNotNull())
      .where((entry) => entry.postedAt.gte(dayStart(from)))
      .where((entry) => entry.postedAt.lt(new Date(dayStart(to).getTime() + DAY_MS)))
      .include("lines", (line) => line.include("account", (account) => account.select("systemKey")))
      .all(),
  ]);

  const revenueCents = report.revenue.netCents;
  const variableCents = report.cogsCents + report.waste.totalCents;
  const fixedPeriodCents = report.expensesCents + report.depreciationCents - report.otherIncomeCents;
  const monthlySalesCents = monthlyRate(revenueCents, days);
  const monthlyFixedCostsCents = monthlyRate(fixedPeriodCents, days);
  const monthlyVariableCostsCents = monthlyRate(variableCents, days);
  const monthlyProfitCents = monthlySalesCents - monthlyVariableCostsCents - monthlyFixedCostsCents;
  const dailyConsumptionCents = days > 0 ? Math.round(variableCents / days) : 0;
  const currentWastePct = revenueCents > 0 ? report.waste.totalCents / revenueCents : 0;
  const capitalCents = books.rows.find((row) => row.systemKey === "CAPITAL")?.balance ?? 0;
  const bankCents = books.rows.find((row) => row.systemKey === "BANCO")?.balance ?? 0;

  const sold = report.byProduct.filter((row) => row.unitsMilli > 0 && row.revenueCents > 0);
  const productItems = sold.length
    ? await db.orm.public.Item.where((item) => item.id.in(sold.map((row) => row.itemId))).all()
    : [];
  const itemsById = new Map(productItems.map((item) => [item.id, item]));
  const products = sold.map((row) => {
    const item = itemsById.get(row.itemId);
    const priceCents = item?.priceCents ?? null;
    const costCents = item?.costCents ?? null;
    return {
      itemId: row.itemId,
      name: row.name,
      revenueCents: row.revenueCents,
      contributionCents: row.contributionCents,
      unitsMilli: row.unitsMilli,
      priceCents,
      costCents,
      unitContributionCents:
        priceCents !== null && costCents !== null ? Math.max(0, priceCents - costCents) : null,
      averageContributionCents: unitContributionFromMix({
        contributionCents: row.contributionCents,
        unitsMilli: row.unitsMilli,
      }),
    };
  });
  const mixContributionCents = products.reduce((sum, row) => sum + row.contributionCents, 0);
  const mixUnitsMilli = products.reduce((sum, row) => sum + row.unitsMilli, 0);
  const mix = {
    contributionCents: mixContributionCents,
    unitsMilli: mixUnitsMilli,
    unitContributionCents: unitContributionFromMix({
      contributionCents: mixContributionCents,
      unitsMilli: mixUnitsMilli,
    }),
  };
  const topProduct = products[0] ?? null;
  const categoryTotals = new Map<string, number>();
  for (const entry of expenseEntries) {
    if (!entry.category) continue;
    const amount = entry.lines
      .filter((line) => line.account?.systemKey === "GASTOS")
      .reduce((sum, line) => sum + line.debit - line.credit, 0);
    if (amount > 0) {
      categoryTotals.set(entry.category, (categoryTotals.get(entry.category) ?? 0) + amount);
    }
  }
  const expensesByCategory = EXPENSE_CATEGORIES.map((category) => ({
    ...category,
    cents: categoryTotals.get(category.id) ?? 0,
  }));

  return {
    from,
    to,
    businessStart: start,
    days,
    actuals: {
      revenueCents,
      cogsCents: report.cogsCents,
      wasteCents: report.waste.totalCents,
      expensesCents: report.expensesCents,
      depreciationCents: report.depreciationCents,
      otherIncomeCents: report.otherIncomeCents,
      netProfitCents: report.netProfitCents,
      salesCount: report.revenue.salesCount,
    },
    monthly: {
      salesCents: monthlySalesCents,
      variableCostPct: revenueCents > 0 ? variableCents / revenueCents : 0,
      fixedCostsCents: monthlyFixedCostsCents,
      profitCents: monthlyProfitCents,
    },
    dailyConsumptionCents,
    currentWastePct,
    capitalCents,
    cash: {
      cajaCents: withdrawable.cajaCents,
      reservaCents: withdrawable.reservaCents,
      bancoCents: bankCents,
      totalCents: withdrawable.cashTotalCents + bankCents,
    },
    inventoryCents: withdrawable.inventoryCents,
    accumulatedProfitCents: withdrawable.netProfitCents,
    withdrawnCents: withdrawable.alreadyTakenCents,
    retainedProfitCents: withdrawable.remainingProfitCents,
    cashProfitCents: withdrawable.cashProfitCents,
    coverageDays: withdrawable.coverage.coverageDays,
    topProduct,
    products,
    mix,
    expensesByCategory,
  };
}
