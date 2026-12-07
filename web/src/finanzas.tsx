import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "./api";
import { money, pesosToCents } from "./format";
import { allowed, useSession } from "./session";
import { useToast } from "./toast";
import { useShop } from "./shop";
import { ConfirmAction } from "./components";
import { Icon } from "./components/icon";
import { Badge, Banner, mexicoDateTime, mexicoDateTimeInput, mexicoInputToIso, Modal } from "./ui";
import { CASH_CUSHION_CENTS } from "../../src/domain/cash-policy.ts";
import {
  EXPENSE_CATEGORIES,
  expenseCategoryLabel,
  type ExpenseCategory,
} from "../../src/domain/expense-categories.ts";

type Purse = "CAJA" | "BANCO" | "CAJA_INSUMOS";
type Kind = "fund" | "withdraw" | "expense" | "income";
type Movement = {
  id: string;
  postedAt: string;
  description: string;
  sourceType: string;
  category: string | null;
  purse: Purse;
  direction: "in" | "out";
  amountCents: number;
  undoable: boolean;
};
type Snapshot = {
  cajaCents: number;
  reservaCents: number;
  bancoCents: number;
  cashTotalCents: number;
  movements: Movement[];
};
type Withdrawable = {
  from: string;
  to: string;
  netProfitCents: number;
  cashProfitCents: number;
  inventoryCents: number;
  alreadyTakenCents: number;
  remainingProfitCents: number;
  cajaCents: number;
  reservaCents: number;
  cashTotalCents: number;
  cushionCents: number;
  availableCents: number;
  suggestedCents: number;
  coverage: {
    dailyConsumptionCents: number;
    coverageDays: number | null;
    low: boolean;
    windowFrom: string;
    windowDays: number;
  };
};
type HeroTab = "balance" | "moves";
type FeedFilter = "all" | "gastos" | "ingresos";

const ACTIONS: Record<
  Kind,
  { label: string; short: string; hint: string; needsNote: boolean; dockIcon: string }
> = {
  fund: {
    label: "Meter dinero",
    short: "Meter lana",
    hint: "Aportación del negocio. Entra a la cuenta que elijas.",
    needsNote: false,
    dockIcon: "arrow_downward",
  },
  withdraw: {
    label: "Sacar dinero",
    short: "Sacar dinero",
    hint: "Saca capital de la cuenta. Para la ganancia acumulada, usa «Retirar utilidad».",
    needsNote: false,
    dockIcon: "arrow_upward",
  },
  expense: {
    label: "Anotar un gasto",
    short: "Anotar gasto",
    hint: "Gasto del negocio. Elige categoría y, si quieres, una nota. Para gastos personales usa «Sacar dinero».",
    needsNote: false,
    dockIcon: "receipt_long",
  },
  income: {
    label: "Anotar un ingreso",
    short: "Otro ingreso",
    hint: "Dinero que no es una venta del puesto.",
    needsNote: true,
    dockIcon: "savings",
  },
};

const ORIGIN: Record<string, string> = {
  PURCHASE: "Compra",
  SALE: "Venta",
  PAYMENT: "Pago",
  FINANCE: "Finanzas",
  MANUAL: "Ajuste",
  SHIFT: "Turno",
  OPENING: "Apertura",
  PRODUCTION: "Horno",
  WASTE: "Merma",
};



