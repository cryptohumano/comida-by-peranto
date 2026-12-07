import { AppError } from "./errors.ts";
import { audit, openShiftIdFor } from "./ops.ts";
import { accountBalance, postJournal, trialBalance, type SystemKey, type Tx } from "./ledger.ts";
import { CASH_CUSHION_CENTS } from "./cash-policy.ts";
import { expenseCategoryLabel, expenseCategoryOf } from "./expense-categories.ts";
import { profitReport } from "./profit.ts";
import { mexicoDay } from "./stats.ts";
import { db } from "../prisma/db.ts";

export type Purse = "CAJA" | "BANCO" | "CAJA_INSUMOS";
export type CashPurse = "CAJA" | "CAJA_INSUMOS";
export type FinanceKind = "fund" | "withdraw" | "profit" | "expense" | "income";

type MovementInput = {
  actorId: string;
  into: Purse;
  amountCents: number;
  note?: string;
  category?: string;
  postedAt?: Date;
};

function pesos(cents: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

function place(into: Purse) {
  if (into === "CAJA") return "la caja de cambio";
  if (into === "CAJA_INSUMOS") return "la reserva de insumos";
  return "el banco";
}

function purseLabel(into: Purse) {
  if (into === "CAJA") return "caja de cambio";
  if (into === "CAJA_INSUMOS") return "reserva de insumos";
  return "banco";
}

function amountOf(cents: number) {
  if (!Number.isInteger(cents) || cents <= 0) throw new AppError("El importe debe ser mayor a cero");
  return cents;
}

function noteOf(value: string | undefined, required: boolean) {
  const note = value?.trim() ?? "";
  if (required && !note) throw new AppError("Escribe para qué fue");
  if (note.length > 80) throw new AppError("La nota es demasiado larga");
  return note;
}

function withNote(base: string, note: string) {
  return note ? `${base}. ${note}` : base;
}

async function needBalance(tx: Tx, into: Purse, cents: number) {
  const available = await accountBalance(tx, into);
  if (available < cents) {
    throw new AppError(`En ${place(into)} hay ${pesos(available)} y este movimiento es de ${pesos(cents)}.`);
  }
  return available;
}

export async function fundShop(tx: Tx, input: MovementInput) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  const description = withNote(`Dinero metido a ${purseLabel(input.into)}`, note);
  const entry = await postJournal(tx, {
    description,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: input.into, debit: cents },
      { systemKey: "CAPITAL", credit: cents },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.fund",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

export async function withdrawShop(tx: Tx, input: MovementInput) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  await needBalance(tx, input.into, cents);
  const description = withNote(`Dinero sacado de ${purseLabel(input.into)}`, note);
  const entry = await postJournal(tx, {
    description,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: "CAPITAL", debit: cents },
      { systemKey: input.into, credit: cents },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.withdraw",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

const DAY_MS = 86_400_000;
const COVERAGE_WINDOW_DAYS = 30;
const LOW_COVERAGE_DAYS = 7;

/** Calcula cuánto se puede retirar como utilidad sin tocar el colchón de caja. */
export function withdrawableAmount(input: {
  profitCents: number;
  alreadyTakenCents: number;
  cajaCents: number;
  cushionCents: number;
}) {
  const remainingProfitCents = Math.max(
    0,
    input.profitCents - Math.max(0, input.alreadyTakenCents),
  );
  const availableCents = Math.max(0, input.cajaCents - input.cushionCents);
  return {
    remainingProfitCents,
    availableCents,
    suggestedCents: Math.min(remainingProfitCents, availableCents),
  };
}

/** Días de inventario al ritmo de consumo reciente (costo de ventas + merma). */
export function inventoryCoverage(input: {
  inventoryCents: number;
  consumptionCents: number;
  windowDays: number;
}) {
  const windowDays = Math.max(0, Math.floor(input.windowDays));
  if (windowDays === 0 || input.consumptionCents <= 0) {
    return { dailyConsumptionCents: 0, coverageDays: null, low: false };
  }
  const dailyConsumptionCents = Math.round(input.consumptionCents / windowDays);
  if (dailyConsumptionCents <= 0) {
    return { dailyConsumptionCents: 0, coverageDays: null, low: false };
  }
  const coverageDays =
    Math.round((Math.max(0, input.inventoryCents) / dailyConsumptionCents) * 10) / 10;
  return {
    dailyConsumptionCents,
    coverageDays,
    low: coverageDays < LOW_COVERAGE_DAYS,
  };
}

function coverageWindow(from: string, to: string) {
  const end = new Date(`${to}T00:00:00-06:00`).getTime();
  const start = Math.max(
    new Date(`${from}T00:00:00-06:00`).getTime(),
    end - (COVERAGE_WINDOW_DAYS - 1) * DAY_MS,
  );
  const windowFrom = mexicoDay(new Date(start));
  const windowDays =
    Math.round(
      (end - new Date(`${windowFrom}T00:00:00-06:00`).getTime()) / DAY_MS,
    ) + 1;
  return { windowFrom, windowDays };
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

/**
 * Suma la utilidad neta y la utilidad de efectivo desde el inicio.
 * Se parte en bloques de 366 días porque `profitReport` limita el rango.
 */
async function accumulatedProfit(from: string, to: string) {
  const start = new Date(`${from}T00:00:00-06:00`).getTime();
  const end = new Date(`${to}T00:00:00-06:00`).getTime();
  let netProfitCents = 0;
  let cashProfitCents = 0;
  let cursor = start;
  while (cursor <= end) {
    const chunkEnd = Math.min(end, cursor + 365 * DAY_MS);
    const report = await profitReport({
      from: mexicoDay(new Date(cursor)),
      to: mexicoDay(new Date(chunkEnd)),
      groupBy: "day",
    });
    netProfitCents += report.netProfitCents;
    cashProfitCents += report.cashFlow.operatingProfitCents;
    cursor = chunkEnd + DAY_MS;
  }
  return { netProfitCents, cashProfitCents };
}

/** Utilidad acumulada disponible para retirar, topada por el efectivo menos el colchón de cambio. */
export async function withdrawableProfit(client: Tx | typeof db = db) {
  const today = mexicoDay();
  const start = await businessStartDay();
  const from = start ?? today;
  const { windowFrom, windowDays } = coverageWindow(from, today);
  const [profit, recent, books] = await Promise.all([
    accumulatedProfit(from, today),
    profitReport({ from: windowFrom, to: today, groupBy: "day" }),
    trialBalance(client),
  ]);
  const row = (key: string) => books.rows.find((account) => account.systemKey === key);
  const retiros = row("RETIROS_UTILIDAD");
  const alreadyTakenCents = Math.max(0, (retiros?.debit ?? 0) - (retiros?.credit ?? 0));
  const cajaCents = row("CAJA")?.balance ?? 0;
  const reservaCents = row("CAJA_INSUMOS")?.balance ?? 0;
  const cashTotalCents = cajaCents + reservaCents;
  const inventoryCents = row("INV_INSUMOS")?.balance ?? 0;
  const amounts = withdrawableAmount({
    profitCents: profit.netProfitCents,
    alreadyTakenCents,
    cajaCents: cashTotalCents,
    cushionCents: CASH_CUSHION_CENTS,
  });
  const coverage = inventoryCoverage({
    inventoryCents,
    consumptionCents: recent.cogsCents + recent.waste.totalCents,
    windowDays,
  });
  return {
    from,
    to: today,
    netProfitCents: profit.netProfitCents,
    cashProfitCents: profit.cashProfitCents,
    inventoryCents,
    alreadyTakenCents,
    ...amounts,
    cajaCents,
    reservaCents,
    cashTotalCents,
    cushionCents: CASH_CUSHION_CENTS,
    coverage: {
      ...coverage,
      windowFrom,
      windowDays,
    },
  };
}

export async function withdrawProfit(tx: Tx, input: MovementInput) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  if (input.into !== "CAJA" && input.into !== "CAJA_INSUMOS") {
    throw new AppError("El retiro de utilidad sale de la caja de cambio o de la reserva de insumos");
  }
  await needBalance(tx, input.into, cents);
  const summary = await withdrawableProfit(tx);
  if (cents > summary.remainingProfitCents) {
    throw new AppError(
      summary.remainingProfitCents <= 0
        ? "No hay utilidad acumulada disponible para retirar."
        : `La utilidad acumulada que queda es ${pesos(summary.remainingProfitCents)}.`,
    );
  }
  if (cents > summary.availableCents) {
    throw new AppError(
      `Deja al menos ${pesos(CASH_CUSHION_CENTS)} en la caja de cambio. El máximo que puedes retirar es ${pesos(summary.availableCents)}.`,
    );
  }
  if (input.into === "CAJA" && summary.cajaCents - cents < CASH_CUSHION_CENTS) {
    throw new AppError(`Deja al menos ${pesos(CASH_CUSHION_CENTS)} en la caja de cambio.`);
  }
  const entry = await postJournal(tx, {
    description: withNote("Retiro de utilidad acumulada", note),
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: "RETIROS_UTILIDAD", debit: cents },
      { systemKey: input.into, credit: cents },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.withdraw_profit",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

export async function recordExpense(tx: Tx, input: MovementInput) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  const category = expenseCategoryOf(input.category);
  const label = expenseCategoryLabel(category);
  const concept = note ? `${label}: ${note}` : label;
  await needBalance(tx, input.into, cents);
  const entry = await postJournal(tx, {
    description: `Gasto: ${concept}`,
    sourceType: "FINANCE",
    category,
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: "GASTOS", debit: cents, memo: concept },
      { systemKey: input.into, credit: cents, memo: concept },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.expense",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note, category, label },
  });
  return { number: entry.number, amountCents: cents };
}

export async function recordIncome(tx: Tx, input: MovementInput) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, true);
  const entry = await postJournal(tx, {
    description: `Ingreso: ${note}`,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: input.into, debit: cents, memo: note },
      { systemKey: "OTROS_INGRESOS", credit: cents, memo: note },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.income",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

export async function transferCash(
  tx: Tx,
  input: {
    actorId: string;
    from: CashPurse;
    to: CashPurse;
    amountCents: number;
    note?: string;
    postedAt?: Date;
  },
) {
  if (input.from === input.to) throw new AppError("Elige cuentas distintas");
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  await needBalance(tx, input.from, cents);
  const description = withNote(
    input.to === "CAJA_INSUMOS" ? "Traspaso a reserva de insumos" : "Traspaso a caja de cambio",
    note,
  );
  const entry = await postJournal(tx, {
    description,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId, input.postedAt),
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
    lines: [
      { systemKey: input.to, debit: cents },
      { systemKey: input.from, credit: cents },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.transfer",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { from: input.from, to: input.to, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

export async function undoFinance(tx: Tx, input: { actorId: string; entryId: string }) {
  const entry = await tx.orm.public.JournalEntry.where({ id: input.entryId }).forUpdate().first();
  const legacyFund = entry?.sourceType === "MANUAL" && entry.description.startsWith("Dinero metido");
  if (!entry || (entry.sourceType !== "FINANCE" && !legacyFund)) {
    throw new AppError("Ese movimiento no se puede deshacer", 404);
  }
  if (entry.reversesId) throw new AppError("Ese movimiento ya se deshizo");
  const reversal = await tx.orm.public.JournalEntry.where({ reversesId: entry.id }).first();
  if (reversal) throw new AppError("Ese movimiento ya se deshizo");
  const lines = await tx.orm.public.JournalLine.where({ entryId: entry.id })
    .include("account", (account) => account.select("systemKey"))
    .all();
  const cash = lines.find(
    (line) =>
      line.account?.systemKey === "CAJA" ||
      line.account?.systemKey === "CAJA_INSUMOS" ||
      line.account?.systemKey === "BANCO",
  );
  if (!cash?.account?.systemKey) throw new AppError("Ese movimiento no se puede deshacer");
  const into = cash.account.systemKey as Purse;
  if (cash.debit > 0) await needBalance(tx, into, cash.debit);
  const posted = await postJournal(tx, {
    description: `Se deshizo: ${entry.description}`,
    sourceType: entry.sourceType === "FINANCE" ? "FINANCE" : "MANUAL",
    createdById: input.actorId,
    reversesId: entry.id,
    shiftId: await openShiftIdFor(tx, input.actorId),
    lines: lines.flatMap((line) => {
      const systemKey = line.account?.systemKey;
      if (!systemKey) return [];
      return [{ systemKey: systemKey as SystemKey, debit: line.credit, credit: line.debit }];
    }),
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.undo",
    entity: "JournalEntry",
    entityId: posted.id,
    detail: { reverses: entry.id, into, amountCents: cash.debit || cash.credit },
  });
  return { number: posted.number, amountCents: cash.debit || cash.credit, into };
}

function canUndo(entry: { id: string; sourceType: string; description: string; reversesId: string | null }, undone: Set<string>) {
  if (entry.reversesId || undone.has(entry.id)) return false;
  if (entry.sourceType === "FINANCE") return true;
  return entry.sourceType === "MANUAL" && entry.description.startsWith("Dinero metido");
}

export async function financeView() {
  const books = await trialBalance();
  const balance = (key: string) => books.rows.find((row) => row.systemKey === key)?.balance ?? 0;
  const entries = await db.orm.public.JournalEntry
    .include("lines", (line) => line.include("account", (account) => account.select("systemKey")))
    .orderBy((entry) => entry.postedAt.desc())
    .limit(80)
    .all();
  const marked = await db.orm.public.JournalEntry.where((entry) => entry.reversesId.isNotNull())
    .select("reversesId")
    .all();
  const undone = new Set(marked.flatMap((row) => (row.reversesId ? [row.reversesId] : [])));
  const movements = entries.flatMap((entry) => entry.lines.flatMap((line) => {
    const purse = line.account?.systemKey;
    if (purse !== "CAJA" && purse !== "CAJA_INSUMOS" && purse !== "BANCO") return [];
    const amountCents = line.debit > 0 ? line.debit : line.credit;
    if (amountCents <= 0) return [];
    return [{
      id: entry.id,
      postedAt: entry.postedAt,
      description: entry.description,
      sourceType: entry.sourceType,
      category: entry.category ?? null,
      purse,
      direction: line.debit > 0 ? "in" as const : "out" as const,
      amountCents,
      undoable: canUndo(entry, undone) && (line.debit <= 0 || line.debit <= balance(purse)),
    }];
  }));
  const cajaCents = balance("CAJA");
  const reservaCents = balance("CAJA_INSUMOS");
  const bancoCents = balance("BANCO");
  return {
    cajaCents,
    reservaCents,
    bancoCents,
    cashTotalCents: cajaCents + reservaCents,
    movements,
  };
}
