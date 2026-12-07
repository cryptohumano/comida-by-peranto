import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { PageHeader, StatCard } from "./components";
import { money, pesosToCents } from "./format";
import { Banner, Loading, mexicoToday } from "./ui";
import {
  breakEvenCents,
  capitalMilestonesCents,
  contributionMarginPct,
  cushionGoalCents,
  dailySalesCents,
  monthsToTarget,
  requiredMonthlySalesCents,
  reserveGoalCents,
  unitsNeeded,
  wasteSavingsCents,
} from "../../src/domain/projection.ts";

type ProjectionData = {
  from: string;
  to: string;
  businessStart: string | null;
  days: number;
  actuals: {
    revenueCents: number;
    cogsCents: number;
    wasteCents: number;
    expensesCents: number;
    depreciationCents: number;
    otherIncomeCents: number;
    netProfitCents: number;
    salesCount: number;
  };
  monthly: {
    salesCents: number;
    variableCostPct: number;
    fixedCostsCents: number;
    profitCents: number;
  };
  dailyConsumptionCents: number;
  currentWastePct: number;
  capitalCents: number;
  cash: {
    cajaCents: number;
    reservaCents: number;
    bancoCents: number;
    totalCents: number;
  };
  inventoryCents: number;
  accumulatedProfitCents: number;
  withdrawnCents: number;
  retainedProfitCents: number;
  cashProfitCents: number;
  coverageDays: number | null;
  topProduct: {
    itemId: string;
    name: string;
    revenueCents: number;
    contributionCents: number;
    unitsMilli: number;
    priceCents: number | null;
    costCents: number | null;
    unitContributionCents: number | null;
    averageContributionCents: number | null;
  } | null;
  products: {
    itemId: string;
    name: string;
    revenueCents: number;
    contributionCents: number;
    unitsMilli: number;
    priceCents: number | null;
    costCents: number | null;
    unitContributionCents: number | null;
    averageContributionCents: number | null;
  }[];
  mix: {
    contributionCents: number;
    unitsMilli: number;
    unitContributionCents: number | null;
  };
  expensesByCategory: { id: string; label: string; cents: number }[];
};

const STORAGE_KEY = "irlandes-metas-v1";

type Saved = {
  salary: string;
  profitTarget: string;
  oneTime: string;
  cushionMonths: string;
  reserveDays: string;
  wasteTarget: string;
  operatingDays: string;
};

function readSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Saved>;
  } catch {
    return {};
  }
}

function centsOf(value: string) {
  let text = value.trim().replace(/\s/g, "");
  if (!text) return 0;
  // Acepta "6,793.75" y "6,793" además de "6793.75".
  if (text.includes(".") && text.includes(",")) text = text.replace(/,/g, "");
  else if (/^\d{1,3}(,\d{3})+$/.test(text)) text = text.replace(/,/g, "");
  else text = text.replace(",", ".");
  try {
    return pesosToCents(text);
  } catch {
    return 0;
  }
}

function numberOf(value: string) {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pct(value: number) {
  return `${value.toFixed(1)}%`;
}

function goalMoney(value: number | null) {
  return value === null ? "—" : money(value);
}

function formatMonths(months: number | null) {
  if (months === null) return "no se recupera";
  if (months <= 0) return "logrado";
  const total = Math.max(1, Math.ceil(months));
  if (total < 12) return `~${total} mes${total === 1 ? "" : "es"}`;
  const years = Math.floor(total / 12);
  const rest = total % 12;
  return `~${years} año${years === 1 ? "" : "s"}${rest ? ` ${rest} mes${rest === 1 ? "" : "es"}` : ""}`;
}

type PeriodPreset = "7d" | "30d" | "mes" | "mes-pasado" | "inicio" | "custom";

const PERIODS: { id: PeriodPreset; label: string }[] = [
  { id: "7d", label: "7 días" },
  { id: "30d", label: "30 días" },
  { id: "mes", label: "Este mes" },
  { id: "mes-pasado", label: "Mes pasado" },
  { id: "inicio", label: "Desde el inicio" },
  { id: "custom", label: "Personalizado" },
];

function shiftDay(day: string, delta: number) {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, date! + delta));
  return next.toISOString().slice(0, 10);
}

