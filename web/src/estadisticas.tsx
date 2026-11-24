import { useEffect, useState } from "react";
import { api } from "./api";
import { PageHeader, StatCard } from "./components";
import { money } from "./format";
import { Banner } from "./ui";

export function EstadisticasPage() {
  const [data, setData] = useState<{
    monthKey: string;
    today: string;
    users: { total: number; active: number; byRole: Record<string, number> };
    customers: { total: number; active: number; withCredential: number; revoked: number };
    todaySales: { salesCount: number; salesCents: number; discountCents: number; pieces: number };
    month: { salesCount: number; salesCents: number; days: { day: string; salesCount: number; salesCents: number; pieces: number }[] };
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<NonNullable<typeof data>>("/api/stats")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  if (!data) return <Banner error={error || "Cargando estadísticas…"} />;
  const max = Math.max(1, ...data.month.days.map((day) => day.salesCents));

  return (
    <div className="space-y-3 pb-4">
      <PageHeader title="Estadísticas" subtitle={`${data.today} · mes ${data.monthKey}`} />
      <Banner error={error} />
      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatCard title="Puesto" value={String(data.users.active)} note={`${data.users.total} cuentas`} />
        <StatCard title="Clientes" value={String(data.customers.active)} note={`${data.customers.withCredential} con credencial`} />
        <StatCard title="Hoy" value={money(data.todaySales.salesCents)} note={`${data.todaySales.salesCount} tickets · ${data.todaySales.pieces} papas`} />
        <StatCard title="Mes" value={money(data.month.salesCents)} note={`${data.month.salesCount} tickets`} />
      </section>
      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold text-pine">Cada día del mes</h2>
        <div className="mt-3 flex h-32 items-end gap-0.5">
          {data.month.days.map((day) => (
            <div key={day.day} className="flex h-full flex-1 flex-col justify-end" title={`${day.day}: ${money(day.salesCents)}`}>
              <div
                className={`rounded-t ${day.day === data.today ? "bg-copper" : "bg-pine/80"}`}
                style={{ height: `${Math.max(day.salesCents ? 6 : 0, (day.salesCents / max) * 100)}%` }}
              />
            </div>
          ))}
        </div>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {data.month.days.filter((day) => day.salesCount > 0).map((day) => (
            <li key={day.day} className="flex justify-between gap-2">
              <span>{day.day.slice(-2)}</span>
              <span>
                {day.salesCount} · {money(day.salesCents)} · {day.pieces} papas
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-2 sm:grid-cols-2">
        <article className="rounded-2xl border border-line bg-card p-4 text-sm">
          <h2 className="text-sm font-semibold text-pine">Puesto</h2>
          <p className="mt-2">Administración {data.users.byRole.ADMIN ?? 0}</p>
          <p>Caja {data.users.byRole.CAJERO ?? 0}</p>
          <p>Horno {data.users.byRole.OPERADOR ?? 0}</p>
          <p>Contabilidad {data.users.byRole.CONTADOR ?? 0}</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-4 text-sm">
          <h2 className="text-sm font-semibold text-pine">Clientes</h2>
          <p className="mt-2">{data.customers.total} en el registro</p>
          <p>{data.customers.withCredential} con credencial vigente</p>
          <p>{data.customers.revoked} credenciales revocadas</p>
          {data.todaySales.discountCents ? <p>Descuentos de hoy {money(data.todaySales.discountCents)}</p> : null}
        </article>
      </section>
    </div>
  );
}
