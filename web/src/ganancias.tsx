import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { money } from "./format";
import { allowed, useSession } from "./session";
import { PageHeader, StatCard } from "./components";
import { Badge, Banner, EmptyState, mexicoToday } from "./ui";

type WasteReason = {
  reason: string;
  label: string;
  qtyMilli: number;
  cents: number;
};
type DayRow = {
  day: string;
  salesCount: number;
  revenueCents: number;
  cogsCents: number;
  grossProfitCents: number;
  wasteCents: number;
  expensesCents: number;
  operatingExpensesCents: number;
  shortageCents: number;
  commissionsCents: number;
  inventoryAdjustmentCents: number;
  otherIncomeCents: number;
  surplusCents: number;
  otherCents: number;
  cancellationIncomeCents: number;
  netProfitCents: number;
  marginPct: number;
};
type ProductRow = {
  itemId: string;
  name: string;
  revenueCents: number;
  cogsCents: number;
  grossProfitCents: number;
  wasteCents: number;
  contributionCents: number;
  marginPct: number;
};
type Report = {
  from: string;
  to: string;
  revenue: { grossCents: number; discountsCents: number; netCents: number; salesCount: number };
  cogsCents: number;
  grossProfitCents: number;
  grossMarginPct: number;
  waste: { totalCents: number; byReason: WasteReason[] };
  expensesCents: number;
  expenses: {
    operatingCents: number;
    shortageCents: number;
    commissionsCents: number;
    inventoryAdjustmentCents: number;
    totalCents: number;
  };
  otherIncomeCents: number;
  otherIncome: {
    surplusCents: number;
    otherCents: number;
    cancellationCents: number;
    totalCents: number;
  };
  inventory: {
    purchasesCents: number;
    consumedCents: number;
    producedCents: number;
    adjustmentsCents: number;
    insumosBalanceCents: number;
    productoBalanceCents: number;
  };
  cashFlow: {
    insumosPaidCents: number;
    otherExpensesCents: number;
    commissionsCents: number;
    shortageCents: number;
    surplusCents: number;
    otherIncomeCents: number;
    operatingProfitCents: number;
  };
  netProfitCents: number;
  netMarginPct: number;
  byDay: DayRow[];
  byProduct: ProductRow[];
  reconciliation: {
    ledgerSalesCents: number;
    salesCents: number;
    salesDiff: number;
    ledgerCogsCents: number;
    cogsCents: number;
    cogsDiff: number;
    ledgerWasteCents: number;
    wasteCents: number;
    wasteDiff: number;
    ledgerCommissionsCents: number;
    commissionsCents: number;
    commissionsDiff: number;
    ledgerInventoryAdjustmentCents: number;
    inventoryAdjustmentCents: number;
    inventoryAdjustmentDiff: number;
    ledgerCancellationIncomeCents: number;
    cancellationIncomeCents: number;
    cancellationIncomeDiff: number;
  };
};

type Preset = "hoy" | "semana" | "mes" | "custom";

function shiftDay(day: string, delta: number) {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, date! + delta));
  return next.toISOString().slice(0, 10);
}

