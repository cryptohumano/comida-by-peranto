import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "./api";
import { money } from "./format";
import { Banner, Modal, mexicoDateTime } from "./ui";
import { useSession } from "./session";
import { useShop } from "./shop";
import { useToast } from "./toast";
import {
  STATUS_LABEL,
  countdownLabel,
  type Catalog,
  type OrderDetail,
  type OrderRow,
} from "./pedir";

const ACTIVE_STATUSES = new Set([
  "REQUESTED",
  "QUOTED",
  "ACCEPTED",
  "PENDING_DEPOSIT",
  "CONFIRMED",
  "IN_KITCHEN",
  "READY",
  "OUT_FOR_DELIVERY",
]);

const FINAL_STATUSES = new Set(["DELIVERED", "PICKED_UP", "CLOSED"]);
const CANCELED_STATUSES = new Set(["CANCELLED", "EXPIRED", "NO_SHOW"]);

function statusLabel(status: string) {
  return STATUS_LABEL[status] ?? status;
}

function statusTone(status: string) {
  if (FINAL_STATUSES.has(status)) return "bg-[#e8f3ed] text-moss";
  if (CANCELED_STATUSES.has(status)) return "bg-[#ffdad6] text-[#93000a]";
  if (status === "QUOTED") return "bg-[#fff3cd] text-[#6b4f00]";
  return "bg-[#e8eef8] text-[#284c7a]";
}

function orderWhen(order: OrderRow) {
  return order.scheduledFor ? mexicoDateTime(order.scheduledFor) : "Sin hora";
}

function fulfillmentLabel(order: OrderRow) {
  return order.fulfillment === "DELIVERY" ? "Entrega" : "Recoger";
}

