import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { PageHeader, Segmented, Sheet } from "./components";
import { money, qty, unitChoice } from "./format";
import { Badge, Banner, mexicoTime } from "./ui";

type SaleLine = {
  name: string;
  sku: string;
  unit: string;
  qtyMilli: number;
  unitPriceCents: number;
  unitCostCents?: number;
};

type Sale = {
  id: string;
  number: number;
  status: string;
  payMethod: string;
  totalCents: number;
  createdAt: string;
  cashierName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationNote: string | null;
  lines: SaleLine[];
};

const PAY: Record<string, string> = { CASH: "Efectivo", CARD: "Tarjeta", TRANSFER: "Transferencia" };

type Filter = "TODAS" | "PAID" | "VOID";

function lineSubtotalCents(line: SaleLine) {
  return Math.round((line.qtyMilli * line.unitPriceCents) / 1000);
}

function gpsSummary(sale: Sale) {
  if (sale.latitude != null && sale.longitude != null) {
    const acc =
      sale.accuracyMeters != null ? ` (±${Math.round(sale.accuracyMeters)} m)` : "";
    return `${sale.latitude.toFixed(5)}, ${sale.longitude.toFixed(5)}${acc}`;
  }
  if (sale.locationNote) return sale.locationNote;
  return null;
}

function mapsUrl(sale: Sale) {
  if (sale.latitude == null || sale.longitude == null) return null;
  return `https://www.google.com/maps?q=${sale.latitude},${sale.longitude}`;
}

export function VentasPage() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>("TODAS");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Sale | null>(null);
  const limit = 50;

  async function load(nextOffset = offset, nextFilter = filter) {
    setLoading(true);
    setError("");
    try {
      const status = nextFilter === "TODAS" ? "" : nextFilter;
      const path = `/api/sales?limit=${limit}&offset=${nextOffset}${status ? `&status=${status}` : ""}`;
      const data = await api<{ sales: Sale[]; total: number }>(path);
      setSales(data.sales);
      setTotal(data.total);
      setOffset(nextOffset);
      setFilter(nextFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las ventas");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(0, filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function lineSummary(sale: Sale) {
    const n = sale.lines.length;
    if (n === 0) return "Sin líneas";
  const preview = sale.lines
    .slice(0, 2)
    .map((line) => `${qty(line.qtyMilli)} ${line.name}`)
    .join(", ");
    return n > 2 ? `${preview}… (+${n - 2})` : preview;
  }

  const page = Math.floor(offset / limit) + 1;
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-3">
      <PageHeader title="Ventas" subtitle={`${total} en el registro · toca una fila para el detalle`} />
      <Segmented
        options={[
          { id: "TODAS", label: "Todas" },
          { id: "PAID", label: "Cobradas" },
          { id: "VOID", label: "Anuladas" },
        ]}
        value={filter}
        onChange={(id) => void load(0, id as Filter)}
      />
      <Banner error={error} />
      <div className="overflow-hidden rounded-2xl border border-line bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-ink/50">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Cuándo</th>
              <th className="hidden px-3 py-2 sm:table-cell">Cajero</th>
              <th className="px-3 py-2">Detalle</th>
              <th className="hidden px-3 py-2 md:table-cell">Ubicación</th>
              <th className="px-3 py-2">Pago</th>
              <th className="px-3 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-ink/60">
                  Cargando…
                </td>
              </tr>
            ) : sales.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-ink/60">
                  No hay ventas con este filtro.
                </td>
              </tr>
            ) : (
              sales.map((sale) => {
                const gps = gpsSummary(sale);
                return (
                  <tr
                    key={sale.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Ver ticket #${sale.number}`}
                    className="cursor-pointer border-t border-line align-top transition hover:bg-paper/80"
                    onClick={() => setDetail(sale)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setDetail(sale);
                      }
                    }}
                  >
                    <td className="px-3 py-2 font-medium">#{sale.number}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-ink/70">{mexicoTime(sale.createdAt)}</td>
                    <td className="hidden px-3 py-2 sm:table-cell">{sale.cashierName ?? "—"}</td>
                    <td className="px-3 py-2">
                      <span className="block max-w-[12rem] truncate sm:max-w-md" title={lineSummary(sale)}>
                        {lineSummary(sale)}
                      </span>
                      <button
                        type="button"
                        className="text-[11px] text-pine underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDetail(sale);
                        }}
                      >
                        Ver ticket
                      </button>
                    </td>
                    <td className="hidden max-w-[8rem] truncate px-3 py-2 text-xs text-ink/60 md:table-cell" title={gps ?? undefined}>
                      {gps ?? "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="block">{PAY[sale.payMethod] ?? sale.payMethod}</span>
                      <Badge tone={sale.status === "PAID" ? "ok" : "bad"}>
                        {sale.status === "PAID" ? "Cobrada" : "Anulada"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right font-medium">{money(sale.totalCents)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {pageCount > 1 ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-1 disabled:opacity-40"
            disabled={offset === 0 || loading}
            onClick={() => void load(Math.max(0, offset - limit), filter)}
          >
            Anterior
          </button>
          <span className="text-ink/60">
            Página {page} de {pageCount}
          </span>
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-1 disabled:opacity-40"
            disabled={offset + limit >= total || loading}
            onClick={() => void load(offset + limit, filter)}
          >
            Siguiente
          </button>
        </div>
      ) : null}
      <p className="text-xs text-ink/55">
        Para anular una venta reciente, usa{" "}
        <Link className="text-pine underline" to="/pos">
          Caja
        </Link>{" "}
        o{" "}
        <Link className="text-pine underline" to="/contabilidad">
          Contabilidad
        </Link>
        .
      </p>

      {detail ? (
        <Sheet title={`Venta #${detail.number}`} onClose={() => setDetail(null)}>
          <SaleMeta sale={detail} />
          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink/50">Productos</h3>
          <SaleLinesTable sale={detail} />
          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink/50">Ubicación (CiGo / GPS)</h3>
          <GpsBlock sale={detail} />
          {detail.status === "VOID" ? <VoidBlock sale={detail} /> : null}
        </Sheet>
      ) : null}
    </div>
  );
}

