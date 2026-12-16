import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { PageHeader } from "./components";
import { money, pesosToCents, qty } from "./format";
import { countdownLabel } from "./pedir";
import { allowed, useSession } from "./session";
import { useShop } from "./shop";
import { useToast } from "./toast";
import {
  Banner,
  Modal,
  mexicoDateTime,
  mexicoDateTimeInput,
  mexicoInputToIso,
} from "./ui";

type OrderRow = {
  id: string;
  number: number;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  shortages: { itemId: string; name: string; neededMilli: number; stockMilli: number }[];
  belowSuggestedMin: boolean;
  serviceType: string;
  fulfillment: "DELIVERY" | "PICKUP";
  status: string;
  scheduledFor: string | null;
  deliveryAddress: string | null;
  distanceMeters: number | null;
  latitude: number | null;
  longitude: number | null;
  deviceLatitude: number | null;
  deviceLongitude: number | null;
  deviceAccuracyMeters: number | null;
  gpsMismatchMeters: number | null;
  totalCents: number;
  deliveryFeeCents: number;
  depositCents: number;
  balanceCents: number;
  paidCents: number;
  pendingCents: number;
  notes: string | null;
  cancelReason: string | null;
  paymentDueAt: string | null;
  kitchenRequiredCents: number;
  canSendToKitchen: boolean;
  paymentHoldExpired: boolean;
  createdAt: string;
};

type OrderLine = {
  itemId: string;
  name: string;
  qtyMilli: number;
  unitPriceCents: number;
  totalCents: number;
  notes: string | null;
};

type OrderDetail = OrderRow & {
  customer: { id: string; name: string; email: string | null; phone: string | null };
  lines: OrderLine[];
  payments: { id: string; kind: string; method: string; status: string; amountCents: number; feeCents: number }[];
  pendingPayments?: {
    id: string;
    kind: "DEPOSIT" | "BALANCE";
    amountCents: number;
    feeCents: number;
    url: string | null;
    qr: string | null;
    expiresAt: number | null;
  }[];
  charges: { id: string; amountCents: number; status: string; note: string | null }[];
};

type Charge = {
  id: string;
  customerName: string;
  orderId: string | null;
  amountCents: number;
  status: string;
  note: string | null;
  createdAt: string;
};

type StoreStatus = {
  enabled: boolean;
  hoursEnabled: boolean;
  openNow: boolean;
  nextOpenAt: string | null;
};

type OrderConfig = {
  services: {
    id: string;
    name: string;
    depositPct: number;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    pickupMinOrderCents: number;
    deliveryMinOrderCents: number;
    deliveryFeeCents: number;
    freeDeliveryAboveCents: number;
    pickupSlotMinutes: number;
    pickupSlotCapacity: number;
    deliverySlotMinutes: number;
    deliverySlotCapacity: number;
    leadTimeMinutes: number;
    maxDaysAhead: number;
    active: boolean;
  }[];
  rules: {
    id: string;
    serviceType: string;
    actor: string;
    priority: number;
    minMinutes: number | null;
    maxMinutes: number | null;
    minDaysBefore: number | null;
    maxDaysBefore: number | null;
    kitchenStarted: boolean | null;
    penaltyPct: number;
    refundPct: number;
    label: string;
    active: boolean;
  }[];
  settings: {
    enabled: boolean;
    soundEnabled: boolean;
    peyFeeCents: number;
    maxActive: number;
    maxPerDay: number;
  };
};

const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Solicitud",
  QUOTED: "Cotizado",
  ACCEPTED: "Aceptado",
  PENDING_DEPOSIT: "Esperando anticipo",
  CONFIRMED: "Confirmado",
  IN_KITCHEN: "En cocina",
  READY: "Listo",
  OUT_FOR_DELIVERY: "En camino",
  DELIVERED: "Entregado",
  PICKED_UP: "Recogido",
  CLOSED: "Cerrado",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
  NO_SHOW: "No llegó",
};

const FILTERS = [
  { id: "active", label: "Activos" },
  { id: "EVENT", label: "Eventos" },
  { id: "REQUESTED", label: "Solicitudes" },
  { id: "CONFIRMED", label: "Confirmados" },
  { id: "IN_KITCHEN", label: "Cocina" },
  { id: "READY", label: "Listos" },
  { id: "OUT_FOR_DELIVERY", label: "En camino" },
  { id: "CANCELLED", label: "Cancelados" },
  { id: "all", label: "Todos" },
];

const ACTIVE = new Set([
  "REQUESTED",
  "QUOTED",
  "ACCEPTED",
  "PENDING_DEPOSIT",
  "CONFIRMED",
  "IN_KITCHEN",
  "READY",
  "OUT_FOR_DELIVERY",
]);

