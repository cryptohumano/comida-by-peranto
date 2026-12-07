import { db } from "../prisma/db.ts";
import { AppError } from "./errors.ts";
import { accountBalance, postJournal, type SystemKey, type Tx } from "./ledger.ts";
import { audit } from "./ops.ts";
import { profitReport } from "./profit.ts";
import { mexicoDay, monthDays } from "./stats.ts";

export type AssetCategory =
  | "HORNO"
  | "FREIDORA"
  | "ASADOR"
  | "BOTE_TAMALERO"
  | "CHAROLA"
  | "COLADERA"
  | "OTRO";

export const ASSET_CATEGORIES: { id: AssetCategory; label: string }[] = [
  { id: "HORNO", label: "Horno" },
  { id: "FREIDORA", label: "Freidora" },
  { id: "ASADOR", label: "Asador" },
  { id: "BOTE_TAMALERO", label: "Bote tamalero" },
  { id: "CHAROLA", label: "Charola" },
  { id: "COLADERA", label: "Coladera" },
  { id: "OTRO", label: "Otro" },
];

export type AssetFunding = "CAPITAL" | "CAJA" | "BANCO";

export type AssetLine = {
  name: string;
  category: AssetCategory;
  costCents: number;
  usefulLifeMonths: number;
  salvageCents?: number;
  note?: string;
};

/** Reparte el flete entre las líneas con el método del mayor residuo.
 *  La suma de lo devuelto siempre es exactamente `freightCents`. */
export function prorateFreight(costs: number[], freightCents: number): number[] {
  if (!Number.isInteger(freightCents) || freightCents < 0) throw new AppError("El flete debe ser un importe válido");
  if (costs.some((value) => !Number.isInteger(value) || value <= 0)) {
    throw new AppError("El costo de cada activo debe ser mayor a cero");
  }
  if (costs.length === 0) return [];
  if (freightCents === 0) return costs.map(() => 0);
  const total = costs.reduce((sum, value) => sum + value, 0);
  const exact = costs.map((value) => (freightCents * value) / total);
  const shares = exact.map(Math.floor);
  let remainder = freightCents - shares.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    shares[index] += 1;
    remainder -= 1;
  }
  return shares;
}

/** Depreciación mensual en línea recta. Nunca rebasa el valor por depreciar. */
export function monthlyDepreciationCents(input: {
  costCents: number;
  freightCents: number;
  salvageCents: number;
  usefulLifeMonths: number;
  monthsElapsed: number;
  postedCents: number;
}): number {
  const { costCents, freightCents, salvageCents, usefulLifeMonths, monthsElapsed, postedCents } = input;
  if (!Number.isInteger(usefulLifeMonths) || usefulLifeMonths <= 0) return 0;
  const depreciable = Math.max(0, costCents + freightCents - Math.max(0, salvageCents));
  const monthly = Math.round(depreciable / usefulLifeMonths);
  const target = Math.min(depreciable, monthly * Math.max(0, monthsElapsed));
  return Math.max(0, target - Math.max(0, postedCents));
}

function dayOf(acquiredAt: Date): string {
  return mexicoDay(acquiredAt);
}

function monthKeyOf(day: string): string {
  return day.slice(0, 7);
}

function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthNumberBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return Math.max(0, (ty! - fy!) * 12 + (tm! - fm!));
}

function parseDay(value: unknown): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppError("Escribe la fecha de compra");
  }
  const date = new Date(`${value}T00:00:00-06:00`);
  if (Number.isNaN(date.getTime())) throw new AppError("La fecha de compra no es válida");
  return date;
}

function categoryOf(value: unknown): AssetCategory {
  const found = ASSET_CATEGORIES.find((option) => option.id === value);
  return found?.id ?? "OTRO";
}

function fundingOf(value: unknown): AssetFunding {
  if (value === "CAJA" || value === "BANCO" || value === "CAPITAL") return value;
  throw new AppError("Elige de dónde salió el dinero");
}

function positiveInt(value: unknown, label: string): number {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").replace(",", "."));
  if (!Number.isInteger(amount) || amount <= 0) throw new AppError(`${label} debe ser mayor a cero`);
  return amount;
}