function presetRange(
  preset: PeriodPreset,
  today: string,
  custom: { from: string; to: string },
  businessStart: string | null,
) {
  if (preset === "custom") return custom;
  if (preset === "7d") return { from: shiftDay(today, -6), to: today };
  if (preset === "30d") return { from: shiftDay(today, -29), to: today };
  if (preset === "mes") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "mes-pasado") {
    const last = shiftDay(`${today.slice(0, 7)}-01`, -1);
    return { from: `${last.slice(0, 7)}-01`, to: last };
  }
  return { from: businessStart ?? shiftDay(today, -29), to: today };
}

function Field({
  label,
  value,
  onChange,
  suffix,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  hint?: string;
}) {
  return (
    <label className="block text-xs font-medium text-ink/60">
      {label}
      <div className="mt-1 flex items-center gap-1 rounded-xl border border-line bg-card px-3 py-2">
        <input
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-ink outline-none"
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {suffix ? <span className="shrink-0 text-xs text-ink/45">{suffix}</span> : null}
      </div>
      {hint ? <span className="mt-1 block text-[11px] leading-snug text-ink/50">{hint}</span> : null}
    </label>
  );
}

export function MetasPage() {
  const saved = useMemo(readSaved, []);
  const today = mexicoToday();
  const [data, setData] = useState<ProjectionData | null>(null);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<PeriodPreset>("30d");
  const [custom, setCustom] = useState({ from: shiftDay(today, -29), to: today });
  const [loading, setLoading] = useState(false);
  const [sales, setSales] = useState("");
  const [variable, setVariable] = useState("");
  const [fixedCosts, setFixedCosts] = useState("");
  const [salary, setSalary] = useState(saved.salary ?? "500.00");
  const [profitTarget, setProfitTarget] = useState(saved.profitTarget ?? "1000.00");
  const [oneTime, setOneTime] = useState(saved.oneTime ?? "500.00");
  const [cushionMonths, setCushionMonths] = useState(saved.cushionMonths ?? "1");
  const [reserveDays, setReserveDays] = useState(saved.reserveDays ?? "15");
  const [wasteTarget, setWasteTarget] = useState(saved.wasteTarget ?? "5");
  const [operatingDays, setOperatingDays] = useState(saved.operatingDays ?? "30");
  const [capitalScenario, setCapitalScenario] = useState<"base" | "conservador">("base");
  const [unitMode, setUnitMode] = useState("mix");

  const range = useMemo(
    () => presetRange(preset, today, custom, data?.businessStart ?? null),
    [preset, today, custom, data?.businessStart],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<ProjectionData>(`/api/projection?from=${range.from}&to=${range.to}`)
      .then((next) => {
        if (!active) return;
        setData(next);
        setSales((next.monthly.salesCents / 100).toFixed(2));
        setVariable((next.monthly.variableCostPct * 100).toFixed(1));
        setFixedCosts((next.monthly.fixedCostsCents / 100).toFixed(2));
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
  }, [range.from, range.to]);

  useEffect(() => {
    const values: Saved = {
      salary,
      profitTarget,
      oneTime,
      cushionMonths,
      reserveDays,
      wasteTarget,
      operatingDays,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
    } catch {
      // Sin persistencia: la calculadora sigue funcionando.
    }
  }, [salary, profitTarget, oneTime, cushionMonths, reserveDays, wasteTarget, operatingDays]);

  const model = useMemo(() => {
    const monthlySalesCents = centsOf(sales);
    const variableCostPct = Math.min(1, Math.max(0, numberOf(variable) / 100));
    const fixedCents = centsOf(fixedCosts);
    const oneTimeCents = centsOf(oneTime);
    const oneTimeMonthlyCents =
      data && data.days > 0 ? Math.round(oneTimeCents * (30 / data.days)) : oneTimeCents;
    const baseFixedCents = Math.max(0, fixedCents - oneTimeMonthlyCents);
    const conservativeFixedCents = fixedCents;
    const marginPct = contributionMarginPct(variableCostPct);
    const operationDays = Math.max(1, Math.round(numberOf(operatingDays)));
    const salaryCents = centsOf(salary);
    const profitCents = centsOf(profitTarget);

    const goal = (fixed: number, extraSalary = salaryCents, extraProfit = profitCents) =>
      requiredMonthlySalesCents({
        fixedCostsCents: fixed,
        salaryCents: extraSalary,
        profitCents: extraProfit,
        variableCostPct,
      });

    const breakEvenBase = breakEvenCents({ fixedCostsCents: baseFixedCents, variableCostPct });
    const breakEvenConservative = breakEvenCents({
      fixedCostsCents: conservativeFixedCents,
      variableCostPct,
    });
    const salaryGoalBase = goal(baseFixedCents, salaryCents, 0);
    const salaryGoalConservative = goal(conservativeFixedCents, salaryCents, 0);
    const fullGoalBase = goal(baseFixedCents);
    const fullGoalConservative = goal(conservativeFixedCents);

    const scenarios = [50_000, 100_000, 150_000, 200_000].map((amount) => ({
      amount,
      base: goal(baseFixedCents, amount, 0),
      conservative: goal(conservativeFixedCents, amount, 0),
      baseDaily: dailySalesCents(goal(baseFixedCents, amount, 0), operationDays),
      conservativeDaily: dailySalesCents(goal(conservativeFixedCents, amount, 0), operationDays),
    }));

    const months = [1, 2, 3];
    const cushion = months.map((month) => ({
      month,
      base: cushionGoalCents(baseFixedCents, month),
      conservative: cushionGoalCents(conservativeFixedCents, month),
    }));
    const targetReserveDays = Math.max(0, Math.round(numberOf(reserveDays)));
    const reserveGoal = reserveGoalCents(data?.dailyConsumptionCents ?? 0, targetReserveDays);
    const reserve15 = reserveGoalCents(data?.dailyConsumptionCents ?? 0, 15);
    const reserve30 = reserveGoalCents(data?.dailyConsumptionCents ?? 0, 30);

    const wasteTargetPct = Math.min(1, Math.max(0, numberOf(wasteTarget) / 100));
    const wasteSavings = wasteSavingsCents({
      monthlySalesCents,
      currentWastePct: data?.currentWastePct ?? 0,
      targetWastePct: wasteTargetPct,
    });

    const unitContribution =
      unitMode === "mix"
        ? data?.mix.unitContributionCents ?? 0
        : data?.products.find((product) => product.itemId === unitMode)?.unitContributionCents ?? 0;
    const units = [50_000, 100_000, 300_000, 900_000].map((amount) => ({
      amount,
      units: unitsNeeded({ profitCents: amount, unitContributionCents: unitContribution }),
    }));

    return {
      monthlySalesCents,
      variableCostPct,
      fixedCents,
      baseFixedCents,
      conservativeFixedCents,
      marginPct,
      operationDays,
      salaryCents,
      profitCents,
      breakEvenBase,
      breakEvenConservative,
      salaryGoalBase,
      salaryGoalConservative,
      fullGoalBase,
      fullGoalConservative,
      scenarios,
      cushion,
      targetReserveDays,
      reserveGoal,
      reserve15,
      reserve30,
      wasteTargetPct,
      wasteSavings,
      unitContribution,
      units,
      currentProfitBase: monthlySalesCents * marginPct - baseFixedCents,
      currentProfitConservative: monthlySalesCents * marginPct - conservativeFixedCents,
    };
  }, [
    sales,
    variable,
    fixedCosts,
    oneTime,
    salary,
    profitTarget,
    operatingDays,
    reserveDays,
    wasteTarget,
    data?.days,
    data?.dailyConsumptionCents,
    data?.currentWastePct,
    data?.mix?.unitContributionCents,
    data?.products,
    unitMode,
  ]);

  if (!data) {
    return error ? (
      <div className="space-y-3">
        <PageHeader title="Metas y proyecciones" />
        <Banner error={error} />
      </div>
    ) : (
      <Loading label="Preparando tus metas…" />
    );
  }

  const progress =
    data.capitalCents > 0
      ? Math.min(1, Math.max(0, data.retainedProfitCents / data.capitalCents))
      : 0;
  const oneTimePeriodCents = centsOf(oneTime);
  const oneTimeMonthlyNote =
    data.days > 0 ? Math.round(oneTimePeriodCents * (30 / data.days)) : oneTimePeriodCents;
  const goalSales = model.fullGoalBase;
  const goalGap = goalSales === null ? null : goalSales - model.monthlySalesCents;
  const goalProgress =
    goalSales && goalSales > 0 ? Math.min(1, Math.max(0, model.monthlySalesCents / goalSales)) : 0;
  const capitalProfitNoSalary =
    capitalScenario === "base" ? model.currentProfitBase : model.currentProfitConservative;
  const capitalProfitWithSalary = capitalProfitNoSalary - model.salaryCents;
  const selectedProduct = data.products.find((product) => product.itemId === unitMode) ?? null;
  const selectedUnitContribution =
    unitMode === "mix" ? data.mix.unitContributionCents : selectedProduct?.unitContributionCents ?? null;
  const categorizedExpenseCents = data.expensesByCategory.reduce((sum, row) => sum + row.cents, 0);
  const milestones = capitalMilestonesCents(data.capitalCents);
  const reserveGap = Math.max(0, model.reserve15 - data.cash.reservaCents);

  return (
    <div className="space-y-3">
      <PageHeader
        title="Metas y proyecciones"
        subtitle={`Datos de ${data.from} al ${data.to} (${data.days} días), llevados a un mes de 30 días`}
      />
      <Banner error={error} />

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatCard
          title="Ventas / mes del periodo"
          value={money(model.monthlySalesCents)}
          note={`${data.actuals.salesCount} tickets en ${data.days} días`}
        />
        <StatCard
          title="Margen de contribución"
          value={pct(model.marginPct * 100)}
          note="Después de insumos y merma"
        />
        <StatCard
          title="Costos fijos / mes"
          value={money(model.fixedCents)}
          note={`Base sin gastos de una vez: ${money(model.baseFixedCents)}`}
        />
        <StatCard
          title="Utilidad mensual estimada"
          value={money(model.currentProfitBase)}
          note={`Base sin gastos de una vez · conservador ${money(model.currentProfitConservative)}`}
        />
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <h2 className="text-sm font-bold text-ink">Conciliación de utilidades</h2>
        <p className="mt-0.5 text-xs text-ink/55">
          Todos los importes salen del mismo reporte de Ganancias. «Base» excluye los gastos de una vez;
          «conservador» los incluye mensualizados.
        </p>
        <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad neta del periodo</dt><dd className="font-semibold tabular-nums">{money(data.actuals.netProfitCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Equivalente mensual (30 días)</dt><dd className="tabular-nums">{money(data.monthly.profitCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad base mensual</dt><dd className="tabular-nums">{money(model.currentProfitBase)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad conservadora mensual</dt><dd className="tabular-nums">{money(model.currentProfitConservative)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad neta generada acumulada</dt><dd className="tabular-nums">{money(data.accumulatedProfitCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Ya retirada</dt><dd className="tabular-nums">{money(data.withdrawnCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad retenida</dt><dd className="font-semibold tabular-nums">{money(data.retainedProfitCents)}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-ink/60">Utilidad de efectivo acumulada</dt><dd className="tabular-nums">{money(data.cashProfitCents)}</dd></div>
        </dl>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Tus supuestos</h2>
            <p className="mt-0.5 text-xs text-ink/60">
              Elige el periodo para cargar los históricos. Los campos se recalculan con ese periodo.
            </p>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                preset === item.id ? "bg-pine text-white" : "bg-paper text-ink/60 hover:text-ink"
              }`}
              onClick={() => setPreset(item.id)}
            >
              {item.label}
            </button>
          ))}
          {loading ? <span className="text-[11px] text-ink/50">Cargando periodo…</span> : null}
        </div>
        {preset === "custom" ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <label className="text-[11px] text-ink/55">
              Desde
              <input
                type="date"
                className="mt-1 block rounded-xl border border-line bg-card px-2 py-1.5 text-sm"
                value={custom.from}
                onChange={(event) => setCustom((current) => ({ ...current, from: event.target.value }))}
              />
            </label>
            <label className="text-[11px] text-ink/55">
              Hasta
              <input
                type="date"
                className="mt-1 block rounded-xl border border-line bg-card px-2 py-1.5 text-sm"
                value={custom.to}
                onChange={(event) => setCustom((current) => ({ ...current, to: event.target.value }))}
              />
            </label>
          </div>
        ) : null}
        <p className="mt-1 text-[11px] leading-snug text-ink/50">
          Para una foto estable usa 30 días o más. Los periodos cortos distorsionan los costos fijos porque se
          mensualizan.
        </p>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Ventas del periodo al mes" value={sales} onChange={setSales} suffix="MXN" />
          <Field
            label="Costo variable"
            value={variable}
            onChange={setVariable}
            suffix="%"
            hint="Insumos vendidos + merma"
          />
          <Field label="Costos fijos al mes" value={fixedCosts} onChange={setFixedCosts} suffix="MXN" />
          <Field
            label="Gastos de una vez"
            value={oneTime}
            onChange={setOneTime}
            suffix="MXN"
            hint="Del periodo; se lleva a mes para el escenario base"
          />
          <Field label="Días de operación al mes" value={operatingDays} onChange={setOperatingDays} suffix="días" />
          <Field label="Sueldo meta" value={salary} onChange={setSalary} suffix="MXN" />
          <Field label="Utilidad meta" value={profitTarget} onChange={setProfitTarget} suffix="MXN" />
          <Field label="Colchón" value={cushionMonths} onChange={setCushionMonths} suffix="meses" />
          <Field label="Reserva de insumos" value={reserveDays} onChange={setReserveDays} suffix="días" />
          <Field
            label="Merma meta"
            value={wasteTarget}
            onChange={setWasteTarget}
            suffix="%"
            hint={`Hoy: ${pct(data.currentWastePct * 100)}`}
          />
        </div>
        <p className="mt-3 rounded-xl bg-paper px-3 py-2 text-[11px] leading-snug text-ink/60">
          <strong>Base:</strong> no incluye los gastos de una vez. <strong>Conservador:</strong> los incluye como si se
          repitieran cada mes. Los dos escenarios usan el mismo margen. Tu gasto de una vez de{" "}
          {money(oneTimePeriodCents)} en {data.days} días equivale a {money(oneTimeMonthlyNote)}/mes en el escenario
          base.
        </p>
        <p className="mt-2 text-[11px] leading-snug text-ink/55">
          Las metas de equilibrio, sueldo, capital, colchón y unidades <strong>no cambian</strong> con las ventas del
          periodo: son objetivos. Lo que cambia al mover las ventas es tu <strong>utilidad del periodo</strong>, el
          ahorro por merma y la <strong>brecha contra tu meta</strong>.
        </p>
      </section>

      <section className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Punto de equilibrio</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] text-ink/55">Base / mes</p>
              <p className="text-lg font-bold tabular-nums text-pine">{goalMoney(model.breakEvenBase)}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Conservador / mes</p>
              <p className="text-lg font-bold tabular-nums text-pine">{goalMoney(model.breakEvenConservative)}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Base / día</p>
              <p className="text-sm font-semibold tabular-nums">{goalMoney(dailySalesCents(model.breakEvenBase, model.operationDays))}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Conservador / día</p>
              <p className="text-sm font-semibold tabular-nums">{goalMoney(dailySalesCents(model.breakEvenConservative, model.operationDays))}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Tu meta: sueldo + utilidad</p>
          <p className="mt-1 text-[11px] text-ink/60">
            Sueldo {money(model.salaryCents)} + utilidad {money(model.profitCents)} al mes
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] text-ink/55">Ventas / mes base</p>
              <p className="text-lg font-bold tabular-nums text-pine">{goalMoney(model.fullGoalBase)}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Ventas / mes conservador</p>
              <p className="text-lg font-bold tabular-nums text-pine">{goalMoney(model.fullGoalConservative)}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Base / día</p>
              <p className="text-sm font-semibold tabular-nums">{goalMoney(dailySalesCents(model.fullGoalBase, model.operationDays))}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink/55">Conservador / día</p>
              <p className="text-sm font-semibold tabular-nums">{goalMoney(dailySalesCents(model.fullGoalConservative, model.operationDays))}</p>
            </div>
          </div>
          <div className="mt-3 rounded-xl bg-paper px-3 py-2">
            <div className="flex justify-between gap-2 text-[11px] text-ink/55">
              <span>Ventas del periodo {money(model.monthlySalesCents)}</span>
              <span>Meta {goalMoney(goalSales)}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-card">
              <div className="h-full rounded-full bg-pine" style={{ width: `${goalProgress * 100}%` }} />
            </div>
            <p
              className={`mt-1 text-[11px] font-semibold ${
                goalGap === null ? "text-ink/55" : goalGap > 0 ? "text-brick" : "text-moss"
              }`}
            >
              {goalGap === null
                ? "Ajusta el margen para calcular la brecha."
                : goalGap > 0
                  ? `Te faltan ${money(goalGap)}/mes para tu meta.`
                  : `Vas ${money(-goalGap)}/mes arriba de tu meta.`}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <h2 className="text-sm font-bold text-ink">Metas de sueldo</h2>
        <p className="mt-0.5 text-xs text-ink/60">Ventas mensuales necesarias para cubrir cada sueldo.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-left text-[11px] text-ink/50">
                <th className="pb-1 font-medium">Sueldo</th>
                <th className="pb-1 text-right font-medium">Ventas/mes base</th>
                <th className="pb-1 text-right font-medium">Ventas/mes conservador</th>
                <th className="pb-1 text-right font-medium">Base/día</th>
                <th className="pb-1 text-right font-medium">Conservador/día</th>
              </tr>
            </thead>
            <tbody>
              {model.scenarios.map((row) => (
                <tr key={row.amount} className="border-t border-line/70">
                  <td className="py-1.5 font-semibold">{money(row.amount)}</td>
                  <td className="py-1.5 text-right tabular-nums">{goalMoney(row.base)}</td>
                  <td className="py-1.5 text-right tabular-nums">{goalMoney(row.conservative)}</td>
                  <td className="py-1.5 text-right tabular-nums text-ink/60">{goalMoney(row.baseDaily)}</td>
                  <td className="py-1.5 text-right tabular-nums text-ink/60">{goalMoney(row.conservativeDaily)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Recuperación de capital</h2>
            <p className="mt-0.5 text-xs text-ink/60">
              Capital invertido: {money(data.capitalCents)} · utilidad retenida: {money(data.retainedProfitCents)} ·
              generada antes de retiros: {money(data.accumulatedProfitCents)}
            </p>
          </div>
          <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] font-semibold text-pine">
            {pct(progress * 100)}
          </span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper">
          <div className="h-full rounded-full bg-pine" style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-medium text-ink/55">Tiempo estimado con las ventas actuales</p>
          <div className="inline-flex gap-1 rounded-full bg-paper p-0.5">
            {(["base", "conservador"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  capitalScenario === key ? "bg-card text-pine shadow-sm" : "text-ink/55"
                }`}
                onClick={() => setCapitalScenario(key)}
              >
                {key === "base" ? "Base" : "Conservador"}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-[11px] text-ink/50">
                <th className="pb-1 font-medium">Avance</th>
                <th className="pb-1 text-right font-medium">Meta</th>
                <th className="pb-1 text-right font-medium">Falta</th>
                <th className="pb-1 text-right font-medium">Sin sueldo</th>
                <th className="pb-1 text-right font-medium">Con sueldo</th>
              </tr>
            </thead>
            <tbody>
              {milestones.map((row) => {
                const remaining = Math.max(0, row.cents - data.retainedProfitCents);
                const noSalary = monthsToTarget({
                  targetCents: row.cents,
                  currentCents: data.retainedProfitCents,
                  monthlyProfitCents: capitalProfitNoSalary,
                });
                const withSalary = monthsToTarget({
                  targetCents: row.cents,
                  currentCents: data.retainedProfitCents,
                  monthlyProfitCents: capitalProfitWithSalary,
                });
                return (
                  <tr key={row.pct} className="border-t border-line/70">
                    <td className="py-1.5 font-semibold">{Math.round(row.pct * 100)}%</td>
                    <td className="py-1.5 text-right tabular-nums">{money(row.cents)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(remaining)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatMonths(noSalary)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatMonths(withSalary)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-ink/55">
          Tiempo estimado manteniendo las ventas del periodo. El avance usa la utilidad retenida (después de retiros);
          la utilidad generada antes de retiros se muestra arriba. “Sin sueldo” reinvierte toda la utilidad; “con
          sueldo” descuenta el sueldo meta de {money(model.salaryCents)}. Base excluye gastos de una vez; conservador
          los incluye. No incluye impuestos.
        </p>
      </section>

      <section className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <h2 className="text-sm font-bold text-ink">Colchón</h2>
          <p className="mt-0.5 text-xs text-ink/60">Meses de costos fijos que quieres tener guardados.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {model.cushion.map((row) => (
              <div key={row.month} className="rounded-xl bg-paper px-2 py-2">
                <p className="text-[11px] text-ink/55">{row.month} mes{row.month === 1 ? "" : "es"}</p>
                <p className="text-sm font-semibold tabular-nums">{money(row.base)}</p>
                <p className="text-[10px] text-ink/45">Cons. {money(row.conservative)}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <h2 className="text-sm font-bold text-ink">Reserva de insumos</h2>
          <p className="mt-0.5 text-xs text-ink/60">
            Hoy: {money(data.cash.reservaCents)} · consumo {money(data.dailyConsumptionCents)}/día
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-paper px-2 py-2">
              <p className="text-[11px] text-ink/55">15 días</p>
              <p className="text-sm font-semibold tabular-nums">{money(model.reserve15)}</p>
            </div>
            <div className="rounded-xl bg-paper px-2 py-2">
              <p className="text-[11px] text-ink/55">30 días</p>
              <p className="text-sm font-semibold tabular-nums">{money(model.reserve30)}</p>
            </div>
            <div className="rounded-xl bg-paper px-2 py-2">
              <p className="text-[11px] text-ink/55">Tu meta: {model.targetReserveDays} días</p>
              <p className="text-sm font-semibold tabular-nums">{money(model.reserveGoal)}</p>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-ink/55">
            Para llegar a 15 días te faltan {money(reserveGap)}. Inventario actual: {money(data.inventoryCents)}
            {data.coverageDays !== null ? ` · cobertura ${data.coverageDays} días` : ""}.
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Gastos por categoría</h2>
            <p className="mt-0.5 text-xs text-ink/60">Periodo seleccionado · solo gastos clasificados</p>
          </div>
          <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] font-semibold text-pine">
            {money(categorizedExpenseCents)}
          </span>
        </div>
        {categorizedExpenseCents === 0 ? (
          <p className="mt-3 text-sm text-ink/55">Sin gastos clasificados en el periodo.</p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {data.expensesByCategory.map((row) => {
              const share = categorizedExpenseCents > 0 ? (row.cents / categorizedExpenseCents) * 100 : 0;
              return (
                <div key={row.id}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span>{row.label}</span>
                    <span className="tabular-nums">{money(row.cents)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper">
                    <div className="h-full rounded-full bg-copper" style={{ width: `${share}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-2 text-[11px] leading-snug text-ink/50">
          Los gastos anteriores a la clasificación no aparecen aquí; sí están en el total de gastos del periodo.
        </p>
      </section>

      <section className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <h2 className="text-sm font-bold text-ink">Merma</h2>
          <p className="mt-0.5 text-xs text-ink/60">
            En el periodo {pct(data.currentWastePct * 100)} de las ventas. Meta: {pct(model.wasteTargetPct * 100)}.
          </p>
          <p className="mt-3 font-display text-2xl tabular-nums text-pine">{money(model.wasteSavings)}</p>
          <p className="text-[11px] text-ink/55">ahorro estimado al mes si llegas a la meta.</p>
        </div>

        <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <h2 className="text-sm font-bold text-ink">Unidades necesarias</h2>
          <p className="mt-0.5 text-xs text-ink/60">
            {unitMode === "mix" ? "Mezcla actual" : selectedProduct?.name ?? "Producto"} ·{" "}
            {unitMode === "mix" ? "margen promedio después de merma" : "margen actual"}:{" "}
            {selectedUnitContribution === null ? "—" : money(selectedUnitContribution)} por pieza.
          </p>
          <select
            className="mt-2 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
            value={unitMode}
            onChange={(event) => setUnitMode(event.target.value)}
          >
            <option value="mix">
              Mezcla actual · {money(data.mix.unitContributionCents ?? 0)} después de merma
            </option>
            {data.products.map((product) => (
              <option key={product.itemId} value={product.itemId}>
                {product.name} · {money(product.unitContributionCents ?? 0)} de margen actual
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] leading-snug text-ink/50">
            La mezcla usa el margen promedio de todos los productos vendidos, ya con merma. Elige un producto para ver
            solo ese margen actual.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {model.units.map((row) => (
              <div key={row.amount} className="rounded-xl bg-paper px-2 py-2">
                <p className="text-[11px] text-ink/55">+{money(row.amount)}/mes</p>
                <p className="text-sm font-semibold tabular-nums">
                  {row.units === null ? "—" : `${row.units} piezas`}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <p className="rounded-2xl border border-line bg-card p-4 text-[11px] leading-snug text-ink/60">
        Estas metas usan tu mezcla y costos actuales. Si cambias precios, recetas o el mix de ventas, los números se
        mueven. La calculadora es una guía para tomar decisiones, no una promesa de resultado.
      </p>
    </div>
  );
}