function presetRange(preset: Preset, today: string, custom: { from: string; to: string }) {
  if (preset === "custom") return custom;
  if (preset === "hoy") return { from: today, to: today };
  if (preset === "semana") return { from: shiftDay(today, -6), to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

export function GananciasPage() {
  const { actor } = useSession();
  const today = mexicoToday();
  const [preset, setPreset] = useState<Preset>("mes");
  const [custom, setCustom] = useState({ from: today, to: today });
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const range = presetRange(preset, today, custom);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<Report>(`/api/reports/profit?from=${range.from}&to=${range.to}&groupBy=day`)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err: Error) => {
        if (active) {
          setReport(null);
          setError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range.from, range.to]);

  if (!allowed(actor, "reports.profit")) {
    return <p className="p-8">Esta área no está en tu puesto.</p>;
  }

  const csv = `/api/reports/profit.csv?from=${range.from}&to=${range.to}`;

  return (
    <div className="space-y-3">
      <PageHeader
        title="Ganancias"
        subtitle={`${range.from} al ${range.to} · hora de México`}
        action={
          <div className="flex flex-wrap gap-2" data-no-print>
            <Link className="rounded-xl bg-pine px-3 py-2 text-sm text-white" to="/metas">
              Metas y proyecciones
            </Link>
            <a className="rounded-xl border border-pine px-3 py-2 text-sm text-pine" href={csv}>
              Descargar CSV
            </a>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1.5" data-no-print>
        {(["hoy", "semana", "mes", "custom"] as Preset[]).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={preset === item}
            className={`rounded-full px-3 py-1.5 text-sm ${
              preset === item ? "bg-pine text-[#f6f1e6]" : "bg-card text-ink/70"
            }`}
            onClick={() => setPreset(item)}
          >
            {item === "hoy" ? "Hoy" : item === "semana" ? "7 días" : item === "mes" ? "Este mes" : "Personalizado"}
          </button>
        ))}
        {preset === "custom" ? (
          <>
            <input
              type="date"
              aria-label="Desde"
              className="rounded-xl border border-line bg-card px-2 py-1 text-sm"
              value={custom.from}
              onChange={(event) => setCustom((current) => ({ ...current, from: event.target.value }))}
            />
            <input
              type="date"
              aria-label="Hasta"
              className="rounded-xl border border-line bg-card px-2 py-1 text-sm"
              value={custom.to}
              onChange={(event) => setCustom((current) => ({ ...current, to: event.target.value }))}
            />
          </>
        ) : null}
      </div>

      <Banner error={error} />
      {loading ? <p role="status" className="text-sm text-ink/60">Calculando ganancias…</p> : null}
      {!loading && !report ? <EmptyState>No hay datos para este periodo.</EmptyState> : null}

      {report ? (
        <>
          <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <StatCard title="Ventas netas" value={money(report.revenue.netCents)} note={`${report.revenue.salesCount} tickets · descuentos ${money(report.revenue.discountsCents)}`} />
            <StatCard title="Utilidad bruta" value={money(report.grossProfitCents)} note={`Margen ${report.grossMarginPct}%`} />
            <StatCard title="Merma" value={money(report.waste.totalCents)} note="Incluye venta no realizada" />
            <StatCard title="Utilidad neta" value={money(report.netProfitCents)} note={`Margen ${report.netMarginPct}%`} />
          </section>

          <section className="rounded-2xl border border-line bg-card p-4">
            <h2 className="text-sm font-semibold text-pine">Desglose del periodo</h2>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              <div className="flex justify-between"><dt>Ventas brutas</dt><dd>{money(report.revenue.grossCents)}</dd></div>
              <div className="flex justify-between"><dt>Descuentos</dt><dd>−{money(report.revenue.discountsCents)}</dd></div>
              <div className="flex justify-between"><dt>Costo de ventas</dt><dd>−{money(report.cogsCents)}</dd></div>
              <div className="flex justify-between"><dt>Merma</dt><dd>−{money(report.waste.totalCents)}</dd></div>
              <div className="flex justify-between"><dt>Gastos del puesto</dt><dd>−{money(report.expenses.operatingCents)}</dd></div>
              <div className="flex justify-between"><dt>Faltante de caja</dt><dd>−{money(report.expenses.shortageCents)}</dd></div>
              <div className="flex justify-between"><dt>Comisiones de plataformas</dt><dd>−{money(report.expenses.commissionsCents)}</dd></div>
              <div className="flex justify-between">
                <dt>Ajuste de inventario</dt>
                <dd>
                  {report.expenses.inventoryAdjustmentCents >= 0 ? "−" : "+"}
                  {money(Math.abs(report.expenses.inventoryAdjustmentCents))}
                </dd>
              </div>
              <div className="flex justify-between"><dt>Sobrante de caja</dt><dd>+{money(report.otherIncome.surplusCents)}</dd></div>
              <div className="flex justify-between"><dt>Otros ingresos</dt><dd>+{money(report.otherIncome.otherCents)}</dd></div>
              <div className="flex justify-between"><dt>Ingresos por cancelación</dt><dd>+{money(report.otherIncome.cancellationCents)}</dd></div>
              <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Utilidad neta</dt><dd>{money(report.netProfitCents)}</dd></div>
            </dl>
          </section>

          <section className="rounded-2xl border border-line bg-card p-4">
            <h2 className="text-sm font-semibold text-pine">Merma por motivo</h2>
            {report.waste.byReason.length === 0 ? (
              <p className="mt-2 text-sm text-ink/60">Sin mermas en el periodo.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {report.waste.byReason.map((row) => (
                  <li key={row.reason} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      {row.label}
                      {row.reason === "SALE_NOT_MADE" ? <Badge tone="warn">Venta no realizada</Badge> : null}
                    </span>
                    <span className="font-medium">{money(row.cents)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="overflow-x-auto rounded-2xl border border-line bg-card p-4">
            <h2 className="text-sm font-semibold text-pine">Por producto</h2>
            <table className="data-table mt-2 min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-ink/60">
                <tr><th className="pb-1">Producto</th><th className="num pb-1 text-right">Ventas</th><th className="num pb-1 text-right">COGS</th><th className="num pb-1 text-right">Merma</th><th className="num pb-1 text-right">Contribución</th></tr>
              </thead>
              <tbody>
                {report.byProduct.length === 0 ? (
                  <tr><td colSpan={5} className="py-4 text-center text-ink/60">Sin productos vendidos.</td></tr>
                ) : report.byProduct.map((row) => (
                  <tr key={row.itemId} className="border-t border-line">
                    <td className="py-2 font-medium">{row.name}</td>
                    <td className="num py-2 text-right">{money(row.revenueCents)}</td>
                    <td className="num py-2 text-right">−{money(row.cogsCents)}</td>
                    <td className="num py-2 text-right">−{money(row.wasteCents)}</td>
                    <td className="num py-2 text-right font-medium">{money(row.contributionCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="overflow-x-auto rounded-2xl border border-line bg-card p-4">
            <h2 className="text-sm font-semibold text-pine">Por día</h2>
            <table className="data-table mt-2 min-w-[42rem] text-left text-sm">
              <thead className="text-xs text-ink/60">
                <tr>
                  <th className="pb-1">Día</th><th className="num pb-1 text-right">Ventas</th><th className="num pb-1 text-right">Bruta</th>
                  <th className="num pb-1 text-right">Merma</th><th className="num pb-1 text-right">Neta</th><th className="num pb-1 text-right">Margen</th>
                </tr>
              </thead>
              <tbody>
                {report.byDay.map((row) => (
                  <tr key={row.day} className="border-t border-line">
                    <td className="py-2">{row.day}</td>
                    <td className="num py-2 text-right">{money(row.revenueCents)}</td>
                    <td className="num py-2 text-right">{money(row.grossProfitCents)}</td>
                    <td className="num py-2 text-right">−{money(row.wasteCents)}</td>
                    <td className="num py-2 text-right font-medium">{money(row.netProfitCents)}</td>
                    <td className="num py-2 text-right">{row.marginPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="rounded-2xl border border-line bg-card p-4 text-sm">
            <h2 className="font-semibold text-pine">Insumos y efectivo</h2>
            <p className="mt-1 text-xs text-ink/60">
              Las compras se guardan como inventario: solo se cuentan como costo cuando se consumen y se venden. Por eso el dinero gastado en insumos puede ser mayor al COGS de este periodo.
            </p>
            <ul className="mt-2 space-y-1">
              <li className="flex justify-between"><span>Compras de insumos en el periodo</span><span className="font-medium tabular-nums">{money(report.inventory.purchasesCents)}</span></li>
              <li className="flex justify-between"><span>Consumido en horno y mermas</span><span className="font-medium tabular-nums">{money(report.inventory.consumedCents)}</span></li>
              <li className="flex justify-between"><span>Producción de producto terminado</span><span className="font-medium tabular-nums">{money(report.inventory.producedCents)}</span></li>
              <li className="flex justify-between">
                <span>Ajustes de inventario al costo</span>
                <span className="font-medium tabular-nums">
                  {report.inventory.adjustmentsCents >= 0 ? "+" : "−"}
                  {money(Math.abs(report.inventory.adjustmentsCents))}
                </span>
              </li>
              <li className="flex justify-between"><span>Existencia de insumos al cierre</span><span className="font-medium tabular-nums">{money(report.inventory.insumosBalanceCents)}</span></li>
              <li className="flex justify-between"><span>Existencia de producto terminado</span><span className="font-medium tabular-nums">{money(report.inventory.productoBalanceCents)}</span></li>
            </ul>
          </section>

          <section className="rounded-2xl border border-line bg-card p-4 text-sm">
            <h2 className="font-semibold text-pine">Utilidad de efectivo del puesto</h2>
            <p className="mt-1 text-xs text-ink/60">
              Vista gerencial: ventas cobradas menos insumos pagados y otros gastos. La merma no se resta aquí porque no es una salida de dinero.
            </p>
            <ul className="mt-2 space-y-1">
              <li className="flex justify-between"><span>Ventas cobradas</span><span className="font-medium tabular-nums">{money(report.revenue.netCents)}</span></li>
              <li className="flex justify-between"><span>Costos operativos · insumos pagados</span><span className="font-medium tabular-nums">−{money(report.cashFlow.insumosPaidCents)}</span></li>
              <li className="flex justify-between"><span>Gastos del puesto</span><span className="font-medium tabular-nums">−{money(report.cashFlow.otherExpensesCents)}</span></li>
              <li className="flex justify-between"><span>Comisiones de plataformas</span><span className="font-medium tabular-nums">−{money(report.cashFlow.commissionsCents)}</span></li>
              <li className="flex justify-between"><span>Faltante de caja</span><span className="font-medium tabular-nums">−{money(report.cashFlow.shortageCents)}</span></li>
              <li className="flex justify-between"><span>Sobrante de caja</span><span className="font-medium tabular-nums">+{money(report.cashFlow.surplusCents)}</span></li>
              <li className="flex justify-between"><span>Otros ingresos</span><span className="font-medium tabular-nums">+{money(report.cashFlow.otherIncomeCents)}</span></li>
              <li className="flex justify-between border-t border-line pt-1 font-semibold"><span>Utilidad de efectivo</span><span className="tabular-nums">{money(report.cashFlow.operatingProfitCents)}</span></li>
            </ul>
          </section>

          <section className="rounded-2xl border border-line bg-card p-4 text-sm">
            <h2 className="font-semibold text-pine">Conciliación con los libros</h2>
            <ul className="mt-2 space-y-1">
              <li className="flex justify-between"><span>Ventas: reporte {money(report.reconciliation.salesCents)} / libros {money(report.reconciliation.ledgerSalesCents)}</span><Badge tone={report.reconciliation.salesDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.salesDiff)}</Badge></li>
              <li className="flex justify-between"><span>COGS: reporte {money(report.reconciliation.cogsCents)} / libros {money(report.reconciliation.ledgerCogsCents)}</span><Badge tone={report.reconciliation.cogsDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.cogsDiff)}</Badge></li>
              <li className="flex justify-between"><span>Merma: reporte {money(report.reconciliation.wasteCents)} / libros {money(report.reconciliation.ledgerWasteCents)}</span><Badge tone={report.reconciliation.wasteDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.wasteDiff)}</Badge></li>
              <li className="flex justify-between"><span>Comisiones: reporte {money(report.reconciliation.commissionsCents)} / libros {money(report.reconciliation.ledgerCommissionsCents)}</span><Badge tone={report.reconciliation.commissionsDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.commissionsDiff)}</Badge></li>
              <li className="flex justify-between"><span>Ajuste inventario: reporte {money(report.reconciliation.inventoryAdjustmentCents)} / libros {money(report.reconciliation.ledgerInventoryAdjustmentCents)}</span><Badge tone={report.reconciliation.inventoryAdjustmentDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.inventoryAdjustmentDiff)}</Badge></li>
              <li className="flex justify-between"><span>Cancelaciones: reporte {money(report.reconciliation.cancellationIncomeCents)} / libros {money(report.reconciliation.ledgerCancellationIncomeCents)}</span><Badge tone={report.reconciliation.cancellationIncomeDiff === 0 ? "ok" : "warn"}>{money(report.reconciliation.cancellationIncomeDiff)}</Badge></li>
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}
