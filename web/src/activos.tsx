import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { money, pesosToCents } from "./format";
import { allowed, useSession } from "./session";
import { useToast } from "./toast";
import { Button, ConfirmAction, PageHeader, StatCard } from "./components";
import { Icon } from "./components/icon";
import { Badge, Banner, EmptyState, mexicoToday } from "./ui";

type AssetCategory = "HORNO" | "FREIDORA" | "ASADOR" | "BOTE_TAMALERO" | "CHAROLA" | "COLADERA" | "OTRO";
type Funding = "CAPITAL" | "CAJA" | "BANCO";
type Asset = {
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
  fundedBy: Funding;
  note: string | null;
  journalNumber: number | null;
};
type AssetsData = { assets: Asset[]; investedCents: number };
type Payback = {
  investedCents: number;
  recoveredCashCents: number;
  recoveredAccountingCents: number;
  remainingCashCents: number;
  remainingAccountingCents: number;
  cashProgressPct: number;
  accountingProgressPct: number;
  from: string;
  to: string;
  averageDailyCashCents: number;
  estimatedDays: number | null;
  estimatedDate: string | null;
  averageContributionPerUnitCents: number;
  unitsRemaining: number | null;
  reached: boolean;
  accountingReached: boolean;
};

type DraftLine = { name: string; category: AssetCategory; cost: string; life: string; salvage: string };

const CATEGORIES: { id: AssetCategory; label: string }[] = [
  { id: "HORNO", label: "Horno" },
  { id: "FREIDORA", label: "Freidora" },
  { id: "ASADOR", label: "Asador" },
  { id: "BOTE_TAMALERO", label: "Bote tamalero" },
  { id: "CHAROLA", label: "Charola" },
  { id: "COLADERA", label: "Coladera" },
  { id: "OTRO", label: "Otro" },
];

const PRESETS: { label: string; category: AssetCategory; life: string }[] = [
  { label: "Horno para papas", category: "HORNO", life: "36" },
  { label: "Freidora individual con patas", category: "FREIDORA", life: "36" },
  { label: "Asador argentino", category: "ASADOR", life: "36" },
  { label: "Bote tamalero", category: "BOTE_TAMALERO", life: "24" },
  { label: "Charola", category: "CHAROLA", life: "12" },
  { label: "Coladera", category: "COLADERA", life: "12" },
];

function emptyLine(): DraftLine {
  return { name: "", category: "OTRO", cost: "", life: "12", salvage: "0" };
}

function labelOf(category: AssetCategory) {
  return CATEGORIES.find((option) => option.id === category)?.label ?? category;
}

