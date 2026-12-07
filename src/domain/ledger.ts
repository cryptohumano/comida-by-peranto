import { db } from "../prisma/db.ts";
import { AppError } from "./errors.ts";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const CHART = [
  { code: "1100", name: "Caja de cambio", kind: "ASSET", systemKey: "CAJA" },
  { code: "1110", name: "Banco", kind: "ASSET", systemKey: "BANCO" },
  { code: "1115", name: "Reserva de insumos", kind: "ASSET", systemKey: "CAJA_INSUMOS" },
  { code: "1200", name: "Inventario de insumos", kind: "ASSET", systemKey: "INV_INSUMOS" },
  { code: "1210", name: "Inventario de producto terminado", kind: "ASSET", systemKey: "INV_PT" },
  { code: "1300", name: "Equipo y mobiliario", kind: "ASSET", systemKey: "ACTIVO_FIJO" },
  { code: "1310", name: "Depreciación acumulada", kind: "ASSET", systemKey: "DEPREC_ACUM" },
  { code: "2100", name: "Proveedores", kind: "LIABILITY", systemKey: "CXP" },
  { code: "2110", name: "Anticipos de clientes", kind: "LIABILITY", systemKey: "ANTICIPOS_CLIENTES" },
  { code: "3100", name: "Capital", kind: "EQUITY", systemKey: "CAPITAL" },
  { code: "3200", name: "Retiros de utilidad", kind: "EQUITY", systemKey: "RETIROS_UTILIDAD" },
  { code: "4100", name: "Ventas", kind: "INCOME", systemKey: "VENTAS" },
  { code: "4200", name: "Sobrante de caja", kind: "INCOME", systemKey: "SOBRANTE" },
  { code: "4300", name: "Otros ingresos", kind: "INCOME", systemKey: "OTROS_INGRESOS" },
  { code: "4400", name: "Ingresos por cancelación", kind: "INCOME", systemKey: "INGRESOS_CANCELACION" },
  { code: "5100", name: "Costo de ventas", kind: "EXPENSE", systemKey: "COGS" },
  { code: "5200", name: "Merma", kind: "EXPENSE", systemKey: "MERMA" },
  { code: "5250", name: "Ajuste de inventario", kind: "EXPENSE", systemKey: "AJUSTE_INVENTARIO" },
  { code: "5300", name: "Faltante de caja", kind: "EXPENSE", systemKey: "FALTANTE" },
  { code: "5400", name: "Gastos del puesto", kind: "EXPENSE", systemKey: "GASTOS" },
  { code: "5500", name: "Comisiones de plataformas", kind: "EXPENSE", systemKey: "COMISIONES" },
  { code: "5600", name: "Depreciación de equipo", kind: "EXPENSE", systemKey: "DEPRECIACION" },
] as const;

export type SystemKey = (typeof CHART)[number]["systemKey"];
export type AccountKind = (typeof CHART)[number]["kind"];
export type SourceType =
  | "OPENING"
  | "PURCHASE"
  | "PRODUCTION"
  | "SALE"
  | "WASTE"
  | "INVENTORY_ADJUSTMENT"
  | "MANUAL"
  | "SHIFT"
  | "PAYMENT"
  | "FINANCE"
  | "ASSET_PURCHASE"
  | "DEPRECIATION"
  | "ASSET_DISPOSAL";

export type DraftLine = {
  systemKey?: SystemKey;
  code?: string;
  debit?: number;
  credit?: number;
  memo?: string;
};

type AccountRow = {
  id: string;
  code: string;
  name: string;
  kind: AccountKind;
  systemKey: string | null;
};

export function normalBalance(kind: AccountKind, debit: number, credit: number): number {
  return kind === "ASSET" || kind === "EXPENSE" ? debit - credit : credit - debit;
}

async function counterFloor(tx: Tx, key: string): Promise<number> {
  const top = async (query: Promise<{ number: number } | null>) => (await query)?.number ?? 0;
  switch (key) {
    case "journal":
      return top(tx.orm.public.JournalEntry.orderBy((row) => row.number.desc()).select("number").first());
    case "production":
      return top(tx.orm.public.ProductionBatch.orderBy((row) => row.number.desc()).select("number").first());
    case "purchase":
      return top(tx.orm.public.Purchase.orderBy((row) => row.number.desc()).select("number").first());
    case "sale":
      return top(tx.orm.public.Sale.orderBy((row) => row.number.desc()).select("number").first());
    case "order":
      return top(tx.orm.public.Order.orderBy((row) => row.number.desc()).select("number").first());
    case "waste":
      return top(tx.orm.public.WasteRecord.orderBy((row) => row.number.desc()).select("number").first());
    case "inventory_adjustment":
      return top(
        tx.orm.public.InventoryAdjustment.orderBy((row) => row.number.desc()).select("number").first(),
      );
    default:
      return 0;
  }
}

export async function nextNumber(tx: Tx, key: string): Promise<number> {
  const floor = await counterFloor(tx, key);
  let row = await tx.orm.public.Counter.where({ key }).forUpdate().first();
  if (!row) {
    await tx.orm.public.Counter.create({ key, value: floor });
    row = await tx.orm.public.Counter.where({ key }).forUpdate().first();
  }
  if (!row) throw new AppError("No se pudo tomar el folio");
  if (row.value < floor) {
    await tx.orm.public.Counter.where({ key }).update({ value: floor });
    row = { ...row, value: floor };
  }
  const value = row.value + 1;
  await tx.orm.public.Counter.where({ key }).update({ value });
  return value;
}