/** Registra una compra de activos: un asiento balanceado y una fila por equipo. */
export async function registerAssetPurchase(
  tx: Tx,
  input: {
    actorId: string;
    lines: AssetLine[];
    freightCents: number;
    acquiredAt: Date;
    fundedBy: AssetFunding;
    note?: string;
  },
) {
  if (input.lines.length === 0) throw new AppError("Agrega al menos un activo");
  if (input.lines.length > 30) throw new AppError("Demasiadas líneas en la compra");
  const costs = input.lines.map((line) => line.costCents);
  const freight = prorateFreight(costs, input.freightCents);
  const total = costs.reduce((sum, value) => sum + value, 0) + input.freightCents;
  if (input.fundedBy !== "CAPITAL") {
    const available = await accountBalance(tx, input.fundedBy as SystemKey);
    if (available < total) throw new AppError(`No hay saldo suficiente en ${input.fundedBy.toLowerCase()}`);
  }
  const names = input.lines.map((line) => line.name).join(", ");
  const entry = await postJournal(tx, {
    description: `Compra de activos: ${names}${input.note ? `. ${input.note}` : ""}`,
    sourceType: "ASSET_PURCHASE",
    createdById: input.actorId,
    lines: [
      ...input.lines.map((line, index) => ({
        systemKey: "ACTIVO_FIJO" as const,
        debit: line.costCents + freight[index]!,
        memo: line.name,
      })),
      { systemKey: input.fundedBy, credit: total, memo: "Inversión en activos" },
    ],
  });
  const assets = [];
  for (const [index, line] of input.lines.entries()) {
    assets.push(
      await tx.orm.public.Asset.create({
        name: line.name.trim(),
        category: line.category,
        costCents: line.costCents,
        freightCents: freight[index]!,
        acquiredAt: input.acquiredAt,
        usefulLifeMonths: line.usefulLifeMonths,
        salvageCents: line.salvageCents ?? 0,
        fundedBy: input.fundedBy,
        note: line.note?.trim() || null,
        journalEntryId: entry.id,
        createdById: input.actorId,
      }),
    );
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "asset.purchase",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { count: assets.length, totalCents: total, fundedBy: input.fundedBy },
  });
  return { number: entry.number, totalCents: total, count: assets.length };
}

async function accumulatedCents(tx: Tx, assetId: string): Promise<number> {
  const account = await tx.orm.public.Account.where({ systemKey: "DEPREC_ACUM" }).first();
  if (!account) throw new AppError("Falta la cuenta de depreciación acumulada");
  const sums = await tx.orm.public.JournalLine.where({ accountId: account.id, memo: assetId }).aggregate((agg) => ({
    credit: agg.sum("credit"),
    debit: agg.sum("debit"),
  }));
  return (sums.credit ?? 0) - (sums.debit ?? 0);
}

/** Cierra la depreciación de un mes. Idempotente: no publica dos veces el mismo mes. */
export async function closeDepreciation(
  tx: Tx,
  input: { actorId: string; month: string },
) {
  if (!/^\d{4}-\d{2}$/.test(input.month)) throw new AppError("El mes debe tener forma YYYY-MM");
  const prefix = `Depreciación ${input.month}`;
  const existing = await tx.orm.public.JournalEntry.where((entry) => entry.description.like(`${prefix}%`)).first();
  if (existing) return { number: existing.number, totalCents: 0, assets: 0, alreadyClosed: true };

  const monthEnd = new Date(`${input.month}-01T00:00:00-06:00`).getTime() + 86_400_000 * monthDays(input.month).length;
  const assets = await tx.orm.public.Asset.where((asset) => asset.acquiredAt.lt(new Date(monthEnd))).all();
  const lines: { systemKey: SystemKey; debit?: number; credit?: number; memo?: string }[] = [];
  let total = 0;
  let count = 0;
  for (const asset of assets) {
    if (asset.status === "DISPOSED" && asset.disposedAt && asset.disposedAt.getTime() < monthEnd) continue;
    const posted = await accumulatedCents(tx, asset.id);
    const due = monthlyDepreciationCents({
      costCents: asset.costCents,
      freightCents: asset.freightCents,
      salvageCents: asset.salvageCents,
      usefulLifeMonths: asset.usefulLifeMonths,
      monthsElapsed: monthNumberBetween(monthKeyOf(dayOf(asset.acquiredAt)), input.month) + 1,
      postedCents: posted,
    });
    if (due <= 0) continue;
    lines.push({ systemKey: "DEPRECIACION", debit: due, memo: asset.id });
    lines.push({ systemKey: "DEPREC_ACUM", credit: due, memo: asset.id });
    total += due;
    count += 1;
  }
  if (lines.length === 0) return { number: 0, totalCents: 0, assets: 0, alreadyClosed: false };
  const entry = await postJournal(tx, {
    description: `${prefix}. ${count} activos`,
    sourceType: "DEPRECIATION",
    createdById: input.actorId,
    lines,
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "asset.depreciate",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { month: input.month, totalCents: total, assets: count },
  });
  return { number: entry.number, totalCents: total, assets: count, alreadyClosed: false };
}