function sortOrders(rows: OrderRow[]) {
  return [...rows].sort((a, b) => {
    const aActive = ACTIVE_STATUSES.has(a.status) ? 0 : 1;
    const bActive = ACTIVE_STATUSES.has(b.status) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function MisPedidosPage() {
  const { actor } = useSession();
  const { shop } = useShop();
  const toast = useToast();
  const [search, setSearch] = useSearchParams();
  const { orderId } = useParams();
  const focused = Boolean(orderId);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [payment, setPayment] = useState<{ kind: "DEPOSIT" | "BALANCE" } | null>(null);
  const [payQr, setPayQr] = useState<string | null>(null);
  const [payQrExpiresAt, setPayQrExpiresAt] = useState<number | null>(null);
  const [payLink, setPayLink] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState("");
  const [payError, setPayError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reviewTarget, setReviewTarget] = useState<OrderDetail["lines"][number] | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);

  const activeOrders = useMemo(
    () => orders.filter((order) => ACTIVE_STATUSES.has(order.status)),
    [orders],
  );
  const historyOrders = useMemo(
    () => orders.filter((order) => !ACTIVE_STATUSES.has(order.status)),
    [orders],
  );

  const dueSecondsLeft = detail?.paymentDueAt
    ? Math.max(0, Math.ceil((new Date(detail.paymentDueAt).getTime() - nowMs) / 1_000))
    : null;
  const qrSecondsLeft = payQrExpiresAt === null ? null : Math.max(0, Math.ceil((payQrExpiresAt - nowMs) / 1_000));
  const qrExpired = qrSecondsLeft !== null && qrSecondsLeft <= 0;
  const payShareText =
    detail && payLink
      ? `Hola, ¿me ayudas a pagar mi pedido #${detail.number} de ${shop.name}? Total: ${money(
          payment?.kind === "DEPOSIT" ? detail.depositCents : detail.pendingCents,
        )}. Link: ${payLink}`
      : "";
  const payShareHref = payShareText ? `https://wa.me/?text=${encodeURIComponent(payShareText)}` : null;

  async function load() {
    const [mine, config] = await Promise.all([
      api<{ orders: OrderRow[] }>("/api/orders/mine"),
      api<Catalog>("/api/orders/catalog").catch(() => null),
    ]);
    setOrders(sortOrders(mine.orders));
    if (config) setCatalog(config);
    const targetOrderId = orderId ?? search.get("order");
    if (targetOrderId) {
      await openOrder(targetOrderId);
      if (!orderId) setSearch({}, { replace: true });
    }
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [orderId]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      api<{ orders: OrderRow[] }>("/api/orders/mine")
        .then((data) => setOrders(sortOrders(data.orders)))
        .catch(() => undefined);
      if (detail) {
        api<OrderDetail>(`/api/orders/${detail.id}`)
          .then((fresh) => {
            setDetail(fresh);
            setOrders((current) =>
              sortOrders(current.map((row) => (row.id === fresh.id ? { ...row, ...fresh } : row))),
            );
          })
          .catch(() => undefined);
      }
    }, 8_000);
    return () => clearInterval(timer);
  }, [detail?.id]);

  function updateDetail(next: OrderDetail) {
    setDetail(next);
    setOrders((current) =>
      sortOrders(current.map((row) => (row.id === next.id ? { ...row, ...next } : row))),
    );
  }

  async function openOrder(orderId: string) {
    setBusy("open");
    try {
      const data = await api<OrderDetail>(`/api/orders/${orderId}`);
      setDetail(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el pedido");
    } finally {
      setBusy("");
    }
  }

  async function acceptQuote() {
    if (!detail) return;
    setBusy("accept");
    try {
      const next = await api<OrderDetail>(`/api/orders/${detail.id}/accept`, { method: "POST" });
      updateDetail(next);
      toast.ok("Cotización aceptada");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo aceptar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  function openPayment(kind: "DEPOSIT" | "BALANCE") {
    const pending = detail?.pendingPayments?.find((row) => row.kind === kind && (row.url || row.qr));
    setPayment({ kind });
    setNowMs(Date.now());
    setPayQr(pending?.qr ?? null);
    setPayQrExpiresAt(pending?.expiresAt ?? null);
    setPayLink(pending?.url ?? null);
    setPayError("");
  }

  function closePayment() {
    setPayment(null);
    setPayQr(null);
    setPayQrExpiresAt(null);
    setPayLink(null);
    setPayError("");
  }

  async function createPaymentLink(openPage = true) {
    if (!detail || !payment) return;
    setPayBusy("link");
    setPayError("");
    try {
      const result = await api<{ url: string }>(`/api/orders/${detail.id}/payment-link`, {
        method: "POST",
        body: JSON.stringify({ kind: payment.kind }),
      });
      setPayLink(result.url);
      if (openPage) {
        window.open(result.url, "_blank", "noopener,noreferrer");
        toast.ok("Abrimos la página de pago");
      } else {
        toast.ok("Link listo. Compártelo con quien vaya a pagar.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo crear el link";
      setPayError(message);
      toast.bad(message);
    } finally {
      setPayBusy("");
    }
  }

  async function createPaymentQr() {
    if (!detail || !payment) return;
    setPayBusy("qr");
    setPayError("");
    try {
      const result = await api<{ qr: string; expiresIn?: number }>(
        `/api/orders/${detail.id}/payment-qr`,
        {
          method: "POST",
          body: JSON.stringify({ kind: payment.kind }),
        },
      );
      setPayQr(result.qr);
      setPayQrExpiresAt(Date.now() + (result.expiresIn ?? 900) * 1_000);
      setPayLink(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo crear el QR";
      setPayError(message);
      toast.bad(message);
    } finally {
      setPayBusy("");
    }
  }

  async function copyPaymentLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.ok("Link copiado");
    } catch {
      toast.bad("No se pudo copiar. Mantén presionado el link.");
    }
  }

  useEffect(() => {
    if (!payment || !detail) return;
    const timer = setInterval(() => {
      const previousPaid = detail.paidCents;
      api<OrderDetail>(`/api/orders/${detail.id}`)
        .then((fresh) => {
          updateDetail(fresh);
          if (fresh.paidCents > previousPaid) {
            toast.ok("Pago recibido");
            closePayment();
            return;
          }
          const pending = fresh.pendingPayments?.find(
            (row) => row.kind === payment.kind && (row.url || row.qr),
          );
          if (pending) {
            setPayLink(pending.url);
            setPayQr(pending.qr);
            setPayQrExpiresAt(pending.expiresAt);
          }
        })
        .catch(() => undefined);
    }, 5_000);
    return () => clearInterval(timer);
  }, [payment, detail?.id, detail?.paidCents]);

  function openReview(line: OrderDetail["lines"][number]) {
    const existing = detail?.reviews?.find((review) => review.itemId === line.itemId);
    setReviewRating(existing?.rating ?? 5);
    setReviewComment(existing?.comment ?? "");
    setReviewTarget(line);
  }

  async function submitReview() {
    if (!detail || !reviewTarget) return;
    setReviewBusy(true);
    try {
      const result = await api<{
        review: { id: string; itemId: string; rating: number; comment: string; status: string; createdAt: string; updatedAt: string };
      }>(`/api/orders/${detail.id}/items/${reviewTarget.itemId}/review`, {
        method: "POST",
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setDetail((current) =>
        current
          ? {
              ...current,
              reviews: [
                ...(current.reviews ?? []).filter((row) => row.itemId !== result.review.itemId),
                result.review,
              ],
            }
          : current,
      );
      setReviewTarget(null);
      toast.ok("Gracias por tu reseña");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar la reseña";
      setError(message);
      toast.bad(message);
    } finally {
      setReviewBusy(false);
    }
  }

  async function cancelOrder() {
    if (!detail) return;
    setCancelBusy(true);
    try {
      const next = await api<OrderDetail>(`/api/orders/${detail.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason }),
      });
      updateDetail(next);
      setCancelOpen(false);
      setCancelReason("");
      toast.ok("Pedido cancelado");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo cancelar";
      setError(message);
      toast.bad(message);
    } finally {
      setCancelBusy(false);
    }
  }

  if (!actor || actor.role !== "CLIENTE") {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <h1 className="type-h1 text-pine">Mis pedidos</h1>
        <p className="text-sm text-ink/65">Entra con tu cuenta de cliente para ver tus pedidos.</p>
        <Link className="inline-flex rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white" to="/login">
          Entrar
        </Link>
      </div>
    );
  }

  const detailCanPay =
    detail &&
    !["CANCELLED", "EXPIRED", "DELIVERED", "PICKED_UP", "CLOSED", "NO_SHOW"].includes(detail.status) &&
    detail.pendingCents > 0;

  return (
    <div className="space-y-4">
      {focused ? (
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Link to="/mis-pedidos" className="text-sm font-semibold text-pine underline">
              ← Mis pedidos
            </Link>
            <span className="text-[11px] text-ink/45">Pedido actual</span>
          </div>
          {detail ? (
            <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
              <div className="mb-3">
                <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">Tu pedido</p>
                <h1 className="mt-1 text-2xl font-semibold text-pine">#{detail.number}</h1>
              </div>
              <OrderDetailPanel
                detail={detail}
                catalog={catalog}
                dueSecondsLeft={dueSecondsLeft}
                busy={busy}
                onAccept={() => void acceptQuote()}
                onPay={openPayment}
                onReview={openReview}
                onCancel={() => setCancelOpen(true)}
              />
            </section>
          ) : error ? (
            <Banner error={error} />
          ) : (
            <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink/55">
              Cargando tu pedido…
            </p>
          )}
        </div>
      ) : (
        <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-copper uppercase">Tus pedidos</p>
          <h1 className="type-h1 mt-1 text-pine">Mis pedidos</h1>
          <p className="mt-1 text-sm text-ink/60">
            Cotizaciones, pagos y entregas en un solo lugar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/pedir" className="rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white">
            Volver a pedir
          </Link>
          <Link to="/menu" className="rounded-full border border-line px-4 py-2 text-sm text-ink/60">
            Ver menú
          </Link>
        </div>
      </header>

      <Banner error={error} />

      {activeOrders.length > 0 ? (
        <div className="rounded-2xl border border-pine/20 bg-[#f3f8f5] p-4">
          <p className="text-sm font-semibold text-pine">
            {activeOrders.length === 1 ? "Tienes 1 pedido activo" : `Tienes ${activeOrders.length} pedidos activos`}
          </p>
          <p className="mt-1 text-xs text-ink/60">
            El más reciente es el #{activeOrders[0]!.number} · {statusLabel(activeOrders[0]!.status)}. Ábrelo para
            aceptar, pagar o seguir el estado.
          </p>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="px-0.5 text-base font-semibold text-pine">Activos</h2>
        {activeOrders.length === 0 ? (
          <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink/55">
            No tienes pedidos activos.{" "}
            <Link to="/pedir" className="font-semibold text-pine underline">
              Arma uno nuevo
            </Link>
            .
          </p>
        ) : (
          activeOrders.map((order) => (
            <OrderCard key={order.id} order={order} onOpen={() => void openOrder(order.id)} />
          ))
        )}
      </section>

      {historyOrders.length > 0 ? (
        <section className="space-y-2">
          <h2 className="px-0.5 text-base font-semibold text-pine">Historial</h2>
          {historyOrders.map((order) => (
            <OrderCard key={order.id} order={order} onOpen={() => void openOrder(order.id)} muted />
          ))}
        </section>
      ) : null}
        </>
      )}

      {!focused && detail ? (
        <Modal title={`Pedido #${detail.number}`} onClose={() => setDetail(null)}>
          <OrderDetailPanel
            detail={detail}
            catalog={catalog}
            dueSecondsLeft={dueSecondsLeft}
            busy={busy}
            onAccept={() => void acceptQuote()}
            onPay={openPayment}
            onReview={openReview}
            onCancel={() => setCancelOpen(true)}
          />
        </Modal>
      ) : null}
      {payment && detail ? (
        <Modal
          title={`Pagar ${payment.kind === "DEPOSIT" ? "anticipo" : "pedido"} #${detail.number}`}
          onClose={closePayment}
        >
          <div className="space-y-3">
            {dueSecondsLeft !== null && detail.pendingCents > 0 ? (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
                  dueSecondsLeft > 0
                    ? "border-copper/40 bg-[#fff8e8] text-[#6b4f00]"
                    : "border-brick/40 bg-[#ffdad6] text-[#93000a]"
                }`}
              >
                <p className="font-semibold">
                  {dueSecondsLeft > 0
                    ? `Tu hora se conserva por ${countdownLabel(dueSecondsLeft)}`
                    : "La retención de tu hora venció"}
                </p>
              </div>
            ) : null}
            <div className="rounded-xl bg-paper px-3 py-2 text-sm">
              <div className="flex justify-between">
                <span>{payment.kind === "DEPOSIT" ? "Anticipo" : "Saldo"}</span>
                <span className="tabular-nums">
                  {money(payment.kind === "DEPOSIT" ? detail.depositCents : detail.pendingCents)}
                </span>
              </div>
              <div className="flex justify-between text-ink/55">
                <span>Comisión PEY en link</span>
                <span className="tabular-nums">{money(catalog?.settings.peyFeeCents ?? 0)}</span>
              </div>
              <p className="mt-1 text-[11px] text-ink/50">
                El QR CoDi no lleva comisión. En el link, PEY aplica su comisión una sola vez.
              </p>
            </div>

            {!payLink && !payQr ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  className="rounded-xl bg-pine px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={Boolean(payBusy)}
                  onClick={() => void createPaymentLink(true)}
                >
                  {payBusy === "link" ? "Abriendo…" : "Pagar en mi teléfono"}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-pine px-3 py-2.5 text-sm font-semibold text-pine disabled:opacity-50"
                  disabled={Boolean(payBusy)}
                  onClick={() => void createPaymentQr()}
                >
                  {payBusy === "qr" ? "Generando…" : "Escanear QR"}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-line px-3 py-2.5 text-sm font-semibold text-ink/70 disabled:opacity-50 sm:col-span-2"
                  disabled={Boolean(payBusy)}
                  onClick={() => void createPaymentLink(false)}
                >
                  {payBusy === "link" ? "Creando…" : "Compartir link de pago"}
                </button>
              </div>
            ) : null}

            {payLink ? (
              <div className="space-y-2 rounded-xl border border-line px-3 py-2">
                <p className="text-sm font-semibold">Link de pago listo</p>
                <p className="text-xs text-ink/60">
                  Ábrelo para pagar o compártelo. El pago se aplica a este pedido aunque lo haga otra persona.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    className="inline-flex rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine"
                    href={payLink}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir link de pago
                  </a>
                  {payShareHref ? (
                    <a
                      className="inline-flex rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white"
                      href={payShareHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Compartir por WhatsApp
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink/65"
                    onClick={() => void copyPaymentLink(payLink)}
                  >
                    Copiar link
                  </button>
                </div>
                <button
                  type="button"
                  className="block text-xs text-pine underline"
                  onClick={() => void openOrder(detail.id)}
                >
                  Ya pagué · actualizar pedido
                </button>
              </div>
            ) : null}

            {payQr ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-line px-3 py-3">
                <p className="text-sm font-semibold">Escanea el QR con tu app bancaria</p>
                {qrSecondsLeft !== null ? (
                  <p className={`text-xs font-semibold ${qrExpired ? "text-brick" : "text-copper"}`}>
                    {qrExpired ? "El QR venció" : `El QR vence en ${countdownLabel(qrSecondsLeft)}`}
                  </p>
                ) : null}
                {!qrExpired ? (
                  <img src={payQr} alt="QR CoDi para pagar el pedido" className="h-56 w-56 rounded-2xl bg-white p-2" />
                ) : (
                  <button
                    type="button"
                    className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={Boolean(payBusy)}
                    onClick={() => void createPaymentQr()}
                  >
                    {payBusy === "qr" ? "Generando…" : "Generar nuevo QR"}
                  </button>
                )}
                <p className="text-center text-xs text-ink/55">
                  {qrExpired ? "Genera uno nuevo para seguir esperando el pago." : "Esperando el pago… esta pantalla se actualiza sola."}
                </p>
              </div>
            ) : null}

            <Banner error={payError} />
          </div>
        </Modal>
      ) : null}

      {reviewTarget && detail ? (
        <Modal title={`Calificar ${reviewTarget.name}`} onClose={() => setReviewTarget(null)}>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`text-3xl ${value <= reviewRating ? "text-copper" : "text-ink/20"}`}
                  onClick={() => setReviewRating(value)}
                  aria-label={`${value} estrellas`}
                >
                  ★
                </button>
              ))}
            </div>
            <label className="block text-xs font-medium text-ink/60">
              Comentario
              <textarea
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                rows={3}
                maxLength={1000}
                value={reviewComment}
                onChange={(event) => setReviewComment(event.target.value)}
                placeholder="¿Cómo estuvo?"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => setReviewTarget(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={reviewBusy}
                onClick={() => void submitReview()}
              >
                {reviewBusy ? "Guardando…" : "Guardar reseña"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {cancelOpen && detail ? (
        <Modal title={`Cancelar pedido #${detail.number}`} onClose={() => setCancelOpen(false)}>
          <div className="space-y-3">
            <p className="text-sm text-ink/65">
              Cuéntanos por qué cancelas. Pueden aplicar cargos según la política del pedido.
            </p>
            <textarea
              className="w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
              rows={3}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="Motivo de la cancelación"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => setCancelOpen(false)}>
                Volver
              </button>
              <button
                type="button"
                className="rounded-xl bg-brick px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={cancelBusy}
                onClick={() => void cancelOrder()}
              >
                {cancelBusy ? "Cancelando…" : "Cancelar pedido"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function OrderDetailPanel({
  detail,
  catalog,
  dueSecondsLeft,
  busy,
  onAccept,
  onPay,
  onReview,
  onCancel,
}: {
  detail: OrderDetail;
  catalog: Catalog | null;
  dueSecondsLeft: number | null;
  busy: string;
  onAccept: () => void;
  onPay: (kind: "DEPOSIT" | "BALANCE") => void;
  onReview: (line: OrderDetail["lines"][number]) => void;
  onCancel: () => void;
}) {
  const canPay =
    detail.pendingCents > 0 &&
    !["CANCELLED", "EXPIRED", "DELIVERED", "PICKED_UP", "CLOSED", "NO_SHOW"].includes(detail.status);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
        <div>
          <p className="text-sm font-semibold">{statusLabel(detail.status)}</p>
          <p className="text-xs text-ink/55">
            {fulfillmentLabel(detail)} · {orderWhen(detail)}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusTone(detail.status)}`}>
          {statusLabel(detail.status)}
        </span>
      </div>

      {FINAL_STATUSES.has(detail.status) ? (
        <div className="rounded-xl bg-[#e8f3ed] px-3 py-2 text-xs text-pine">
          ¡Gracias por tu compra! Califica los productos de este pedido.
        </div>
      ) : null}

      {dueSecondsLeft !== null &&
      detail.pendingCents > 0 &&
      !["EXPIRED", "CANCELLED", "DELIVERED", "PICKED_UP", "CLOSED"].includes(detail.status) ? (
        <p
          className={`rounded-xl px-3 py-2 text-xs ${
            dueSecondsLeft > 0 ? "bg-[#fff3cd] text-[#6b4f00]" : "bg-[#ffdad6] text-[#93000a]"
          }`}
        >
          {dueSecondsLeft > 0
            ? `Tu hora se conserva por ${countdownLabel(dueSecondsLeft)}. Paga antes de ${mexicoDateTime(
                detail.paymentDueAt!,
              )}.`
            : "La retención de tu hora venció. Si el pago no se completó, el pedido puede expirar."}
        </p>
      ) : null}

      {detail.status === "EXPIRED" ? (
        <p className="rounded-xl bg-[#ffdad6] px-3 py-2 text-xs text-[#93000a]">
          La hora se liberó porque no se completó el pago. Vuelve a hacer tu pedido.
        </p>
      ) : null}

      <div className="rounded-xl bg-paper px-3 py-2 text-sm">
        <div className="flex justify-between">
          <span>Total</span>
          <span className="tabular-nums">{money(detail.totalCents)}</span>
        </div>
        <div className="flex justify-between">
          <span>Pagado</span>
          <span className="tabular-nums">{money(detail.paidCents)}</span>
        </div>
        <div className="flex justify-between font-semibold">
          <span>Falta</span>
          <span className="tabular-nums">{money(detail.pendingCents)}</span>
        </div>
      </div>

      {!["CANCELLED", "EXPIRED", "DELIVERED", "PICKED_UP", "CLOSED", "NO_SHOW"].includes(detail.status) &&
      detail.pendingPayments?.some((row) => row.url || row.qr) ? (
        <div className="space-y-2 rounded-xl border border-pine/30 bg-paper px-3 py-2">
          <p className="text-xs font-semibold text-pine">Tienes un pago pendiente para este pedido</p>
          {detail.pendingPayments
            .filter((row) => row.url || row.qr)
            .map((pending) => (
              <div key={pending.id} className="space-y-2">
                <p className="text-[11px] text-ink/60">
                  {pending.kind === "DEPOSIT" ? "Anticipo" : "Saldo"} · {money(pending.amountCents)}. También puedes usarlo desde Caja.
                </p>
                {pending.url ? (
                  <div className="flex flex-wrap gap-2">
                    <a
                      className="inline-flex rounded-xl border border-pine px-3 py-1.5 text-xs font-semibold text-pine"
                      href={pending.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Abrir link de pago
                    </a>
                    <button
                      type="button"
                      className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold text-ink/65"
                      onClick={() => void navigator.clipboard.writeText(pending.url!).catch(() => undefined)}
                    >
                      Copiar link
                    </button>
                  </div>
                ) : null}
                {pending.qr ? (
                  <img
                    src={pending.qr}
                    alt="QR CoDi pendiente del pedido"
                    className="h-40 w-40 rounded-xl bg-white p-2"
                  />
                ) : null}
              </div>
            ))}
          <button
            type="button"
            className="text-xs font-semibold text-pine underline"
            onClick={() => {
              const first = detail.pendingPayments?.find((row) => row.url || row.qr);
              if (first) onPay(first.kind);
            }}
          >
            Ver opciones de pago
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {detail.status === "QUOTED" ? (
          <button
            type="button"
            className="rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={busy === "accept"}
            onClick={onAccept}
          >
            {busy === "accept" ? "Aceptando…" : "Aceptar cotización"}
          </button>
        ) : null}
        {["QUOTED", "PENDING_DEPOSIT"].includes(detail.status) && detail.depositCents > 0 ? (
          <button
            type="button"
            className="rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine"
            onClick={() => onPay("DEPOSIT")}
          >
            Pagar anticipo
          </button>
        ) : null}
        {canPay && ["CONFIRMED", "IN_KITCHEN", "READY", "OUT_FOR_DELIVERY"].includes(detail.status) ? (
          <button
            type="button"
            className="rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine"
            onClick={() => onPay("BALANCE")}
          >
            {detail.depositCents > 0 ? "Pagar saldo" : "Pagar pedido"}
          </button>
        ) : null}
        {!["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(detail.status) ? (
          <button
            type="button"
            className="rounded-xl border border-brick px-3 py-2 text-sm font-semibold text-brick"
            onClick={onCancel}
          >
            Cancelar
          </button>
        ) : null}
      </div>

      <p className="text-[11px] text-ink/50">
        El QR CoDi no lleva comisión. El link para pagar desde el teléfono puede sumar la comisión de PEY
        (aprox. {money(catalog?.settings.peyFeeCents ?? 0)}), que se cobra una sola vez.
      </p>

      <ul className="divide-y divide-line text-sm">
        {detail.lines.map((line) => {
          const review = detail.reviews?.find((row) => row.itemId === line.itemId);
          const canReview = FINAL_STATUSES.has(detail.status);
          return (
            <li key={`${line.itemId}-${line.name}`} className="py-2">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 truncate">
                  {line.qtyMilli / 1000} × {line.name}
                </span>
                <span className="shrink-0 tabular-nums">{money(line.totalCents)}</span>
              </div>
              {line.notes ? <p className="mt-0.5 text-[11px] text-ink/50">{line.notes}</p> : null}
              {canReview ? (
                review ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink/55">
                    <span className="text-copper">
                      {"★".repeat(review.rating)}
                      {"☆".repeat(5 - review.rating)}
                    </span>
                    <span>{review.status === "HIDDEN" ? "Tu reseña está en revisión" : "Tu reseña"}</span>
                    <button type="button" className="text-pine underline" onClick={() => onReview(line)}>
                      Editar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mt-1 text-[11px] font-semibold text-pine underline"
                    onClick={() => onReview(line)}
                  >
                    Calificar
                  </button>
                )
              ) : null}
            </li>
          );
        })}
      </ul>

      {detail.notes ? <p className="text-xs text-ink/60">{detail.notes}</p> : null}
      {detail.cancelReason ? <p className="text-xs text-brick">Motivo: {detail.cancelReason}</p> : null}
      {detail.charges
        .filter((charge) => charge.status === "PENDING")
        .map((charge) => (
          <p key={charge.id} className="rounded-xl bg-[#ffdad6] px-3 py-2 text-xs text-[#93000a]">
            Cargo pendiente: {money(charge.amountCents)} · {charge.note ?? "Cancelación"}
          </p>
        ))}
    </div>
  );
}

function OrderCard({ order, onOpen, muted = false }: { order: OrderRow; onOpen: () => void; muted?: boolean }) {
  const pending = order.pendingCents;
  const isQuoted = order.status === "QUOTED";
  const isFinal = FINAL_STATUSES.has(order.status);
  const isCanceled = CANCELED_STATUSES.has(order.status);
  const action = isQuoted
    ? "Revisar y aceptar"
    : order.status === "REQUESTED"
      ? "Ver solicitud"
      : order.status === "PENDING_DEPOSIT"
        ? "Pagar anticipo"
        : ["CONFIRMED", "IN_KITCHEN", "READY", "OUT_FOR_DELIVERY"].includes(order.status) && pending > 0
          ? `Pagar ${money(pending)}`
          : isFinal
            ? "Calificar productos"
            : isCanceled
              ? "Ver detalle"
              : "Ver seguimiento";

  return (
    <article
      className={`rounded-2xl border bg-card p-4 shadow-sm ${
        isQuoted ? "border-copper/40" : muted ? "border-line opacity-80" : "border-line"
      }`}
    >
      <button type="button" className="w-full text-left" onClick={onOpen}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">#{order.number}</p>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusTone(order.status)}`}>
                {statusLabel(order.status)}
              </span>
              {isQuoted ? (
                <span className="rounded-full bg-copper/15 px-2 py-0.5 text-[10px] font-semibold text-copper">
                  Requiere tu atención
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-ink/55">
              {orderWhen(order)} · {fulfillmentLabel(order)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold tabular-nums">{money(order.totalCents)}</p>
            <p className="text-[11px] text-ink/55">
              Pagado {money(order.paidCents)}
              {pending > 0 ? ` · Falta ${money(pending)}` : ""}
            </p>
          </div>
        </div>
        {order.paymentDueAt && pending > 0 && !isCanceled && !isFinal ? (
          <p className="mt-2 rounded-xl bg-[#fff3cd] px-2.5 py-2 text-[11px] text-[#6b4f00]">
            Paga antes de {mexicoDateTime(order.paymentDueAt)} para conservar tu hora.
          </p>
        ) : null}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-ink/45">
            {isCanceled ? "Pedido cerrado" : isFinal ? "Pedido entregado" : "Sigue el estado en tiempo real"}
          </span>
          <span className={`rounded-xl px-3 py-1.5 text-[11px] font-semibold ${
            isQuoted ? "bg-copper text-white" : isFinal || isCanceled ? "bg-paper text-ink/65" : "bg-pine text-white"
          }`}>
            {action}
          </span>
        </div>
      </button>
    </article>
  );
}
