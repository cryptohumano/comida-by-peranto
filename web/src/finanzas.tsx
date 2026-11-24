import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { money, pesosToCents } from "./format";
import { allowed, useSession } from "./session";
import { useToast } from "./toast";
import { useShop } from "./shop";
import { ConfirmAction } from "./components";
import { Badge, Banner } from "./ui";

type Purse = "CAJA" | "BANCO";
type Kind = "fund" | "withdraw" | "expense" | "income";
type Movement = {
  id: string;
  postedAt: string;
  description: string;
  sourceType: string;
  purse: Purse;
  direction: "in" | "out";
  amountCents: number;
  undoable: boolean;
};
type Snapshot = { cajaCents: number; bancoCents: number; movements: Movement[] };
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
    dockIcon: "arrow_downward_alt",
  },
  withdraw: {
    label: "Sacar dinero",
    short: "Sacar dinero",
    hint: "Sale de la cuenta. Solo si el saldo alcanza.",
    needsNote: false,
    dockIcon: "arrow_upward_alt",
  },
  expense: {
    label: "Anotar un gasto",
    short: "Anotar gasto",
    hint: "Renta, luz, sueldo u otro. Escribe para qué fue.",
    needsNote: true,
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

const MIN_CAUTION_CENTS = 30_000;

function whenLabel(iso: string) {
  const posted = new Date(iso);
  const now = new Date();
  const sameDay =
    posted.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City" }) ===
    now.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City" });
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const wasYesterday =
    posted.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City" }) ===
    yesterday.toLocaleDateString("es-MX", { timeZone: "America/Mexico_City" });
  const clock = new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    hour: "2-digit",
    minute: "2-digit",
  }).format(posted);
  if (sameDay) return `Hoy ${clock}`;
  if (wasYesterday) return `Ayer ${clock}`;
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(posted);
}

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

