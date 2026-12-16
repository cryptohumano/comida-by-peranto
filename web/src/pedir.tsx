import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "./api";
import { presentCredentialForLink, signDid } from "./aura";
import { itemPhoto } from "./catalog";
import { PageHeader } from "./components";
import { distanceMeters, formatDistance } from "../../src/domain/coverage.ts";
import { money } from "./format";
import { useSession } from "./session";
import { useShop } from "./shop";
import { useToast } from "./toast";
import {
  Banner,
  Modal,
  mexicoDateTime,
  mexicoDateTimeInput,
  mexicoInputToIso,
} from "./ui";

type MenuItem = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  deliveryPriceCents: number | null;
  uberPriceCents: number;
  seasonal: boolean;
  eventOnly: boolean;
  credentialPriceCents: number | null;
  credentialTeaserPriceCents: number | null;
  credentialLabel: string | null;
  credentialEligible: boolean;
  ratingCount: number;
  ratingAvg: number;
  hasImage: boolean;
  imageRev: number;
};

type CustomerAddress = {
  id: string;
  label: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
};

type BetaState = {
  consentEmail: boolean;
  consentWhatsapp: boolean;
  status: string;
  updatedAt: string;
};

type CheckoutData = {
  customer: { id: string; displayName: string; email: string | null; phone: string | null; did: string | null };
  addresses: CustomerAddress[];
  beta: BetaState | null;
  credentialSchemas: string[];
  coverage: {
    center: { lat: number; lng: number };
    radiusMeters: number;
    preview: boolean;
    uberEatsUrl: string;
    orderUrl: string;
  } | null;
};

type Service = {
  id: string;
  name: string;
  depositPct: number;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  pickupMinOrderCents: number;
  deliveryMinOrderCents: number;
  deliveryMinSuggested: boolean;
  deliveryFeeCents: number;
  freeDeliveryAboveCents: number;
  leadTimeMinutes: number;
  pickupSlotMinutes: number;
  deliverySlotMinutes: number;
  maxDaysAhead: number;
};

export type Catalog = {
  services: Service[];
  settings: { enabled: boolean; hoursEnabled: boolean; peyFeeCents: number; maxActive: number; maxPerDay: number };
  schedule: { enabled: boolean; openNow: boolean; nextOpenAt: string | null };
};

