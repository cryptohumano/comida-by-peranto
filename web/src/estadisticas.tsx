import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { PageHeader, Segmented } from "./components";
import { money } from "./format";
import { Badge, Banner, EmptyState, Loading } from "./ui";

type Summary = {
  salesCents: number;
  salesCount: number;
  averageTicketCents: number;
  pieces: number;
  discountCents: number;
  wasteCents: number;
  producedUnits: number;
  customersNew: number;
  grossProfitCents: number | null;
  grossMarginPct: number | null;
  netProfitCents: number | null;
  netMarginPct: number | null;
  expensesCents: number | null;
};

type DayRow = {
  day: string;
  salesCents: number;
  salesCount: number;
  averageTicketCents: number;
  pieces: number;
  discountCents: number;
  wasteCents: number;
  producedUnits: number;
  grossProfitCents: number | null;
  netProfitCents: number | null;
  marginPct: number | null;
};

type StatsData = {
  from: string;
  to: string;
  today: string;
  range: { from: string; to: string; dayCount: number; previous: { from: string; to: string } };
  summary: Summary;
  previousSummary: Summary;
  change: Record<string, number | null>;
  days: DayRow[];
  payments: { method: string; label: string; salesCount: number; salesCents: number }[];
  channels: { channel: string; label: string; salesCount: number; salesCents: number }[];
  products: {
    itemId: string;
    name: string;
    units: number;
    salesCents: number;
    grossProfitCents: number | null;
    marginPct: number | null;
  }[];
  canSeeProfit: boolean;
  users: { total: number; active: number; byRole: Record<string, number> };
  customers: { total: number; active: number; withCredential: number; revoked: number };
  cash: { cajaCents: number; reservaCents: number; totalCents: number };
  booksBalanced: boolean;
};

type Preset = "hoy" | "ayer" | "7dias" | "mes" | "mesPasado" | "personalizado";

const PRESETS: { id: Preset; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "ayer", label: "Ayer" },
  { id: "7dias", label: "Últimos 7 días" },
  { id: "mes", label: "Este mes" },
  { id: "mesPasado", label: "Mes anterior" },
  { id: "personalizado", label: "Elegir fechas" },
];

function todayMexico(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function shiftDay(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, date + delta));
  return shifted.toISOString().slice(0, 10);
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function previousMonthRange(day: string): { from: string; to: string } {
  const [year, month] = day.split("-").map(Number);
  const previousYear = month === 1 ? year - 1 : year;
  const previousMonth = month === 1 ? 12 : month - 1;
  const lastDay = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate();
  const prefix = `${previousYear}-${String(previousMonth).padStart(2, "0")}`;
  return { from: `${prefix}-01`, to: `${prefix}-${String(lastDay).padStart(2, "0")}` };
}