function MetaDt({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <dt className={`text-ink/50 ${className}`}>{children}</dt>;
}

function SaleMeta({ sale }: { sale: Sale }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <MetaDt>Hora</MetaDt>
      <dd>{mexicoTime(sale.createdAt)}</dd>
      <MetaDt>Cajero</MetaDt>
      <dd>{sale.cashierName ?? "—"}</dd>
      <MetaDt>Pago</MetaDt>
      <dd>{PAY[sale.payMethod] ?? sale.payMethod}</dd>
      <MetaDt>Estado</MetaDt>
      <dd>
        <Badge tone={sale.status === "PAID" ? "ok" : "bad"}>
          {sale.status === "PAID" ? "Cobrada" : "Anulada"}
        </Badge>
      </dd>
      <MetaDt className="col-span-2 sm:col-span-1">Total</MetaDt>
      <dd className="font-display text-lg text-pine">{money(sale.totalCents)}</dd>
    </dl>
  );
}

function SaleLinesTable({ sale }: { sale: Sale }) {
  if (!sale.lines.length) {
    return <p className="mt-1 text-sm text-ink/60">No hay líneas en este ticket.</p>;
  }
  return (
    <div className="mt-1 overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[18rem] text-left text-sm">
        <thead className="bg-paper text-[11px] font-semibold uppercase text-ink/50">
          <tr>
            <th className="px-2 py-1.5">Artículo</th>
            <th className="px-2 py-1.5 text-right">Cant.</th>
            <th className="px-2 py-1.5 text-right">P. unit.</th>
            <th className="px-2 py-1.5 text-right">Importe</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((line, index) => {
            const u = unitChoice(line.unit);
            return (
              <tr key={`${line.sku}-${index}`} className="border-t border-line">
                <td className="px-2 py-1.5">
                  <span className="font-medium">{line.name}</span>
                  {line.sku ? <span className="mt-0.5 block font-mono text-[10px] text-ink/45">{line.sku}</span> : null}
                </td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">
                  {qty(line.qtyMilli)} {u.short}
                </td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">{money(line.unitPriceCents)}</td>
                <td className="px-2 py-1.5 text-right font-medium">{money(lineSubtotalCents(line))}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-line bg-paper font-semibold">
          <tr>
            <td colSpan={3} className="px-2 py-1.5 text-right text-ink/60">
              Total ticket
            </td>
            <td className="px-2 py-1.5 text-right">{money(sale.totalCents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function GpsBlock({ sale }: { sale: Sale }) {
  const url = mapsUrl(sale);
  if (sale.latitude != null && sale.longitude != null) {
    return (
      <div className="mt-1 space-y-2 rounded-xl bg-paper p-3 text-sm">
        <p>
          <span className="text-ink/55">Coordenadas: </span>
          <span className="font-mono text-xs">
            {sale.latitude.toFixed(6)}, {sale.longitude.toFixed(6)}
          </span>
          {sale.accuracyMeters != null ? (
            <span className="ml-1 text-xs text-ink/50">±{Math.round(sale.accuracyMeters)} m</span>
          ) : null}
        </p>
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-pine underline"
            onClick={(e) => e.stopPropagation()}
          >
            Abrir en mapa
          </a>
        ) : null}
        {sale.locationNote ? <p className="text-xs text-ink/60">{sale.locationNote}</p> : null}
      </div>
    );
  }
  if (sale.locationNote) {
    return (
      <div className="mt-1 rounded-xl bg-paper p-3 text-sm text-ink/70">
        <p>{sale.locationNote}</p>
        <p className="mt-1 text-xs text-ink/50">Sin coordenadas GPS en este ticket.</p>
      </div>
    );
  }
  return <p className="mt-1 text-sm text-ink/55">No se registró ubicación en el cobro (GPS no disponible o venta antigua).</p>;
}

function VoidBlock({ sale }: { sale: Sale }) {
  return (
    <div className="mt-4 rounded-xl border border-brick/30 bg-[#f8e4df] p-3 text-sm text-brick">
      <p className="font-semibold">Anulada</p>
      {sale.voidedAt ? <p className="mt-1 text-xs">{mexicoTime(sale.voidedAt)}</p> : null}
      {sale.voidReason ? <p className="mt-1">{sale.voidReason}</p> : null}
    </div>
  );
}