export function ActivosPage() {
  const { actor } = useSession();
  const toast = useToast();
  const canWrite = allowed(actor, "assets.write");
  const today = mexicoToday();
  const [data, setData] = useState<AssetsData | null>(null);
  const [payback, setPayback] = useState<Payback | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [freight, setFreight] = useState("");
  const [acquiredAt, setAcquiredAt] = useState(today);
  const [fundedBy, setFundedBy] = useState<Funding>("CAPITAL");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [disposeId, setDisposeId] = useState<string | null>(null);

  async function load() {
    const [assets, recovery] = await Promise.all([
      api<AssetsData>("/api/assets"),
      api<Payback>("/api/reports/payback"),
    ]);
    setData(assets);
    setPayback(recovery);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  if (!allowed(actor, "assets.read")) {
    return <p className="p-8">Esta área no está en tu puesto.</p>;
  }

  function updateLine(index: number, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const parsed = lines.map((line) => {
        if (!line.name.trim()) throw new Error("Escribe el nombre de cada activo");
        const costCents = pesosToCents(line.cost);
        if (costCents <= 0) throw new Error("El costo debe ser mayor a cero");
        const usefulLifeMonths = Number(line.life);
        if (!Number.isInteger(usefulLifeMonths) || usefulLifeMonths <= 0) throw new Error("La vida útil debe ser positiva");
        return {
          name: line.name.trim(),
          category: line.category,
          costCents,
          usefulLifeMonths,
          salvageCents: pesosToCents(line.salvage || "0"),
        };
      });
      const body = {
        lines: parsed,
        freightCents: pesosToCents(freight || "0"),
        acquiredAt,
        fundedBy,
        ...(note.trim() ? { note: note.trim() } : {}),
      };
      setBusy(true);
      await api("/api/assets", { method: "POST", body: JSON.stringify(body) });
      setLines([emptyLine()]);
      setFreight("");
      setNote("");
      toast.ok("Activos registrados y asiento publicado.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar la compra");
    } finally {
      setBusy(false);
    }
  }

  async function closeMonth() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ totalCents: number; assets: number; alreadyClosed: boolean }>("/api/assets/depreciate", {
        method: "POST",
        body: JSON.stringify({ month: today.slice(0, 7) }),
      });
      toast.ok(
        result.alreadyClosed
          ? "La depreciación de este mes ya estaba cerrada."
          : `Depreciación de ${money(result.totalCents)} en ${result.assets} activos.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cerrar la depreciación");
    } finally {
      setBusy(false);
    }
  }

  async function dispose(asset: Asset) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/assets/${asset.id}/dispose`, {
        method: "POST",
        body: JSON.stringify({ note: "Baja desde Activos" }),
      });
      setDisposeId(null);
      toast.ok(`${asset.name} dado de baja.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo dar de baja");
    } finally {
      setBusy(false);
    }
  }

  const cashRecovered = payback?.recoveredCashCents ?? 0;
  const cashRecoveredShown = Math.max(0, cashRecovered);
  const cashLoss = Math.max(0, -cashRecovered);
  const accountingRecovered = payback?.recoveredAccountingCents ?? 0;
  const accountingLoss = Math.max(0, -accountingRecovered);
  const invested = payback?.investedCents ?? 0;
  const progress = Math.min(100, Math.max(0, payback?.cashProgressPct ?? 0));

  return (
    <div className="space-y-3">
      <PageHeader
        title="Activos del negocio"
        subtitle="Equipo comprado con inversión familiar · recuperación de la inversión"
        action={
          <Link className="rounded-xl border border-pine px-3 py-2 text-sm text-pine" to="/ganancias">
            Ver Ganancias
          </Link>
        }
      />

      <Banner error={error} />

      {payback ? (
        <section className="rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-pine">Recuperación de la inversión</h2>
              <p className="mt-1 text-xs text-ink/60">
                Desde {payback.from} · la utilidad de efectivo acumulada cubre el costo de los activos.
              </p>
            </div>
            <Badge tone={payback.reached ? "ok" : "warn"}>
              {payback.reached ? "Inversión recuperada" : "En recuperación"}
            </Badge>
          </div>
          <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-paper">
            <div className="h-full rounded-full bg-pine" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-ink/60">
            <span>{progress}% recuperado</span>
            <span>{money(invested)} invertidos</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            <StatCard title="Invertido" value={money(invested)} note="Equipo + flete" />
            <StatCard
              title="Recuperado (efectivo)"
              value={money(cashRecoveredShown)}
              note={
                cashLoss > 0
                  ? `Pérdida acumulada ${money(cashLoss)} · faltan ${money(payback.remainingCashCents)}`
                  : `Faltan ${money(payback.remainingCashCents)}`
              }
            />
            <StatCard
              title="Ritmo diario"
              value={money(payback.averageDailyCashCents)}
              note="Utilidad de efectivo · últimos 30 días"
            />
            <StatCard
              title="Al ritmo actual"
              value={payback.estimatedDate ?? "—"}
              note={
                payback.estimatedDays === null
                  ? "Sin utilidad positiva todavía"
                  : `${payback.estimatedDays} días · ${payback.unitsRemaining ?? "—"} piezas`
              }
            />
          </div>
          <div className="mt-3 rounded-xl bg-paper p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-pine">Equilibrio contable (secundario)</span>
              <Badge tone={payback.accountingReached ? "ok" : "mute"}>
                {payback.accountingProgressPct}% ·{" "}
                {accountingLoss > 0 ? `pérdida ${money(accountingLoss)}` : money(accountingRecovered)}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-ink/60">
              Utilidad neta acumulada ya con depreciación. Faltan {money(payback.remainingAccountingCents)} para igualar la inversión.
            </p>
          </div>
        </section>
      ) : null}

      {canWrite ? (
        <section className="rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-pine">Registrar compra de activos</h2>
            <Button variant="secondary" onClick={() => void closeMonth()} disabled={busy}>
              <Icon name="receipt_long" className="mr-1 inline h-4 w-4" />
              Cerrar depreciación del mes
            </Button>
          </div>
          <p className="mt-1 text-xs text-ink/60">
            El dinero familiar entra como capital. El flete se reparte entre los activos.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" data-no-print>
            {PRESETS.map((preset) => (
              <button
                key={preset.category + preset.label}
                type="button"
                className="rounded-full bg-paper px-3 py-1 text-xs text-ink/70 hover:bg-line/40"
                onClick={() =>
                  setLines((current) => [
                    ...current,
                    { name: preset.label, category: preset.category, cost: "", life: preset.life, salvage: "0" },
                  ])
                }
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <form className="mt-3 space-y-3" onSubmit={(event) => void save(event)}>
            {lines.map((line, index) => (
              <div key={index} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-12">
                <label className="text-xs sm:col-span-3">
                  Activo
                  <input
                    className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                    value={line.name}
                    placeholder="Nombre del equipo"
                    onChange={(event) => updateLine(index, { name: event.target.value })}
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  Tipo
                  <select
                    className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                    value={line.category}
                    onChange={(event) => updateLine(index, { category: event.target.value as AssetCategory })}
                  >
                    {CATEGORIES.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs sm:col-span-2">
                  Costo
                  <input
                    className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                    inputMode="decimal"
                    value={line.cost}
                    placeholder="0.00"
                    onChange={(event) => updateLine(index, { cost: event.target.value })}
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  Vida útil (meses)
                  <input
                    className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                    inputMode="numeric"
                    value={line.life}
                    onChange={(event) => updateLine(index, { life: event.target.value })}
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  Valor residual
                  <input
                    className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                    inputMode="decimal"
                    value={line.salvage}
                    onChange={(event) => updateLine(index, { salvage: event.target.value })}
                  />
                </label>
                <div className="flex items-end sm:col-span-1">
                  <button
                    type="button"
                    aria-label="Quitar activo"
                    className="min-h-11 w-full rounded-xl border border-line text-sm text-brick disabled:opacity-40"
                    disabled={lines.length === 1}
                    onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
                  >
                    <Icon name="warning" className="mx-auto h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
            <div className="grid gap-2 sm:grid-cols-4">
              <label className="text-xs">
                Flete total
                <input
                  className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                  inputMode="decimal"
                  value={freight}
                  placeholder="0.00"
                  onChange={(event) => setFreight(event.target.value)}
                />
              </label>
              <label className="text-xs">
                Fecha de compra
                <input
                  type="date"
                  className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                  value={acquiredAt}
                  onChange={(event) => setAcquiredAt(event.target.value)}
                />
              </label>
              <label className="text-xs">
                De dónde salió el dinero
                <select
                  className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                  value={fundedBy}
                  onChange={(event) => setFundedBy(event.target.value as Funding)}
                >
                  <option value="CAPITAL">Aporte familiar (capital)</option>
                  <option value="CAJA">Caja del negocio</option>
                  <option value="BANCO">Banco del negocio</option>
                </select>
              </label>
              <label className="text-xs">
                Nota (opcional)
                <input
                  className="mt-1 w-full rounded-xl border border-line bg-paper px-2 py-2 text-sm"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={busy}>Registrar activos</Button>
              <Button type="button" variant="secondary" onClick={() => setLines((current) => [...current, emptyLine()])}>
                + Otra línea
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="overflow-x-auto rounded-2xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold text-pine">Inventario de activos</h2>
        {!data || data.assets.length === 0 ? (
          <EmptyState>Aún no hay activos registrados.</EmptyState>
        ) : (
          <table className="data-table mt-2 min-w-[48rem] text-left text-sm">
            <thead className="text-xs text-ink/60">
              <tr>
                <th className="pb-1">Activo</th>
                <th className="pb-1">Fecha</th>
                <th className="num pb-1 text-right">Invertido</th>
                <th className="num pb-1 text-right">Depreciado</th>
                <th className="num pb-1 text-right">Valor neto</th>
                <th className="pb-1">Asiento</th>
                <th className="pb-1" />
              </tr>
            </thead>
            <tbody>
              {data.assets.map((asset) => (
                <tr key={asset.id} className="border-t border-line">
                  <td className="py-2">
                    <div className="font-medium">{asset.name}</div>
                    <div className="text-xs text-ink/60">
                      {labelOf(asset.category)} · {asset.usefulLifeMonths} meses
                      {asset.fundedBy === "CAPITAL" ? " · capital familiar" : ""}
                    </div>
                  </td>
                  <td className="py-2">{asset.acquiredAt}</td>
                  <td className="num py-2 text-right">{money(asset.investedCents)}</td>
                  <td className="num py-2 text-right">−{money(asset.depreciationCents)}</td>
                  <td className="num py-2 text-right font-medium">{money(asset.netCents)}</td>
                  <td className="py-2">#{asset.journalNumber ?? "—"}</td>
                  <td className="py-2 text-right">
                    {asset.status === "DISPOSED" ? (
                      <Badge>De baja</Badge>
                    ) : canWrite ? (
                      <ConfirmAction
                        idleLabel="Dar de baja"
                        confirmLabel="Confirmar baja"
                        armed={disposeId === asset.id}
                        onArm={() => setDisposeId(asset.id)}
                        onConfirm={() => void dispose(asset)}
                        disabled={busy}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