function rangeFor(preset: Preset, today: string): { from: string; to: string } {
  if (preset === "hoy") return { from: today, to: today };
  if (preset === "ayer") {
    const yesterday = shiftDay(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === "7dias") return { from: shiftDay(today, -6), to: today };
  if (preset === "mes") return { from: monthStart(today), to: today };
  if (preset === "mesPasado") return previousMonthRange(today);
  return { from: monthStart(today), to: today };
}

const dayFormatter = new Intl.DateTimeFormat("es-MX", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const longFormatter = new Intl.DateTimeFormat("es-MX", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function dayLabel(day: string) {
  return dayFormatter.format(new Date(`${day}T12:00:00Z`));
}

function longDay(day: string) {
  return longFormatter.format(new Date(`${day}T12:00:00Z`));
}

function rangeLabel(from: string, to: string) {
  if (from === to) return longDay(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const sameMonth = sameYear && from.slice(0, 7) === to.slice(0, 7);
  if (sameMonth) {
    return `${Number(from.slice(-2))}–${longDay(to)}`;
  }
  if (sameYear) {
    return `${longDay(from)} – ${longDay(to)}`;
  }
  return `${longDay(from)} – ${longDay(to)}`;
}

const compact = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });

function pieces(value: number) {
  return compact.format(Math.round(value * 100) / 100);
}

function percent(value: number | null) {
  if (value === null) return "—";
  return `${value.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`;
}

function Delta({ value, invert = false, note }: { value: number | null | undefined; invert?: boolean; note?: string }) {
  if (value === null || value === undefined) {
    return <span className="text-[11px] text-ink/45">{note ?? "Sin base de comparación"}</span>;
  }
  if (value === 0) return <span className="text-[11px] text-ink/45">Igual que el periodo anterior</span>;
  const positive = value > 0;
  const good = invert ? !positive : positive;
  return (
    <span className="inline-flex items-center gap-1 text-[11px]">
      <Badge tone={good ? "ok" : "bad"}>
        {positive ? "↑" : "↓"} {Math.abs(value).toLocaleString("es-MX", { maximumFractionDigits: 1 })}%
      </Badge>
      <span className="text-ink/45">vs. periodo anterior</span>
    </span>
  );
}

function Metric({
  title,
  value,
  note,
  change,
  invert,
}: {
  title: string;
  value: string;
  note?: string;
  change?: number | null;
  invert?: boolean;
}) {
  return (
    <article className="rounded-2xl border border-line bg-card p-4">
      <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">{title}</p>
      <p className="numeric mt-1 font-display text-2xl text-pine">{value}</p>
      {note ? <p className="mt-0.5 text-xs text-ink/55">{note}</p> : null}
      <div className="mt-2">
        <Delta value={change} invert={invert} />
      </div>
    </article>
  );
}

function MixRow({
  label,
  salesCents,
  salesCount,
  totalCents,
}: {
  label: string;
  salesCents: number;
  salesCount: number;
  totalCents: number;
}) {
  const width = totalCents ? Math.max(2, (salesCents / totalCents) * 100) : 0;
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-ink/80">{label}</span>
        <span className="tabular-nums text-ink/70">
          {money(salesCents)} <span className="text-xs text-ink/45">· {salesCount} tickets</span>
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line/60">
        <div className="h-full rounded-full bg-pine/75" style={{ width: `${width}%` }} />
      </div>
    </li>
  );
}

export function EstadisticasPage() {
  const today = useMemo(todayMexico, []);
  const initial = rangeFor("mes", today);
  const [preset, setPreset] = useState<Preset>("mes");
  const [range, setRange] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [data, setData] = useState<StatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [chartMetric, setChartMetric] = useState<"sales" | "tickets" | "margin">("sales");
  const [onlyActive, setOnlyActive] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<StatsData>(`/api/stats?from=${range.from}&to=${range.to}`)
      .then((next) => {
        if (active) setData(next);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range.from, range.to, reload]);

  function choosePreset(next: Preset) {
    setPreset(next);
    if (next === "personalizado") return;
    const nextRange = rangeFor(next, today);
    setRange(nextRange);
    setDraft(nextRange);
  }

  function applyDraft() {
    if (!draft.from || !draft.to) {
      setError("Elige una fecha de inicio y una de fin.");
      return;
    }
    if (draft.from > draft.to) {
      setError("La fecha inicial no puede ser posterior a la final.");
      return;
    }
    setPreset("personalizado");
    setRange({ ...draft });
  }

  function focusDay(day: string) {
    const next = { from: day, to: day };
    setPreset("personalizado");
    setDraft(next);
    setRange(next);
  }

  if (!data) {
    return (
      <div className="space-y-3">
        <PageHeader title="Estadísticas" subtitle="Ventas, producción y márgenes por día." />
        <Banner error={error} />
        <Loading label="Cargando estadísticas…" />
      </div>
    );
  }

  const { summary } = data;
  const chartRows = data.days;
  const chartMax = Math.max(
    1,
    ...chartRows.map((row) =>
      chartMetric === "sales"
        ? row.salesCents
        : chartMetric === "tickets"
          ? row.salesCount
          : row.grossProfitCents ?? 0,
    ),
  );
  const visibleDays = onlyActive
    ? data.days.filter(
        (row) =>
          row.salesCount > 0 ||
          row.producedUnits > 0 ||
          row.wasteCents > 0 ||
          row.pieces > 0,
      )
    : data.days;
  const chartOptions = data.canSeeProfit
    ? [
        { id: "sales", label: "Ventas" },
        { id: "tickets", label: "Tickets" },
        { id: "margin", label: "Margen bruto" },
      ]
    : [
        { id: "sales", label: "Ventas" },
        { id: "tickets", label: "Tickets" },
      ];
  const chartValue = (row: DayRow) =>
    chartMetric === "sales"
      ? row.salesCents
      : chartMetric === "tickets"
        ? row.salesCount
        : row.grossProfitCents ?? 0;
  const chartLabel = (value: number) =>
    chartMetric === "tickets" ? compact.format(value) : money(value);
  const totals = data.days.reduce(
    (acc, row) => ({
      salesCents: acc.salesCents + row.salesCents,
      salesCount: acc.salesCount + row.salesCount,
      pieces: acc.pieces + row.pieces,
      wasteCents: acc.wasteCents + row.wasteCents,
      producedUnits: acc.producedUnits + row.producedUnits,
      grossProfitCents: acc.grossProfitCents + (row.grossProfitCents ?? 0),
    }),
    { salesCents: 0, salesCount: 0, pieces: 0, wasteCents: 0, producedUnits: 0, grossProfitCents: 0 },
  );

  return (
    <div className="space-y-3">
      <PageHeader
        eyebrow="Tablero de estadísticas"
        title="Estadísticas"
        subtitle={
          <>
            {rangeLabel(data.range.from, data.range.to)} · {data.range.dayCount}{" "}
            {data.range.dayCount === 1 ? "día" : "días"}. Comparado con{" "}
            {rangeLabel(data.range.previous.from, data.range.previous.to)}.
          </>
        }
        action={
          <button
            type="button"
            className="rounded-xl border border-line bg-card px-3 py-2 text-sm text-pine"
            onClick={() => setReload((value) => value + 1)}
          >
            {loading ? "Actualizando…" : "Actualizar"}
          </button>
        }
      />
      <Banner error={error} />

      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-pine">Periodo</h2>
          <p className="text-xs text-ink/50">Elige un rango rápido o fechas exactas.</p>
        </div>
        <div className="mt-2">
          <Segmented options={PRESETS} value={preset} onChange={(id) => choosePreset(id as Preset)} />
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs text-ink/60">
            Desde
            <input
              type="date"
              className="mt-1 block rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink"
              value={draft.from}
              max={draft.to}
              onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))}
            />
          </label>
          <label className="text-xs text-ink/60">
            Hasta
            <input
              type="date"
              className="mt-1 block rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink"
              value={draft.to}
              min={draft.from}
              max={today}
              onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))}
            />
          </label>
          <button
            type="button"
            className="min-h-10 rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            disabled={loading}
            onClick={applyDraft}
          >
            Aplicar
          </button>
        </div>
        <p className="mt-2 text-xs text-ink/45">
          El máximo es de 366 días. La comparación usa el mismo número de días inmediatamente
          anteriores.
        </p>
      </section>

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Metric
          title="Ventas cobradas"
          value={money(summary.salesCents)}
          note={`${summary.salesCount} tickets${
            summary.discountCents ? ` · descuentos ${money(summary.discountCents)}` : ""
          }`}
          change={data.change.salesCents}
        />
        <Metric
          title="Ticket promedio"
          value={money(summary.averageTicketCents)}
          note="ventas ÷ tickets"
          change={data.change.averageTicketCents}
        />
        <Metric
          title="Piezas vendidas"
          value={pieces(summary.pieces)}
          note="unidades vendidas en el periodo"
          change={data.change.pieces}
        />
        {data.canSeeProfit ? (
          <Metric
            title="Margen bruto"
            value={money(summary.grossProfitCents ?? 0)}
            note={`${percent(summary.grossMarginPct)} de las ventas cobradas`}
            change={data.change.grossProfitCents}
          />
        ) : null}
        {data.canSeeProfit ? (
          <Metric
            title="Utilidad neta"
            value={money(summary.netProfitCents ?? 0)}
            note={`después de gastos y otros movimientos · ${percent(summary.netMarginPct)}`}
            change={data.change.netProfitCents}
          />
        ) : null}
        <Metric
          title="Merma"
          value={money(summary.wasteCents)}
          note="costo de producto perdido"
          change={data.change.wasteCents}
          invert
        />
        <Metric
          title="Producción"
          value={pieces(summary.producedUnits)}
          note="piezas horneadas"
          change={data.change.producedUnits}
        />
        <Metric
          title="Clientes nuevos"
          value={compact.format(summary.customersNew)}
          note="registrados en el periodo"
          change={data.change.customersNew}
        />
      </section>

      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-pine">Día por día</h2>
            <p className="mt-0.5 text-xs text-ink/50">
              La barra más alta marca el día con más {chartMetric === "tickets" ? "tickets" : chartMetric === "margin" ? "margen bruto" : "ventas"}.
            </p>
          </div>
          <div className="max-w-full">
            <Segmented options={chartOptions} value={chartMetric} onChange={(id) => setChartMetric(id as "sales" | "tickets" | "margin")} />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-ink/45">
          <span>Máximo {chartLabel(chartMax)}</span>
          <span>0</span>
        </div>
        <div className="mt-1 overflow-x-auto pb-1">
          <div
            className="flex h-36 items-end gap-1"
            style={{ minWidth: `${Math.max(data.days.length * 18, 320)}px` }}
          >
            {data.days.map((row) => {
              const value = chartValue(row);
              return (
                <div
                  key={row.day}
                  className="group flex h-full flex-1 cursor-pointer flex-col justify-end"
                  onClick={() => focusDay(row.day)}
                  title={`${longDay(row.day)} · Ventas ${money(row.salesCents)} · ${row.salesCount} tickets${
                    data.canSeeProfit ? ` · Margen ${money(row.grossProfitCents ?? 0)}` : ""
                  } · Clic para ver solo este día`}
                >
                  <div
                    className={`rounded-t transition-colors ${
                      row.day === data.today ? "bg-copper" : "bg-pine/75 group-hover:bg-pine"
                    }`}
                    style={{ height: `${value ? Math.max(3, (value / chartMax) * 100) : 0}%` }}
                  />
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-1 flex overflow-x-auto text-[10px] text-ink/40">
          {data.days.map((row, index) => (
            <span
              key={row.day}
              className="flex-1 text-center"
              style={{ minWidth: "18px" }}
            >
              {data.days.length <= 31 || index % 7 === 0 ? row.day.slice(-2) : ""}
            </span>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-ink/45">
          El día en cobre es hoy. Pasa el cursor sobre una barra para ver el detalle o haz clic para ver solo ese día.
        </p>

        <label className="mt-4 flex items-center gap-2 text-xs text-ink/60">
          <input
            type="checkbox"
            checked={onlyActive}
            onChange={(event) => setOnlyActive(event.target.checked)}
          />
          Mostrar solo días con movimiento
        </label>
        <div className="mt-2 max-h-80 overflow-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 bg-paper text-left text-[11px] tracking-wide text-ink/55 uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Día</th>
                <th className="px-3 py-2 text-right font-medium">Ventas</th>
                <th className="px-3 py-2 text-right font-medium">Tickets</th>
                <th className="px-3 py-2 text-right font-medium">Ticket prom.</th>
                <th className="px-3 py-2 text-right font-medium">Piezas</th>
                <th className="px-3 py-2 text-right font-medium">Merma</th>
                {data.canSeeProfit ? <th className="px-3 py-2 text-right font-medium">Margen bruto</th> : null}
              </tr>
            </thead>
            <tbody>
              {visibleDays.map((row) => {
                const empty =
                  row.salesCount === 0 &&
                  row.producedUnits === 0 &&
                  row.wasteCents === 0 &&
                  row.pieces === 0;
                return (
                  <tr key={row.day} className={`border-t border-line/70 ${empty ? "text-ink/35" : ""}`}>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        className="text-left underline-offset-2 hover:underline"
                        onClick={() => focusDay(row.day)}
                        title="Ver solo este día"
                      >
                        {dayLabel(row.day)}
                      </button>
                      {row.day === data.today ? <span className="ml-1 text-[10px] text-copper">hoy</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(row.salesCents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.salesCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(row.averageTicketCents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pieces(row.pieces)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(row.wasteCents)}</td>
                    {data.canSeeProfit ? (
                      <td className="px-3 py-2 text-right tabular-nums">{money(row.grossProfitCents ?? 0)}</td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-card font-semibold">
              <tr className="border-t border-line">
                <td className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(totals.salesCents)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{totals.salesCount}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {money(totals.salesCount ? Math.round(totals.salesCents / totals.salesCount) : 0)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{pieces(totals.pieces)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(totals.wasteCents)}</td>
                {data.canSeeProfit ? (
                  <td className="px-3 py-2 text-right tabular-nums">{money(totals.grossProfitCents)}</td>
                ) : null}
              </tr>
            </tfoot>
          </table>
        </div>
        {onlyActive && visibleDays.length === 0 ? (
          <div className="mt-2">
            <EmptyState>No hay movimiento en este periodo.</EmptyState>
          </div>
        ) : null}
      </section>

      <section className="grid gap-2 md:grid-cols-2">
        <article className="rounded-2xl border border-line bg-card p-4">
          <h2 className="text-sm font-semibold text-pine">Cómo se cobró</h2>
          <p className="mt-0.5 text-xs text-ink/50">Tickets cobrados por forma de pago.</p>
          <ul className="mt-2 divide-y divide-line/60">
            {data.payments.map((row) => (
              <MixRow
                key={row.method}
                label={row.label}
                salesCents={row.salesCents}
                salesCount={row.salesCount}
                totalCents={summary.salesCents}
              />
            ))}
          </ul>
        </article>
        <article className="rounded-2xl border border-line bg-card p-4">
          <h2 className="text-sm font-semibold text-pine">De dónde vino</h2>
          <p className="mt-0.5 text-xs text-ink/50">Ventas por canal de atención.</p>
          <ul className="mt-2 divide-y divide-line/60">
            {data.channels.map((row) => (
              <MixRow
                key={row.channel}
                label={row.label}
                salesCents={row.salesCents}
                salesCount={row.salesCount}
                totalCents={summary.salesCents}
              />
            ))}
          </ul>
        </article>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-pine">Lo que más se vendió</h2>
            <p className="mt-0.5 text-xs text-ink/50">Los 10 productos con más ventas del periodo.</p>
          </div>
          {!data.canSeeProfit ? (
            <p className="text-[11px] text-ink/45">El margen se muestra solo a administración y contabilidad.</p>
          ) : null}
        </div>
        {data.products.length === 0 ? (
          <div className="mt-3">
            <EmptyState>No hay productos vendidos en este periodo.</EmptyState>
          </div>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-left text-[11px] tracking-wide text-ink/55 uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Producto</th>
                  <th className="px-3 py-2 text-right font-medium">Piezas</th>
                  <th className="px-3 py-2 text-right font-medium">Ventas</th>
                  {data.canSeeProfit ? <th className="py-2 pl-3 text-right font-medium">Margen</th> : null}
                </tr>
              </thead>
              <tbody>
                {data.products.map((row) => (
                  <tr key={row.itemId} className="border-t border-line/70">
                    <td className="py-2 pr-3">{row.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pieces(row.units)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(row.salesCents)}</td>
                    {data.canSeeProfit ? (
                      <td className="py-2 pl-3 text-right tabular-nums">
                        {money(row.grossProfitCents ?? 0)}
                        <span className="ml-1 text-xs text-ink/45">({percent(row.marginPct)})</span>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-paper p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-pine">Ahora en el puesto</h2>
            <p className="mt-0.5 text-xs text-ink/50">
              Saldos y registros actuales; no corresponden al periodo seleccionado.
            </p>
          </div>
          <Badge tone={data.booksBalanced ? "ok" : "bad"}>
            {data.booksBalanced ? "Libros cuadran" : "Revisar contabilidad"}
          </Badge>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
          <div>
            <p className="text-xs text-ink/45">Efectivo en libros</p>
            <p className="font-display text-lg text-pine">{money(data.cash.totalCents)}</p>
            <p className="text-[11px] text-ink/45">
              Caja {money(data.cash.cajaCents)} · Reserva {money(data.cash.reservaCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink/45">Personal activo</p>
            <p className="font-display text-lg text-pine">{data.users.active}</p>
            <p className="text-[11px] text-ink/45">{data.users.total} cuentas de puesto</p>
          </div>
          <div>
            <p className="text-xs text-ink/45">Clientes activos</p>
            <p className="font-display text-lg text-pine">{data.customers.active}</p>
            <p className="text-[11px] text-ink/45">{data.customers.total} en el registro</p>
          </div>
          <div>
            <p className="text-xs text-ink/45">Con credencial</p>
            <p className="font-display text-lg text-pine">{data.customers.withCredential}</p>
            <p className="text-[11px] text-ink/45">{data.customers.revoked} revocadas</p>
          </div>
        </div>
      </section>

      <details className="rounded-2xl border border-line bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-pine">Cómo leer estas cifras</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink/70">
          <li><strong>Ventas:</strong> tickets cobrados en el periodo; no incluye pedidos pendientes.</li>
          <li><strong>Ticket promedio:</strong> ventas del periodo entre número de tickets.</li>
          <li><strong>Margen bruto:</strong> ventas menos el costo de lo vendido.</li>
          <li><strong>Utilidad neta:</strong> después de gastos, merma, comisiones y otros movimientos.</li>
          <li><strong>Merma:</strong> costo del producto registrado como pérdida.</li>
          <li><strong>Comparación:</strong> contra el mismo número de días inmediatamente anteriores.</li>
          <li><strong>Ahora:</strong> saldos de caja, personal y clientes al momento de abrir la página.</li>
        </ul>
      </details>
    </div>
  );
}
