import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { signDid } from "./aura";
import { OrderDesk } from "./cigo-desk";
import { itemPhoto } from "./catalog";
import { Button, ConfirmAction, PageHeader, Segmented, Sheet } from "./components";
import { money, pesosToCents, qty } from "./format";
import { allowed, useSession } from "./session";
import { useShop } from "./shop";
import { useToast } from "./toast";
import { Badge, Banner, EmptyState, Modal, mexicoTime } from "./ui";
import { CASH_CUSHION_CENTS } from "../../src/domain/cash-policy.ts";

type Ticket = {
  id: string;
  number: number;
  status: string;
  payMethod: string;
  totalCents: number;
  createdAt: string;
  lines: { name: string; qtyMilli: number }[];
};

const PAY_NAME: Record<string, string> = { CASH: "Efectivo", CARD: "Tarjeta", TRANSFER: "Transferencia" };

function centsToPesos(cents: number) {
  return (cents / 100).toFixed(2);
}

function ticketLabel(sale: Ticket) {
  const names = sale.lines.map((line) => `${qty(line.qtyMilli)} ${line.name}`).join(", ");
  return names || "Sin productos";
}

type CashMovement = { id: string; postedAt: string; description: string; debit: number; credit: number; net: number };

function CashOutsideShift({ cents, movements, note }: { cents: number; movements: CashMovement[]; note: string }) {
  if (!movements.length) return null;
  const shown = movements.slice(0, 6);
  return (
    <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p className="font-semibold">
        Efectivo fuera de turno hoy: {cents >= 0 ? "+" : "−"}
        {money(Math.abs(cents))} neto.
      </p>
      <p className="mt-0.5">{note}</p>
      <ul className="mt-1 space-y-0.5">
        {shown.map((movement) => (
          <li key={movement.id} className="flex justify-between gap-2">
            <span className="min-w-0 truncate">
              {mexicoTime(movement.postedAt)} · {movement.description}
            </span>
            <span className={`shrink-0 tabular-nums ${movement.net < 0 ? "text-brick" : "text-moss"}`}>
              {movement.net >= 0 ? "+" : "−"}
              {money(Math.abs(movement.net))}
            </span>
          </li>
        ))}
      </ul>
      {movements.length > shown.length ? (
        <p className="mt-1 text-[11px] text-amber-800">y {movements.length - shown.length} movimiento(s) más.</p>
      ) : null}
    </div>
  );
}

type Item = {
  id: string;
  name: string;
  kind: "INSUMO" | "PRODUCTO";
  priceCents: number;
  deliveryPriceCents: number;
  uberPriceCents: number;
  salePriceCents?: number;
  promotion?: { name: string; live: boolean } | null;
  stockMilli: number;
  active: boolean;
  eventOnly: boolean;
  component: boolean;
  hasImage: boolean;
  imageRev: number;
};

type SalesChannel = "RUTA" | "DOMICILIO";

function sellPriceCents(item: Item, channel: SalesChannel = "RUTA") {
  if (channel === "DOMICILIO" && item.deliveryPriceCents > 0) return item.deliveryPriceCents;
  return item.salePriceCents ?? item.priceCents;
}

function ProductPhoto({ id, hasImage, rev, className, alt }: { id: string; hasImage: boolean; rev: number; className: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [id, rev]);
  if (!hasImage || failed) return null;
  return <img key={rev} src={itemPhoto(id, rev)} alt={alt} className={className} onError={() => setFailed(true)} />;
}

type PosOverview = {
  shift: {
    id: string;
    openedAt: string;
    closedAt: string | null;
    openingFloatCents: number;
    expectedCents: number | null;
    countedCents: number | null;
    status: string;
  } | null;
  cashierName: string | null;
  cajaCents: number;
  reservaCents: number;
  expectedCents: number | null;
  sales: Ticket[];
};