/** Da de baja un activo y reconoce su valor neto como gasto. */
export async function disposeAsset(
  tx: Tx,
  input: { actorId: string; assetId: string; note?: string },
) {
  const asset = await tx.orm.public.Asset.where({ id: input.assetId }).forUpdate().first();
  if (!asset) throw new AppError("Activo no encontrado", 404);
  if (asset.status === "DISPOSED") throw new AppError("Ese activo ya se dio de baja");
  const posted = await accumulatedCents(tx, asset.id);
  const cost = asset.costCents + asset.freightCents;
  const bookValue = Math.max(0, cost - posted);
  const entry = await postJournal(tx, {
    description: `Baja de activo: ${asset.name}${input.note ? `. ${input.note}` : ""}`,
    sourceType: "ASSET_DISPOSAL",
    createdById: input.actorId,
    lines: [
      ...(posted > 0 ? [{ systemKey: "DEPREC_ACUM" as const, debit: posted, memo: asset.id }] : []),
      ...(bookValue > 0 ? [{ systemKey: "GASTOS" as const, debit: bookValue, memo: asset.name }] : []),
      { systemKey: "ACTIVO_FIJO" as const, credit: cost, memo: asset.name },
    ],
  });
  await tx.orm.public.Asset.where({ id: asset.id }).update({
    status: "DISPOSED",
    disposedAt: new Date(),
    disposalNote: input.note?.trim() || null,
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "asset.dispose",
    entity: "Asset",
    entityId: asset.id,
    detail: { totalCents: cost, bookValueCents: bookValue },
  });
  return { number: entry.number, bookValueCents: bookValue };
}

export type AssetView = {
  id: string;
  name: string;
  category: AssetCategory;
  costCents: number;
  freightCents: number;
  investedCents: number;
  depreciationCents: number;
  netCents: number;
  acquiredAt: string;
  usefulLifeMonths: number;
  status: "ACTIVE" | "DISPOSED";
  fundedBy: AssetFunding;
  note: string | null;
  journalNumber: number | null;
};

export async function assetsView(): Promise<{ assets: AssetView[]; investedCents: number }> {
  const rows = await db.orm.public.Asset.orderBy((asset) => asset.acquiredAt.desc()).all();
  const account = await db.orm.public.Account.where({ systemKey: "DEPREC_ACUM" }).first();
  const ids = rows.map((row) => row.id);
  const posted = new Map<string, number>();
  if (account && ids.length > 0) {
    const sums = await db.orm.public.JournalLine
      .where({ accountId: account.id })
      .include("entry", (entry) => entry.select("sourceType"))
      .all();
    for (const line of sums) {
      if (!line.memo || !ids.includes(line.memo)) continue;
      posted.set(line.memo, (posted.get(line.memo) ?? 0) + line.credit - line.debit);
    }
  }
  const entries = await db.orm.public.JournalEntry.where({ sourceType: "ASSET_PURCHASE" })
    .select("id", "number")
    .all();
  const numbers = new Map(entries.map((entry) => [entry.id, entry.number]));
  const assets = rows.map((row) => {
    const investedCents = row.costCents + row.freightCents;
    const depreciationCents = Math.min(investedCents, Math.max(0, posted.get(row.id) ?? 0));
    return {
      id: row.id,
      name: row.name,
      category: categoryOf(row.category),
      costCents: row.costCents,
      freightCents: row.freightCents,
      investedCents,
      depreciationCents,
      netCents: Math.max(0, investedCents - depreciationCents),
      acquiredAt: dayOf(row.acquiredAt),
      usefulLifeMonths: row.usefulLifeMonths,
      status: row.status,
      fundedBy: fundingOf(row.fundedBy),
      note: row.note,
      journalNumber: row.journalEntryId ? numbers.get(row.journalEntryId) ?? null : null,
    };
  });
  return { assets, investedCents: assets.reduce((sum, row) => sum + row.investedCents, 0) };
}

function percent(part: number, total: number) {
  return total > 0 ? Math.round((part / total) * 10_000) / 100 : 0;
}