function dayBounds(dayOffset: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(Date.now() + dayOffset * 86_400_000));
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  const start = new Date(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00-06:00`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start: start.getTime(), end: end.getTime() };
}

function netFlow(movements: Movement[], start: number, end: number) {
  return movements.reduce((sum, row) => {
    const t = new Date(row.postedAt).getTime();
    if (t < start || t >= end) return sum;
    return sum + (row.direction === "in" ? row.amountCents : -row.amountCents);
  }, 0);
}

function movementIcon(row: Movement) {
  if (row.sourceType === "SALE") return "point_of_sale";
  if (row.sourceType === "PURCHASE" || row.sourceType === "PAYMENT") return "shopping_cart";
  if (row.direction === "in") return "move_to_inbox";
  if (row.description.toLowerCase().includes("gasto") || row.sourceType === "FINANCE") return "receipt_long";
  return "payments";
}

export function FinanzasPage() {
  const toast = useToast();
  const { shop } = useShop();
  const { actor } = useSession();
  const [searchParams] = useSearchParams();
  const initialKind = searchParams.get("kind");
  const canPost = allowed(actor, "ledger.post");
  const expressRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  const [data, setData] = useState<Snapshot | null>(null);
  const [purse, setPurse] = useState<Purse>("CAJA");
  const [kind, setKind] = useState<Kind>(initialKind === "expense" ? "expense" : "fund");
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>("OTROS");
  const [amount, setAmount] = useState("");
  const [amountMode, setAmountMode] = useState<"money" | "percent">("money");
  const [note, setNote] = useState("");
  const [occurredAt, setOccurredAt] = useState(() => mexicoDateTimeInput());
  const [occurredAtTouched, setOccurredAtTouched] = useState(false);
  const [withdrawable, setWithdrawable] = useState<Withdrawable | null>(null);
  const [profitOpen, setProfitOpen] = useState(false);
  const [profitAmount, setProfitAmount] = useState("");
  const [profitNote, setProfitNote] = useState("");
  const [profitAt, setProfitAt] = useState(() => mexicoDateTimeInput());
  const [profitBusy, setProfitBusy] = useState(false);
  const [profitError, setProfitError] = useState("");
  const [profitPurse, setProfitPurse] = useState<"CAJA" | "CAJA_INSUMOS">("CAJA_INSUMOS");
  const [transferOpen, setTransferOpen] = useState<"to-reserve" | "to-caja" | null>(null);
  const [transferAmount, setTransferAmount] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [undoId, setUndoId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [heroTab, setHeroTab] = useState<HeroTab>("balance");
  const [hideBalance, setHideBalance] = useState(false);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const action = ACTIONS[kind];

  async function loadWithdrawable() {
    if (!canPost) {
      setWithdrawable(null);
      return;
    }
    setWithdrawable(await api<Withdrawable>("/api/finance/withdrawable"));
  }

  async function load() {
    setData(await api<Snapshot>("/api/finance"));
    await loadWithdrawable().catch(() => undefined);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (initialKind !== "expense") return;
    const timer = setTimeout(() => {
      expressRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("fin-amount")?.focus();
    }, 350);
    return () => clearTimeout(timer);
  }, [initialKind]);

  const totalCents = (data?.cajaCents ?? 0) + (data?.reservaCents ?? 0) + (data?.bancoCents ?? 0);

  const delta = useMemo(() => {
    if (!data?.movements.length) return null;
    const today = dayBounds(0);
    const yesterday = dayBounds(-1);
    const todayNet = netFlow(data.movements, today.start, today.end);
    const yesterdayNet = netFlow(data.movements, yesterday.start, yesterday.end);
    const diff = todayNet - yesterdayNet;
    const base = Math.abs(yesterdayNet);
    const pct = base > 0 ? (diff / base) * 100 : diff !== 0 ? null : 0;
    return { diff, pct, todayNet, yesterdayNet };
  }, [data?.movements, totalCents]);

  const purseBalanceCents =
    purse === "CAJA"
      ? (data?.cajaCents ?? 0)
      : purse === "CAJA_INSUMOS"
        ? (data?.reservaCents ?? 0)
        : (data?.bancoCents ?? 0);

  const percentPreview = useMemo(() => {
    if (amountMode !== "percent" || !amount.trim()) return null;
    const pct = Number(amount.replace(",", "."));
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return null;
    const cents = Math.round((purseBalanceCents * pct) / 100);
    return { pct, cents };
  }, [amount, amountMode, purseBalanceCents]);

  const filteredMovements = useMemo(() => {
    const rows = data?.movements ?? [];
    if (feedFilter === "gastos") return rows.filter((row) => row.direction === "out");
    if (feedFilter === "ingresos") return rows.filter((row) => row.direction === "in");
    return rows;
  }, [data?.movements, feedFilter]);

  function focusExpress() {
    expressRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => document.getElementById("fin-amount")?.focus(), 320);
  }

  function quickAction(next: Kind) {
    setKind(next);
    setError("");
    focusExpress();
    toast.ok(ACTIONS[next].hint);
  }

  function onHeroTab(tab: HeroTab) {
    setHeroTab(tab);
    if (tab === "moves") feedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(event?: FormEvent) {
    event?.preventDefault();
    let amountCents = 0;
  try {
      if (amountMode === "percent") {
        const pct = Number(amount.replace(",", "."));
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
          setError("Escribe un porcentaje entre 0 y 100");
          return;
        }
        if (purseBalanceCents <= 0) {
          setError("No hay saldo en esa cuenta para calcular el porcentaje");
          return;
        }
        amountCents = Math.round((purseBalanceCents * pct) / 100);
      } else {
        amountCents = pesosToCents(amount || "0");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Importe inválido");
      return;
    }
    if (amountCents <= 0) {
      setError("Escribe el importe");
      return;
    }
    if (action.needsNote && !note.trim()) {
      setError("Escribe para qué fue");
      return;
    }
    const chosenOccurredAt = occurredAtTouched ? occurredAt : mexicoDateTimeInput();
    let occurredAtIso: string;
    try {
      occurredAtIso = mexicoInputToIso(chosenOccurredAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/finance", {
        method: "POST",
        body: JSON.stringify({
          kind,
          into: purse,
          amountCents,
          note: note.trim(),
          ...(kind === "expense" ? { category: expenseCategory } : {}),
          occurredAt: occurredAtIso,
        }),
      });
      setAmount("");
      setNote("");
      setOccurredAt(mexicoDateTimeInput());
      setOccurredAtTouched(false);
      toast.ok("Movimiento anotado.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anotar");
    } finally {
      setBusy(false);
    }
  }

  async function undo(id: string) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/finance/${id}/undo`, { method: "POST" });
      setUndoId(null);
      toast.ok("Movimiento deshecho.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo deshacer");
    } finally {
      setBusy(false);
    }
  }

  async function openProfit() {
    setProfitError("");
    try {
      const fresh = await api<Withdrawable>("/api/finance/withdrawable");
      setWithdrawable(fresh);
      if (fresh.suggestedCents <= 0) {
        setError(
          fresh.remainingProfitCents <= 0
            ? "No hay utilidad acumulada disponible para retirar."
            : `No hay efectivo disponible sin bajar del colchón de ${money(fresh.cushionCents)}.`,
        );
        return;
      }
      setProfitAmount((fresh.suggestedCents / 100).toFixed(2));
      setProfitNote("");
      setProfitAt(mexicoDateTimeInput());
      setProfitOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo calcular la utilidad");
    }
  }

  async function saveProfit() {
    if (!withdrawable) return;
    let cents = 0;
    try {
      cents = pesosToCents(profitAmount || "0");
    } catch (err) {
      setProfitError(err instanceof Error ? err.message : "Importe inválido");
      return;
    }
    if (cents <= 0) {
      setProfitError("Escribe el importe");
      return;
    }
    if (cents > withdrawable.remainingProfitCents) {
      setProfitError(
        `Eso es más que la utilidad acumulada que queda (${money(withdrawable.remainingProfitCents)}). Para sacar capital, usa "Sacar dinero".`,
      );
      return;
    }
    if (cents > withdrawable.availableCents) {
      setProfitError(
        `Deja al menos ${money(withdrawable.cushionCents)} en la caja de cambio. El máximo es ${money(withdrawable.availableCents)}.`,
      );
      return;
    }
    if (profitPurse === "CAJA" && cents > withdrawable.cajaCents - withdrawable.cushionCents) {
      setProfitError(
        `Deja al menos ${money(withdrawable.cushionCents)} en la caja de cambio. Retira desde la reserva o ajusta el monto.`,
      );
      return;
    }
    let occurredAtIso: string;
    try {
      occurredAtIso = mexicoInputToIso(profitAt);
    } catch (err) {
      setProfitError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    setProfitBusy(true);
    setProfitError("");
    try {
      await api("/api/finance", {
        method: "POST",
        body: JSON.stringify({
          kind: "profit",
          into: profitPurse,
          amountCents: cents,
          note: profitNote.trim(),
          occurredAt: occurredAtIso,
        }),
      });
      setProfitOpen(false);
      setProfitAmount("");
      setProfitNote("");
      toast.ok(`Retiro de utilidad por ${money(cents)} registrado.`);
      await load();
    } catch (err) {
      setProfitError(err instanceof Error ? err.message : "No se pudo retirar");
    } finally {
      setProfitBusy(false);
    }
  }

  function openTransfer(direction: "to-reserve" | "to-caja") {
    setTransferError("");
    setTransferAmount("");
    setTransferNote("");
    setTransferOpen(direction);
  }

  async function saveTransfer() {
    if (!transferOpen) return;
    let cents = 0;
    try {
      cents = pesosToCents(transferAmount || "0");
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "Importe inválido");
      return;
    }
    if (cents <= 0) {
      setTransferError("Escribe el importe");
      return;
    }
    setTransferBusy(true);
    setTransferError("");
    try {
      await api("/api/finance/transfer", {
        method: "POST",
        body: JSON.stringify({
          from: transferOpen === "to-reserve" ? "CAJA" : "CAJA_INSUMOS",
          to: transferOpen === "to-reserve" ? "CAJA_INSUMOS" : "CAJA",
          amountCents: cents,
          note: transferNote.trim(),
        }),
      });
      toast.ok(
        transferOpen === "to-reserve"
          ? `Moviste ${money(cents)} a la reserva de insumos.`
          : `Regresaste ${money(cents)} a la caja de cambio.`,
      );
      setTransferOpen(null);
      await load();
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : "No se pudo mover el dinero");
    } finally {
      setTransferBusy(false);
    }
  }

  let profitCents = 0;
  try {
    profitCents = pesosToCents(profitAmount || "0");
  } catch {
    profitCents = 0;
  }
  const profitInvalid =
    !withdrawable ||
    profitCents <= 0 ||
    profitCents > withdrawable.remainingProfitCents ||
    profitCents > withdrawable.availableCents ||
    (profitPurse === "CAJA" && profitCents > withdrawable.cajaCents - withdrawable.cushionCents);
  let transferCents = 0;
  try {
    transferCents = pesosToCents(transferAmount || "0");
  } catch {
    transferCents = 0;
  }
  const transferAvailable =
    transferOpen === "to-reserve" ? (data?.cajaCents ?? 0) : (data?.reservaCents ?? 0);
  const transferInvalid = transferCents <= 0 || transferCents > transferAvailable;
  const lowCaja = (data?.cajaCents ?? 0) < CASH_CUSHION_CENTS;

  return (
    <div className="fin-page -mx-3 space-y-4 px-3 pb-6 md:-mx-6 md:px-6">
      <header className="sticky top-12 z-20 -mx-3 border-b border-line/80 bg-paper/90 px-3 py-2 backdrop-blur-md md:top-0 md:mx-0 md:rounded-2xl md:border md:bg-card/90">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wider text-copper uppercase">{shop.name}</p>
            <h1 className="type-h2 truncate text-pine">Finanzas</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-full bg-[#e7f0e8] px-2.5 py-1">
              <span className="h-2 w-2 animate-pulse rounded-full bg-moss" />
              <span className="font-mono text-[11px] font-medium text-ink/70">En línea</span>
            </div>
          </div>
        </div>
      </header>

      <Banner error={error} />

      {/* Hero balance */}
      <section className="relative overflow-hidden rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-pine/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-8 -left-8 h-32 w-32 rounded-full bg-copper/10 blur-xl" />

        <div className="relative flex items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-paper p-0.5">
            <button
              type="button"
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                heroTab === "balance" ? "bg-pine text-white shadow-sm" : "text-ink/60"
              }`}
              onClick={() => onHeroTab("balance")}
            >
              Balance general
            </button>
            <button
              type="button"
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                heroTab === "moves" ? "bg-pine text-white shadow-sm" : "text-ink/60"
              }`}
              onClick={() => onHeroTab("moves")}
            >
              Movimientos
            </button>
          </div>
          <button
            type="button"
            className="flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-ink/70 transition hover:text-ink"
            onClick={() => {
              setHideBalance((v) => !v);
              toast.ok(hideBalance ? "Saldos visibles" : "Saldos ocultos");
            }}
          >
            <Icon name={hideBalance ? "visibility_off" : "visibility"} className="text-base" />
            <span className="font-mono text-[11px] font-medium">MXN</span>
          </button>
        </div>

        <div className="relative py-3 text-center">
          <div className="mb-1 flex items-center justify-center gap-1.5 text-ink/55">
            <Icon name="account_balance_wallet" className="text-base text-pine" />
            <span className="text-[11px] font-semibold tracking-wider uppercase">Balance operativo</span>
          </div>
          {hideBalance ? (
            <p className="font-display text-3xl tracking-widest text-pine">••••••</p>
          ) : (
            <p className="font-display text-4xl text-pine tabular-nums">{money(totalCents)}</p>
          )}
          {delta && !hideBalance ? (
            <p
              className={`mt-2 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                delta.diff >= 0 ? "bg-[#e7f2ea] text-moss" : "bg-[#f8e4df] text-brick"
              }`}
            >
              <Icon name={delta.diff >= 0 ? "trending_up" : "trending_down"} className="text-sm" />
              {delta.pct === null ? (
                <span>Flujo hoy {money(delta.todayNet)} · ayer sin movimientos</span>
              ) : (
                <>
                  {delta.pct >= 0 ? "+" : ""}
                  {delta.pct.toFixed(1)}% flujo hoy vs ayer
                  <span className="font-mono font-normal opacity-80">
                    ({delta.diff >= 0 ? "+" : "−"}
                    {money(Math.abs(delta.diff))})
                  </span>
                </>
              )}
            </p>
          ) : null}
        </div>

        <div className="relative mt-2 grid grid-cols-3 gap-2 rounded-xl bg-paper/80 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-pine" />
            <div className="min-w-0">
              <p className="truncate text-[11px] text-ink/55">Banco</p>
              <p className="truncate text-sm font-semibold tabular-nums">
                {hideBalance ? "••••" : money(data?.bancoCents ?? 0)}
              </p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-copper" />
            <div className="min-w-0">
              <p className="truncate text-[11px] text-ink/55">Caja cambio</p>
              <p className="truncate text-sm font-semibold tabular-nums">
                {hideBalance ? "••••" : money(data?.cajaCents ?? 0)}
              </p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-moss" />
            <div className="min-w-0">
              <p className="truncate text-[11px] text-ink/55">Reserva insumos</p>
              <p className="truncate text-sm font-semibold tabular-nums">
                {hideBalance ? "••••" : money(data?.reservaCents ?? 0)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {canPost ? (
        <section className="grid grid-cols-2 gap-2 px-0.5 sm:grid-cols-4">
          {(["fund", "withdraw", "expense", "income"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="group flex min-w-0 flex-col items-center text-center"
              onClick={() => quickAction(key)}
            >
              <span
                className={`flex h-12 w-12 items-center justify-center rounded-full shadow-sm transition active:scale-95 sm:h-[52px] sm:w-[52px] ${
                  key === "fund"
                    ? "bg-pine text-white"
                    : key === "income"
                      ? "bg-pine/90 text-white"
                      : "bg-[#edf6ee] text-pine"
                }`}
              >
                <Icon name={ACTIONS[key].dockIcon} className="text-2xl" />
              </span>
              <span className="mt-1.5 w-full truncate text-[11px] font-medium leading-tight text-ink">{ACTIONS[key].short}</span>
            </button>
          ))}
        </section>
      ) : null}

      {/* Wallet cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-base font-semibold text-pine">Cuentas operativas</h2>
          <span className="text-[11px] font-semibold text-moss">3 cuentas</span>
        </div>

        <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#00362a] via-pine to-[#005035] p-5 text-[#f6f1e6] shadow-md">
          <div className="pointer-events-none absolute -right-6 -bottom-8 h-36 w-36 rounded-full bg-moss/20 blur-2xl" />
          <Icon
            name="account_balance_wallet"
            className="pointer-events-none absolute top-3 right-3 text-7xl text-white/10"
          />
          <div className="relative flex min-h-[8.5rem] flex-col justify-between">
            <div>
              <p className="text-[11px] font-bold tracking-widest text-[#99d2be] uppercase">{shop.name} · Banco</p>
              <p className="font-mono text-[10px] text-white/70">Cuenta contable del puesto</p>
            </div>
            <div>
              <p className="text-[11px] text-white/80">Saldo disponible</p>
              <p className="text-2xl font-bold tabular-nums">
                {hideBalance ? "••••••" : money(data?.bancoCents ?? 0)}{" "}
                <span className="font-mono text-xs font-normal text-[#99d2be]">MXN</span>
              </p>
            </div>
          </div>
        </article>

        <article className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ffdcc3] text-[#663500]">
                <Icon name="payments" className="text-[22px]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Caja de cambio</h3>
                <p className="text-xs text-ink/60">Efectivo para dar cambio · mínimo {money(CASH_CUSHION_CENTS)}</p>
              </div>
            </div>
            <AmountBlock hidden={hideBalance} cents={data?.cajaCents ?? 0} />
          </div>
          {lowCaja ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#ffdad6] px-2.5 py-2 text-[#93000a]">
              <Icon name="warning" className="shrink-0 text-lg text-brick" />
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">Fondo de cambio bajo</span>
              <span className="shrink-0 font-mono text-[11px]">Mín. {money(CASH_CUSHION_CENTS)}</span>
            </div>
          ) : null}
          {canPost ? (
            <button
              type="button"
              className="mt-3 w-full rounded-xl border border-line px-3 py-2 text-xs font-semibold text-pine transition active:scale-[0.99] disabled:opacity-40"
              disabled={(data?.cajaCents ?? 0) <= 0}
              onClick={() => openTransfer("to-reserve")}
            >
              Mover a reserva de insumos
            </button>
          ) : null}
        </article>

        <article className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e7f2ea] text-moss">
                <Icon name="inventory_2" className="text-[22px]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Reserva de insumos</h3>
                <p className="text-xs text-ink/60">Efectivo aparte para comprar insumos</p>
              </div>
            </div>
            <AmountBlock hidden={hideBalance} cents={data?.reservaCents ?? 0} />
          </div>
          {canPost ? (
            <button
              type="button"
              className="mt-3 w-full rounded-xl border border-line px-3 py-2 text-xs font-semibold text-pine transition active:scale-[0.99] disabled:opacity-40"
              disabled={(data?.reservaCents ?? 0) <= 0}
              onClick={() => openTransfer("to-caja")}
            >
              Regresar a caja de cambio
            </button>
          ) : null}
        </article>
      </section>

      {canPost && withdrawable ? (
        <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e7f2ea] text-moss">
                  <Icon name="savings" className="text-[22px]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-ink">Utilidad disponible</h2>
                  <p className="text-xs text-ink/60">Utilidad neta acumulada menos retiros</p>
                </div>
              </div>
              <p
                className={`mt-3 font-display text-2xl tabular-nums ${
                  withdrawable.suggestedCents > 0 ? "text-pine" : "text-ink/35"
                }`}
              >
                {hideBalance ? "••••" : money(withdrawable.suggestedCents)}
              </p>
              <p className="text-[11px] font-medium text-ink/55">Puedes retirar ahora</p>
              <p className="mt-1 text-[11px] leading-snug text-ink/55">
                Utilidad neta acumulada: {hideBalance ? "••••" : money(withdrawable.netProfitCents)}
                {" · "}
                Pendiente: {hideBalance ? "••••" : money(withdrawable.remainingProfitCents)}
                {" · "}
                Ya retirado: {hideBalance ? "••••" : money(withdrawable.alreadyTakenCents)}
              </p>
            </div>
            <button
              type="button"
              aria-label="Retirar utilidad acumulada"
              className="shrink-0 rounded-xl bg-pine px-3 py-2 text-xs font-semibold text-white shadow-sm transition active:scale-95 disabled:opacity-40"
              disabled={withdrawable.suggestedCents <= 0}
              onClick={() => void openProfit()}
            >
              Retirar
            </button>
          </div>
          <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-[11px] leading-snug text-ink/60">
            {withdrawable.suggestedCents > 0
              ? withdrawable.availableCents < withdrawable.remainingProfitCents
                ? `El efectivo permite retirar hasta ${money(withdrawable.availableCents)} y dejar ${money(withdrawable.cushionCents)} de colchón.`
                : `Puedes retirar toda la utilidad disponible y dejar ${money(withdrawable.cushionCents)} de colchón.`
              : withdrawable.remainingProfitCents <= 0
                ? "Todavía no hay utilidad acumulada por retirar."
                : `No hay efectivo disponible sin bajar del colchón de ${money(withdrawable.cushionCents)}.`}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-paper px-3 py-2 text-[11px] leading-snug text-ink/60">
            <p>
              Caja cambio: <span className="tabular-nums">{hideBalance ? "••••" : money(withdrawable.cajaCents)}</span>
            </p>
            <p>
              Reserva: <span className="tabular-nums">{hideBalance ? "••••" : money(withdrawable.reservaCents)}</span>
            </p>
            <p>
              Colchón: <span className="tabular-nums">{hideBalance ? "••••" : money(withdrawable.cushionCents)}</span>
            </p>
            <p>
              Efectivo total: <span className="tabular-nums">{hideBalance ? "••••" : money(withdrawable.cashTotalCents)}</span>
            </p>
            <p>
              Inventario: <span className="tabular-nums">{hideBalance ? "••••" : money(withdrawable.inventoryCents)}</span>
            </p>
            <p>
              Cobertura:{" "}
              <span className="tabular-nums">
                {withdrawable.coverage.coverageDays === null
                  ? "sin datos"
                  : `${withdrawable.coverage.coverageDays} días`}
              </span>
            </p>
          </div>
          {withdrawable.coverage.low ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-brick">
              <Icon name="warning" className="text-sm" />
              Menos de 7 días de insumos
            </p>
          ) : null}
        </section>
      ) : null}

      {canPost ? (
        <section
          ref={expressRef}
          className="scroll-mt-24 space-y-3 rounded-2xl border border-line bg-card p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-copper" />
              <h2 className="text-sm font-bold text-ink">Movimiento express</h2>
            </div>
            <span className="text-[11px] font-semibold tracking-wide text-copper uppercase">Ajuste manual</span>
          </div>
          <p className="text-xs text-ink/65">
            Entradas, retiros y gastos fuera del cobro automático del POS.
          </p>

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper p-1 sm:grid-cols-4">
            {(["fund", "withdraw", "expense", "income"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`rounded-lg px-2 py-1.5 text-center text-[11px] font-semibold transition ${
                  kind === key ? "bg-card text-pine shadow-sm" : "text-ink/55 hover:text-ink"
                }`}
                onClick={() => setKind(key)}
              >
                {key === "fund" ? "+ Entrada" : key === "withdraw" ? "− Retiro" : key === "expense" ? "Gasto" : "Ingreso"}
              </button>
            ))}
          </div>

          {kind === "expense" ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink/55">Categoría del gasto</span>
              <div className="inline-flex flex-wrap gap-1.5">
                {EXPENSE_CATEGORIES.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      expenseCategory === category.id
                        ? "bg-pine text-white"
                        : "bg-paper text-ink/55 hover:text-ink"
                    }`}
                    onClick={() => setExpenseCategory(category.id)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-ink/55">Cuenta afectada</span>
            <div className="inline-flex gap-1.5">
              {(["CAJA", "CAJA_INSUMOS", "BANCO"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    purse === key ? "bg-pine text-white" : "bg-paper text-ink/55 hover:text-ink"
                  }`}
                  onClick={() => setPurse(key)}
                >
                  {key === "CAJA" ? "Caja" : key === "CAJA_INSUMOS" ? "Reserva" : "Banco"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink/55">Importe</span>
            <div className="inline-flex gap-1 rounded-full bg-paper p-0.5">
              <button
                type="button"
                className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                  amountMode === "money" ? "bg-card text-pine shadow-sm" : "text-ink/55"
                }`}
                onClick={() => {
                  setAmountMode("money");
                  setAmount("");
                }}
              >
                Pesos
              </button>
              <button
                type="button"
                className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                  amountMode === "percent" ? "bg-card text-pine shadow-sm" : "text-ink/55"
                }`}
                onClick={() => {
                  setAmountMode("percent");
                  setAmount("");
                }}
              >
                % del saldo
              </button>
            </div>
            {amountMode === "percent" ? (
              <span className="text-[11px] text-ink/50">
                Base: {hideBalance ? "••••" : money(purseBalanceCents)} en{" "}
                {purse === "CAJA" ? "caja de cambio" : purse === "CAJA_INSUMOS" ? "reserva de insumos" : "banco"}
              </span>
            ) : null}
          </div>

          <form className="grid gap-2 sm:grid-cols-5" onSubmit={(e) => void save(e)}>
            <div className="relative sm:col-span-2">
              <span className="absolute top-2.5 left-3 text-sm text-ink/45">
                {amountMode === "percent" ? "%" : "$"}
              </span>
              <input
                id="fin-amount"
                inputMode="decimal"
                className="w-full rounded-xl border border-transparent bg-paper py-2 pr-2 pl-7 text-sm font-semibold text-ink placeholder:text-ink/35 focus:border-line focus:outline-none"
                placeholder={amountMode === "percent" ? "10" : "0.00"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <input
              className="rounded-xl border border-transparent bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink/35 focus:border-line focus:outline-none sm:col-span-3"
              placeholder={action.needsNote ? "Para qué fue (obligatorio)" : "Nota opcional"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <label className="text-xs font-medium text-ink/60 sm:col-span-5">
              Fecha y hora del movimiento
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-xl border border-transparent bg-paper px-3 py-2 text-sm text-ink focus:border-line focus:outline-none"
                value={occurredAt}
                onChange={(e) => {
                  setOccurredAt(e.target.value);
                  setOccurredAtTouched(true);
                }}
              />
            </label>
            <p className="text-xs text-ink/60 sm:col-span-5">
              {action.hint}
              {percentPreview ? (
                <span className="mt-1 block font-semibold text-pine">
                  {percentPreview.pct}% de {money(purseBalanceCents)} = {money(percentPreview.cents)}
                </span>
              ) : null}
            </p>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-pine py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50 sm:col-span-5"
            >
              <Icon name="check_circle" className="text-lg" />
              Confirmar y actualizar saldo
            </button>
          </form>
        </section>
      ) : (
        <p className="rounded-2xl border border-line bg-card p-4 text-sm text-ink/60">
          Esta cuenta puede ver las finanzas, no anotarlas.
        </p>
      )}

      <section ref={feedRef} className="scroll-mt-20 space-y-3">
        <div className="px-0.5">
          <h2 className="text-base font-semibold text-pine">Últimos movimientos</h2>
          <p className="text-xs text-ink/55">Caja, banco y origen del asiento</p>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              { id: "all" as const, label: "Todos" },
              { id: "gastos" as const, label: "Solo salidas" },
              { id: "ingresos" as const, label: "Entradas" },
            ] as const
          ).map((row) => (
            <button
              key={row.id}
              type="button"
              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold ${
                feedFilter === row.id ? "bg-[#dce5dd] text-ink" : "bg-paper text-ink/55"
              }`}
              onClick={() => setFeedFilter(row.id)}
            >
              {row.label}
            </button>
          ))}
        </div>

        {(filteredMovements.length ?? 0) === 0 ? (
          <p className="rounded-2xl border border-line bg-card px-4 py-8 text-center text-sm text-ink/60">
            No hay movimientos con este filtro.
          </p>
        ) : (
          <ul className="space-y-2">
            {filteredMovements.map((row) => (
              <li
                key={`${row.id}-${row.purse}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3.5 shadow-sm"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      row.direction === "out" ? "bg-[#ffdad6] text-brick" : "bg-[#e7f2ea] text-moss"
                    }`}
                  >
                    <Icon name={movementIcon(row)} className="text-xl" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{row.description}</p>
                    <p className="mt-0.5 text-xs leading-snug text-ink/55">
                      {mexicoDateTime(row.postedAt)} ·{" "}
                      {row.purse === "BANCO" ? "Banco" : row.purse === "CAJA_INSUMOS" ? "Reserva" : "Caja"}
                      {row.category ? ` · ${expenseCategoryLabel(row.category)}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      row.direction === "in" ? "text-moss" : "text-brick"
                    }`}
                  >
                    {row.direction === "in" ? "+" : "−"}
                    {money(row.amountCents)}
                  </span>
                  <Badge tone="mute">{ORIGIN[row.sourceType] ?? row.sourceType}</Badge>
                  {canPost && row.undoable ? (
                    <ConfirmAction
                      idleLabel="Deshacer"
                      confirmLabel="Sí, quitar"
                      armed={undoId === row.id}
                      disabled={busy}
                      onArm={() => setUndoId(row.id)}
                      onConfirm={() => void undo(row.id)}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {profitOpen && withdrawable ? (
        <Modal title="Retirar utilidad acumulada" onClose={() => setProfitOpen(false)}>
          <div className="space-y-1 rounded-xl bg-paper p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Utilidad neta acumulada</span>
              <span className="font-semibold tabular-nums">{money(withdrawable.netProfitCents)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Utilidad de efectivo (referencia)</span>
              <span className={`tabular-nums ${withdrawable.cashProfitCents < 0 ? "text-brick" : ""}`}>
                {money(withdrawable.cashProfitCents)}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Ya retirado</span>
              <span className="tabular-nums">{money(withdrawable.alreadyTakenCents)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Queda de utilidad acumulada</span>
              <span className="tabular-nums">{money(withdrawable.remainingProfitCents)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Caja de cambio</span>
              <span className="tabular-nums">{money(withdrawable.cajaCents)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Reserva de insumos</span>
              <span className="tabular-nums">{money(withdrawable.reservaCents)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink/60">Colchón que se queda</span>
              <span className="tabular-nums">{money(withdrawable.cushionCents)}</span>
            </div>
            <div className="flex justify-between gap-3 border-t border-line pt-1 font-semibold text-pine">
              <span>Se puede retirar</span>
              <span className="tabular-nums">{money(withdrawable.suggestedCents)}</span>
            </div>
          </div>

          <div className="mt-3">
            <p className="text-xs font-medium text-ink/60">¿De dónde sale?</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {(["CAJA_INSUMOS", "CAJA"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    profitPurse === key ? "bg-pine text-white" : "bg-paper text-ink/55 hover:text-ink"
                  }`}
                  onClick={() => setProfitPurse(key)}
                >
                  {key === "CAJA_INSUMOS" ? "Reserva de insumos" : "Caja de cambio"}
                </button>
              ))}
            </div>
          </div>

          <label className="mt-3 block text-xs font-medium text-ink/60">
            Monto a retirar
            <input
              inputMode="decimal"
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-ink focus:outline-none"
              value={profitAmount}
              onChange={(event) => setProfitAmount(event.target.value)}
            />
          </label>
          <p className="mt-1 text-[11px] text-ink/55">
            Quedarán{" "}
            {money(Math.max(0, withdrawable.cajaCents - (profitPurse === "CAJA" ? profitCents : 0)))} en caja de
            cambio y {money(Math.max(0, withdrawable.reservaCents - (profitPurse === "CAJA_INSUMOS" ? profitCents : 0)))} en
            reserva.
          </p>
          {profitCents > withdrawable.remainingProfitCents ? (
            <p className="mt-2 text-xs leading-snug text-brick">
              Es más que la utilidad acumulada que queda. Para sacar capital, usa “Sacar dinero”.
            </p>
          ) : profitCents > withdrawable.availableCents ? (
            <p className="mt-2 text-xs leading-snug text-brick">
              Deja al menos {money(withdrawable.cushionCents)} en la caja de cambio.
            </p>
          ) : profitPurse === "CAJA" && profitCents > withdrawable.cajaCents - withdrawable.cushionCents ? (
            <p className="mt-2 text-xs leading-snug text-brick">
              La caja de cambio debe quedar con al menos {money(withdrawable.cushionCents)}. Retira desde la reserva.
            </p>
          ) : null}

          <label className="mt-3 block text-xs font-medium text-ink/60">
            Fecha y hora del retiro
            <input
              type="datetime-local"
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink focus:outline-none"
              value={profitAt}
              onChange={(event) => setProfitAt(event.target.value)}
            />
          </label>

          <label className="mt-3 block text-xs font-medium text-ink/60">
            Nota (opcional)
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-ink/35 focus:outline-none"
              placeholder="Para qué es"
              value={profitNote}
              onChange={(event) => setProfitNote(event.target.value)}
            />
          </label>

          <Banner error={profitError} />

          <button
            type="button"
            disabled={profitBusy || profitInvalid}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-pine py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50"
            onClick={() => void saveProfit()}
          >
            <Icon name="savings" className="text-lg" />
            {profitBusy ? "Registrando…" : `Retirar ${money(profitCents)}`}
          </button>
          <p className="mt-2 text-[11px] leading-snug text-ink/55">
            Este retiro no es un gasto: baja la utilidad acumulada disponible y no toca el capital invertido.
          </p>
        </Modal>
      ) : null}

      {transferOpen ? (
        <Modal
          title={transferOpen === "to-reserve" ? "Mover a reserva de insumos" : "Regresar a caja de cambio"}
          onClose={() => setTransferOpen(null)}
        >
          <p className="text-sm text-ink/70">
            {transferOpen === "to-reserve"
              ? "Separa efectivo de la caja de cambio. La reserva no se cuenta en el corte del turno."
              : "Regresa efectivo de la reserva a la caja de cambio para dar cambio."}
          </p>
          <div className="mt-3 flex justify-between gap-3 rounded-xl bg-paper px-3 py-2 text-sm">
            <span className="text-ink/60">Disponible</span>
            <span className="font-semibold tabular-nums">{money(transferAvailable)}</span>
          </div>
          <label className="mt-3 block text-xs font-medium text-ink/60">
            Importe
            <input
              inputMode="decimal"
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-ink focus:outline-none"
              value={transferAmount}
              onChange={(event) => setTransferAmount(event.target.value)}
            />
          </label>
          <label className="mt-3 block text-xs font-medium text-ink/60">
            Nota (opcional)
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-ink/35 focus:outline-none"
              placeholder="Para qué es"
              value={transferNote}
              onChange={(event) => setTransferNote(event.target.value)}
            />
          </label>
          <Banner error={transferError} />
          <button
            type="button"
            disabled={transferBusy || transferInvalid}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-pine py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50"
            onClick={() => void saveTransfer()}
          >
            <Icon name="swap_horiz" className="text-lg" />
            {transferBusy
              ? "Moviendo…"
              : transferOpen === "to-reserve"
                ? `Mover ${money(transferCents)} a reserva`
                : `Regresar ${money(transferCents)} a caja`}
          </button>
        </Modal>
      ) : null}
    </div>
  );
}

function AmountBlock({ cents, hidden }: { cents: number; hidden: boolean }) {
  return (
    <div className="text-right">
      <span className="block text-sm font-bold tabular-nums text-ink">{hidden ? "••••" : money(cents)}</span>
      <span className="font-mono text-[11px] text-ink/50">MXN</span>
    </div>
  );
}