function MIcon({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span className={`material-symbols-outlined leading-none select-none ${className}`} aria-hidden>
      {name}
    </span>
  );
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
  const canPost = allowed(actor, "ledger.post");
  const expressRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLElement>(null);
  const [data, setData] = useState<Snapshot | null>(null);
  const [purse, setPurse] = useState<Purse>("CAJA");
  const [kind, setKind] = useState<Kind>("fund");
  const [amount, setAmount] = useState("");
  const [amountMode, setAmountMode] = useState<"money" | "percent">("money");
  const [note, setNote] = useState("");
  const [undoId, setUndoId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [heroTab, setHeroTab] = useState<HeroTab>("balance");
  const [hideBalance, setHideBalance] = useState(false);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const action = ACTIONS[kind];

  useEffect(() => {
    const id = "material-symbols-fin";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap";
    document.head.appendChild(link);
  }, []);

  async function load() {
    setData(await api<Snapshot>("/api/finance"));
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  const totalCents = (data?.cajaCents ?? 0) + (data?.bancoCents ?? 0);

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

  const purseBalanceCents = purse === "CAJA" ? (data?.cajaCents ?? 0) : (data?.bancoCents ?? 0);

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
    setBusy(true);
    setError("");
    try {
      await api("/api/finance", {
        method: "POST",
        body: JSON.stringify({ kind, into: purse, amountCents, note: note.trim() }),
      });
      setAmount("");
      setNote("");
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

  const lowCaja = (data?.cajaCents ?? 0) < MIN_CAUTION_CENTS;

  return (
    <div className="fin-page -mx-3 space-y-4 px-3 pb-6 md:-mx-6 md:px-6">
      <header className="sticky top-12 z-20 -mx-3 border-b border-line/80 bg-paper/90 px-3 py-2 backdrop-blur-md md:top-0 md:mx-0 md:rounded-2xl md:border md:bg-card/90">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wider text-copper uppercase">{shop.name}</p>
            <h1 className="truncate font-display text-xl text-pine italic">Finanzas</h1>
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
            <MIcon name={hideBalance ? "visibility_off" : "visibility"} className="text-base" />
            <span className="font-mono text-[11px] font-medium">MXN</span>
          </button>
        </div>

        <div className="relative py-3 text-center">
          <div className="mb-1 flex items-center justify-center gap-1.5 text-ink/55">
            <MIcon name="account_balance_wallet" className="text-base text-pine" />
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
              <MIcon name={delta.diff >= 0 ? "trending_up" : "trending_down"} className="text-sm" />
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

        <div className="relative mt-2 grid grid-cols-2 gap-2 rounded-xl bg-paper/80 p-2.5">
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
              <p className="truncate text-[11px] text-ink/55">Caja mostrador</p>
              <p className="truncate text-sm font-semibold tabular-nums">
                {hideBalance ? "••••" : money(data?.cajaCents ?? 0)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {canPost ? (
        <section className="grid grid-cols-4 gap-2 px-0.5">
          {(["fund", "withdraw", "expense", "income"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="group flex flex-col items-center text-center"
              onClick={() => quickAction(key)}
            >
              <span
                className={`flex h-[52px] w-[52px] items-center justify-center rounded-full shadow-sm transition active:scale-95 ${
                  key === "fund"
                    ? "bg-pine text-white"
                    : key === "income"
                      ? "bg-pine/90 text-white"
                      : "bg-[#edf6ee] text-pine"
                }`}
              >
                <MIcon name={ACTIONS[key].dockIcon} className="text-2xl" />
              </span>
              <span className="mt-1.5 text-[11px] font-medium leading-tight text-ink">{ACTIONS[key].short}</span>
            </button>
          ))}
        </section>
      ) : null}

      {/* Wallet cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-base font-semibold text-pine">Cuentas operativas</h2>
          <span className="text-[11px] font-semibold text-moss">2 cuentas</span>
        </div>

        <article className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#00362a] via-pine to-[#005035] p-5 text-[#f6f1e6] shadow-md">
          <div className="pointer-events-none absolute -right-6 -bottom-8 h-36 w-36 rounded-full bg-moss/20 blur-2xl" />
          <MIcon
            name="account_balance"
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
                <MIcon name="payments" className="text-[22px]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Caja en mostrador</h3>
                <p className="text-xs text-ink/60">Efectivo · ventas y movimientos manuales</p>
              </div>
            </div>
            <AmountBlock hidden={hideBalance} cents={data?.cajaCents ?? 0} />
          </div>
          {lowCaja ? (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#ffdad6] px-2.5 py-2 text-[#93000a]">
              <MIcon name="warning" className="shrink-0 text-lg text-brick" />
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">Fondo de cambio bajo</span>
              <span className="shrink-0 font-mono text-[11px]">Mín. {money(MIN_CAUTION_CENTS)}</span>
            </div>
          ) : null}
        </article>
      </section>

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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-ink/55">Cuenta afectada</span>
            <div className="inline-flex gap-1.5">
              {(["CAJA", "BANCO"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    purse === key ? "bg-pine text-white" : "bg-paper text-ink/55 hover:text-ink"
                  }`}
                  onClick={() => setPurse(key)}
                >
                  {key === "CAJA" ? "Caja" : "Banco"}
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
                Base: {hideBalance ? "••••" : money(purseBalanceCents)} en {purse === "CAJA" ? "caja" : "banco"}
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
              <MIcon name="check_circle" className="text-lg" />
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
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div>
            <h2 className="text-base font-semibold text-pine">Últimos movimientos</h2>
            <p className="text-xs text-ink/55">Caja, banco y origen del asiento</p>
          </div>
          <Link to="/libros" className="text-[11px] font-bold text-pine underline">
            Ver libros
          </Link>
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
                    <MIcon name={movementIcon(row)} className="text-xl" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{row.description}</p>
                    <p className="mt-0.5 truncate text-xs text-ink/55">
                      {whenLabel(row.postedAt)} · {row.purse === "BANCO" ? "Banco" : "Caja"}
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