export async function postJournal(
  tx: Tx,
  input: {
    description: string;
    sourceType: SourceType;
    sourceId?: string | null;
    category?: string | null;
    createdById: string;
    lines: DraftLine[];
    reversesId?: string | null;
    shiftId?: string | null;
    postedAt?: Date;
  },
) {
  const accounts = (await tx.orm.public.Account.all()) as AccountRow[];
  const byKey = new Map(accounts.filter((a) => a.systemKey).map((a) => [a.systemKey, a]));
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const lines = input.lines.map((line) => {
    const debit = line.debit ?? 0;
    const credit = line.credit ?? 0;
    if (!Number.isInteger(debit) || !Number.isInteger(credit) || debit < 0 || credit < 0) {
      throw new AppError("Los importes del asiento deben ser centavos enteros");
    }
    if (debit > 0 && credit > 0) throw new AppError("Una línea no puede tener cargo y abono");
    const account = line.systemKey ? byKey.get(line.systemKey) : line.code ? byCode.get(line.code) : undefined;
    if (!account) throw new AppError("Cuenta contable desconocida");
    return { account, debit, credit, memo: line.memo?.trim() || null };
  }).filter((line) => line.debit > 0 || line.credit > 0);

  const debit = lines.reduce((sum, line) => sum + line.debit, 0);
  const credit = lines.reduce((sum, line) => sum + line.credit, 0);
  if (lines.length < 2 || debit !== credit || debit <= 0) {
    throw new AppError("El asiento no cuadra");
  }

  // Bloquea las cuentas en orden estable: evita interbloqueos y serializa los saldos.
  const locked = [...new Set(lines.map((line) => line.account.id))].sort();
  for (const id of locked) await tx.orm.public.Account.where({ id }).forUpdate().first();

  const number = await nextNumber(tx, "journal");
  const entry = await tx.orm.public.JournalEntry.create({
    number,
    description: input.description.trim(),
    sourceType: input.sourceType,
    sourceId: input.sourceId ?? null,
    category: input.category ?? null,
    shiftId: input.shiftId ?? null,
    createdById: input.createdById,
    reversesId: input.reversesId ?? null,
    ...(input.postedAt ? { postedAt: input.postedAt } : {}),
  });
  for (const line of lines) {
    await tx.orm.public.JournalLine.create({
      entryId: entry.id,
      accountId: line.account.id,
      debit: line.debit,
      credit: line.credit,
      ...(line.memo ? { memo: line.memo } : {}),
    });
  }
  return entry;
}

export async function ensureChart() {
  const rows = await db.orm.public.Account.select("code").all();
  const codes = new Set(rows.map((row) => row.code));
  for (const account of CHART) {
    if (codes.has(account.code)) continue;
    await db.orm.public.Account.create({ ...account });
  }
}

/** Evita folios repetidos si Counter quedó detrás del máximo real (respaldos, migraciones). */
export async function ensureCounters() {
  const specs: { key: string; max: () => Promise<number> }[] = [
    {
      key: "journal",
      max: async () =>
        (await db.orm.public.JournalEntry.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "production",
      max: async () =>
        (await db.orm.public.ProductionBatch.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "purchase",
      max: async () =>
        (await db.orm.public.Purchase.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "sale",
      max: async () =>
        (await db.orm.public.Sale.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "order",
      max: async () =>
        (await db.orm.public.Order.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "waste",
      max: async () =>
        (await db.orm.public.WasteRecord.orderBy((row) => row.number.desc()).select("number").first())?.number ?? 0,
    },
    {
      key: "inventory_adjustment",
      max: async () =>
        (await db.orm.public.InventoryAdjustment.orderBy((row) => row.number.desc()).select("number").first())
          ?.number ?? 0,
    },
  ];
  for (const { key, max } of specs) {
    const floor = await max();
    const row = await db.orm.public.Counter.where({ key }).first();
    if (!row) {
      await db.orm.public.Counter.create({ key, value: floor });
    } else if (row.value < floor) {
      await db.orm.public.Counter.where({ key }).update({ value: floor });
    }
  }
}

export async function accountBalance(tx: Tx, systemKey: SystemKey): Promise<number> {
  // Bloquea la fila para que dos operaciones no gasten el mismo saldo a la vez.
  const account = await tx.orm.public.Account.where({ systemKey }).forUpdate().first();
  if (!account) throw new AppError(`Falta la cuenta ${systemKey}`);
  const sums = await tx.orm.public.JournalLine.where({ accountId: account.id }).aggregate((agg) => ({
    debit: agg.sum("debit"),
    credit: agg.sum("credit"),
  }));
  return normalBalance(account.kind, sums.debit ?? 0, sums.credit ?? 0);
}

export async function trialBalance(client: Tx | typeof db = db) {
  // Una sola lectura de líneas: evita una consulta agregada por cuenta.
  const [accounts, lines] = await Promise.all([
    client.orm.public.Account.orderBy((account) => account.code.asc()).all(),
    client.orm.public.JournalLine.select("accountId", "debit", "credit").all(),
  ]);
  const sums = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const row = sums.get(line.accountId) ?? { debit: 0, credit: 0 };
    row.debit += line.debit;
    row.credit += line.credit;
    sums.set(line.accountId, row);
  }
  let debit = 0;
  let credit = 0;
  const rows = accounts.map((account) => {
    const sum = sums.get(account.id) ?? { debit: 0, credit: 0 };
    debit += sum.debit;
    credit += sum.credit;
    return {
      id: account.id,
      code: account.code,
      name: account.name,
      kind: account.kind,
      systemKey: account.systemKey,
      debit: sum.debit,
      credit: sum.credit,
      balance: normalBalance(account.kind, sum.debit, sum.credit),
    };
  });
  return { rows, debit, credit, balanced: debit === credit };
}