function whatsappHref(phone: string | null, text?: string) {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const full = digits.length === 10 ? `52${digits}` : digits;
  const base = `https://wa.me/${full}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

function statusClass(status: string) {
  if (["CANCELLED", "EXPIRED", "NO_SHOW"].includes(status)) return "bg-[#ffdad6] text-[#93000a]";
  if (["DELIVERED", "PICKED_UP", "CLOSED"].includes(status)) return "bg-[#e7f2ea] text-moss";
  if (status === "REQUESTED" || status === "QUOTED") return "bg-[#fff3d6] text-[#8a5a00]";
  return "bg-paper text-ink/70";
}

function chime(ctx: AudioContext) {
  const now = ctx.currentTime;
  [880, 1174.66].forEach((freq, index) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = freq;
    const at = now + index * 0.18;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.18);
  });
}

function mapsHref(lat: number | null, lng: number | null) {
  if (lat == null || lng == null) return null;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

function distanceLabel(meters: number | null) {
  if (meters == null) return null;
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`;
}

export function PedidosPage() {
  const { actor } = useSession();
  const { shop } = useShop();
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const toast = useToast();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [store, setStore] = useState<StoreStatus | null>(null);
  const [config, setConfig] = useState<OrderConfig | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [filter, setFilter] = useState("active");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [soundOn, setSoundOn] = useState(false);
  const [quote, setQuote] = useState<{
    detail: OrderDetail;
    lines: { itemId: string; name: string; qty: string; notes: string }[];
    scheduledFor: string;
    deliveryFee: string;
    notes: string;
  } | null>(null);
  const [cancel, setCancel] = useState<{ order: OrderRow; reason: string; penalty: string } | null>(null);
  const [pay, setPay] = useState<{
    order: OrderRow;
    kind: "DEPOSIT" | "BALANCE";
    url: string | null;
    qr: string | null;
    qrExpiresAt: number | null;
    busy: string;
    error: string;
  } | null>(null);
  const [payNowMs, setPayNowMs] = useState(() => Date.now());
  const audioRef = useRef<AudioContext | null>(null);
  const seenRef = useRef<Set<string> | null>(null);
  const soundRef = useRef(false);
  soundRef.current = soundOn;

  async function load() {
    const [list, cfg, chargeRows] = await Promise.all([
      api<{ orders: OrderRow[]; store: StoreStatus }>("/api/orders"),
      allowed(actor, "orders.settings")
        ? api<OrderConfig>("/api/orders/config").catch(() => null)
        : Promise.resolve(null),
      allowed(actor, "orders.manage")
        ? api<{ charges: Charge[] }>("/api/orders/charges").catch(() => ({ charges: [] }))
        : Promise.resolve({ charges: [] }),
    ]);
    setOrders(list.orders);
    setStore(list.store);
    if (cfg) setConfig(cfg);
    setCharges(chargeRows.charges);
    const current = new Set(list.orders.map((order) => order.id));
    if (seenRef.current === null) {
      seenRef.current = current;
    } else {
      const fresh = list.orders.some(
        (order) => order.status === "REQUESTED" && !seenRef.current!.has(order.id),
      );
      if (fresh && soundRef.current && audioRef.current) chime(audioRef.current);
      for (const id of current) seenRef.current.add(id);
    }
  }

  useEffect(() => {
    let active = true;
    const run = () => {
      load().catch((err: Error) => {
        if (active) setError(err.message);
      });
    };
    run();
    const timer = setInterval(run, 8_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actor]);

  function enableSound() {
    try {
      const ctx = new AudioContext();
      audioRef.current = ctx;
      void ctx.resume();
      setSoundOn(true);
      chime(ctx);
    } catch {
      setError("El navegador no permitió el sonido");
    }
  }

  async function run(path: string, body?: Record<string, unknown>) {
    setBusy(path);
    setError("");
    try {
      await api(path, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  async function toggleStore() {
    if (!store) return;
    setBusy("store");
    setError("");
    try {
      const result = await api<{ store: StoreStatus }>("/api/orders/store", {
        method: "POST",
        body: JSON.stringify({ enabled: !store.enabled }),
      });
      setStore(result.store);
      toast.ok(result.store.enabled ? "Tienda en línea activada" : "Tienda en línea desactivada");
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se cambió la tienda";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  async function openQuote(order: OrderRow) {
    try {
      const detail = await api<OrderDetail>(`/api/orders/${order.id}`);
      setQuote({
        detail,
        lines: detail.lines.map((line) => ({
          itemId: line.itemId,
          name: line.name,
          qty: String(line.qtyMilli / 1000),
          notes: line.notes ?? "",
        })),
        scheduledFor: mexicoDateTimeInput(
          detail.scheduledFor ? new Date(detail.scheduledFor) : new Date(Date.now() + 30 * 60_000),
        ),
        deliveryFee: ((detail.deliveryFeeCents ?? 0) / 100).toFixed(2),
        notes: detail.notes ?? "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el pedido");
    }
  }

  async function sendQuote() {
    if (!quote) return;
    const lines = quote.lines
      .filter((line) => Number(line.qty.replace(",", ".")) > 0)
      .map((line) => ({
        itemId: line.itemId,
        qtyMilli: Math.round(Number(line.qty.replace(",", ".")) * 1000),
        ...(line.notes.trim() ? { notes: line.notes.trim() } : {}),
      }));
    if (!lines.length) {
      setError("Deja al menos un producto");
      return;
    }
    setBusy("quote");
    try {
      await api(`/api/orders/${quote.detail.id}/quote`, {
        method: "POST",
        body: JSON.stringify({
          lines,
          scheduledFor: mexicoInputToIso(quote.scheduledFor),
          ...(quote.detail.fulfillment === "DELIVERY"
            ? { deliveryFeeCents: pesosToCents(quote.deliveryFee || "0") }
            : {}),
          notes: quote.notes.trim(),
        }),
      });
      toast.ok("Cotización enviada");
      setQuote(null);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo cotizar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  async function sendCancel() {
    if (!cancel) return;
    if (!cancel.reason.trim()) {
      setError("Escribe el motivo");
      return;
    }
    setBusy("cancel");
    try {
      await api(`/api/orders/${cancel.order.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({
          reason: cancel.reason.trim(),
          ...(cancel.penalty.trim() ? { penaltyPct: Number(cancel.penalty) } : {}),
        }),
      });
      toast.ok("Pedido cancelado");
      setCancel(null);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo cancelar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  async function openPaymentModal(order: OrderRow) {
    const kind: "DEPOSIT" | "BALANCE" = order.depositCents > order.paidCents ? "DEPOSIT" : "BALANCE";
    setPay({ order, kind, url: null, qr: null, qrExpiresAt: null, busy: "open", error: "" });
    setPayNowMs(Date.now());
    try {
      const detail = await api<OrderDetail>(`/api/orders/${order.id}`);
      const pending = detail.pendingPayments?.find((row) => row.kind === kind && (row.url || row.qr));
      setPay((current) =>
        current && current.order.id === order.id
          ? {
              ...current,
              busy: "",
              url: pending?.url ?? null,
              qr: pending?.qr ?? null,
              qrExpiresAt: pending?.expiresAt ?? null,
            }
          : current,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo abrir el pago";
      setPay((current) => (current && current.order.id === order.id ? { ...current, busy: "", error: message } : current));
    }
  }

  async function createOrderPaymentLink() {
    if (!pay) return;
    const orderId = pay.order.id;
    setPay((current) => (current ? { ...current, busy: "link", error: "" } : current));
    try {
      const result = await api<{ url: string }>(`/api/orders/${orderId}/payment-link`, {
        method: "POST",
        body: JSON.stringify({ kind: pay.kind }),
      });
      setPay((current) =>
        current && current.order.id === orderId
          ? { ...current, busy: "", url: result.url, qr: null, qrExpiresAt: null }
          : current,
      );
      toast.ok("Link de pago listo");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo crear el link";
      setPay((current) =>
        current && current.order.id === orderId ? { ...current, busy: "", error: message } : current,
      );
      toast.bad(message);
    }
  }

  async function createOrderPaymentQr() {
    if (!pay) return;
    const orderId = pay.order.id;
    setPay((current) => (current ? { ...current, busy: "qr", error: "" } : current));
    try {
      const result = await api<{ qr: string; expiresIn?: number }>(`/api/orders/${orderId}/payment-qr`, {
        method: "POST",
        body: JSON.stringify({ kind: pay.kind }),
      });
      setPay((current) =>
        current && current.order.id === orderId
          ? {
              ...current,
              busy: "",
              url: null,
              qr: result.qr,
              qrExpiresAt: Date.now() + (result.expiresIn ?? 900) * 1_000,
            }
          : current,
      );
      setPayNowMs(Date.now());
      toast.ok("QR CoDi listo");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo crear el QR";
      setPay((current) =>
        current && current.order.id === orderId ? { ...current, busy: "", error: message } : current,
      );
      toast.bad(message);
    }
  }

  useEffect(() => {
    if (!pay) return;
    const timer = setInterval(() => setPayNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [pay?.order.id]);

  const visible = orders.filter((order) => {
    if (filter === "all") return true;
    if (filter === "active") return ACTIVE.has(order.status);
    if (filter === "EVENT") return order.serviceType === "EVENT";
    return order.status === filter;
  });
  const eventCount = orders.filter((order) => order.serviceType === "EVENT" && ACTIVE.has(order.status)).length;

  const canManage = allowed(actor, "orders.manage");
  const canKitchen = allowed(actor, "orders.kitchen");
  const canCollect = allowed(actor, "orders.collect");
  const canDeliver = allowed(actor, "orders.deliver");
  const canSettings = allowed(actor, "orders.settings");
  const payQrLeft = pay?.qrExpiresAt ? Math.max(0, Math.ceil((pay.qrExpiresAt - payNowMs) / 1_000)) : null;
  const payQrExpired = payQrLeft !== null && payQrLeft <= 0;
  const payShareHref =
    pay?.url
      ? whatsappHref(
          pay.order.customerPhone,
          `Hola ${pay.order.customerName}, para pagar tu pedido #${pay.order.number} en ${shop.name} usa este link: ${pay.url}`,
        )
      : null;

  return (
    <div className="space-y-3">
      <PageHeader
        title="Pedidos"
        subtitle="Solicitudes, cotizaciones, cocina y entrega"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`rounded-xl px-3 py-2 text-sm font-semibold ${soundOn ? "bg-pine text-white" : "border border-pine text-pine"}`}
              onClick={enableSound}
            >
              {soundOn ? "Sonido activo" : "Activar sonido"}
            </button>
            {canSettings ? (
              <Link className="rounded-xl border border-line px-3 py-2 text-sm text-ink/70" to="/pedidos/config">
                Configuración
              </Link>
            ) : null}
          </div>
        }
      />
      <Banner error={error} />

      {store ? (
        <section
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-sm ${
            store.enabled ? "border-moss/30 bg-[#e8f3ed]" : "border-brick/30 bg-[#f8e4df]"
          }`}
        >
          <div>
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
              <span className={`h-2.5 w-2.5 rounded-full ${store.enabled ? "bg-moss" : "bg-brick"}`} />
              Tienda en línea: {store.enabled ? "Activa" : "Inactiva"}
              {store.enabled && store.hoursEnabled ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    store.openNow ? "bg-moss/15 text-moss" : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {store.openNow ? "Abierta ahora" : "Cerrada por horario"}
                </span>
              ) : null}
            </p>
            <p className="mt-1 text-xs text-ink/60">
              {!store.enabled
                ? "No se están recibiendo pedidos en línea."
                : store.hoursEnabled
                  ? store.openNow
                    ? "Aceptando pedidos dentro del horario."
                    : store.nextOpenAt
                      ? `Fuera de horario. Abre ${mexicoDateTime(store.nextOpenAt)}.`
                      : "Fuera de horario."
                  : "Aceptando pedidos 24/7 (sin horario)."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canSettings ? (
              <button
                type="button"
                className={`rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50 ${
                  store.enabled ? "border border-brick text-brick" : "bg-moss text-white"
                }`}
                disabled={busy === "store"}
                onClick={() => void toggleStore()}
              >
                {busy === "store" ? "Guardando…" : store.enabled ? "Desactivar tienda" : "Activar tienda"}
              </button>
            ) : null}
            {canSettings ? (
              <Link className="text-xs text-pine underline" to="/pedidos/config">
                Configuración
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((row) => (
          <button
            key={row.id}
            type="button"
            className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
              filter === row.id ? "bg-pine text-white" : "bg-card text-ink/60"
            }`}
            onClick={() => setFilter(row.id)}
          >
            {row.id === "EVENT" && eventCount > 0 ? `Eventos (${eventCount})` : row.label}
          </button>
        ))}
        <span className="ml-auto self-center text-[11px] text-ink/50">
          {visible.length} pedidos · actualiza cada 8 s
        </span>
      </div>

      {canManage && charges.length > 0 ? (
        <section className="rounded-2xl border border-brick/40 bg-[#fff7f5] p-4 shadow-sm">
          <h2 className="text-sm font-bold text-brick">Cargos pendientes</h2>
          <p className="mt-0.5 text-xs text-ink/60">El cliente no puede pedir hasta pagar o que los perdones.</p>
          <ul className="mt-2 space-y-2">
            {charges.map((charge) => (
              <li key={charge.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 text-sm">
                <span className="min-w-0">
                  <strong>{charge.customerName}</strong> · {money(charge.amountCents)}
                  {charge.note ? <span className="text-ink/55"> · {charge.note}</span> : null}
                </span>
                <button
                  type="button"
                  className="rounded-lg border border-brick px-2.5 py-1.5 text-[11px] font-semibold text-brick"
                  onClick={() =>
                    void run(`/api/orders/${charge.orderId}/charges/${charge.id}/waive`, {
                      note: "Perdonado por admin",
                    })
                  }
                >
                  Perdonar
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-line bg-card px-4 py-10 text-center text-sm text-ink/55">
          No hay pedidos en este filtro.
        </p>
      ) : (
        <div className="space-y-2">
          {visible.map((order) => {
            const pending = order.totalCents - order.paidCents;
            const canPay = canCollect && pending > 0;
            const canFulfill =
              (canDeliver || canCollect) &&
              ["READY", "OUT_FOR_DELIVERY"].includes(order.status) &&
              pending <= 0;
            return (
              <article
                key={order.id}
                className={`rounded-2xl border bg-card p-4 shadow-sm ${
                  order.serviceType === "EVENT" ? "border-copper/60 ring-1 ring-copper/10" : "border-line"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-ink/50">#{order.number}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusClass(order.status)}`}>
                        {STATUS_LABEL[order.status] ?? order.status}
                      </span>
                      <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] text-ink/55">
                        {order.fulfillment === "DELIVERY" ? "Entrega" : "Recoger"}
                      </span>
                      {order.serviceType === "EVENT" ? (
                        <span className="rounded-full bg-copper/15 px-2 py-0.5 text-[10px] font-semibold text-copper">
                          🎉 Evento
                        </span>
                      ) : (
                        <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] text-ink/55">Normal</span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-sm font-semibold text-ink">{order.customerName}</p>
                    {order.customerPhone ? (
                      <a
                        className="text-[11px] font-semibold text-pine underline"
                        href={
                          whatsappHref(
                            order.customerPhone,
                            order.status === "QUOTED"
                              ? `Hola ${order.customerName}, tu pedido #${order.number} está cotizado por ${money(
                                  order.totalCents,
                                )}. Entra directo a tu pedido para revisarlo y pagar: ${origin}/mis-pedidos/${order.id}`
                              : `Hola ${order.customerName}, te contactamos de ${shop.name} por tu pedido #${order.number}.`,
                          ) ?? undefined
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        WhatsApp {order.customerPhone}
                      </a>
                    ) : (
                      <p className="text-[11px] text-brick">Sin WhatsApp</p>
                    )}
                    <p className="text-xs text-ink/55">
                      {order.scheduledFor ? mexicoDateTime(order.scheduledFor) : "Sin hora"}
                      {" · "}
                      Total {money(order.totalCents)}
                      {" · "}
                      Pagado {money(order.paidCents)}
                      {pending > 0 ? ` · Faltan ${money(pending)}` : ""}
                    </p>
                    {order.fulfillment === "DELIVERY" ? (
                      <p className="mt-1 text-xs text-ink/60">
                        <span className="font-medium text-ink/75">Entrega:</span>{" "}
                        {order.deliveryAddress ?? "sin dirección"}
                        {distanceLabel(order.distanceMeters) ? ` · ${distanceLabel(order.distanceMeters)}` : ""}
                        {mapsHref(order.latitude, order.longitude) ? (
                          <>
                            {" · "}
                            <a
                              className="text-pine underline"
                              href={mapsHref(order.latitude, order.longitude)!}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Ver mapa
                            </a>
                          </>
                        ) : null}
                      </p>
                    ) : null}
                    {order.fulfillment === "DELIVERY" && order.gpsMismatchMeters != null ? (
                      order.gpsMismatchMeters > 300 ? (
                        <div className="mt-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                          <p className="font-semibold">
                            La ubicación GPS del cliente está a {distanceLabel(order.gpsMismatchMeters)} de la
                            dirección.
                          </p>
                          <p>Confirma la dirección antes de salir.</p>
                          {order.customerPhone ? (
                            <a
                              href={
                                whatsappHref(
                                  order.customerPhone,
                                  `Hola ${order.customerName}, recibimos tu pedido #${order.number} en ${shop.name} con la dirección "${
                                    order.deliveryAddress ?? ""
                                  }". La ubicación GPS con la que se hizo el pedido está a ${distanceLabel(
                                    order.gpsMismatchMeters,
                                  )} de esa dirección. ¿Nos confirmas la dirección correcta?`,
                                ) ?? undefined
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1 inline-block font-semibold text-pine underline"
                            >
                              Contactar por WhatsApp
                            </a>
                          ) : (
                            <p className="mt-1 text-brick">El cliente no tiene WhatsApp registrado.</p>
                          )}
                        </div>
                      ) : (
                        <p className="mt-1 text-[11px] text-moss">
                          GPS coincide · {distanceLabel(order.gpsMismatchMeters)}
                        </p>
                      )
                    ) : null}
                    {pending > 0 && order.kitchenRequiredCents > 0 ? (
                      <p className={`mt-1 text-xs ${order.paymentHoldExpired ? "text-brick" : "text-copper"}`}>
                        Para cocina faltan {money(Math.max(0, order.kitchenRequiredCents - order.paidCents))}
                        {order.paymentDueAt && !order.paymentHoldExpired
                          ? ` · pago hasta ${mexicoDateTime(order.paymentDueAt)}`
                          : order.paymentHoldExpired
                            ? " · hora liberada"
                            : ""}
                      </p>
                    ) : null}
                    {order.notes ? <p className="mt-1 text-xs text-ink/60">{order.notes}</p> : null}
                    {order.cancelReason ? <p className="mt-1 text-xs text-brick">Motivo: {order.cancelReason}</p> : null}
                    {order.shortages.length > 0 ? (
                      <p className="mt-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                        <span className="font-semibold">Sin existencia:</span>{" "}
                        {order.shortages
                          .map((line) => `${line.name} (hay ${qty(line.stockMilli)}, necesitas ${qty(line.neededMilli)})`)
                          .join(" · ")}
                        . Produce antes de entregar.
                      </p>
                    ) : null}
                    {order.paidCents > 0 && !["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(order.status) ? (
                      <p className="mt-1 text-[11px] text-ink/45">
                        Cobrado como anticipo; la venta se reconoce al entregar.
                      </p>
                    ) : null}
                    {order.belowSuggestedMin ? (
                      <p className="mt-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                        Pedido debajo del mínimo de entrega sugerido. Decide si aceptas la entrega.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {canManage && ["REQUESTED", "QUOTED"].includes(order.status) ? (
                      <button
                        type="button"
                        className="rounded-lg bg-pine px-2.5 py-1.5 text-[11px] font-semibold text-white"
                        onClick={() => void openQuote(order)}
                      >
                        Cotizar
                      </button>
                    ) : null}
                    {canManage && order.status === "QUOTED" ? (
                      <button
                        type="button"
                        className="rounded-lg bg-moss px-2.5 py-1.5 text-[11px] font-semibold text-white"
                        title="Marca la cotización como aceptada en nombre del cliente. No registra el pago."
                        onClick={() => void run(`/api/orders/${order.id}/confirm`)}
                      >
                        Aceptar por el cliente
                      </button>
                    ) : null}
                    {(canKitchen || canManage) && order.status === "CONFIRMED" && order.canSendToKitchen ? (
                      <button
                        type="button"
                        className="rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold"
                        onClick={() => void run(`/api/orders/${order.id}/advance`, { status: "IN_KITCHEN" })}
                      >
                        A cocina
                      </button>
                    ) : null}
                    {(canKitchen || canManage) && order.status === "CONFIRMED" && !order.canSendToKitchen ? (
                      <span className="self-center rounded-lg bg-[#ffdad6] px-2 py-1 text-[10px] font-semibold text-[#93000a]">
                        Falta pago
                      </span>
                    ) : null}
                    {(canKitchen || canManage) && order.status === "IN_KITCHEN" ? (
                      <button
                        type="button"
                        className="rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold"
                        onClick={() => void run(`/api/orders/${order.id}/advance`, { status: "READY" })}
                      >
                        Listo
                      </button>
                    ) : null}
                    {(canDeliver || canManage) && order.status === "READY" && order.fulfillment === "DELIVERY" ? (
                      <button
                        type="button"
                        className="rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold"
                        onClick={() => void run(`/api/orders/${order.id}/advance`, { status: "OUT_FOR_DELIVERY" })}
                      >
                        En camino
                      </button>
                    ) : null}
                    {canPay ? (
                      <>
                        <button
                          type="button"
                          className="rounded-lg border border-pine px-2.5 py-1.5 text-[11px] font-semibold text-pine"
                          onClick={() => void openPaymentModal(order)}
                        >
                          Link / QR de pago
                        </button>
                        <button
                          type="button"
                          className="rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold"
                          onClick={() =>
                            void run(`/api/orders/${order.id}/collect`, {
                              kind: order.depositCents > order.paidCents ? "DEPOSIT" : "BALANCE",
                            })
                          }
                        >
                          Cobrar efectivo
                        </button>
                      </>
                    ) : null}
                    {canFulfill ? (
                      <button
                        type="button"
                        className="rounded-lg bg-moss px-2.5 py-1.5 text-[11px] font-semibold text-white"
                        onClick={() => void run(`/api/orders/${order.id}/fulfill`)}
                      >
                        {order.fulfillment === "DELIVERY" ? "Entregar" : "Recoger"}
                      </button>
                    ) : null}
                    {["DELIVERED", "PICKED_UP", "CLOSED"].includes(order.status) && order.customerPhone ? (
                      <a
                        href={
                          whatsappHref(
                            order.customerPhone,
                            `¡Gracias por tu compra, ${order.customerName}! Esperamos que disfrutes tu pedido #${order.number} de ${shop.name}. Si quieres, déjanos una reseña de tu producto aquí: ${origin}/mis-pedidos/${order.id}`,
                          ) ?? undefined
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-pine px-2.5 py-1.5 text-[11px] font-semibold text-pine"
                      >
                        Agradecer por WhatsApp
                      </a>
                    ) : null}
                    {canManage && !["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(order.status) ? (
                      <button
                        type="button"
                        className="rounded-lg border border-brick px-2.5 py-1.5 text-[11px] font-semibold text-brick"
                        onClick={() => setCancel({ order, reason: "", penalty: "" })}
                      >
                        Cancelar
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {pay ? (
        <Modal title={`Cobrar pedido #${pay.order.number}`} onClose={() => setPay(null)}>
          <div className="space-y-3">
            <div className="rounded-xl bg-paper px-3 py-2 text-sm">
              <p className="font-semibold">{pay.order.customerName}</p>
              <p className="text-xs text-ink/60">
                {pay.kind === "DEPOSIT" ? "Anticipo" : "Saldo"} ·{" "}
                {money(pay.kind === "DEPOSIT" ? pay.order.depositCents : pay.order.pendingCents)}
              </p>
              <p className="mt-1 text-[11px] text-ink/50">
                El mismo link o QR aparece en el pedido del cliente si tiene su cuenta asociada.
              </p>
            </div>

            {pay.busy === "open" ? (
              <p className="text-sm text-ink/60">Buscando un pago pendiente…</p>
            ) : null}

            {!pay.url && !pay.qr && pay.busy !== "open" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  className="rounded-xl bg-pine px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={Boolean(pay.busy)}
                  onClick={() => void createOrderPaymentLink()}
                >
                  {pay.busy === "link" ? "Creando…" : "Crear link de pago"}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-pine px-3 py-2.5 text-sm font-semibold text-pine disabled:opacity-50"
                  disabled={Boolean(pay.busy)}
                  onClick={() => void createOrderPaymentQr()}
                >
                  {pay.busy === "qr" ? "Generando…" : "Generar QR CoDi"}
                </button>
              </div>
            ) : null}

            {pay.url ? (
              <div className="space-y-2 rounded-xl border border-line px-3 py-2">
                <p className="text-sm font-semibold">Link de pago</p>
                <p className="break-all text-xs text-pine">{pay.url}</p>
                <div className="flex flex-wrap gap-2">
                  <a
                    className="inline-flex rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine"
                    href={pay.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir link
                  </a>
                  <button
                    type="button"
                    className="rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink/65"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(pay.url!)
                        .then(() => toast.ok("Link copiado"))
                        .catch(() => toast.bad("No se pudo copiar"));
                    }}
                  >
                    Copiar link
                  </button>
                  {payShareHref ? (
                    <a
                      className="inline-flex rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white"
                      href={payShareHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Enviar por WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            {pay.qr ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-line px-3 py-3">
                <p className="text-sm font-semibold">QR CoDi</p>
                {payQrLeft !== null ? (
                  <p className={`text-xs font-semibold ${payQrExpired ? "text-brick" : "text-copper"}`}>
                    {payQrExpired ? "El QR venció" : `El QR vence en ${countdownLabel(payQrLeft)}`}
                  </p>
                ) : null}
                {!payQrExpired ? (
                  <img src={pay.qr} alt="QR CoDi del pedido" className="h-56 w-56 rounded-2xl bg-white p-2" />
                ) : (
                  <button
                    type="button"
                    className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={Boolean(pay.busy)}
                    onClick={() => void createOrderPaymentQr()}
                  >
                    {pay.busy === "qr" ? "Generando…" : "Generar nuevo QR"}
                  </button>
                )}
                <p className="text-center text-xs text-ink/55">
                  {payQrExpired
                    ? "Genera uno nuevo para seguir esperando el pago."
                    : "El cliente puede escanearlo desde aquí o desde su pedido."}
                </p>
              </div>
            ) : null}

            <Banner error={pay.error} />
          </div>
        </Modal>
      ) : null}

      {quote ? (
        <Modal title={`Cotizar pedido #${quote.detail.number}`} onClose={() => setQuote(null)}>
          <div className="space-y-3">
            <p className="text-sm text-ink/65">
              {quote.detail.customer.name} · {quote.detail.fulfillment === "DELIVERY" ? "Entrega" : "Recoger"}
            </p>
            {quote.detail.fulfillment === "DELIVERY" ? (
              <p className="rounded-xl bg-paper px-3 py-2 text-xs text-ink/65">
                <span className="font-medium text-ink/80">Dirección:</span>{" "}
                {quote.detail.deliveryAddress ?? "sin dirección"}
                {distanceLabel(quote.detail.distanceMeters)
                  ? ` · ${distanceLabel(quote.detail.distanceMeters)}`
                  : ""}
                {mapsHref(quote.detail.latitude, quote.detail.longitude) ? (
                  <>
                    {" · "}
                    <a
                      className="text-pine underline"
                      href={mapsHref(quote.detail.latitude, quote.detail.longitude)!}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ver mapa
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
            {quote.detail.belowSuggestedMin ? (
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Este pedido está debajo del mínimo de entrega sugerido. Decide si aceptas la entrega o ajusta el envío.
              </p>
            ) : null}
            {quote.detail.fulfillment === "DELIVERY" &&
            quote.detail.gpsMismatchMeters != null &&
            quote.detail.gpsMismatchMeters > 300 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-semibold">
                  El GPS del cliente está a {distanceLabel(quote.detail.gpsMismatchMeters)} de la dirección.
                </p>
                <p>Confirma la dirección por WhatsApp antes de aceptar.</p>
                {quote.detail.customer.phone ? (
                  <a
                    href={
                      whatsappHref(
                        quote.detail.customer.phone,
                        `Hola ${quote.detail.customer.name}, tu pedido #${quote.detail.number} en ${shop.name} tiene la dirección "${
                          quote.detail.deliveryAddress ?? ""
                        }", pero tu ubicación GPS está a ${distanceLabel(
                          quote.detail.gpsMismatchMeters,
                        )} de esa dirección. ¿Nos confirmas la dirección correcta?`,
                      ) ?? undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block font-semibold text-pine underline"
                  >
                    Contactar por WhatsApp
                  </a>
                ) : (
                  <p className="mt-1 text-brick">El cliente no tiene WhatsApp registrado.</p>
                )}
              </div>
            ) : null}
            <div className="space-y-2">
              {quote.lines.map((line, index) => (
                <div key={`${line.itemId}-${index}`} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{line.name}</span>
                  <input
                    inputMode="decimal"
                    className="w-20 rounded-xl border border-line bg-card px-2 py-1.5 text-sm"
                    value={line.qty}
                    onChange={(event) =>
                      setQuote((current) =>
                        current
                          ? {
                              ...current,
                              lines: current.lines.map((row, rowIndex) =>
                                rowIndex === index ? { ...row, qty: event.target.value } : row,
                              ),
                            }
                          : current,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="text-xs text-brick"
                    onClick={() =>
                      setQuote((current) =>
                        current
                          ? { ...current, lines: current.lines.filter((_, rowIndex) => rowIndex !== index) }
                          : current,
                      )
                    }
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </div>
            <label className="block text-xs font-medium text-ink/60">
              Hora prometida
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={quote.scheduledFor}
                onChange={(event) => setQuote((current) => (current ? { ...current, scheduledFor: event.target.value } : current))}
              />
            </label>
            {quote.detail.fulfillment === "DELIVERY" ? (
              <div>
                <div className="flex items-end gap-2">
                  <label className="block flex-1 text-xs font-medium text-ink/60">
                    Envío
                    <input
                      inputMode="decimal"
                      className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                      value={quote.deliveryFee}
                      onChange={(event) => setQuote((current) => (current ? { ...current, deliveryFee: event.target.value } : current))}
                    />
                  </label>
                  <button
                    type="button"
                    className="rounded-xl border border-line px-3 py-2 text-xs font-semibold text-ink/70"
                    onClick={() =>
                      setQuote((current) => (current ? { ...current, deliveryFee: "0.00" } : current))
                    }
                  >
                    Quitar envío
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-ink/50">
                  Ajusta el cargo de entrega. Pon 0 para no cobrarlo; el cliente verá el total actualizado.
                </p>
              </div>
            ) : null}
            <label className="block text-xs font-medium text-ink/60">
              Nota para el cliente
              <input
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={quote.notes}
                onChange={(event) => setQuote((current) => (current ? { ...current, notes: event.target.value } : current))}
              />
            </label>
            <Banner error={error} />
            <button
              type="button"
              className="w-full rounded-xl bg-pine px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy === "quote"}
              onClick={() => void sendQuote()}
            >
              {busy === "quote" ? "Enviando…" : "Enviar cotización"}
            </button>
          </div>
        </Modal>
      ) : null}

      {cancel ? (
        <Modal title={`Cancelar pedido #${cancel.order.number}`} onClose={() => setCancel(null)}>
          <div className="space-y-3">
            <p className="text-sm text-ink/65">
              Total {money(cancel.order.totalCents)} · pagado {money(cancel.order.paidCents)}
            </p>
            <label className="block text-xs font-medium text-ink/60">
              Motivo
              <input
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={cancel.reason}
                onChange={(event) => setCancel((current) => (current ? { ...current, reason: event.target.value } : current))}
              />
            </label>
            <label className="block text-xs font-medium text-ink/60">
              Penalización % (opcional, admin/operador)
              <input
                inputMode="decimal"
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={cancel.penalty}
                onChange={(event) => setCancel((current) => (current ? { ...current, penalty: event.target.value } : current))}
              />
            </label>
            <Banner error={error} />
            <button
              type="button"
              className="w-full rounded-xl bg-brick px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy === "cancel"}
              onClick={() => void sendCancel()}
            >
              {busy === "cancel" ? "Cancelando…" : "Cancelar pedido"}
            </button>
          </div>
        </Modal>
      ) : null}

      {config ? (
        <p className="text-[11px] text-ink/45">
          Pedidos {config.settings.enabled ? "activos" : "desactivados"} · comisión PEY {money(config.settings.peyFeeCents)} por cargo.
        </p>
      ) : null}
    </div>
  );
}
