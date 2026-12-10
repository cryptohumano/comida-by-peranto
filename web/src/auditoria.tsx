import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { PageHeader, Segmented, StatCard } from "./components";
import { qty } from "./format";
import { Banner, mexicoTime } from "./ui";
import { AccessPanel } from "./accesos";

type AuditEvent = {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string | null;
  createdAt: string;
  actorName: string;
};

type Reconcile = {
  item: { id: string; sku: string; name: string; kind: string; unit: string; stockMilli: number };
  receivedMilli: number;
  prodInMilli: number;
  prodOutMilli: number;
  wasteMilli: number;
  soldMilli: number;
  voidedMilli: number;
  gapMilli: number;
  balanced: boolean;
  recentConsumption: { batchNumber: number; at: string | null; qtyMilli: number }[];
  recentWaste: { number: number; reason: string; qtyMilli: number; createdAt: string; note: string | null }[];
};

type ItemRow = { id: string; sku: string; name: string; kind: string; unit: string };

const ACTION_LABEL: Record<string, string> = {
  "production.run": "Horno — producción",
  "waste.record": "Horno — merma",
  "purchase.create": "Compra — pedido",
  "purchase.update": "Compra — cambio",
  "purchase.receive": "Compra — recibida",
  "purchase.cancel": "Compra — cancelada",
  "supplier.create": "Proveedor nuevo",
  "supplier.pay": "Pago a proveedor",
  "sale.pay": "Venta cobrada",
  "sale.void": "Venta anulada",
  "shift.open": "Turno abierto",
  "shift.close": "Turno cerrado",
  "cash.fund": "Dinero metido",
  "cash.withdraw": "Dinero sacado",
  "cash.withdraw_profit": "Retiro de utilidad",
  "cash.expense": "Gasto",
  "cash.income": "Ingreso",
  "cash.undo": "Deshizo movimiento",
  "catalog.create": "Catálogo — alta",
  "catalog.update": "Catálogo — cambio",
  "catalog.delete": "Catálogo — baja",
  "catalog.recipe": "Receta",
  "user.create": "Persona nueva",
  "user.update": "Persona",
  "user.delete": "Persona eliminada",
  "auth.google.link": "Google vinculado",
  "auth.google.create": "Cuenta Google creada",
  "auth.password.change": "Contraseña cambiada",
  "auth.password.create": "Contraseña creada",
  "auth.login": "Entrada",
  "auth.logout": "Salida",
  "auth.login.failed": "Intento fallido",
  "auth.session.expired": "Sesión expirada",
  "auth.sessions.revoked": "Sesiones revocadas",
  "access.ip.view": "IP consultada",
  "shop.reset": "Base borrada",
  "shop.restore": "Respaldo cargado",
};

const CATEGORIES = [
  { id: "todo", label: "Todo" },
  { id: "horno", label: "Horno" },
  { id: "compras", label: "Compras" },
  { id: "ventas", label: "Ventas" },
  { id: "caja", label: "Caja" },
  { id: "catalogo", label: "Catálogo" },
  { id: "personal", label: "Personal" },
  { id: "sistema", label: "Sistema" },
] as const;

type Tab = "bitacora" | "cuadre" | "accesos";
type Category = (typeof CATEGORIES)[number]["id"];

