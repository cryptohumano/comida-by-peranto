import { AppError } from "./errors.ts";
import { audit, openShiftIdFor } from "./ops.ts";
import { accountBalance, postJournal, trialBalance, type SystemKey, type Tx } from "./ledger.ts";
import { db } from "../prisma/db.ts";

export type Purse = "CAJA" | "BANCO";
export type FinanceKind = "fund" | "withdraw" | "expense" | "income";

function pesos(cents: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

function place(into: Purse) {
  return into === "CAJA" ? "caja" : "el banco";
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
}

export async function fundShop(
  tx: Tx,
  input: { actorId: string; into: Purse; amountCents: number; note?: string },
) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  const description = withNote(input.into === "CAJA" ? "Dinero metido a caja" : "Dinero metido al banco", note);
  const entry = await postJournal(tx, {
    description,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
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

export async function withdrawShop(
  tx: Tx,
  input: { actorId: string; into: Purse; amountCents: number; note?: string },
) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, false);
  await needBalance(tx, input.into, cents);
  const description = withNote(input.into === "CAJA" ? "Dinero sacado de caja" : "Dinero sacado del banco", note);
  const entry = await postJournal(tx, {
    description,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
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

export async function recordExpense(
  tx: Tx,
  input: { actorId: string; into: Purse; amountCents: number; note?: string },
) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, true);
  await needBalance(tx, input.into, cents);
  const entry = await postJournal(tx, {
    description: `Gasto: ${note}`,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
    lines: [
      { systemKey: "GASTOS", debit: cents, memo: note },
      { systemKey: input.into, credit: cents, memo: note },
    ],
  });
  await audit(tx, {
    actorId: input.actorId,
    action: "cash.expense",
    entity: "JournalEntry",
    entityId: entry.id,
    detail: { into: input.into, amountCents: cents, note },
  });
  return { number: entry.number, amountCents: cents };
}

export async function recordIncome(
  tx: Tx,
  input: { actorId: string; into: Purse; amountCents: number; note?: string },
) {
  const cents = amountOf(input.amountCents);
  const note = noteOf(input.note, true);
  const entry = await postJournal(tx, {
    description: `Ingreso: ${note}`,
    sourceType: "FINANCE",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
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
  const cash = lines.find((line) => line.account?.systemKey === "CAJA" || line.account?.systemKey === "BANCO");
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
    if (purse !== "CAJA" && purse !== "BANCO") return [];
    const amountCents = line.debit > 0 ? line.debit : line.credit;
    if (amountCents <= 0) return [];
    return [{
      id: entry.id,
      postedAt: entry.postedAt,
      description: entry.description,
      sourceType: entry.sourceType,
      purse,
      direction: line.debit > 0 ? "in" as const : "out" as const,
      amountCents,
      undoable: canUndo(entry, undone) && (line.debit <= 0 || line.debit <= balance(purse)),
    }];
  }));
  return { cajaCents: balance("CAJA"), bancoCents: balance("BANCO"), movements };
}