export type OrderRow = {
  id: string;
  number: number;
  status: string;
  serviceType: string;
  fulfillment: "DELIVERY" | "PICKUP";
  scheduledFor: string | null;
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

export type PendingOrderPayment = {
  id: string;
  kind: "DEPOSIT" | "BALANCE";
  amountCents: number;
  feeCents: number;
  url: string | null;
  qr: string | null;
  expiresAt: number | null;
};

export type OrderDetail = OrderRow & {
  customer: { id: string; name: string; email: string | null; phone: string | null };
  lines: { itemId: string; name: string; qtyMilli: number; unitPriceCents: number; totalCents: number; notes: string | null }[];
  payments: { id: string; kind: string; method: string; status: string; amountCents: number; feeCents: number }[];
  pendingPayments?: PendingOrderPayment[];
  charges: { id: string; amountCents: number; status: string; note: string | null }[];
  reviews?: { id: string; itemId: string; rating: number; comment: string; status: string; createdAt: string; updatedAt: string }[];
};

export const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Solicitud enviada",
  QUOTED: "Cotización lista",
  ACCEPTED: "Aceptada",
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

function itemPrice(item: MenuItem, fulfillment: "DELIVERY" | "PICKUP") {
  const channel =
    fulfillment === "DELIVERY" && item.deliveryPriceCents && item.deliveryPriceCents > 0
      ? item.deliveryPriceCents
      : item.priceCents;
  if (item.credentialEligible && item.credentialPriceCents != null) {
    return Math.min(channel, item.credentialPriceCents);
  }
  return channel;
}

const DAY_MS = 24 * 60 * 60_000;

/** Primera hora disponible, ya redondeada al siguiente bloque del servicio. */
function nextOrderSlot(service: Service | null, fulfillment: "DELIVERY" | "PICKUP", base = new Date()) {
  const leadMinutes = service?.leadTimeMinutes ?? 30;
  const slotMinutes = Math.max(
    5,
    fulfillment === "DELIVERY" ? service?.deliverySlotMinutes ?? 30 : service?.pickupSlotMinutes ?? 15,
  );
  const earliest = new Date(base.getTime() + leadMinutes * 60_000);
  const offsetMs = -6 * 60 * 60_000;
  const localMs = earliest.getTime() - offsetMs;
  const slotMs = slotMinutes * 60_000;
  return new Date(Math.ceil(localMs / slotMs) * slotMs + offsetMs);
}

function latestOrderTime(service: Service | null, base = new Date()) {
  return new Date(base.getTime() + (service?.maxDaysAhead ?? 3) * DAY_MS);
}

export function countdownLabel(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function PedirPage() {
  const { actor, refresh } = useSession();
  const { shop } = useShop();
  const toast = useToast();
  const [search, setSearch] = useSearchParams();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [checkout, setCheckout] = useState<CheckoutData | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [activeOrder, setActiveOrder] = useState<OrderDetail | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [serviceType, setServiceType] = useState("NORMAL");
  const [fulfillment, setFulfillment] = useState<"DELIVERY" | "PICKUP">("DELIVERY");
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [addressLabel, setAddressLabel] = useState("Casa");
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationState, setLocationState] = useState("");
  const [mapsLink, setMapsLink] = useState("");
  const [mapsNote, setMapsNote] = useState("");
  const [mapsBusy, setMapsBusy] = useState(false);
  const [linkCoords, setLinkCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [addressChecks, setAddressChecks] = useState<
    Record<string, { status: "checking" | "ok" | "far" | "error"; message?: string }>
  >({});
  const [deletingAddressId, setDeletingAddressId] = useState("");
  const [devicePoint, setDevicePoint] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [scheduledFor, setScheduledFor] = useState(() => mexicoDateTimeInput(new Date(Date.now() + 60 * 60_000)));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [didBusy, setDidBusy] = useState(false);
  const [didHint, setDidHint] = useState("");
  const [betaOpen, setBetaOpen] = useState(false);
  const [betaBusy, setBetaBusy] = useState(false);
  const [consentEmail, setConsentEmail] = useState(false);
  const [consentWhatsapp, setConsentWhatsapp] = useState(false);
  const [cancel, setCancel] = useState<{ order: OrderDetail; reason: string } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<OrderDetail["lines"][number] | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [payment, setPayment] = useState<{ kind: "DEPOSIT" | "BALANCE" } | null>(null);
  const [payQr, setPayQr] = useState<string | null>(null);
  const [payQrExpiresAt, setPayQrExpiresAt] = useState<number | null>(null);
  const [payLink, setPayLink] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState("");
  const [payError, setPayError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const service = catalog?.services.find((row) => row.id === serviceType) ?? catalog?.services[0] ?? null;
  const orderedServices = useMemo(() => {
    const rank = (id: string) => (id === "NORMAL" ? 0 : id === "EVENT" ? 2 : 1);
    return [...(catalog?.services ?? [])].sort((a, b) => rank(a.id) - rank(b.id));
  }, [catalog?.services]);
  const hasMemberCredential = checkout?.credentialSchemas?.includes("peranto:Member:v1") ?? false;

  async function load() {
    const [menu, config, mine, profile] = await Promise.all([
      api<{ items: MenuItem[] }>("/api/menu"),
      api<Catalog>("/api/orders/catalog"),
      api<{ orders: OrderRow[] }>("/api/orders/mine"),
      api<CheckoutData>("/api/me/checkout").catch(() => null),
    ]);
    setItems(menu.items.filter((item) => item.priceCents > 0));
    setCatalog(config);
    setOrders(mine.orders);
    if (profile) {
      setCheckout(profile);
      setPhone((current) => current || profile.customer.phone || "");
      setEmail((current) => current || profile.customer.email || "");
      setConsentEmail(Boolean(profile.beta?.consentEmail));
      setConsentWhatsapp(Boolean(profile.beta?.consentWhatsapp));
      setSelectedAddressId((current) => {
        if (current && profile.addresses.some((row) => row.id === current)) return current;
        const preferred = profile.addresses.find((row) => row.isDefault) ?? profile.addresses[0];
        return preferred?.id ?? "";
      });
    }
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      api<Catalog>("/api/orders/catalog")
        .then(setCatalog)
        .catch(() => undefined);
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  async function openOrder(orderId: string) {
    try {
      const detail = await api<OrderDetail>(`/api/orders/${orderId}`);
      setActiveOrder(detail);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir el pedido");
    }
  }

  useEffect(() => {
    const orderId = search.get("order");
    if (!orderId) return;
    void openOrder(orderId);
    setSearch({}, { replace: true });
  }, [search, setSearch]);

  function openReview(line: OrderDetail["lines"][number]) {
    const existing = activeOrder?.reviews?.find((review) => review.itemId === line.itemId);
    setReviewRating(existing?.rating ?? 5);
    setReviewComment(existing?.comment ?? "");
    setReviewTarget(line);
  }

  async function submitReview() {
    if (!activeOrder || !reviewTarget) return;
    setReviewBusy(true);
    try {
      const result = await api<{
        review: { id: string; itemId: string; rating: number; comment: string; status: string; createdAt: string; updatedAt: string };
      }>(`/api/orders/${activeOrder.id}/items/${reviewTarget.itemId}/review`, {
        method: "POST",
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setActiveOrder((current) =>
        current
          ? {
              ...current,
              reviews: [...(current.reviews ?? []).filter((row) => row.itemId !== result.review.itemId), result.review],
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

  useEffect(() => {
    if (!activeOrder) return;
    const timer = setInterval(() => {
      api<OrderDetail>(`/api/orders/${activeOrder.id}`)
        .then((detail) => {
          setActiveOrder(detail);
          setOrders((current) => current.map((row) => (row.id === detail.id ? detail : row)));
        })
        .catch(() => undefined);
    }, 5_000);
    return () => clearInterval(timer);
  }, [activeOrder?.id]);

  useEffect(() => {
    if (!service) return;
    const schedule = catalog?.schedule;
    const base =
      schedule?.enabled && !schedule.openNow && schedule.nextOpenAt ? new Date(schedule.nextOpenAt) : new Date();
    setScheduledFor(mexicoDateTimeInput(nextOrderSlot(service, fulfillment, base)));
  }, [
    serviceType,
    fulfillment,
    service?.leadTimeMinutes,
    service?.pickupSlotMinutes,
    service?.deliverySlotMinutes,
    catalog?.schedule?.enabled,
    catalog?.schedule?.openNow,
    catalog?.schedule?.nextOpenAt,
  ]);

  const schedule = catalog?.schedule;
  const ordersClosed = Boolean(schedule?.enabled && !schedule.openNow);
  const slotBase =
    schedule?.enabled && !schedule.openNow && schedule.nextOpenAt ? new Date(schedule.nextOpenAt) : new Date();
  const earliestSlot = service ? nextOrderSlot(service, fulfillment, slotBase) : null;
  const latestSlot = service ? latestOrderTime(service) : null;
  const qrSecondsLeft = payQrExpiresAt === null ? null : Math.max(0, Math.ceil((payQrExpiresAt - nowMs) / 1_000));
  const qrExpired = qrSecondsLeft !== null && qrSecondsLeft <= 0;
  const dueSecondsLeft = activeOrder?.paymentDueAt
    ? Math.max(0, Math.ceil((new Date(activeOrder.paymentDueAt).getTime() - nowMs) / 1_000))
    : null;
  const payShareText =
    activeOrder && payLink
      ? `Hola, ¿me ayudas a pagar mi pedido #${activeOrder.number} de ${shop.name}? Total: ${money(activeOrder.pendingCents)}. Link: ${payLink}`
      : "";
  const payShareHref = payShareText ? `https://wa.me/?text=${encodeURIComponent(payShareText)}` : null;
  const activeOrdersCount = orders.filter(
    (order) => !["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(order.status),
  ).length;

  const cartLines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([itemId, qty]) => {
          const item = items.find((row) => row.id === itemId);
          return item ? { item, qty } : null;
        })
        .filter((row): row is { item: MenuItem; qty: number } => Boolean(row)),
    [cart, items],
  );
  const subtotalCents = cartLines.reduce((sum, line) => sum + itemPrice(line.item, fulfillment) * line.qty, 0);
  const serviceFeeCents =
    fulfillment === "DELIVERY" &&
    subtotalCents > 0 &&
    service &&
    subtotalCents < service.freeDeliveryAboveCents
      ? service.deliveryFeeCents
      : 0;
  const totalCents = subtotalCents + serviceFeeCents;
  const minCents =
    fulfillment === "DELIVERY" ? service?.deliveryMinOrderCents ?? 0 : service?.pickupMinOrderCents ?? 0;
  const minSuggested = fulfillment === "DELIVERY" && Boolean(service?.deliveryMinSuggested);
  const belowMin = subtotalCents > 0 && subtotalCents < minCents;
  const coverage = checkout?.coverage ?? null;
  const selectedAddress =
    checkout?.addresses.find((row) => row.id === selectedAddressId) ?? null;

  function zoneOf(latitude: number | null, longitude: number | null) {
    if (!coverage || latitude == null || longitude == null) return null;
    const distance = distanceMeters(
      { lat: latitude, lng: longitude },
      coverage.center,
    );
    return { inside: distance <= coverage.radiusMeters, distance };
  }

  const selectedZone = selectedAddress
    ? zoneOf(selectedAddress.latitude, selectedAddress.longitude)
    : null;
  const newZone = coords ? zoneOf(coords.lat, coords.lng) : null;
  const sortedAddresses = useMemo(
    () =>
      [...(checkout?.addresses ?? [])].sort((left, right) => {
        const leftZone = zoneOf(left.latitude, left.longitude);
        const rightZone = zoneOf(right.latitude, right.longitude);
        if (Boolean(leftZone?.inside) !== Boolean(rightZone?.inside)) return leftZone?.inside ? -1 : 1;
        if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
        return left.label.localeCompare(right.label, "es");
      }),
    [checkout?.addresses, coverage],
  );

  useEffect(() => {
    if (fulfillment !== "DELIVERY" || !sortedAddresses.length) return;
    const current = sortedAddresses.find((row) => row.id === selectedAddressId);
    if (current && (!coverage || zoneOf(current.latitude, current.longitude)?.inside)) return;
    const inside = sortedAddresses.find((row) => zoneOf(row.latitude, row.longitude)?.inside);
    if (inside && inside.id !== selectedAddressId) setSelectedAddressId(inside.id);
  }, [fulfillment, sortedAddresses, selectedAddressId, coverage]);

  async function linkDid() {
    setDidBusy(true);
    setDidHint("");
    try {
      const proof = await signDid("link", "paseo", setDidHint);
      await api("/api/auth/did/link", { method: "POST", body: JSON.stringify(proof) });
      await refresh();
      await load();
      toast.ok("DID vinculado a tu cuenta");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo vincular el DID";
      setError(message);
      toast.bad(message);
    } finally {
      setDidBusy(false);
    }
  }

  async function linkCigo() {
    setDidBusy(true);
    setDidHint("");
    try {
      const proof = await presentCredentialForLink(setDidHint);
      await api("/api/auth/did/link", { method: "POST", body: JSON.stringify(proof) });
      await refresh();
      await load();
      toast.ok("Credencial CiGo vinculada a tu cuenta");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo vincular CiGo";
      setError(message);
      toast.bad(message);
    } finally {
      setDidBusy(false);
    }
  }

  async function registerBeta() {
    setBetaBusy(true);
    setDidHint("");
    try {
      const result = await api<{ beta: BetaState }>("/api/me/beta-interest", {
        method: "POST",
        body: JSON.stringify({ email: email.trim() || undefined, phone: phone.trim() || undefined, consentEmail, consentWhatsapp }),
      });
      setCheckout((current) => (current ? { ...current, beta: result.beta } : current));
      setBetaOpen(false);
      toast.ok("Estás en la lista de la beta de CiGo");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar tu interés";
      setError(message);
      toast.bad(message);
    } finally {
      setBetaBusy(false);
    }
  }

  async function leaveBeta() {
    setBetaBusy(true);
    setDidHint("");
    try {
      const result = await api<{ beta: BetaState }>("/api/me/beta-interest", {
        method: "POST",
        body: JSON.stringify({
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
          consentEmail: false,
          consentWhatsapp: false,
        }),
      });
      setCheckout((current) => (current ? { ...current, beta: result.beta } : current));
      setConsentEmail(false);
      setConsentWhatsapp(false);
      toast.ok("Saliste de la lista de la beta");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo actualizar tu consentimiento";
      setError(message);
      toast.bad(message);
    } finally {
      setBetaBusy(false);
    }
  }

  async function saveNewAddress() {
    if (!address.trim()) throw new Error("Escribe la dirección");
    if (fulfillment === "DELIVERY" && !coords) {
      throw new Error("Usa tu ubicación para validar la zona de entrega");
    }
    if (fulfillment === "DELIVERY" && coverage && (!newZone || !newZone.inside)) {
      throw new Error("Esa ubicación está fuera de la zona de entrega");
    }
    const result = await api<{ address: CustomerAddress }>("/api/me/addresses", {
      method: "POST",
      body: JSON.stringify({
        label: addressLabel.trim() || "Casa",
        address: address.trim(),
        ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
        isDefault: false,
      }),
    });
    setCheckout((current) =>
      current ? { ...current, addresses: [...current.addresses, result.address] } : current,
    );
    setSelectedAddressId(result.address.id);
    setShowNewAddress(false);
    setAddress("");
    setCoords(null);
    setLocationState("");
    setMapsLink("");
    setMapsNote("");
    setLinkCoords(null);
    return result.address;
  }

  async function saveNewAddressFromForm() {
    try {
      await saveNewAddress();
      toast.ok("Dirección guardada");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se guardó la dirección";
      setError(message);
      toast.bad(message);
    }
  }

  async function ensureCustomer() {
    if (!phone.trim() || !email.trim()) {
      throw new Error("Agrega tu WhatsApp y tu correo para poder avisarte");
    }
    const changed =
      phone.trim() !== (checkout?.customer.phone ?? "") ||
      email.trim().toLowerCase() !== (checkout?.customer.email ?? "").toLowerCase();
    if (!changed) return;
    await api("/api/me/checkout", {
      method: "PUT",
      body: JSON.stringify({ phone: phone.trim(), email: email.trim() }),
    });
    setCheckout((current) =>
      current
        ? {
            ...current,
            customer: {
              ...current.customer,
              phone: phone.trim(),
              email: email.trim().toLowerCase(),
            },
          }
        : current,
    );
    await refresh();
  }

  async function ensureDeliveryAddress() {
    if (fulfillment !== "DELIVERY") return null;
    if (showNewAddress || (!selectedAddress && address.trim())) {
      return saveNewAddress();
    }
    if (!selectedAddress) throw new Error("Elige o agrega una dirección de entrega");
    void validateSavedAddress(selectedAddress);
    if (selectedAddress.latitude == null || selectedAddress.longitude == null) {
      throw new Error("Esa dirección no tiene ubicación; agrega una con 'Usar mi ubicación'");
    }
    if (coverage && (!selectedZone || !selectedZone.inside)) {
      throw new Error("Esa dirección está fuera de la zona de entrega; elige otra o recoge en el puesto");
    }
    return selectedAddress;
  }

  function add(itemId: string, delta: number) {
    const item = items.find((row) => row.id === itemId);
    if (delta > 0 && item?.eventOnly && serviceType !== "EVENT") {
      setError(`${item.name} es solo para eventos. Cambia el tipo a Evento para cotizarlo.`);
      return;
    }
    setError("");
    setCart((current) => {
      const next = Math.max(0, (current[itemId] ?? 0) + delta);
      return { ...current, [itemId]: next };
    });
  }

  function changeService(next: string) {
    setError("");
    if (next === "EVENT" && !catalog?.services.some((row) => row.id === "EVENT")) {
      toast.bad("El servicio de eventos no está activo");
      return;
    }
    if (next !== "EVENT") {
      const blocked = items.filter((item) => item.eventOnly && (cart[item.id] ?? 0) > 0);
      if (blocked.length) {
        setCart((current) => {
          const copy = { ...current };
          for (const item of blocked) delete copy[item.id];
          return copy;
        });
        toast.bad("Quité los productos solo para eventos del carrito");
      }
    }
    setServiceType(next);
  }

  function rememberDevice(position: GeolocationPosition) {
    setDevicePoint({
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
    });
  }

  function locate() {
    if (linkCoords) {
      validateLinkGps(linkCoords);
      setMapsNote("Estás usando la ubicación del link. Para usar tu ubicación actual, pulsa «Usar mi ubicación en su lugar».");
      return;
    }
    if (!navigator.geolocation) {
      setError("Este dispositivo no tiene ubicación");
      return;
    }
    setLocationState("Ubicando…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevice(position);
        setCoords({ lat: position.coords.latitude, lng: position.coords.longitude });
        setLocationState(
          `${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)} · precisión ${Math.round(position.coords.accuracy)} m`,
        );
      },
      (err) => {
        setLocationState("");
        setError(err.message || "No se pudo obtener la ubicación");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function replaceLinkWithGps() {
    if (!navigator.geolocation) {
      setError("Este dispositivo no tiene ubicación");
      return;
    }
    setMapsNote("Ubicando…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevice(position);
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        setCoords(point);
        setLinkCoords(null);
        setMapsLink("");
        setLocationState(
          `GPS: ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} · precisión ${Math.round(position.coords.accuracy)} m`,
        );
        setMapsNote("Usando tu ubicación actual. Actualizando la dirección…");
        api<{ address: string | null }>("/api/me/addresses/reverse", {
          method: "POST",
          body: JSON.stringify({ latitude: point.lat, longitude: point.lng }),
        })
          .then((data) => {
            if (data.address) setAddress(data.address);
            else setAddress("");
            setMapsNote("Usando tu ubicación actual. Revisa que la dirección coincida.");
          })
          .catch(() => {
            setAddress("");
            setMapsNote("Usando tu ubicación actual. Escribe la dirección o una referencia.");
          });
      },
      (err) => {
        setMapsNote("");
        setError(err.message || "No se pudo obtener la ubicación");
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  function validateSavedAddress(row: CustomerAddress) {
    if (row.latitude == null || row.longitude == null) {
      setAddressChecks((current) => ({
        ...current,
        [row.id]: { status: "error", message: "Esa dirección no tiene ubicación." },
      }));
      return;
    }
    if (!navigator.geolocation) {
      setAddressChecks((current) => ({
        ...current,
        [row.id]: { status: "error", message: "Este dispositivo no comparte GPS." },
      }));
      return;
    }
    setAddressChecks((current) => ({ ...current, [row.id]: { status: "checking" } }));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevice(position);
        const device = { lat: position.coords.latitude, lng: position.coords.longitude };
        const distance = distanceMeters(device, { lat: row.latitude!, lng: row.longitude! });
        const tolerance = Math.max(300, position.coords.accuracy * 2);
        setAddressChecks((current) => ({
          ...current,
          [row.id]:
            distance > tolerance
              ? {
                  status: "far",
                  message: `Está a ${formatDistance(distance)} de tu ubicación actual. El equipo confirmará la dirección.`,
                }
              : {
                  status: "ok",
                  message: `Validada con tu GPS · diferencia ${formatDistance(distance)}.`,
                },
        }));
      },
      () =>
        setAddressChecks((current) => ({
          ...current,
          [row.id]: { status: "error", message: "No pudimos validar con tu GPS." },
        })),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  async function deleteAddress(row: CustomerAddress) {
    if (!window.confirm(`¿Eliminar la dirección "${row.label}"?`)) return;
    setDeletingAddressId(row.id);
    try {
      await api(`/api/me/addresses/${row.id}`, { method: "DELETE" });
      setAddressChecks((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      await load();
      toast.ok("Dirección eliminada");
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo eliminar la dirección";
      setError(message);
      toast.bad(message);
    } finally {
      setDeletingAddressId("");
    }
  }

  function validateLinkGps(point: { lat: number; lng: number }) {
    if (!navigator.geolocation) {
      setMapsNote("Link leído. Este dispositivo no comparte GPS; el equipo confirmará la dirección.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevice(position);
        const device = { lat: position.coords.latitude, lng: position.coords.longitude };
        const distance = distanceMeters(device, point);
        const tolerance = Math.max(300, position.coords.accuracy * 2);
        setMapsNote(
          distance > tolerance
            ? `El link está a ${formatDistance(distance)} de tu ubicación actual. Si es otra dirección, el equipo la confirmará.`
            : `Link validado con tu GPS · diferencia ${formatDistance(distance)}.`,
        );
      },
      () => setMapsNote("Link leído. No pudimos validar con tu GPS; el equipo confirmará la dirección."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  function useDeviceForLink() {
    if (!navigator.geolocation) {
      setMapsNote("Link leído. Escribe la dirección y usa tu ubicación si puedes.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        rememberDevice(position);
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        setCoords(point);
        setLinkCoords(null);
        setLocationState(
          `GPS: ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)} · precisión ${Math.round(position.coords.accuracy)} m`,
        );
        setMapsNote("Usamos tu GPS actual y la dirección del link. Revisa que coincidan.");
      },
      () => setMapsNote("No pudimos leer tu GPS. Revisa la dirección manualmente."),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  async function useMapsLink() {
    const value = mapsLink.trim();
    if (!value) return;
    setMapsBusy(true);
    setMapsNote("");
    setError("");
    try {
      const data = await api<{ latitude?: number; longitude?: number; address: string | null }>(
        "/api/me/addresses/parse-link",
        { method: "POST", body: JSON.stringify({ url: value }) },
      );
      if (data.address) setAddress(data.address);
      if (data.latitude != null && data.longitude != null) {
        const point = { lat: data.latitude, lng: data.longitude };
        setCoords(point);
        setLinkCoords(point);
        setLocationState(`Link: ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`);
        setMapsNote("Link leído. Validando con tu GPS…");
        validateLinkGps(point);
      } else {
        setMapsNote("Link leído. Usando tu GPS para validar la zona…");
        useDeviceForLink();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "No pude leer el link";
      setError(message);
      setMapsNote(message);
    } finally {
      setMapsBusy(false);
    }
  }

  async function submit() {
    setError("");
    if (schedule?.enabled && !schedule.openNow) {
      setError(
        schedule.nextOpenAt
          ? `La tienda en línea está cerrada. Abre ${mexicoDateTime(schedule.nextOpenAt)}.`
          : "La tienda en línea está cerrada en este momento.",
      );
      return;
    }
    if (subtotalCents > 0 && subtotalCents < minCents && !minSuggested) {
      setError(`El mínimo de entrega es ${money(minCents)}. Agrega más productos o cambia a recoger.`);
      return;
    }
    if (!cartLines.length) {
      setError("Agrega al menos un producto");
      return;
    }
    const eventOnlyLine = cartLines.find((line) => line.item.eventOnly && serviceType !== "EVENT");
    if (eventOnlyLine) {
      setError(`${eventOnlyLine.item.name} es solo para eventos. Cambia el tipo a Evento para cotizarlo.`);
      return;
    }
    let delivery: CustomerAddress | null = null;
    try {
      await ensureCustomer();
      delivery = await ensureDeliveryAddress();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falta completar tus datos";
      setError(message);
      toast.bad(message);
      return;
    }
    let chosen: Date;
    try {
      chosen = new Date(mexicoInputToIso(scheduledFor));
    } catch {
      setError("Elige una hora válida");
      return;
    }
    const base =
      schedule?.enabled && !schedule.openNow && schedule.nextOpenAt ? new Date(schedule.nextOpenAt) : new Date();
    const earliest = nextOrderSlot(service, fulfillment, base);
    if (chosen.getTime() < earliest.getTime()) chosen = earliest;
    const latest = latestOrderTime(service);
    if (chosen.getTime() > latest.getTime()) chosen = latest;
    const adjusted = mexicoDateTimeInput(chosen) !== scheduledFor;
    if (adjusted) setScheduledFor(mexicoDateTimeInput(chosen));

    setBusy("submit");
    try {
      const result = await api<{ id: string }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          serviceType,
          fulfillment,
          lines: cartLines.map((line) => ({ itemId: line.item.id, qtyMilli: line.qty * 1000 })),
          scheduledFor: chosen.toISOString(),
          deliveryAddress: delivery?.address ?? "",
          ...(delivery && delivery.latitude != null && delivery.longitude != null
            ? { latitude: delivery.latitude, longitude: delivery.longitude }
            : {}),
          ...(delivery && devicePoint
            ? {
                deviceLatitude: devicePoint.lat,
                deviceLongitude: devicePoint.lng,
                deviceAccuracyMeters: Math.round(devicePoint.accuracy),
              }
            : {}),
          notes: notes.trim(),
        }),
      });
      setCart({});
      setNotes("");
      toast.ok(
        adjusted
          ? `Hora ajustada a ${mexicoDateTime(chosen.toISOString())}. Solicitud enviada.`
          : "Solicitud enviada. El operador te confirmará el tiempo.",
      );
      await load();
      await openOrder(result.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo enviar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  async function acceptQuote() {
    if (!activeOrder) return;
    setBusy("accept");
    try {
      const detail = await api<OrderDetail>(`/api/orders/${activeOrder.id}/accept`, { method: "POST" });
      setActiveOrder(detail);
      setOrders((current) => current.map((row) => (row.id === detail.id ? detail : row)));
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
    const pending = activeOrder?.pendingPayments?.find((row) => row.kind === kind && (row.url || row.qr));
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

  useEffect(() => {
    if (!payment) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [payment]);

  async function createPaymentLink(openPage = true) {
    if (!activeOrder || !payment) return;
    setPayBusy("link");
    setPayError("");
    try {
      const result = await api<{ url: string }>(`/api/orders/${activeOrder.id}/payment-link`, {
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
    if (!activeOrder || !payment) return;
    setPayBusy("qr");
    setPayError("");
    try {
      const result = await api<{ qr: string; expiresIn?: number }>(
        `/api/orders/${activeOrder.id}/payment-qr`,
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
    if (!payment || !payQr || !activeOrder) return;
    const timer = setInterval(() => {
      api<OrderDetail>(`/api/orders/${activeOrder.id}`)
        .then((detail) => {
          setActiveOrder(detail);
          setOrders((current) => current.map((row) => (row.id === detail.id ? detail : row)));
          if (detail.paidCents > activeOrder.paidCents) {
            toast.ok("Pago recibido");
            setPayment(null);
            setPayQr(null);
            return;
          }
          const pending = detail.pendingPayments?.find(
            (row) => row.kind === payment.kind && (row.url || row.qr),
          );
          if (pending) {
            setPayLink(pending.url);
            setPayQr(pending.qr);
            setPayQrExpiresAt(pending.expiresAt);
          }
        })
        .catch(() => undefined);
    }, 3_000);
    return () => clearInterval(timer);
  }, [payment?.kind, activeOrder?.paidCents, activeOrder?.id]);

  async function sendCancel() {
    if (!cancel) return;
    if (!cancel.reason.trim()) {
      setError("Escribe el motivo");
      return;
    }
    setBusy("cancel");
    try {
      const result = await api<{ refundCents: number; retainCents: number; chargeCents: number }>(
        `/api/orders/${cancel.order.id}/cancel`,
        {
          method: "POST",
          body: JSON.stringify({ reason: cancel.reason.trim() }),
        },
      );
      const message =
        result.chargeCents > 0
          ? `Cancelado. Queda un cargo pendiente de ${money(result.chargeCents)}.`
          : result.refundCents > 0
            ? `Cancelado. Reembolso de ${money(result.refundCents)}.`
            : "Pedido cancelado.";
      toast.ok(message);
      setCancel(null);
      await load();
      if (activeOrder) await openOrder(activeOrder.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo cancelar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy("");
    }
  }

  if (!actor) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <PageHeader title="Pedir en línea" subtitle="Entra con tu cuenta para armar tu pedido." />
        <Link className="inline-flex rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white" to="/login">
          Entrar
        </Link>
      </div>
    );
  }
  if (actor.role !== "CLIENTE") {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <PageHeader title="Pedidos en línea" subtitle="Esta sección es para clientes." />
        <Link className="text-pine underline" to="/menu">Ver el menú</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3 pt-3 pb-28 lg:pb-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.18em] text-copper uppercase">Tienda en línea</p>
          <h1 className="type-h1 mt-1 text-pine">Arma tu pedido</h1>
          <p className="mt-1 text-sm text-ink/60">Elige, revisa y te confirmamos por WhatsApp.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/menu" className="rounded-full border border-line px-4 py-2 text-sm text-ink/60">
            Ver menú
          </Link>
          <Link
            to="/mis-pedidos"
            className="relative rounded-full border border-line px-4 py-2 text-sm text-ink/60"
          >
            Mis pedidos
            {activeOrdersCount > 0 ? (
              <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-copper px-1 text-[10px] font-bold text-white">
                {activeOrdersCount}
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            className="relative rounded-full border border-line px-4 py-2 text-sm text-ink/60"
            onClick={() =>
              document.getElementById("checkout-summary")?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            Carrito
            {cartLines.length > 0 ? (
              <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-pine px-1 text-[10px] font-bold text-white">
                {cartLines.length}
              </span>
            ) : null}
          </button>
          <Link to="/perfil" className="rounded-full border border-line px-4 py-2 text-sm text-ink/60">
            Mi perfil
          </Link>
        </div>
      </header>
      <Banner error={error} />
      {ordersClosed ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">La tienda en línea está cerrada.</p>
          <p className="mt-1">
            {schedule?.nextOpenAt
              ? `Abre ${mexicoDateTime(schedule.nextOpenAt)}.`
              : "Consulta el horario más tarde."}
          </p>
        </div>
      ) : null}

      {!catalog?.settings.enabled ? (
        <div className="rounded-2xl border border-line bg-card p-6 text-sm text-ink/65">
          Los pedidos en línea todavía no están activos. Puedes ver el menú y pedir en el puesto.
        </div>
      ) : (
        <>
          <section className="rounded-3xl border-2 border-pine/20 bg-card p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">
                  01 / Cómo lo quieres
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-ink">
                  Elige la entrega y el tipo de pedido
                </h2>
              </div>
              <span className="rounded-full bg-paper px-3 py-1 text-[11px] font-semibold text-ink/60">
                Anticipo {service?.depositPct ?? 0}% · mínimo {minSuggested ? "sugerido " : ""}
                {money(minCents)}
              </span>
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.12em] text-ink/40 uppercase">
                  Entrega o recoger
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {service?.deliveryEnabled ? (
                    <button
                      type="button"
                      aria-pressed={fulfillment === "DELIVERY"}
                      className={`relative rounded-2xl border-2 p-4 text-left transition ${
                        fulfillment === "DELIVERY"
                          ? "border-pine bg-[#f3f8f5] ring-2 ring-pine/15"
                          : "border-line bg-paper hover:border-pine/40"
                      }`}
                      onClick={() => setFulfillment("DELIVERY")}
                    >
                      <span className="text-2xl" aria-hidden>
                        🛵
                      </span>
                      <span className="mt-2 block text-sm font-semibold text-ink">Entrega</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-ink/55">
                        {service.deliveryFeeCents > 0
                          ? `Envío ${money(service.deliveryFeeCents)} · gratis desde ${money(service.freeDeliveryAboveCents)}`
                          : "Entrega a domicilio"}
                      </span>
                      {fulfillment === "DELIVERY" ? (
                        <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-pine text-[11px] font-bold text-white">
                          ✓
                        </span>
                      ) : null}
                    </button>
                  ) : null}
                  {service?.pickupEnabled ? (
                    <button
                      type="button"
                      aria-pressed={fulfillment === "PICKUP"}
                      className={`relative rounded-2xl border-2 p-4 text-left transition ${
                        fulfillment === "PICKUP"
                          ? "border-pine bg-[#f3f8f5] ring-2 ring-pine/15"
                          : "border-line bg-paper hover:border-pine/40"
                      }`}
                      onClick={() => setFulfillment("PICKUP")}
                    >
                      <span className="text-2xl" aria-hidden>
                        🛍️
                      </span>
                      <span className="mt-2 block text-sm font-semibold text-ink">Recoger</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-ink/55">
                        En el puesto · sin costo de envío
                      </span>
                      {fulfillment === "PICKUP" ? (
                        <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-pine text-[11px] font-bold text-white">
                          ✓
                        </span>
                      ) : null}
                    </button>
                  ) : null}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold tracking-[0.12em] text-ink/40 uppercase">
                  Tipo de pedido
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {orderedServices.map((row) => {
                    const active = serviceType === row.id;
                    const isEvent = row.id === "EVENT";
                    return (
                      <button
                        key={row.id}
                        type="button"
                        aria-pressed={active}
                        className={`relative rounded-2xl border-2 p-4 text-left transition ${
                          active
                            ? "border-pine bg-[#f3f8f5] ring-2 ring-pine/15"
                            : "border-line bg-paper hover:border-pine/40"
                        }`}
                        onClick={() => changeService(row.id)}
                      >
                        <span className="text-2xl" aria-hidden>
                          {isEvent ? "🎉" : "🍽️"}
                        </span>
                        <span className="mt-2 block text-sm font-semibold text-ink">{row.name}</span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-ink/55">
                          {isEvent
                            ? "Cotización para evento o pedido grande"
                            : "Pedido normal para hoy o programado"}
                        </span>
                        {active ? (
                          <span className="absolute top-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-pine text-[11px] font-bold text-white">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-ink/55">
              Este paso cambia el precio, el mínimo y las horas disponibles. Elígelo antes de armar el carrito.
            </p>
          </section>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
            <div className="space-y-5">
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <h2 className="text-xl font-semibold tracking-tight text-ink">Del horno</h2>
                  <span className="text-xs text-ink/45">{items.length} productos</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map((item) => {
                    const qty = cart[item.id] ?? 0;
                    return (
                      <article key={item.id} className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
                        <div className="relative bg-paper">
                          {item.hasImage ? (
                            <img
                              src={itemPhoto(item.id, item.imageRev)}
                              alt=""
                              className="h-44 w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-44 items-center justify-center bg-gradient-to-br from-[#f6d7a2] via-[#e39a45] to-[#b85a28]">
                              <span className="text-5xl" aria-hidden>
                                🥔
                              </span>
                            </div>
                          )}
                          <span className="absolute right-3 bottom-3 rounded-full bg-white/95 px-2.5 py-1 text-sm font-semibold text-pine">
                            {money(itemPrice(item, fulfillment))}
                          </span>
                        </div>
                        <div className="p-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-semibold text-ink">{item.name}</h3>
                            {item.seasonal ? (
                              <span className="rounded-full bg-[#f4e3c8] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-copper uppercase">
                                De temporada
                              </span>
                            ) : null}
                            {item.eventOnly ? (
                              <span className="rounded-full border border-pine/20 bg-paper px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-pine uppercase">
                                Solo eventos
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-ink/60">
                            {item.description || "Hecha al momento."}
                          </p>
                          {item.ratingCount > 0 ? (
                            <p className="mt-1 text-[11px] text-copper">
                              ★ {item.ratingAvg.toFixed(1)} · {item.ratingCount}{" "}
                              {item.ratingCount === 1 ? "reseña" : "reseñas"}
                            </p>
                          ) : null}
                          {item.credentialEligible && item.credentialPriceCents != null ? (
                            <p className="mt-1 text-[11px] font-semibold text-moss">
                              Precio {item.credentialLabel ?? "con credencial"} aplicado
                            </p>
                          ) : item.credentialTeaserPriceCents != null ? (
                            <p className="mt-1 text-[11px] text-copper">
                              Con {item.credentialLabel ?? "credencial"}: {money(item.credentialTeaserPriceCents)} ·{" "}
                              <button
                                type="button"
                                className="underline"
                                onClick={() =>
                                  document.getElementById("beta-cigo")?.scrollIntoView({ behavior: "smooth", block: "center" })
                                }
                              >
                                únete a la beta
                              </button>
                            </p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink/45">
                            <span>Ruta {money(item.priceCents)}</span>
                            <span>Entrega {money(item.deliveryPriceCents ?? item.priceCents)}</span>
                            {item.uberPriceCents > 0 ? <span>Uber Eats {money(item.uberPriceCents)}</span> : null}
                          </div>
                          {item.eventOnly && serviceType !== "EVENT" ? (
                            <p className="mt-2 rounded-xl bg-paper px-2.5 py-2 text-[11px] text-ink/60">
                              Solo eventos.{" "}
                              {catalog?.services.some((row) => row.id === "EVENT") ? (
                                <>
                                  <button
                                    type="button"
                                    className="font-semibold text-pine underline"
                                    onClick={() => changeService("EVENT")}
                                  >
                                    Cambia a Evento
                                  </button>{" "}
                                  para cotizarlo.
                                </>
                              ) : (
                                "Pide informes para cotizarlo."
                              )}
                            </p>
                          ) : null}
                          <div className="mt-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="h-8 w-8 rounded-full bg-paper text-base"
                                onClick={() => add(item.id, -1)}
                                aria-label={`Quitar ${item.name}`}
                              >
                                −
                              </button>
                              <span className="w-5 text-center text-sm font-semibold tabular-nums">{qty}</span>
                              <button
                                type="button"
                                className="h-8 w-8 rounded-full bg-pine text-base text-white disabled:opacity-40"
                                disabled={item.eventOnly && serviceType !== "EVENT"}
                                onClick={() => add(item.id, 1)}
                                aria-label={`Agregar ${item.name}`}
                              >
                                +
                              </button>
                            </div>
                            <span className="text-xs text-ink/45">
                              {qty > 0
                                ? money(itemPrice(item, fulfillment) * qty)
                                : item.eventOnly && serviceType !== "EVENT"
                                  ? "Solo eventos"
                                  : "Agregar"}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">01 / Contacto</p>
                <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
                  <h2 className="text-xl font-semibold tracking-tight text-ink">Tus datos</h2>
                  <span className="text-[11px] text-ink/45">Para avisarte de la cotización</span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-ink/60">
                    WhatsApp
                    <input
                      className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                      inputMode="tel"
                      placeholder="55 1234 5678"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                    />
                  </label>
                  <label className="text-xs font-medium text-ink/60">
                    Correo
                    <input
                      className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                      type="email"
                      placeholder="tu@correo.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </label>
                </div>
              </section>

              {fulfillment === "DELIVERY" ? (
                <section id="checkout-address" className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                  <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">02 / Entrega</p>
                  <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-ink">¿A dónde te la llevamos?</h2>
                    {coverage ? (
                      <span className="text-[11px] text-ink/45">
                        Zona: {formatDistance(coverage.radiusMeters)} a la redonda
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-ink/55">
                    Priorizamos las direcciones que están dentro de la zona de entrega. La zona se valida con tu
                    ubicación: si la dirección escrita no coincide con el punto compartido, el equipo puede cancelar el
                    pedido. Usa «Validar GPS» para revisar una dirección guardada.
                  </p>
                  {!coverage ? (
                    <p className="mt-2 rounded-xl bg-[#fff3cd] px-3 py-2 text-xs text-[#6b4f00]">
                      La entrega no está configurada. Puedes recoger en el puesto.
                    </p>
                  ) : null}

                  <div className="mt-3 space-y-2">
                    {sortedAddresses.map((row) => {
                      const zone = zoneOf(row.latitude, row.longitude);
                      const check = addressChecks[row.id];
                      return (
                        <div
                          key={row.id}
                          className={`flex gap-2 rounded-xl border p-3 ${
                            selectedAddressId === row.id ? "border-pine bg-[#f3f8f5]" : "border-line bg-paper"
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer gap-3">
                            <input
                              type="radio"
                              className="mt-1"
                              name="delivery-address"
                              checked={selectedAddressId === row.id}
                              onChange={() => {
                                setSelectedAddressId(row.id);
                                void validateSavedAddress(row);
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-ink">{row.label}</p>
                                {row.isDefault ? (
                                  <span className="rounded-full bg-card px-2 py-0.5 text-[10px] text-ink/45">
                                    Predeterminada
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-ink/55">{row.address}</p>
                              {zone && coverage ? (
                                <p className={`mt-1 text-[11px] font-semibold ${zone.inside ? "text-moss" : "text-brick"}`}>
                                  {zone.inside
                                    ? `Dentro de la zona · ${formatDistance(zone.distance)}`
                                    : `Fuera de la zona · ${formatDistance(zone.distance)}`}
                                </p>
                              ) : (
                                <p className="mt-1 text-[11px] text-ink/45">Sin ubicación</p>
                              )}
                              {check ? (
                                <p
                                  className={`mt-1 text-[11px] ${
                                    check.status === "ok"
                                      ? "text-moss"
                                      : check.status === "far"
                                        ? "text-copper"
                                        : check.status === "error"
                                          ? "text-brick"
                                          : "text-ink/50"
                                  }`}
                                >
                                  {check.status === "checking" ? "Validando con GPS…" : check.message}
                                </p>
                              ) : null}
                            </div>
                          </label>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <button
                              type="button"
                              className="text-[11px] text-pine underline disabled:opacity-40"
                              disabled={check?.status === "checking"}
                              onClick={() => validateSavedAddress(row)}
                            >
                              Validar GPS
                            </button>
                            <button
                              type="button"
                              className="text-[11px] text-brick underline disabled:opacity-40"
                              disabled={deletingAddressId === row.id}
                              onClick={() => void deleteAddress(row)}
                            >
                              {deletingAddressId === row.id ? "Eliminando…" : "Eliminar"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {sortedAddresses.length === 0 && !showNewAddress ? (
                      <p className="rounded-xl bg-paper px-3 py-3 text-xs text-ink/55">
                        Todavía no tienes direcciones guardadas.
                      </p>
                    ) : null}
                  </div>

                  {!showNewAddress ? (
                    <button
                      type="button"
                      className="mt-3 text-xs font-semibold text-pine underline"
                      onClick={() => setShowNewAddress(true)}
                    >
                      Agregar otra dirección
                    </button>
                  ) : (
                    <div className="mt-3 rounded-xl border border-line p-3">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs font-medium text-ink/60">
                          Nombre
                          <input
                            className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                            value={addressLabel}
                            onChange={(event) => setAddressLabel(event.target.value)}
                          />
                        </label>
                        <label className="text-xs font-medium text-ink/60">
                          Dirección
                          <input
                            className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                            placeholder="Calle, número y referencias"
                            value={address}
                            onChange={(event) => setAddress(event.target.value)}
                          />
                        </label>
                      </div>
                      <div className="mt-2 rounded-xl border border-line bg-paper p-2">
                        <label className="block text-xs font-medium text-ink/60">
                          Link de Google Maps o Apple Maps (opcional)
                          <input
                            className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                            placeholder="https://maps.app.goo.gl/…"
                            value={mapsLink}
                            onChange={(event) => setMapsLink(event.target.value)}
                          />
                        </label>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className="rounded-xl border border-pine px-3 py-1.5 text-xs font-semibold text-pine disabled:opacity-50"
                            disabled={mapsBusy || !mapsLink.trim()}
                            onClick={() => void useMapsLink()}
                          >
                            {mapsBusy ? "Leyendo…" : "Usar link"}
                          </button>
                          <span className="text-[11px] text-ink/50">
                            Si el link no trae coordenadas, usamos tu GPS y la dirección del link.
                          </span>
                        </div>
                        {mapsNote ? <p className="mt-1 text-[11px] text-pine">{mapsNote}</p> : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {linkCoords ? (
                          <>
                            <button
                              type="button"
                              className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine"
                              onClick={locate}
                            >
                              Validar link con mi GPS
                            </button>
                            <button
                              type="button"
                              className="rounded-xl border border-line px-3 py-2 text-xs font-semibold text-ink/70"
                              onClick={replaceLinkWithGps}
                            >
                              Usar mi ubicación en su lugar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine"
                            onClick={locate}
                          >
                            Usar mi ubicación
                          </button>
                        )}
                        <button
                          type="button"
                          className="rounded-xl bg-pine px-3 py-2 text-xs font-semibold text-white"
                          onClick={() => void saveNewAddressFromForm()}
                        >
                          Guardar dirección
                        </button>
                        <button
                          type="button"
                          className="text-xs text-ink/50"
                          onClick={() => {
                            setShowNewAddress(false);
                            setAddress("");
                            setCoords(null);
                            setLocationState("");
                            setMapsLink("");
                            setMapsNote("");
                            setLinkCoords(null);
                          }}
                        >
                          Cancelar
                        </button>
                      </div>
                      {locationState ? <p className="mt-1 text-[11px] text-ink/50">{locationState}</p> : null}
                      {newZone && coverage ? (
                        <>
                          <p className={`mt-1 text-[11px] font-semibold ${newZone.inside ? "text-moss" : "text-brick"}`}>
                            {newZone.inside
                              ? `Dentro de la zona · ${formatDistance(newZone.distance)}`
                              : `Fuera de la zona · ${formatDistance(newZone.distance)}`}
                          </p>
                          {!newZone.inside ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {coverage.uberEatsUrl ? (
                                <a
                                  href={coverage.uberEatsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded-xl bg-pine px-3 py-2 text-xs font-semibold text-white"
                                >
                                  Pedir por Uber Eats
                                </a>
                              ) : null}
                              <button
                                type="button"
                                className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine"
                                onClick={() => setFulfillment("PICKUP")}
                              >
                                Cambiar a recoger
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  )}

                  {coverage && selectedZone && !selectedZone.inside ? (
                    <div className="mt-2 rounded-xl bg-[#ffdad6] px-3 py-2 text-xs text-[#93000a]">
                      <p>Esa dirección está fuera de la zona de entrega a pie.</p>
                      <p className="mt-0.5 text-[11px] opacity-80">
                        Puedes elegir otra dirección, recoger en el puesto o pedir por Uber Eats.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {coverage.uberEatsUrl ? (
                          <a
                            href={coverage.uberEatsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl bg-pine px-3 py-2 text-xs font-semibold text-white"
                          >
                            Pedir por Uber Eats
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine"
                          onClick={() => setFulfillment("PICKUP")}
                        >
                          Cambiar a recoger
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {coverage && selectedAddressId && !selectedZone ? (
                    <div className="mt-2 rounded-xl bg-[#fff3cd] px-3 py-2 text-xs text-[#6b4f00]">
                      <p>No pudimos validar la ubicación de esa dirección.</p>
                      <p className="mt-0.5 text-[11px] opacity-80">
                        Valídala con GPS, elige otra o pide por Uber Eats.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {coverage.uberEatsUrl ? (
                          <a
                            href={coverage.uberEatsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl bg-pine px-3 py-2 text-xs font-semibold text-white"
                          >
                            Pedir por Uber Eats
                          </a>
                        ) : null}
                        <button
                          type="button"
                          className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine"
                          onClick={() => setFulfillment("PICKUP")}
                        >
                          Cambiar a recoger
                        </button>
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">
                  {fulfillment === "DELIVERY" ? "03" : "02"} / Horario
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-ink">¿Cuándo la quieres?</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink/60">
                      Hora deseada
                      <input
                        type="datetime-local"
                        className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                        min={earliestSlot ? mexicoDateTimeInput(earliestSlot) : undefined}
                        max={latestSlot ? mexicoDateTimeInput(latestSlot) : undefined}
                        value={scheduledFor}
                        onChange={(event) => setScheduledFor(event.target.value)}
                      />
                    </label>
                    {earliestSlot ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink/55">
                        <button
                          type="button"
                          className="font-semibold text-pine underline"
                          onClick={() => setScheduledFor(mexicoDateTimeInput(earliestSlot))}
                        >
                          Usar la hora más próxima
                        </button>
                        <span>Mínimo {mexicoDateTime(earliestSlot.toISOString())} · CDMX</span>
                      </div>
                    ) : null}
                  </div>
                  <label className="text-xs font-medium text-ink/60">
                    Nota para la cocina
                    <input
                      className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                      placeholder="Sin cebolla, extra salsa…"
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                    />
                  </label>
                </div>
              </section>
            </div>

            <aside id="checkout-summary" className="lg:sticky lg:top-20">
              <div className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-ink">Tu pedido</h2>
                  <span className="text-xs text-ink/45">{cartLines.length} líneas</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full bg-paper px-2 py-1 font-semibold text-ink/60">
                    {service?.name ?? "Pedido"}
                  </span>
                  <span className="rounded-full bg-paper px-2 py-1 font-semibold text-ink/60">
                    {fulfillment === "DELIVERY" ? "Entrega" : "Recoger"}
                  </span>
                </div>
                {cartLines.length === 0 ? (
                  <p className="mt-3 rounded-xl bg-paper px-3 py-4 text-sm text-ink/55">
                    Tu carrito está vacío. Agrega algo del horno.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-line text-sm">
                    {cartLines.map((line) => (
                      <li key={line.item.id} className="flex items-start justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{line.item.name}</p>
                          <p className="text-[11px] text-ink/50">
                            {line.qty} × {money(itemPrice(line.item, fulfillment))}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-semibold tabular-nums">
                            {money(itemPrice(line.item, fulfillment) * line.qty)}
                          </p>
                          <button
                            type="button"
                            className="text-[11px] text-brick underline"
                            onClick={() => setCart((current) => ({ ...current, [line.item.id]: 0 }))}
                          >
                            Quitar
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-ink/55">Subtotal</span>
                    <span className="tabular-nums">{money(subtotalCents)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink/55">Envío</span>
                    <span className="tabular-nums">{money(serviceFeeCents)}</span>
                  </div>
                  <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                    <span>Total estimado</span>
                    <span className="tabular-nums">{money(totalCents)}</span>
                  </div>
                </div>
                {belowMin ? (
                  <p
                    className={`mt-2 rounded-xl px-3 py-2 text-[11px] ${
                      minSuggested ? "bg-amber-50 text-amber-900" : "bg-[#ffdad6] text-[#93000a]"
                    }`}
                  >
                    {minSuggested
                      ? `Estás debajo del mínimo sugerido de ${money(minCents)}. Puedes enviar; el operador revisará la entrega.`
                      : `El mínimo de entrega es ${money(minCents)}. Agrega más productos o cambia a recoger.`}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="mt-3 w-full rounded-xl bg-pine px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={ordersClosed || (belowMin && !minSuggested) || busy === "submit" || cartLines.length === 0}
                  onClick={() => void submit()}
                >
                  {ordersClosed ? "Tienda cerrada" : busy === "submit" ? "Enviando…" : "Enviar solicitud"}
                </button>
                {ordersClosed ? (
                  <p className="mt-2 text-[11px] leading-relaxed text-amber-900">
                    La tienda en línea no recibe pedidos fuera de su horario. Vuelve cuando esté abierta.
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] leading-relaxed text-ink/50">
                  Te avisaremos por WhatsApp cuando tengamos la cotización. El operador confirma items y hora.
                </p>
              </div>

              <div id="beta-cigo" className="mt-3 scroll-mt-24 rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">03 / Credencial</p>
                    <h2 className="mt-1 text-lg font-semibold text-ink">Precio de ruta con CiGo</h2>
                  </div>
                  {hasMemberCredential ? (
                    <span className="shrink-0 rounded-full bg-[#e8f3ed] px-2 py-0.5 text-[11px] font-semibold text-moss">Vinculado</span>
                  ) : null}
                </div>
                {hasMemberCredential ? (
                  <>
                    <p className="mt-2 text-xs leading-relaxed text-ink/60">
                      Tu credencial Member está vinculada. Tus pedidos en línea ya respetan el precio de ruta.
                    </p>
                    {checkout?.customer.did ? (
                      <p className="mt-1 truncate text-[11px] text-ink/45">{checkout.customer.did}</p>
                    ) : null}
                  </>
                ) : (
                  <>
                    {checkout?.customer.did ? (
                      <p className="mt-2 rounded-xl bg-[#fff3cd] px-3 py-2 text-xs text-[#6b4f00]">
                        Tu DID está vinculado, pero todavía no tienes una credencial Member activa. Únete a la beta o
                        vincúlala para acceder al precio especial.
                      </p>
                    ) : (
                      <p className="mt-2 text-xs leading-relaxed text-ink/60">
                        Vincula tu credencial Member de CiGo o tu Aura para que tu pedido en línea respete el precio de
                        ruta.
                      </p>
                    )}
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        className="rounded-lg border border-pine px-3 py-1.5 text-[11px] font-semibold text-pine disabled:opacity-50"
                        disabled={didBusy}
                        onClick={() => void linkDid()}
                      >
                        Aura
                      </button>
                      <button
                        type="button"
                        className="rounded-lg border border-pine px-3 py-1.5 text-[11px] font-semibold text-pine disabled:opacity-50"
                        disabled={didBusy}
                        onClick={() => void linkCigo()}
                      >
                        {didBusy ? "Vinculando…" : "CiGo"}
                      </button>
                    </div>
                    {didHint ? <p className="mt-2 text-[11px] text-pine">{didHint}</p> : null}

                    <div className="mt-3 rounded-xl bg-paper px-3 py-2">
                      <p className="text-xs font-semibold text-ink/75">¿Aún no tienes credencial?</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink/55">
                        Únete a la beta de CiGo. Te avisamos para obtener una credencial verificable y conservar el
                        precio de ruta en la app.
                      </p>
                      {checkout?.beta?.status === "INTERESTED" && !betaOpen ? (
                        <div className="mt-2 space-y-1">
                          <p className="text-[11px] font-medium text-moss">
                            Estás en la lista
                            {checkout.beta.consentEmail ? " · email" : ""}
                            {checkout.beta.consentWhatsapp ? " · WhatsApp" : ""}
                          </p>
                          <div className="flex flex-wrap gap-3">
                            <button
                              type="button"
                              className="text-[11px] text-pine underline"
                              onClick={() => setBetaOpen(true)}
                            >
                              Editar preferencias
                            </button>
                            <button
                              type="button"
                              className="text-[11px] text-ink/50 underline disabled:opacity-50"
                              disabled={betaBusy}
                              onClick={() => void leaveBeta()}
                            >
                              Salir de la beta
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {checkout?.beta?.status === "OPTED_OUT" && !betaOpen ? (
                        <div className="mt-2 space-y-1">
                          <p className="text-[11px] text-ink/55">Saliste de la lista de la beta.</p>
                          <button
                            type="button"
                            className="text-[11px] text-pine underline"
                            onClick={() => setBetaOpen(true)}
                          >
                            Volver a unirme
                          </button>
                        </div>
                      ) : null}
                      {!checkout?.beta && !betaOpen ? (
                        <button
                          type="button"
                          className="mt-2 w-full rounded-lg bg-pine px-3 py-1.5 text-[11px] font-semibold text-white"
                          onClick={() => setBetaOpen(true)}
                        >
                          Unirme a la beta
                        </button>
                      ) : null}
                      {betaOpen ? (
                        <div className="mt-2 space-y-2">
                          <label className="block text-[11px] font-medium text-ink/60">
                            WhatsApp
                            <input
                              className="mt-1 w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs"
                              inputMode="tel"
                              placeholder="55 1234 5678"
                              value={phone}
                              onChange={(event) => setPhone(event.target.value)}
                            />
                          </label>
                          <label className="block text-[11px] font-medium text-ink/60">
                            Correo
                            <input
                              className="mt-1 w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs"
                              type="email"
                              placeholder="tu@correo.com"
                              value={email}
                              onChange={(event) => setEmail(event.target.value)}
                            />
                          </label>
                          <label className="flex items-start gap-2 text-[11px] leading-snug text-ink/65">
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={consentEmail}
                              onChange={(event) => setConsentEmail(event.target.checked)}
                            />
                            Acepto recibir correos sobre la beta de CiGo, además de los avisos de mi pedido.
                          </label>
                          <label className="flex items-start gap-2 text-[11px] leading-snug text-ink/65">
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={consentWhatsapp}
                              onChange={(event) => setConsentWhatsapp(event.target.checked)}
                            />
                            Acepto recibir mensajes de WhatsApp sobre la beta de CiGo, además de los avisos de mi
                            pedido.
                          </label>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              className="rounded-lg bg-pine px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                              disabled={betaBusy}
                              onClick={() => void registerBeta()}
                            >
                              {betaBusy
                                ? "Guardando…"
                                : checkout?.beta?.status === "INTERESTED"
                                  ? "Actualizar"
                                  : "Unirme a la beta"}
                            </button>
                            <button
                              type="button"
                              className="text-[11px] text-ink/50 underline"
                              onClick={() => setBetaOpen(false)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      <div className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-paper/95 p-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] text-ink/45 uppercase">Total estimado</p>
            <p className="text-lg font-semibold tabular-nums text-pine">{money(totalCents)}</p>
          </div>
          <button
            type="button"
            className="rounded-full bg-pine px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={cartLines.length === 0}
            onClick={() => document.getElementById("checkout-summary")?.scrollIntoView({ behavior: "smooth", block: "center" })}
          >
            Ver pedido
          </button>
        </div>
      </div>

      {activeOrder ? (
        <Modal title={`Pedido #${activeOrder.number}`} onClose={() => setActiveOrder(null)}>
          <div className="space-y-3">
            <div className="rounded-xl bg-paper px-3 py-2">
              <p className="text-sm font-semibold">{STATUS_LABEL[activeOrder.status] ?? activeOrder.status}</p>
              <p className="text-xs text-ink/55">
                {activeOrder.fulfillment === "DELIVERY" ? "Entrega" : "Recoger"} ·{" "}
                {activeOrder.scheduledFor ? mexicoDateTime(activeOrder.scheduledFor) : "sin hora"}
              </p>
            </div>
            {["DELIVERED", "PICKED_UP", "CLOSED"].includes(activeOrder.status) ? (
              <div className="rounded-xl bg-[#e8f3ed] px-3 py-2 text-xs text-pine">
                ¡Gracias por tu compra! Califica los productos de este pedido con las estrellas de abajo.
              </div>
            ) : null}
            <ul className="divide-y divide-line text-sm">
              {activeOrder.lines.map((line) => {
                const review = activeOrder.reviews?.find((row) => row.itemId === line.itemId);
                const canReview = ["DELIVERED", "PICKED_UP", "CLOSED"].includes(activeOrder.status);
                return (
                  <li key={`${line.itemId}-${line.name}`} className="py-2">
                    <div className="flex justify-between gap-2">
                      <span className="min-w-0 truncate">{line.qtyMilli / 1000} × {line.name}</span>
                      <span className="shrink-0 tabular-nums">{money(line.totalCents)}</span>
                    </div>
                    {canReview ? (
                      review ? (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink/55">
                          <span className="text-copper">
                            {"★".repeat(review.rating)}
                            {"☆".repeat(5 - review.rating)}
                          </span>
                          <span>{review.status === "HIDDEN" ? "Tu reseña está en revisión" : "Tu reseña"}</span>
                          <button type="button" className="text-pine underline" onClick={() => openReview(line)}>
                            Editar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mt-1 text-[11px] font-semibold text-pine underline"
                          onClick={() => openReview(line)}
                        >
                          Calificar
                        </button>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <div className="rounded-xl bg-paper px-3 py-2 text-sm">
              <div className="flex justify-between"><span>Total</span><span className="tabular-nums">{money(activeOrder.totalCents)}</span></div>
              <div className="flex justify-between"><span>Pagado</span><span className="tabular-nums">{money(activeOrder.paidCents)}</span></div>
              <div className="flex justify-between font-semibold"><span>Falta</span><span className="tabular-nums">{money(activeOrder.pendingCents)}</span></div>
            </div>
            {activeOrder.paymentDueAt &&
            activeOrder.pendingCents > 0 &&
            !["EXPIRED", "CANCELLED", "DELIVERED", "PICKED_UP", "CLOSED"].includes(activeOrder.status) ? (
              <p className="rounded-xl bg-[#fff3cd] px-3 py-2 text-xs text-[#6b4f00]">
                Paga antes de {mexicoDateTime(activeOrder.paymentDueAt)} para conservar tu hora.
              </p>
            ) : null}
            {activeOrder.status === "EXPIRED" ? (
              <p className="rounded-xl bg-[#ffdad6] px-3 py-2 text-xs text-[#93000a]">
                La hora se liberó porque no se completó el pago. Vuelve a hacer tu pedido.
              </p>
            ) : null}
            {!["CANCELLED", "EXPIRED", "DELIVERED", "PICKED_UP", "CLOSED", "NO_SHOW"].includes(activeOrder.status) &&
            activeOrder.pendingPayments?.some((row) => row.url || row.qr) ? (
              <div className="space-y-2 rounded-xl border border-pine/30 bg-paper px-3 py-2">
                <p className="text-xs font-semibold text-pine">Ya tienes un pago pendiente para este pedido</p>
                {activeOrder.pendingPayments
                  .filter((row) => row.url || row.qr)
                  .map((pending) => (
                    <div key={pending.id} className="space-y-2">
                      <p className="text-[11px] text-ink/60">
                        {pending.kind === "DEPOSIT" ? "Anticipo" : "Saldo"} · {money(pending.amountCents)}. Puedes usarlo desde Caja o desde tu teléfono.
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
                            onClick={() => void copyPaymentLink(pending.url!)}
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
                    const first = activeOrder.pendingPayments?.find((row) => row.url || row.qr);
                    if (first) openPayment(first.kind);
                  }}
                >
                  Ver opciones de pago
                </button>
              </div>
            ) : null}
            {activeOrder.notes ? <p className="text-xs text-ink/60">{activeOrder.notes}</p> : null}
            {activeOrder.cancelReason ? <p className="text-xs text-brick">Motivo: {activeOrder.cancelReason}</p> : null}
            {activeOrder.charges
              .filter((charge) => charge.status === "PENDING")
              .map((charge) => (
                <p key={charge.id} className="rounded-xl bg-[#ffdad6] px-3 py-2 text-xs text-[#93000a]">
                  Cargo pendiente: {money(charge.amountCents)} · {charge.note ?? "Cancelación"}
                </p>
              ))}

            <div className="flex flex-wrap gap-2">
              {activeOrder.status === "QUOTED" ? (
                <button
                  type="button"
                  className="rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={busy === "accept"}
                  onClick={() => void acceptQuote()}
                >
                  {busy === "accept" ? "Aceptando…" : "Aceptar cotización"}
                </button>
              ) : null}
              {["QUOTED", "PENDING_DEPOSIT"].includes(activeOrder.status) && activeOrder.depositCents > 0 ? (
                <button
                  type="button"
                  className="rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine disabled:opacity-50"
                  disabled={busy === "DEPOSIT"}
                  onClick={() => openPayment("DEPOSIT")}
                >
                  Pagar anticipo
                </button>
              ) : null}
              {["CONFIRMED", "IN_KITCHEN", "READY", "OUT_FOR_DELIVERY"].includes(activeOrder.status) &&
              activeOrder.pendingCents > 0 ? (
                <button
                  type="button"
                  className="rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine disabled:opacity-50"
                  disabled={busy === "BALANCE"}
                  onClick={() => openPayment("BALANCE")}
                >
                  {activeOrder.depositCents > 0 ? "Pagar saldo" : "Pagar pedido"}
                </button>
              ) : null}
              {!["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(activeOrder.status) ? (
                <button
                  type="button"
                  className="rounded-xl border border-brick px-3 py-2 text-sm font-semibold text-brick"
                  onClick={() => setCancel({ order: activeOrder, reason: "" })}
                >
                  Cancelar
                </button>
              ) : null}
            </div>
            <p className="text-[11px] text-ink/50">
              El QR CoDi no lleva comisión. El link para pagar desde el teléfono puede sumar la comisión de PEY
              (aprox. {money(catalog?.settings.peyFeeCents ?? 0)}), que se cobra una sola vez.
            </p>
          </div>
        </Modal>
      ) : null}

      {payment && activeOrder ? (
        <Modal
          title={`Pagar ${payment.kind === "DEPOSIT" ? "anticipo" : "pedido"} #${activeOrder.number}`}
          onClose={closePayment}
        >
          <div className="space-y-3">
            {dueSecondsLeft !== null && activeOrder.pendingCents > 0 ? (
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
                <p className="mt-0.5 opacity-75">
                  {dueSecondsLeft > 0
                    ? `Paga antes de ${mexicoDateTime(activeOrder.paymentDueAt!)} para no perder el lugar.`
                    : "Si no se completó el pago, el pedido puede expirar y liberar la hora."}
                </p>
              </div>
            ) : null}
            <div className="rounded-xl bg-paper px-3 py-2 text-sm">
              <div className="flex justify-between">
                <span>{payment.kind === "DEPOSIT" ? "Anticipo" : "Saldo"}</span>
                <span className="tabular-nums">
                  {money(payment.kind === "DEPOSIT" ? activeOrder.depositCents : activeOrder.pendingCents)}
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
                <p className="text-[11px] leading-relaxed text-ink/50 sm:col-span-2">
                  Ideal si eres menor de edad o no tienes CoDi: manda el link por WhatsApp a alguien que pueda pagar.
                </p>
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
                <p className="text-[11px] text-ink/50">
                  El link no vence; la hora del pedido sí tiene su propio contador.
                </p>
                <button
                  type="button"
                  className="block text-xs text-pine underline"
                  onClick={() => void openOrder(activeOrder.id)}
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
                  {qrExpired
                    ? "Genera uno nuevo para seguir esperando el pago."
                    : "Esperando el pago… esta pantalla se actualiza sola."}
                </p>
              </div>
            ) : null}

            <Banner error={payError} />
          </div>
        </Modal>
      ) : null}

      {reviewTarget ? (
        <Modal title={`Calificar ${reviewTarget.name}`} onClose={() => setReviewTarget(null)}>
          <div className="space-y-3">
            <p className="text-sm text-ink/60">
              ¿Cómo estuvo? Se publica con tu apodo si lo configuraste; si no, con tu primer nombre.
            </p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`text-3xl ${n <= reviewRating ? "text-copper" : "text-ink/20"}`}
                  onClick={() => setReviewRating(n)}
                  aria-label={`${n} estrellas`}
                >
                  ★
                </button>
              ))}
            </div>
            <label className="block text-xs font-medium text-ink/60">
              Comentario (opcional)
              <textarea
                rows={3}
                maxLength={1000}
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={reviewComment}
                onChange={(event) => setReviewComment(event.target.value)}
                placeholder="¿Qué te pareció?"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={reviewBusy}
                onClick={() => void submitReview()}
              >
                {reviewBusy ? "Guardando…" : "Publicar reseña"}
              </button>
              <button type="button" className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => setReviewTarget(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {cancel ? (
        <Modal title={`Cancelar pedido #${cancel.order.number}`} onClose={() => setCancel(null)}>
          <label className="block text-xs font-medium text-ink/60">
            Motivo
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
              value={cancel.reason}
              onChange={(event) => setCancel((current) => (current ? { ...current, reason: event.target.value } : current))}
            />
          </label>
          <p className="mt-2 text-[11px] text-ink/55">
            La política de cancelación se aplica automáticamente. Si ya pagaste, el reembolso o cargo se calcula según la regla.
          </p>
          <Banner error={error} />
          <button
            type="button"
            className="mt-3 w-full rounded-xl bg-brick px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={busy === "cancel"}
            onClick={() => void sendCancel()}
          >
            {busy === "cancel" ? "Cancelando…" : "Sí, cancelar"}
          </button>
        </Modal>
      ) : null}
    </div>
  );
}