/** Indicadores de recuperación de la inversión en activos. */
export async function paybackReport() {
  const { assets, investedCents } = await assetsView();
  const today = mexicoDay();
  if (assets.length === 0 || investedCents <= 0) {
    return {
      investedCents: 0,
      recoveredCashCents: 0,
      recoveredAccountingCents: 0,
      remainingCashCents: 0,
      remainingAccountingCents: 0,
      cashProgressPct: 0,
      accountingProgressPct: 0,
      from: today,
      to: today,
      averageDailyCashCents: 0,
      estimatedDays: null as number | null,
      estimatedDate: null as string | null,
      averageContributionPerUnitCents: 0,
      unitsRemaining: null as number | null,
      reached: false,
      accountingReached: false,
    };
  }
  const start = assets.reduce((min, row) => (row.acquiredAt < min ? row.acquiredAt : min), today);
  let recoveredCashCents = 0;
  let recoveredAccountingCents = 0;
  let cursor = monthKeyOf(start);
  const lastMonth = monthKeyOf(today);
  while (cursor <= lastMonth) {
    const days = monthDays(cursor);
    const from = days.find((day) => day >= start) ?? days[0]!;
    const to = days.filter((day) => day <= today).at(-1);
    if (to && from <= to) {
      const period = await profitReport({ from, to, groupBy: "day" });
      recoveredCashCents += period.cashFlow.operatingProfitCents;
      recoveredAccountingCents += period.netProfitCents;
    }
    cursor = shiftMonth(cursor, 1);
  }

  const recentStartDay = shiftDay(today, -29);
  const recent = await profitReport({ from: recentStartDay, to: today, groupBy: "product" });
  const averageDailyCashCents = Math.round(recent.cashFlow.operatingProfitCents / 30);
  const contributionCents = recent.byProduct.reduce((sum, row) => sum + row.contributionCents, 0);
  const paidSales = await db.orm.public.Sale.where({ status: "PAID" })
    .where((sale) => sale.createdAt.gte(new Date(`${recentStartDay}T00:00:00-06:00`)))
    .where((sale) => sale.createdAt.lt(new Date(`${today}T00:00:00-06:00`)))
    .include("lines", (line) => line.select("qtyMilli"))
    .all();
  const units = paidSales.reduce(
    (sum, sale) => sum + sale.lines.reduce((lineSum, line) => lineSum + line.qtyMilli, 0),
    0,
  );
  const averageContributionPerUnitCents = units > 0 ? Math.round(contributionCents / (units / 1000)) : 0;

  const remainingCashCents = Math.max(0, investedCents - recoveredCashCents);
  const remainingAccountingCents = Math.max(0, investedCents - recoveredAccountingCents);
  const estimatedDays =
    remainingCashCents <= 0 ? 0 : averageDailyCashCents > 0 ? Math.ceil(remainingCashCents / averageDailyCashCents) : null;
  return {
    investedCents,
    recoveredCashCents,
    recoveredAccountingCents,
    remainingCashCents,
    remainingAccountingCents,
    cashProgressPct: percent(recoveredCashCents, investedCents),
    accountingProgressPct: percent(recoveredAccountingCents, investedCents),
    from: start,
    to: today,
    averageDailyCashCents,
    estimatedDays,
    estimatedDate: estimatedDays === null ? null : shiftDay(today, estimatedDays),
    averageContributionPerUnitCents,
    unitsRemaining:
      remainingCashCents <= 0 ? 0 : averageContributionPerUnitCents > 0 ? Math.ceil(remainingCashCents / averageContributionPerUnitCents) : null,
    reached: recoveredCashCents >= investedCents,
    accountingReached: recoveredAccountingCents >= investedCents,
  };
}

function shiftDay(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, date! + delta));
  return next.toISOString().slice(0, 10);
}

export function parseAssetPurchase(body: Record<string, unknown>) {
  const rawLines = body.lines;
  if (!Array.isArray(rawLines) || rawLines.length === 0) throw new AppError("Agrega al menos un activo");
  const lines: AssetLine[] = rawLines.map((raw) => {
    const row = raw as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) throw new AppError("Escribe el nombre del activo");
    if (name.length > 80) throw new AppError("El nombre es demasiado largo");
    const note = typeof row.note === "string" ? row.note.trim().slice(0, 120) : undefined;
    return {
      name,
      category: categoryOf(row.category),
      costCents: positiveInt(row.costCents, "El costo"),
      usefulLifeMonths: positiveInt(row.usefulLifeMonths ?? 12, "La vida útil"),
      salvageCents: Math.max(0, Math.round(Number(row.salvageCents ?? 0) || 0)),
      ...(note ? { note } : {}),
    };
  });
  const freightRaw = Number(String(body.freightCents ?? 0).replace(",", "."));
  if (!Number.isInteger(freightRaw) || freightRaw < 0) throw new AppError("El flete debe ser un importe válido");
  return {
    lines,
    freightCents: freightRaw,
    acquiredAt: parseDay(body.acquiredAt),
    fundedBy: fundingOf(body.fundedBy),
    note: typeof body.note === "string" ? body.note.trim().slice(0, 120) : undefined,
  };
}
