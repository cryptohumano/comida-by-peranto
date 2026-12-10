import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { PageHeader, StatCard } from "./components";
import { money, qty } from "./format";
import { canSeeStats, useSession } from "./session";
import { useShop } from "./shop";
import { Banner, Loading } from "./ui";

export function TableroPage() {
  const { actor } = useSession();
  const { shop } = useShop();
  const [data, setData] = useState<{
    salesCents: number;
    salesCount: number;
    wasteCents: number;
    producedUnits: number;
    cajaCents: number;
    reservaCents: number;
    cashTotalCents: number;
    profitCents: number | null;
    grossProfitCents: number | null;
    booksBalanced: boolean;
    lowStock: { name: string; unit: string; stockMilli: number; minStockMilli: number }[];
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<NonNullable<typeof data>>("/api/dashboard")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  if (!data) return <Loading label="Cargando el día…" />;

  const subtitle = data.booksBalanced ? (
    "Los libros cuadran."
  ) : (
    <>
      Los libros no cuadran.{" "}
      <Link className="font-medium text-pine underline" to="/contabilidad">
        Revisar contabilidad
      </Link>
    </>
  );

  return (
    <div className="space-y-3">
      <PageHeader title="Hoy en el puesto" subtitle={subtitle} />
      <Banner error={error} />
      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatCard title="Ventas" value={money(data.salesCents)} note={`${data.salesCount} tickets`} />
        <StatCard title="Producción" value={String(data.producedUnits)} note="piezas horneadas" />
        <StatCard title="Merma" value={money(data.wasteCents)} note="costo del producto perdido" />
        <StatCard
          title="Efectivo ahora"
          value={money(data.cashTotalCents)}
          note={`En libros · cambio ${money(data.cajaCents)} · reserva ${money(data.reservaCents)}`}
        />
        {data.profitCents !== null ? (
          <StatCard
            title="Utilidad hoy"
            value={money(data.profitCents)}
            note={`Bruta ${money(data.grossProfitCents ?? 0)} · después de gastos`}
          />
        ) : null}
      </section>
      <section className="rounded-2xl border border-line bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-pine">Por reponer</h2>
          <Link className="text-xs text-pine underline" to="/inventario">
            Ver inventario
          </Link>
        </div>
        {data.lowStock.length === 0 ? (
          <p className="mt-2 text-sm text-ink/60">Nada por debajo del mínimo.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {data.lowStock.map((item) => (
              <li key={item.name} className="flex justify-between gap-2 py-2 text-sm">
                <span className="truncate">{item.name}</span>
                <span className="shrink-0 text-ink/70">
                  {qty(item.stockMilli)} / {qty(item.minStockMilli)} {item.unit}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="text-center text-xs text-ink/55">
        <Link className="text-pine underline" to="/ventas">
          Ver todas las ventas
        </Link>
        {canSeeStats(actor, shop.appEnv) ? (
          <>
            {" · "}
            <Link className="text-pine underline" to="/estadisticas">
              Estadísticas por día
            </Link>
          </>
        ) : null}
        {" · "}
        <Link className="text-pine underline" to="/finanzas">
          Finanzas
        </Link>
      </p>
    </div>
  );
}