function fmtDetail(detail: string | null) {
  if (!detail) return "";
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    const bits = Object.entries(parsed)
      .slice(0, 4)
      .map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`);
    return bits.join(" · ");
  } catch {
    return detail;
  }
}

function unitLabel(unit: string) {
  return unit === "KG" ? "kg" : unit === "PZA" ? "pzas" : unit;
}

function showQty(milli: number, unit: string) {
  return `${qty(milli)} ${unitLabel(unit)}`;
}

export function AuditoriaPage() {
  const [tab, setTab] = useState<Tab>("bitacora");
  const [category, setCategory] = useState<Category>("todo");
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [itemId, setItemId] = useState("");
  const [reconcile, setReconcile] = useState<Reconcile | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const limit = 50;

  async function loadLog(nextOffset = offset, nextCategory = category) {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ events: AuditEvent[]; total: number }>(
        `/api/audit?category=${nextCategory}&limit=${limit}&offset=${nextOffset}`,
      );
      setEvents(data.events);
      setTotal(data.total);
      setOffset(nextOffset);
      setCategory(nextCategory);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se cargó la bitácora");
    } finally {
      setLoading(false);
    }
  }

  async function loadReconcile(id: string) {
    setLoading(true);
    setError("");
    setReconcile(null);
    try {
      const data = await api<Reconcile>(`/api/audit/reconcile?itemId=${encodeURIComponent(id)}`);
      setReconcile(data);
      setItemId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cuadrar el artículo");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLog(0, category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api<{ items: ItemRow[] }>("/api/items")
      .then((data) => setItems(data.items.sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err: Error) => setError(err.message || "No se pudo cargar el catálogo"));
  }, []);

  const selectedItem = useMemo(() => items.find((row) => row.id === itemId) ?? null, [items, itemId]);
  const page = Math.floor(offset / limit) + 1;
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-3">
      <PageHeader title="Auditoría" subtitle="Bitácora de acciones y cuadre de existencias." />
      <Segmented
        options={[
          { id: "bitacora", label: "Bitácora" },
          { id: "cuadre", label: "Cuadre" },
          { id: "accesos", label: "Accesos" },
        ]}
        value={tab}
        onChange={(id) => setTab(id as Tab)}
      />
      <Banner error={error} />

      {tab === "bitacora" ? (
        <>
          <Segmented
            options={[...CATEGORIES]}
            value={category}
            onChange={(id) => void loadLog(0, id as Category)}
          />
          <div className="overflow-hidden rounded-2xl border border-line bg-card">
            <table className="data-table text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-ink/50">
                <tr>
                  <th className="px-3 py-2">Cuándo</th>
                  <th className="hidden sm:table-cell">Quién</th>
                  <th>Qué</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-t border-line align-top">
                    <td className="px-3 py-2 text-xs text-ink/60">{mexicoTime(event.createdAt)}</td>
                    <td className="hidden px-2 py-2 sm:table-cell">{event.actorName}</td>
                    <td className="px-2 py-2">
                      <p className="font-medium">{ACTION_LABEL[event.action] ?? event.action}</p>
                      <p className="text-xs text-ink/55">
                        {event.entity}
                        {event.entityId ? ` · ${event.entityId.slice(0, 8)}…` : ""}
                      </p>
                      {event.detail ? <p className="mt-1 text-xs text-ink/60">{fmtDetail(event.detail)}</p> : null}
                      <p className="mt-1 text-xs text-ink/50 sm:hidden">{event.actorName}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && events.length === 0 ? (
              <p className="px-3 py-6 text-sm text-ink/60">No hay eventos en este filtro.</p>
            ) : null}
          </div>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              className="rounded-xl border border-line px-3 py-1 disabled:opacity-40"
              disabled={offset === 0 || loading}
              onClick={() => void loadLog(Math.max(0, offset - limit), category)}
            >
              Anterior
            </button>
            <span className="text-ink/60">
              {total} eventos · pág. {page}/{pageCount}
            </span>
            <button
              type="button"
              className="rounded-xl border border-line px-3 py-1 disabled:opacity-40"
              disabled={offset + limit >= total || loading}
              onClick={() => void loadLog(offset + limit, category)}
            >
              Siguiente
            </button>
          </div>
        </>
      ) : null}

      {tab === "cuadre" ? (
        <div className="space-y-3">
          <label className="block text-sm">
            Artículo
            <select
              className="mt-1 w-full rounded-xl border border-line px-3 py-2"
              value={itemId}
              onChange={(event) => {
                const id = event.target.value;
                setItemId(id);
                if (id) void loadReconcile(id);
              }}
            >
              <option value="">Elige insumo o producto…</option>
              {items.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} ({row.sku}) · {row.kind === "INSUMO" ? "insumo" : "producto"}
                </option>
              ))}
            </select>
          </label>
          {reconcile && selectedItem ? (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                <StatCard title="Existencia" value={showQty(reconcile.item.stockMilli, reconcile.item.unit)} />
                <StatCard title="Compras" value={showQty(reconcile.receivedMilli, reconcile.item.unit)} />
                <StatCard
                  title="Horno (sale)"
                  value={showQty(reconcile.prodOutMilli, reconcile.item.unit)}
                  note={reconcile.prodInMilli ? `Entró ${showQty(reconcile.prodInMilli, reconcile.item.unit)} como producto` : undefined}
                />
                <StatCard title="Merma" value={showQty(reconcile.wasteMilli, reconcile.item.unit)} />
                <StatCard title="Vendido" value={showQty(reconcile.soldMilli, reconcile.item.unit)} note={reconcile.voidedMilli ? `${showQty(reconcile.voidedMilli, reconcile.item.unit)} en ventas anuladas` : undefined} />
                <StatCard
                  title="Diferencia"
                  value={showQty(reconcile.gapMilli, reconcile.item.unit)}
                  note={reconcile.balanced ? "Cuadra con el registro" : "Revisar respaldos o movimientos viejos"}
                />
              </div>
              <section className="rounded-2xl border border-line bg-card p-3 text-sm">
                <h2 className="text-sm font-semibold text-pine">Fórmula</h2>
                <p className="mt-2 text-ink/75">
                  Compras + producción (como producto) − consumo en horno − merma − ventas cobradas − existencia ={" "}
                  <strong>{showQty(reconcile.gapMilli, reconcile.item.unit)}</strong>
                </p>
              </section>
              {reconcile.recentConsumption.length > 0 ? (
                <section className="rounded-2xl border border-line bg-card p-3">
                  <h2 className="text-sm font-semibold text-pine">Últimos consumos en horno</h2>
                  <ul className="mt-2 divide-y divide-line text-sm">
                    {reconcile.recentConsumption.map((row, index) => (
                      <li key={`${row.batchNumber}-${index}`} className="flex justify-between gap-2 py-2">
                        <span>Producción #{row.batchNumber}</span>
                        <span>
                          {row.at ? mexicoTime(row.at) : "—"} · {showQty(row.qtyMilli, reconcile.item.unit)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-ink/60">Elige un artículo para ver de dónde entró y en qué salió el inventario.</p>
          )}
        </div>
      ) : null}

      {tab === "accesos" ? <AccessPanel /> : null}
    </div>
  );
}