function PosReadOnly() {
  const [data, setData] = useState<PosOverview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<PosOverview>("/api/pos/overview")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  if (!data) {
    return (
      <div className="space-y-3">
        <PageHeader title="Punto de venta" subtitle="Caja y ventas del turno · solo lectura" />
        <Banner error={error} />
        <p className="text-sm text-ink/60">Cargando…</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <PageHeader title="Punto de venta" subtitle="Caja y ventas del turno · solo lectura" />
      <Banner error={error} />
      <div role="status" className="rounded-2xl border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
        Modo lectura: no puedes cobrar, abrir ni cerrar turno.
      </div>
      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold text-pine">
          {data.shift ? (data.shift.status === "OPEN" ? "Turno abierto" : "Último turno cerrado") : "Turno"}
        </h2>
        {data.shift ? (
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            <p>
              <span className="text-ink/60">Cajero:</span> {data.cashierName ?? "—"}
            </p>
            <p>
              <span className="text-ink/60">Abierto:</span> {mexicoTime(data.shift.openedAt)}
            </p>
            <p>
              <span className="text-ink/60">Fondo:</span> {money(data.shift.openingFloatCents)}
            </p>
            <p>
              <span className="text-ink/60">Esperado en caja:</span>{" "}
              {data.expectedCents != null ? money(data.expectedCents) : "—"}
            </p>
            {data.shift.closedAt ? (
              <p>
                <span className="text-ink/60">Cerrado:</span> {mexicoTime(data.shift.closedAt)}
              </p>
            ) : null}
            {data.shift.countedCents != null ? (
              <p>
                <span className="text-ink/60">Contado:</span> {money(data.shift.countedCents)}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink/60">No hay turno abierto.</p>
        )}
        <div className="mt-3 grid gap-2 border-t border-line pt-3 text-sm sm:grid-cols-2">
          <p>
            <span className="text-ink/60">Caja de cambio:</span> {money(data.cajaCents)}
          </p>
          <p>
            <span className="text-ink/60">Reserva de insumos:</span> {money(data.reservaCents)}
          </p>
        </div>
      </section>
      <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold text-pine">
          {data.shift
            ? data.shift.status === "OPEN"
              ? "Ventas del turno"
              : "Ventas del último turno"
            : "Ventas de hoy"}
        </h2>
        {data.sales.length === 0 ? (
          <p className="mt-2 text-sm text-ink/60">Sin ventas registradas.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line text-sm">
            {data.sales.map((sale) => (
              <li key={sale.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    #{sale.number} · {PAY_NAME[sale.payMethod] ?? sale.payMethod}
                  </p>
                  <p className="truncate text-xs text-ink/55">{ticketLabel(sale)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular-nums">{money(sale.totalCents)}</p>
                  <p className="text-xs text-ink/55">{mexicoTime(sale.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function PosPage() {
  const { actor } = useSession();
  return allowed(actor, "pos.sell") ? <PosRegister /> : <PosReadOnly />;
}

function PosRegister() {
  const { actor } = useSession();
  const { shop } = useShop();
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [channel, setChannel] = useState<SalesChannel>("RUTA");
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [cajaCents, setCajaCents] = useState(0);
  const [reservaCents, setReservaCents] = useState(0);
  const [expectedCents, setExpectedCents] = useState<number | null>(null);
  const [unassignedCents, setUnassignedCents] = useState(0);
  const [unassignedMovements, setUnassignedMovements] = useState<
    { id: string; postedAt: string; description: string; debit: number; credit: number; net: number }[]
  >([]);
  const [floatPesos, setFloatPesos] = useState("0");
  const [confirmFloat, setConfirmFloat] = useState(false);
  const [countPesos, setCountPesos] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [ticket, setTicket] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [lastSaleId, setLastSaleId] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [customer, setCustomer] = useState<{ id: string; displayName: string; stars: number; goal: number } | null>(null);
  const [memberStep, setMemberStep] = useState<"present" | "enroll" | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const [voidsOpen, setVoidsOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [withoutGps, setWithoutGps] = useState(() => sessionStorage.getItem("irlandes-sin-gps") === "1");
  const [transferOpen, setTransferOpen] = useState(false);
  const [clabeCopied, setClabeCopied] = useState(false);
  const [transferQr, setTransferQr] = useState("");
  const [transferUrl, setTransferUrl] = useState("");
  const [payMode, setPayMode] = useState<"spei" | "codi">("spei");
  const [peyReady, setPeyReady] = useState(false);
  const [peyQr, setPeyQr] = useState("");
  const [peyQrId, setPeyQrId] = useState("");
  const [peyLinkId, setPeyLinkId] = useState("");
  const [peyLink, setPeyLink] = useState("");
  const [peyPaid, setPeyPaid] = useState(false);
  const [peyBusy, setPeyBusy] = useState(false);
  const peySettledRef = useRef<string | null>(null);

  async function load() {
    const [stock, shift] = await Promise.all([
      api<{ items: Item[] }>("/api/items"),
      api<{
        shift: { id: string } | null;
        cajaCents: number;
        reservaCents: number;
        expectedCents: number | null;
        unassignedCents: number;
        unassignedMovements: { id: string; postedAt: string; description: string; debit: number; credit: number; net: number }[];
      }>("/api/shifts/current"),
    ]);
    const sold = shift.shift
      ? await api<{ sales: Ticket[] }>("/api/sales?scope=shift")
      : { sales: [] as Ticket[] };
    setItems(stock.items.filter((item) => item.kind === "PRODUCTO" && item.active && !item.component));
    setShiftId(shift.shift?.id ?? null);
    setCajaCents(shift.cajaCents);
    setReservaCents(shift.reservaCents);
    setExpectedCents(shift.expectedCents);
    setUnassignedCents(shift.unassignedCents);
    setUnassignedMovements(shift.unassignedMovements);
    setTickets(sold.sales);
    if (!shift.shift) {
      clearOrder();
      setVoidsOpen(false);
    }
  }

  function clearOrder() {
    setCart({});
    setOrderOpen(false);
    setCustomer(null);
    setMemberStep(null);
  }

  function dismissTicket() {
    setTicket("");
    setLastSaleId(null);
    setUndoId(null);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  const voidableSales = useMemo(() => tickets.filter((sale) => sale.status === "PAID"), [tickets]);

  const total = useMemo(
    () =>
      Object.entries(cart).reduce((sum, [id, piecesCount]) => {
        const item = items.find((row) => row.id === id);
        return sum + (item ? sellPriceCents(item, channel) * piecesCount : 0);
      }, 0),
    [cart, items, channel],
  );
  const hasCart = useMemo(() => Object.values(cart).some((n) => n > 0), [cart]);

  useEffect(() => {
    if (!transferOpen || !shop.transferClabe || total <= 0) {
      setTransferQr("");
      setTransferUrl("");
      return;
    }
    api<{ qr: string; url: string }>(`/api/shop/spei-qr?totalCents=${total}`)
      .then((row) => {
        setTransferQr(row.qr);
        setTransferUrl(row.url);
      })
      .catch(() => {
        setTransferQr(shop.transferQr);
        setTransferUrl("");
      });
  }, [transferOpen, total, shop.transferClabe, shop.transferQr]);

  useEffect(() => {
    if (!transferOpen) {
      setPeyQr("");
      setPeyQrId("");
      setPeyLinkId("");
      setPeyLink("");
      setPeyPaid(false);
      setPeyReady(false);
      return;
    }
    api<{ configured: boolean }>("/api/pey/status")
      .then((row) => {
        setPeyReady(row.configured);
        setPayMode(row.configured ? "codi" : "spei");
      })
      .catch(() => setPeyReady(false));
  }, [transferOpen]);

  useEffect(() => {
    if (!peyQrId && !peyLinkId) return;
    const path = peyQrId ? `/api/pey/qr/${peyQrId}` : `/api/pey/link/${peyLinkId}`;
    const check = () => {
      api<{
        paid: boolean;
        sale?: {
          id: string;
          number: number;
          totalCents: number;
          discountCents: number;
          loyalty: { starsAdded: number; starsMonth: number; goal: number; gift: string | null } | null;
        } | null;
      }>(path)
        .then((row) => {
          if (!row.paid) return;
          setPeyPaid(true);
          if (row.sale && peySettledRef.current !== row.sale.id) {
            peySettledRef.current = row.sale.id;
            const who = customer?.displayName ?? "Cliente CiGo";
            const loyalty = row.sale.loyalty
              ? ` · ${row.sale.loyalty.starsMonth}/${row.sale.loyalty.goal} estrellas${row.sale.loyalty.gift ? ` · regalo: ${row.sale.loyalty.gift}` : ""}`
              : "";
            const discount = row.sale.discountCents ? ` · descuento ${money(row.sale.discountCents)}` : "";
            setCart({});
            setTicket(`Orden #${row.sale.number} de ${who} · ${money(row.sale.totalCents)}${discount}${loyalty}`);
            setLastSaleId(row.sale.id);
            setUndoId(null);
            setCustomer(null);
            setMemberStep(null);
            setOrderOpen(false);
            setTransferOpen(false);
            toast.ok(`Cobro registrado · orden #${row.sale.number}`);
            void load();
          }
        })
        .catch(() => undefined);
    };
    check();
    const timer = window.setInterval(check, 3000);
    return () => window.clearInterval(timer);
  }, [peyQrId, peyLinkId]);

  async function makePeyQr() {
    setPeyBusy(true);
    setPeyPaid(false);
    try {
      const row = await api<{ id: string; qr: string }>("/api/pey/qr", {
        method: "POST",
        body: JSON.stringify({ totalCents: total, shiftId }),
      });
      setPeyQr(row.qr);
      setPeyQrId(row.id);
      setPeyLinkId("");
      setPeyLink("");
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setPeyBusy(false);
    }
  }

  async function makePeyLink() {
    setPeyBusy(true);
    setPeyPaid(false);
    if (!withoutGps) setLocating(true);
    try {
      const gps = withoutGps ? null : await readGps();
      const row = await api<{ id: string; url: string }>("/api/pey/payment-link", {
        method: "POST",
        body: JSON.stringify({
          totalCents: total,
          shiftId,
          ...(customer
            ? {
                customerId: customer.id,
                channel,
                lines: Object.entries(cart).map(([itemId, piecesCount]) => ({
                  itemId,
                  qtyMilli: piecesCount * 1000,
                })),
                ...(gps
                  ? { latitude: gps.latitude, longitude: gps.longitude, accuracyMeters: gps.accuracyMeters }
                  : { withoutGps: true }),
              }
            : {}),
        }),
      });
      setPeyQr("");
      setPeyQrId("");
      setPeyLinkId(row.id);
      setPeyLink(row.url);
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setPeyBusy(false);
      setLocating(false);
    }
  }

  function switchPayMode(next: "spei" | "codi") {
    setPayMode(next);
    setPeyQr("");
    setPeyQrId("");
    setPeyLinkId("");
    setPeyLink("");
    setPeyPaid(false);
  }

  function openMemberFlow(step: "present" | "enroll") {
    setOrderOpen(false);
    setMemberStep(step);
  }

  function closeMemberFlow() {
    setMemberStep(null);
    if (hasCart) setOrderOpen(true);
  }

  const lines = useMemo(
    () =>
      Object.entries(cart).flatMap(([id, piecesCount]) => {
        const item = items.find((row) => row.id === id);
        if (!item || piecesCount <= 0) return [];
        return [{ item, piecesCount, lineCents: sellPriceCents(item, channel) * piecesCount }];
      }),
    [cart, items, channel],
  );
  const pieceCount = lines.reduce((sum, line) => sum + line.piecesCount, 0);
  let declaredFloatCents: number | null = null;
  try {
    declaredFloatCents = pesosToCents(floatPesos);
  } catch {
    declaredFloatCents = null;
  }
  let countedCents: number | null = null;
  try {
    countedCents = countPesos.trim() ? pesosToCents(countPesos) : null;
  } catch {
    countedCents = null;
  }
  const floatDiffers = declaredFloatCents !== null && declaredFloatCents !== cajaCents;

  function openShiftSheet() {
    if (!shiftId) {
      setFloatPesos(centsToPesos(Math.min(cajaCents, CASH_CUSHION_CENTS)));
      setConfirmFloat(false);
    }
    setShiftOpen(true);
  }

  async function openShift() {
    if (declaredFloatCents === null) {
      setError("El fondo no se pudo leer");
      return;
    }
    // El fondo debe ser el efectivo que realmente hay en caja; abrir no mete dinero.
    // Si difiere, se pide confirmación para no contabilizar un sobrante falso al cerrar.
    if (floatDiffers && !confirmFloat) {
      setConfirmFloat(true);
      return;
    }
    setError("");
    try {
      await api("/api/shifts/open", {
        method: "POST",
        body: JSON.stringify({ openingFloatCents: declaredFloatCents }),
      });
      await load();
      setShiftOpen(false);
      setConfirmFloat(false);
      toast.ok("Turno abierto");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se abrió el turno");
    }
  }

  async function closeShift() {
    if (!shiftId) return;
    setError("");
    if (!countPesos.trim()) {
      setError("Escribe el efectivo contado antes de cerrar el turno");
      return;
    }
    let counted = 0;
    try {
      counted = pesosToCents(countPesos);
    } catch (err) {
      setError(err instanceof Error ? err.message : "El conteo no se pudo leer");
      return;
    }
    if (counted !== (expectedCents ?? cajaCents) && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    try {
      const result = await api<{ expected: number; counted: number; difference: number }>("/api/shifts/close", {
        method: "POST",
        body: JSON.stringify({ shiftId, countedCents: counted }),
      });
      const gap =
        result.difference === 0
          ? "La cuenta y el conteo coinciden."
          : result.difference < 0
            ? `Se anotó un faltante de ${money(-result.difference)}.`
            : `Se anotó un sobrante de ${money(result.difference)}.`;
      const sweep =
        result.counted > CASH_CUSHION_CENTS
          ? ` Deja ${money(CASH_CUSHION_CENTS)} en caja y mueve ${money(result.counted - CASH_CUSHION_CENTS)} a la reserva.`
          : "";
      toast.ok(`Turno cerrado. Caja ${money(result.counted)}. ${gap}${sweep}`);
      setShiftId(null);
      setConfirmClose(false);
      setCountPesos("");
      setShiftOpen(false);
      clearOrder();
      dismissTicket();
      setVoidsOpen(false);
      setTickets([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se cerró el turno");
    }
  }

  function readGps() {
    return new Promise<{ latitude: number; longitude: number; accuracyMeters: number }>((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Este dispositivo no comparte su ubicación"));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) =>
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: Math.round(position.coords.accuracy),
          }),
        () => reject(new Error("Permite la ubicación: cada venta guarda el GPS de este dispositivo")),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
      );
    });
  }

  function chooseGps(next: boolean) {
    setWithoutGps(next);
    sessionStorage.setItem("irlandes-sin-gps", next ? "1" : "0");
  }

  function openCheckout() {
    if (!shiftId) {
      openShiftSheet();
      return;
    }
    setOrderOpen(true);
  }

  async function charge(payMethod: "CASH" | "CARD" | "TRANSFER", options?: { peyLinkId?: string }) {
    setError("");
    if (!shiftId) {
      openShiftSheet();
      return;
    }
    if (!withoutGps) setLocating(true);
    try {
      const gps = withoutGps ? null : await readGps();
      const result = await api<{
        id: string;
        number: number;
        totalCents: number;
        discountCents: number;
        latitude: number | null;
        longitude: number | null;
        locationNote: string | null;
        loyalty: { starsAdded: number; starsMonth: number; goal: number; gift: string | null } | null;
      }>("/api/sales", {
        method: "POST",
        body: JSON.stringify({
          payMethod,
          channel,
          customerId: customer?.id,
          ...(options?.peyLinkId ? { peyLinkId: options.peyLinkId } : {}),
          ...(gps
            ? { latitude: gps.latitude, longitude: gps.longitude, accuracyMeters: gps.accuracyMeters }
            : { withoutGps: true }),
          lines: Object.entries(cart).map(([itemId, piecesCount]) => ({
            itemId,
            qtyMilli: piecesCount * 1000,
          })),
        }),
      });
      setCart({});
      const who = customer?.displayName ?? "mostrador";
      const loyalty = result.loyalty
        ? ` · ${result.loyalty.starsMonth}/${result.loyalty.goal} estrellas${result.loyalty.gift ? ` · regalo: ${result.loyalty.gift}` : ""}`
        : "";
      const discount = result.discountCents ? ` · descuento ${money(result.discountCents)}` : "";
      const place =
        result.latitude != null && result.longitude != null
          ? ` · ${result.latitude.toFixed(5)}, ${result.longitude.toFixed(5)}`
          : result.locationNote
            ? ` · sin GPS, ${result.locationNote}`
            : "";
      setTicket(`Orden #${result.number} de ${who} · ${money(result.totalCents)}${discount}${loyalty}${place}`);
      setLastSaleId(result.id);
      setUndoId(null);
      setCustomer(null);
      setMemberStep(null);
      setOrderOpen(false);
      toast.ok(`Cobro registrado · orden #${result.number}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se cobró");
    } finally {
      setLocating(false);
    }
  }

  async function undoSale(id: string) {
    setError("");
    try {
      await api(`/api/sales/${id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: "Esta venta no se hizo" }),
      });
      if (lastSaleId === id) {
        setLastSaleId(null);
        setTicket("");
      }
      setUndoId(null);
      toast.ok("Esa venta quedó como si no se hubiera hecho.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo quitar la venta");
    }
  }

  return (
    <div className="flex h-[calc(100dvh-6rem)] flex-col pb-20 md:h-auto md:pb-0">
      <PageHeader
        title="Caja"
        subtitle={
          <>
            {actor?.displayName}
            {shiftId ? <span className="text-pine"> · Turno abierto</span> : <span className="text-brick"> · Sin turno</span>}
          </>
        }
        action={
          <div className="flex gap-1">
            <Button variant="secondary" className="px-3 py-1 text-xs" onClick={openShiftSheet}>
              Turno
            </Button>
            {shiftId && allowed(actor, "pos.void") ? (
              <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => setVoidsOpen(true)}>
                Anular{voidableSales.length ? ` (${voidableSales.length})` : ""}
              </Button>
            ) : null}
          </div>
        }
      />
      <Banner error={error} />
      {!shiftId ? (
        <div
          role="status"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          <span>
            Abre un turno para poder cobrar. Caja de cambio: {money(cajaCents)} · Reserva: {money(reservaCents)}.
          </span>
          <Button variant="secondary" className="px-3 py-1 text-xs" onClick={openShiftSheet}>
            Abrir turno
          </Button>
        </div>
      ) : null}

      {ticket ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#e7f2ea] px-3 py-2 text-sm text-pine">
          <p className="min-w-0 flex-1">{ticket}</p>
          <div className="flex shrink-0 gap-2">
            {lastSaleId && shiftId && allowed(actor, "pos.void") ? (
              <ConfirmAction
                idleLabel="No se hizo"
                confirmLabel="Sí, quitar"
                armed={undoId === lastSaleId}
                onArm={() => setUndoId(lastSaleId)}
                onConfirm={() => void undoSale(lastSaleId)}
              />
            ) : null}
            <Button variant="secondary" className="px-2 py-1 text-xs" onClick={dismissTicket}>
              Cerrar
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="overflow-hidden rounded-2xl bg-pine text-left text-[#f6f1e6]"
              onClick={() => setCart((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }))}
            >
              <ProductPhoto id={item.id} hasImage={item.hasImage} rev={item.imageRev} alt="" className="h-28 w-full object-cover" />
              <span className="block p-3">
                <span className="block font-medium">{item.name}</span>
                {item.eventOnly ? (
                  <span className="mt-1 inline-block rounded-full bg-[#f6d59a] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-pine uppercase">
                    Solo eventos
                  </span>
                ) : null}
                <span className="numeric mt-1 block text-[#f6d59a]">
                  {sellPriceCents(item) < item.priceCents ? (
                    <>
                      {money(sellPriceCents(item))}{" "}
                      <span className="text-xs text-[#f6f1e6]/80 line-through">{money(item.priceCents)}</span>
                    </>
                  ) : (
                    money(item.priceCents)
                  )}
                </span>
                <span className="block text-xs text-[#f6f1e6]/70">{qty(item.stockMilli)} disponibles</span>
              </span>
            </button>
          ))}
        </div>
        {items.length === 0 ? <EmptyState>No hay productos activos para cobrar.</EmptyState> : null}
      </div>

      <div className="fixed inset-x-0 bottom-14 z-20 border-t border-line bg-card/95 px-3 py-2 backdrop-blur md:bottom-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="min-w-0 flex-1 rounded-xl border border-pine/30 px-2 py-2 text-left text-sm"
            onClick={() => {
              setError("");
              setOrderOpen(true);
            }}
          >
            {customer ? customer.displayName : "Mostrador"}
            <span className="ml-2 text-xs text-ink/55">Membresía</span>
          </button>
          <Button
            variant="accent"
            className="numeric min-w-[8rem] px-4 py-3 font-display text-xl"
            disabled={pieceCount === 0}
            onClick={openCheckout}
          >
            {money(total)}
            <span className="block text-xs font-sans font-normal">
              {pieceCount === 0 ? "Orden vacía" : `${pieceCount} pza · Cobrar`}
            </span>
          </Button>
        </div>
      </div>

      {shiftOpen ? (
        <Sheet title={shiftId ? "Cerrar turno" : "Abrir turno"} onClose={() => setShiftOpen(false)}>
          {!shiftId ? (
            <>
              <label className="block text-sm">
                Fondo de cambio al abrir
                <input
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                  value={floatPesos}
                  onChange={(e) => {
                    setFloatPesos(e.target.value);
                    setConfirmFloat(false);
                  }}
                />
                <span className="mt-1 block text-xs text-ink/60">
                  Caja de cambio: {money(cajaCents)} · Reserva de insumos: {money(reservaCents)} (no se cuenta en el
                  turno).{" "}
                  <button
                    type="button"
                    className="text-pine underline"
                    onClick={() => {
                      setFloatPesos(centsToPesos(cajaCents));
                      setConfirmFloat(false);
                    }}
                  >
                    Usar caja de cambio
                  </button>
                </span>
                <span className="mt-1 block text-xs text-ink/50">
                  La caja puede abrir con {money(CASH_CUSHION_CENTS)} o menos. Abre con el efectivo que realmente hay.
                  Si hay más, primero mueve el excedente a la reserva de insumos.
                </span>
                {floatDiffers ? (
                  <span className="mt-1 block text-xs text-brick">
                    {declaredFloatCents! < cajaCents
                      ? `Hay ${money(cajaCents)} en caja de cambio. Para abrir con ${money(declaredFloatCents!)} sin arrastrar el excedente, mueve ${money(cajaCents - declaredFloatCents!)} a la reserva antes de abrir.`
                      : `El fondo declarado (${money(declaredFloatCents!)}) es mayor que la caja de cambio (${money(cajaCents)}).`}
                  </span>
                ) : null}
              </label>
              <CashOutsideShift
                cents={unassignedCents}
                movements={unassignedMovements}
                note="No están incluidos en el turno. Tómalos en cuenta al declarar el fondo inicial."
              />
              <Button variant="accent" className="mt-3 w-full" onClick={() => void openShift()}>
                {confirmFloat ? "Sí, abrir con este fondo" : floatDiffers ? "Abrir con otro fondo" : "Abrir turno"}
              </Button>
            </>
          ) : (
            <>
              <label className="block text-sm">
                Efectivo contado en la caja de cambio
                <input
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                  value={countPesos}
                  onChange={(e) => {
                    setCountPesos(e.target.value);
                    setConfirmClose(false);
                  }}
                />
                <span className="mt-1 block text-xs text-ink/60">
                  Esperado en caja de cambio: {money(expectedCents ?? cajaCents)} (fondo inicial + ventas en efectivo
                  del turno) · Reserva de insumos: {money(reservaCents)}.
                </span>
                {countedCents !== null && expectedCents !== null && countedCents !== expectedCents ? (
                  <span className="mt-1 block text-xs font-semibold text-brick">
                    {countedCents > expectedCents ? "Sobrante" : "Faltante"} de{" "}
                    {money(Math.abs(countedCents - expectedCents))}.
                  </span>
                ) : countedCents === null ? (
                  <span className="mt-1 block text-xs text-ink/50">
                    Escribe el efectivo que contaste para compararlo con el esperado.
                  </span>
                ) : null}
                {countedCents !== null && countedCents > CASH_CUSHION_CENTS ? (
                  <span className="mt-1 block text-xs text-ink/60">
                    Deja {money(CASH_CUSHION_CENTS)} en caja y mueve{" "}
                    {money(countedCents - CASH_CUSHION_CENTS)} a la reserva de insumos.
                  </span>
                ) : null}
              </label>
              <CashOutsideShift
                cents={unassignedCents}
                movements={unassignedMovements}
                note="No están incluidos en el esperado. Tómalos en cuenta al contar la caja."
              />
              <Button
                variant="secondary"
                className="mt-3 w-full"
                disabled={countedCents === null}
                onClick={() => void closeShift()}
              >
                {countedCents === null ? "Escribe el efectivo contado" : confirmClose ? "Sí, cerrar con este conteo" : "Cerrar turno"}
              </Button>
            </>
          )}
        </Sheet>
      ) : null}

      {voidsOpen ? (
        <Sheet
          title="Si una venta no se hizo"
          onClose={() => {
            setVoidsOpen(false);
            setUndoId(null);
          }}
        >
          <p className="text-sm text-ink/70">Solo ventas de este turno.</p>
          {voidableSales.length > 0 ? (
            <ul className="mt-3 divide-y divide-line">
              {voidableSales.map((sale) => (
                <li key={sale.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate">
                      #{sale.number} · {ticketLabel(sale)}
                    </p>
                    <p className="text-xs text-ink/55">
                      {PAY_NAME[sale.payMethod] ?? sale.payMethod} · {mexicoTime(sale.createdAt)} · <span className="numeric">{money(sale.totalCents)}</span>
                    </p>
                  </div>
                  <ConfirmAction
                    idleLabel="No se hizo"
                    confirmLabel="Sí, quitar"
                    armed={undoId === sale.id}
                    onArm={() => setUndoId(sale.id)}
                    onConfirm={() => void undoSale(sale.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>En este turno no hay ventas por quitar.</EmptyState>
          )}
        </Sheet>
      ) : null}

      {memberStep ? (
        <Sheet
          title={memberStep === "present" ? "Presentar credencial" : "Crear la credencial"}
          onClose={closeMemberFlow}
        >
          <OrderDesk
            mode={memberStep}
            onClose={closeMemberFlow}
            onCustomer={setCustomer}
            onError={setError}
          />
        </Sheet>
      ) : null}

      {orderOpen && !memberStep ? (
        <Sheet title="Cobrar orden" onClose={() => setOrderOpen(false)}>
          <p className="text-sm text-ink/70">{customer ? customer.displayName : "De mostrador"}</p>
          {!customer ? (
            <div className="mt-2 flex flex-wrap gap-1">
              <button
                type="button"
                className="min-h-9 rounded-full bg-pine px-4 py-1 text-sm text-white"
                onClick={() => openMemberFlow("present")}
              >
                Presentar
              </button>
              <button type="button" className="min-h-9 rounded-full border border-pine px-4 py-1 text-sm" onClick={() => openMemberFlow("enroll")}>
                Membresía
              </button>
              <button
                type="button"
                className="min-h-9 rounded-full border border-line px-4 py-1 text-sm"
                onClick={() => {
                  setError("");
                  signDid("customer", "paseo")
                    .then((proof) =>
                      api<{ customer: { id: string; displayName: string }; card: { stars: number; goal: number } }>(
                        "/api/loyalty/identify",
                        { method: "POST", body: JSON.stringify(proof) },
                      ),
                    )
                    .then((found) =>
                      setCustomer({
                        id: found.customer.id,
                        displayName: found.customer.displayName,
                        stars: found.card.stars,
                        goal: found.card.goal,
                      }),
                    )
                    .catch((err: Error) => setError(err.message));
                }}
              >
                Aura aquí
              </button>
            </div>
          ) : (
            <button type="button" className="mt-1 text-sm underline" onClick={() => setCustomer(null)}>
              Quitar cliente
            </button>
          )}
          <Banner error={error} />
          {lines.length === 0 ? (
            <EmptyState>Agrega productos en la rejilla.</EmptyState>
          ) : (
            <ul className="mt-3 space-y-2">
              {lines.map((line) => (
                <li key={line.item.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{line.item.name}</span>
                  <button
                    type="button"
                    aria-label={`Quitar una ${line.item.name}`}
                    className="h-9 w-9 rounded-full border border-line"
                    onClick={() => setCart((c) => ({ ...c, [line.item.id]: Math.max(0, line.piecesCount - 1) }))}
                  >
                    −
                  </button>
                  <span>{line.piecesCount}</span>
                  <button
                    type="button"
                    aria-label={`Agregar una ${line.item.name}`}
                    className="h-9 w-9 rounded-full border border-line"
                    onClick={() => setCart((c) => ({ ...c, [line.item.id]: line.piecesCount + 1 }))}
                  >
                    +
                  </button>
                  <span className="numeric text-copper">{money(line.lineCents)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="numeric mt-3 text-right font-display text-2xl text-copper">{money(total)}</p>
          <div className="mt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink/50">Canal de venta</p>
            <Segmented
              options={[
                { id: "RUTA", label: "Ruta y locales" },
                { id: "DOMICILIO", label: "Domicilio en radio" },
              ]}
              value={channel}
              onChange={(id) => setChannel(id as SalesChannel)}
            />
          </div>
          {shiftId ? (
            <label className="mt-2 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={withoutGps} onChange={(e) => chooseGps(e.target.checked)} />
              <span>Operar sin GPS</span>
            </label>
          ) : (
            <p className="mt-2 text-sm text-brick">Abre el turno para cobrar.</p>
          )}
          <div className="mt-3 grid gap-2">
            <Button
              variant="accent"
              disabled={!shiftId || total === 0 || locating}
              onClick={() => void charge("CASH")}
            >
              {locating ? "Ubicación…" : "Efectivo"}
            </Button>
            {shop.acceptCard ? (
              <Button
                variant="accent"
                disabled={!shiftId || total === 0 || locating}
                onClick={() => void charge("CARD")}
              >
                Tarjeta (terminal aparte)
              </Button>
            ) : null}
            <Button
              variant="secondary"
              disabled={!shiftId || total === 0 || locating}
              onClick={() => {
                setClabeCopied(false);
                setTransferOpen(true);
              }}
            >
              Transferencia
            </Button>
          </div>
        </Sheet>
      ) : null}

      {transferOpen ? (
        <Modal
          title={payMode === "codi" && peyReady ? "Transferencia CoDi" : "Transferencia SPEI"}
          onClose={() => setTransferOpen(false)}
        >
          <p className="mt-2 text-right font-display text-2xl text-copper">{money(total)}</p>
          {peyReady ? (
            <div className="mt-3">
              <Segmented
                options={[
                  { id: "codi", label: "CoDi (Pey)" },
                  { id: "spei", label: "SPEI / CLABE" },
                ]}
                value={payMode}
                onChange={(value) => switchPayMode(value as "spei" | "codi")}
              />
            </div>
          ) : null}
          {payMode === "codi" && peyReady ? (
            <>
              <p className="mt-3 text-sm text-ink/70">
                Genera un QR CoDi o un link de pago por <strong>{money(total)}</strong>. El cobro se confirma aquí por webhook; tú decides cuándo registrar la venta.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="primary" disabled={peyBusy || total <= 0 || locating} onClick={() => void makePeyQr()}>
                  {peyBusy ? "Generando…" : "Generar QR CoDi"}
                </Button>
                <Button variant="secondary" disabled={peyBusy || total <= 0 || locating} onClick={() => void makePeyLink()}>
                  {peyBusy ? "Creando…" : "Crear link de pago"}
                </Button>
              </div>
              {peyQr ? (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <img src={peyQr} alt="QR CoDi" className="h-52 w-52 rounded-2xl border border-line bg-white p-2" />
                  {peyPaid ? (
                    <Badge tone="ok">Pago CoDi confirmado</Badge>
                  ) : (
                    <p className="text-center text-xs text-ink/55">Esperando el pago… se confirmará solo.</p>
                  )}
                </div>
              ) : null}
              {peyLink ? (
                <div className="mt-3">
                  <a className="block text-sm text-pine underline" href={peyLink} target="_blank" rel="noreferrer">
                    Abrir link de pago
                  </a>
                  {peyPaid ? (
                    <Badge tone="ok">Pago con link confirmado</Badge>
                  ) : (
                    <p className="text-xs text-ink/55">Esperando el pago… se confirmará solo.</p>
                  )}
                </div>
              ) : null}
              <Button
                variant="primary"
                className="mt-4 w-full"
                disabled={locating}
                onClick={() => {
                  setTransferOpen(false);
                  void charge("TRANSFER", { peyLinkId: peyLinkId || undefined });
                }}
              >
                {locating ? "Ubicación…" : "Ya llegó el pago — registrar venta"}
              </Button>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm text-ink/70">
                El cliente escanea el QR: se abre una página para <strong>copiar la CLABE</strong> (la cámara no pega sola en el banco).
                Cuando veas el SPEI, registra la venta.
              </p>
              {shop.transferClabe ? (
                <>
                  {shop.transferBeneficiary ? (
                    <p className="mt-3 text-sm">
                      <span className="text-ink/55">Titular · </span>
                      {shop.transferBeneficiary}
                    </p>
                  ) : null}
                  <p className="mt-2 font-mono text-lg tracking-wide text-pine">
                    {shop.transferClabeFormatted || shop.transferClabe}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void navigator.clipboard.writeText(shop.transferClabe).then(() => {
                          setClabeCopied(true);
                          window.setTimeout(() => setClabeCopied(false), 1500);
                        });
                      }}
                    >
                      {clabeCopied ? "CLABE copiada" : "Copiar CLABE"}
                    </Button>
                  </div>
                  {transferQr ? (
                    <div className="mt-4 flex flex-col items-center gap-2">
                      <img src={transferQr} alt="QR para copiar CLABE" className="h-52 w-52 rounded-2xl border border-line bg-white p-2" />
                      <p className="text-center text-xs text-ink/55">
                        Incluye el monto {money(total)}. El cliente debe estar en la misma WiFi (en local) o usar el sitio público en producción.
                      </p>
                      {transferUrl ? (
                        <a className="text-xs text-pine underline" href={transferUrl} target="_blank" rel="noreferrer">
                          Abrir enlace de pago
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Aún no hay CLABE configurada. En <strong>Admin → El local</strong> guarda la CLABE interbancaria del negocio.
                </p>
              )}
              <Button
                variant="primary"
                className="mt-4 w-full"
                disabled={locating}
                onClick={() => {
                  setTransferOpen(false);
                  void charge("TRANSFER");
                }}
              >
                {locating ? "Ubicación…" : "Ya llegó el pago — registrar venta"}
              </Button>
            </>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
