import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { api } from "./api";
import { presentCredentialForLink, signDid } from "./aura";
import { GoogleLinkButton } from "./google";
import { QrCamera } from "./cigo-desk";
import { money, qty } from "./format";
import type { Actor } from "./session";
import { useSession } from "./session";
import { itemPhoto } from "./catalog";
import { Button } from "./components";
import { ChangePasswordPage } from "./change-password";
import { DeliveryZoneCheck } from "./delivery-zone";
import { MisPedidosPage } from "./mis-pedidos";
import { PedirPage } from "./pedir";
import { ShopLockup, useShop } from "./shop";
import { Loading, Modal, mexicoDateTime } from "./ui";
import { appVersion } from "./version";

type LivePromotion = {
  id: string;
  name: string;
  itemId: string;
  itemName: string;
  kind: "PERCENT" | "PRICE";
  live: boolean;
  basePriceCents: number;
  unitPriceCents: number;
  startsAt: string;
  endsAt: string;
};

type MenuItem = {
  id: string;
  sku: string;
  name: string;
  description: string;
  portion: string;
  kcal: number;
  proteinDg: number;
  fatDg: number;
  carbsDg: number;
  sodiumMg: number;
  allergens: string;
  priceCents: number;
  deliveryPriceCents: number;
  uberPriceCents: number;
  seasonal: boolean;
  eventOnly: boolean;
  credentialPriceCents: number | null;
  credentialTeaserPriceCents: number | null;
  credentialLabel: string | null;
  credentialEligible: boolean;
  ratingCount: number;
  ratingAvg: number;
  listPriceCents?: number | null;
  promotion?: (Partial<LivePromotion> & { name: string; live: boolean }) | null;
  hasImage: boolean;
  imageRev: number;
};

function effectiveMenuPrice(item: MenuItem) {
  if (item.credentialEligible && item.credentialPriceCents != null) {
    return Math.min(item.priceCents, item.credentialPriceCents);
  }
  return item.priceCents;
}

function menuPrice(item: MenuItem) {
  const price = effectiveMenuPrice(item);
  if (item.listPriceCents != null && item.listPriceCents > price) {
    return (
      <span className="inline-flex items-baseline gap-2">
        <span>{money(price)}</span>
        <span className="text-sm text-ink/50 line-through">{money(item.listPriceCents)}</span>
      </span>
    );
  }
  return money(price);
}

type ItemReviews = {
  summary: { count: number; average: number };
  reviews: { id: string; rating: number; comment: string; reviewer: string; createdAt: string }[];
};

function RatingStars({ value, className = "" }: { value: number; className?: string }) {
  const rounded = Math.round(value);
  return (
    <span aria-label={`${value} de 5 estrellas`} className={className}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= rounded ? "text-copper" : "text-ink/20"}>
          ★
        </span>
      ))}
    </span>
  );
}

function sheetGrams(deci: number) {
  const shown = (deci / 10).toFixed(1);
  return shown.endsWith(".0") ? shown.slice(0, -2) : shown;
}

function nutritionRows(item: MenuItem) {
  const rows = [
    item.portion ? ["Porción", item.portion] : null,
    item.kcal ? ["Energía", `${item.kcal} kcal`] : null,
    item.proteinDg ? ["Proteínas", `${sheetGrams(item.proteinDg)} g`] : null,
    item.fatDg ? ["Grasas", `${sheetGrams(item.fatDg)} g`] : null,
    item.carbsDg ? ["Carbohidratos", `${sheetGrams(item.carbsDg)} g`] : null,
    item.sodiumMg ? ["Sodio", `${item.sodiumMg} mg`] : null,
  ];
  return rows.filter((row): row is [string, string] => row !== null);
}
type LoyaltyCard = {
  stars: number;
  goal: number;
  starsPerPiece: number;
  rewardKind: string;
  discountBps: number;
  giftName: string;
  redeemed: boolean;
  monthKey: string;
};

const STORIES: Record<string, { kicker: string; line: string; wash: string }> = {
  CLASICA: {
    kicker: "La de siempre",
    line: "Piel crujiente, mantequilla y sal de mar. La papa, sin disfraz.",
    wash: "from-[#f6d7a2] via-[#e39a45] to-[#b85a28]",
  },
  IRLANDESA: {
    kicker: "La de la casa",
    line: "Queso, tocino, crema y cebollín. La que se pide para la foto.",
    wash: "from-[#f3c9a0] via-[#c4653a] to-[#6e2e28]",
  },
  CONCREMA: {
    kicker: "La suave",
    line: "Crema, queso y cebollín. Se abre en la mesa y se comparte, o no.",
    wash: "from-[#f7efe4] via-[#e4d0ae] to-[#b98958]",
  },
};

function storyFor(sku: string) {
  return STORIES[sku] ?? {
    kicker: "Del horno",
    line: "Recién salida, para comer aquí.",
    wash: "from-[#f3d7b0] via-[#d9894a] to-[#c4622d]",
  };
}

function loyaltyEarnLabel(card: LoyaltyCard) {
  const n = Math.max(1, card.starsPerPiece);
  return n === 1 ? "1 estrella por papa en caja" : `${n} estrellas por papa en caja`;
}

function loyaltyPrizeLabel(card: LoyaltyCard) {
  if (card.redeemed) return "Ya usaste el premio de estrellas de este mes.";
  const prize =
    card.rewardKind === "GIFT"
      ? card.giftName
      : `${card.discountBps / 100}% de descuento en la compra donde completes la meta`;
  return `Premio al llegar a ${card.goal} estrellas: ${prize}.`;
}

function promoEndsLabel(iso: string) {
  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Mexico_City",
  }).format(new Date(iso));
}

function promosFromMenuItems(items: MenuItem[]): LivePromotion[] {
  const rows: LivePromotion[] = [];
  for (const item of items) {
    const promo = item.promotion;
    if (!promo?.live) continue;
    const base = promo.basePriceCents ?? item.listPriceCents ?? item.priceCents;
    rows.push({
      id: promo.id ?? `item-${item.id}`,
      name: promo.name,
      itemId: item.id,
      itemName: item.name,
      kind: promo.kind ?? "PERCENT",
      live: true,
      basePriceCents: base,
      unitPriceCents: promo.unitPriceCents ?? item.priceCents,
      startsAt: promo.startsAt ?? "",
      endsAt: promo.endsAt ?? "",
    });
  }
  return rows;
}

function mergeLivePromotions(apiRows: LivePromotion[], items: MenuItem[]): LivePromotion[] {
  const map = new Map<string, LivePromotion>();
  for (const row of apiRows) {
    if (row.live) map.set(row.id, row);
  }
  for (const row of promosFromMenuItems(items)) {
    if (!map.has(row.id)) map.set(row.id, row);
  }
  return [...map.values()].sort((a, b) => a.itemName.localeCompare(b.itemName, "es"));
}

function PromoLine({
  promo,
  variant,
}: {
  promo: LivePromotion;
  variant: "pine" | "paper";
}) {
  const price =
    promo.unitPriceCents < promo.basePriceCents ? (
      <>
        {money(promo.unitPriceCents)}{" "}
        <span className={variant === "pine" ? "text-[#f6f1e6]/75 line-through" : "text-ink/45 line-through"}>
          {money(promo.basePriceCents)}
        </span>
      </>
    ) : (
      money(promo.unitPriceCents)
    );
  const until =
    promo.endsAt ? (
      <span className={variant === "pine" ? "text-[#e7c7a4]" : "text-ink/55"}> · hasta {promoEndsLabel(promo.endsAt)}</span>
    ) : null;
  return (
    <>
      <span className={variant === "pine" ? "font-semibold text-white" : "font-semibold text-copper"}>{promo.name}</span>
      {" · "}
      {promo.itemName}
      {" · "}
      {price}
      {until}
    </>
  );
}

function ClientAccountBanner({
  card,
  promotions,
  linkToProfile,
}: {
  card: LoyaltyCard | null;
  promotions: LivePromotion[];
  linkToProfile?: boolean;
}) {
  const live = promotions.filter((row) => row.live);
  if (!card && live.length === 0) return null;

  const body = (
    <>
      {live.length > 0 ? (
        <div className={card ? "mb-4 border-b border-white/20 pb-4" : undefined}>
          <p className="text-xs tracking-[0.14em] text-[#e7c7a4] uppercase">Promos del menú</p>
          <p className="mt-0.5 text-[11px] text-[#f6f1e6]/80">Precio y vigencia por producto</p>
          <ul className="mt-2 space-y-1.5 text-sm leading-snug">
            {live.map((promo) => (
              <li key={promo.id}>
                <PromoLine promo={promo} variant="pine" />
              </li>
            ))}
          </ul>
        </div>
      ) : card ? (
        <p className="mb-3 text-[11px] text-[#f6f1e6]/75">Sin promos de menú ahora.</p>
      ) : null}
      {card ? (
        <>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs tracking-[0.14em] text-[#e7c7a4] uppercase">
                Tarjeta de estrellas · {monthLabel(card.monthKey)}
              </p>
              <p className="mt-1 text-xs text-[#f6f1e6]/80">
                {loyaltyEarnLabel(card)} · Meta del mes: {card.goal} estrellas
              </p>
              <p className="numeric mt-2 font-display text-4xl leading-none">
                {card.stars}
                <span className="text-2xl text-[#e7c7a4]"> / {card.goal}</span>
              </p>
              <p className="mt-1 text-[11px] uppercase tracking-wide text-[#e7c7a4]">estrellas</p>
            </div>
            {linkToProfile ? <p className="shrink-0 text-sm text-[#e7c7a4]">Ver perfil</p> : null}
          </div>
          <Stars stars={card.stars} goal={card.goal} empty="bg-white/20" />
          <p className="mt-3 text-sm text-[#f6f1e6]/90">{loyaltyPrizeLabel(card)}</p>
        </>
      ) : null}
    </>
  );

  const className = "block rounded-[2rem] bg-pine px-5 py-5 text-[#f6f1e6]";
  if (linkToProfile && card) {
    return (
      <NavLink to="/perfil" className={className}>
        {body}
      </NavLink>
    );
  }
  return <section className={className}>{body}</section>;
}

function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  if (!year || !month) return key;
  const label = new Intl.DateTimeFormat("es-MX", {
    month: "long",
    year: "numeric",
    timeZone: "America/Mexico_City",
  }).format(new Date(`${key}-15T12:00:00-06:00`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function PotatoArt({ sku }: { sku: string }) {
  const cream = sku === "CONCREMA" || sku === "IRLANDESA";
  const bacon = sku === "IRLANDESA";
  const butter = sku === "CLASICA" || !STORIES[sku];
  return (
    <svg viewBox="0 0 360 220" className="h-52 w-full" aria-hidden>
      <ellipse cx="180" cy="168" rx="116" ry="26" fill="#5c3b1e" opacity="0.12" />
      <path
        d="M48 128c8-54 72-80 134-78 66 2 126 34 136 80 6 30-20 60-74 70-64 12-162 6-196-24-16-14-12-36 0-48z"
        fill="#e0a04a"
      />
      <path
        d="M74 116c24-36 72-54 116-50 46 4 86 26 98 54"
        fill="none"
        stroke="#f6d59a"
        strokeWidth="12"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path d="M118 142c36-14 96-8 132 18" fill="none" stroke="#8a4b22" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
      {butter ? (
        <g>
          <ellipse cx="166" cy="124" rx="28" ry="15" fill="#f6de8a" transform="rotate(-22 166 124)" />
          <ellipse cx="160" cy="121" rx="10" ry="4" fill="#fff6cf" transform="rotate(-22 160 121)" />
        </g>
      ) : null}
      {cream ? <path d="M128 122c16-24 84-28 112-6 12 10 4 26-20 32-30 8-78 4-92-10-6-6-6-12 0-16z" fill="#fffaf3" /> : null}
      {bacon ? (
        <g fill="#7d342c">
          <path d="M148 114c18 2 26 10 18 16-8-6-18-8-28-4 2-4 6-8 10-12z" />
          <path d="M188 108c20 4 26 12 16 18-8-6-20-8-30-2 4-6 8-12 14-16z" />
          <path d="M166 130c16 2 22 8 14 14-8-4-16-6-24-2 2-4 6-8 10-12z" />
        </g>
      ) : null}
      {cream ? (
        <g stroke="#3f7a46" strokeWidth="1.7" strokeLinecap="round" fill="none">
          <path d="M150 114c2 8 1 12-2 16" />
          <path d="M172 108c3 10 1 14-3 18" />
          <path d="M196 116c2 8 0 12-3 15" />
          <path d="M214 124c2 6 0 9-2 12" />
        </g>
      ) : null}
    </svg>
  );
}

function Stars({ stars, goal, empty }: { stars: number; goal: number; empty: string }) {
  const count = Math.max(goal, 1);
  return (
    <div className="flex flex-wrap gap-1.5" aria-label={`${stars} de ${goal}`}>
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className={`h-3 w-3 rounded-full ${index < stars ? "bg-copper" : empty}`} />
      ))}
    </div>
  );
}

function MenuSectionHeading({
  index,
  kicker,
  title,
  text,
}: {
  index: string;
  kicker: string;
  title: string;
  text?: string;
}) {
  return (
    <div className="border-b border-line pb-4">
      <p className="text-[11px] font-semibold tracking-[0.2em] text-copper uppercase">
        {index} / {kicker}
      </p>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h2>
        {text ? <p className="max-w-sm text-sm leading-relaxed text-ink/60">{text}</p> : null}
      </div>
    </div>
  );
}

function useActiveOrderCount() {
  const { actor } = useSession();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (actor?.role !== "CLIENTE") {
      setCount(0);
      return;
    }
    let active = true;
    const load = () =>
      api<{ orders: { status: string }[] }>("/api/orders/mine")
        .then((data) => {
          if (!active) return;
          setCount(
            data.orders.filter(
              (order) =>
                !["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(
                  order.status,
                ),
            ).length,
          );
        })
        .catch(() => undefined);
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actor?.id, actor?.role]);

  return count;
}

function ClientBottomNav({ hiddenOnDesktop = false }: { hiddenOnDesktop?: boolean }) {
  const activeOrders = useActiveOrderCount();
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? "font-medium text-pine" : "text-ink/50";

  return (
    <nav
      className={`fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 px-4 backdrop-blur ${
        hiddenOnDesktop ? "lg:hidden" : ""
      }`}
    >
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-around text-sm">
        <NavLink to="/menu" className={linkClass}>
          Menú
        </NavLink>
        <NavLink to="/pedir" className={linkClass}>
          Pedir
        </NavLink>
        <NavLink to="/mis-pedidos" className={(state) => `relative ${linkClass(state)}`}>
          Pedidos
          {activeOrders > 0 ? (
            <span className="absolute -top-2 -right-3 flex h-4 min-w-4 items-center justify-center rounded-full bg-copper px-1 text-[9px] font-bold text-white">
              {activeOrders}
            </span>
          ) : null}
        </NavLink>
        <NavLink to="/perfil" className={linkClass}>
          Perfil
        </NavLink>
      </div>
    </nav>
  );
}

export function MenuPage() {
  const { actor, setActor } = useSession();
  const { shop } = useShop();
  const navigate = useNavigate();
  const isClient = actor?.role === "CLIENTE";
  const [items, setItems] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<LivePromotion[]>([]);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const livePromotions = useMemo(() => mergeLivePromotions(promotions, items), [promotions, items]);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<MenuItem | null>(null);
  const [itemReviews, setItemReviews] = useState<ItemReviews | null>(null);

  useEffect(() => {
    if (!photo) {
      setItemReviews(null);
      return;
    }
    let active = true;
    setItemReviews(null);
    api<ItemReviews>(`/api/public/items/${photo.id}/reviews`)
      .then((data) => {
        if (active) setItemReviews(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [photo?.id]);

  useEffect(() => {
    api<{ items: MenuItem[]; loyalty: LoyaltyCard | null; promotions?: LivePromotion[] }>(
      actor ? "/api/menu" : "/api/public/menu",
    )
      .then((data) => {
        setItems(data.items);
        setCard(data.loyalty);
        setPromotions(data.promotions ?? []);
      })
      .catch((err: Error) => setError(err.message));
  }, [actor]);

  useEffect(() => {
    if (!photo) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPhoto(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photo]);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    setActor(null);
    navigate("/login");
  }

  const heroItem = items.find((item) => item.hasImage) ?? items[0] ?? null;
  const heroImage = heroItem?.hasImage ? itemPhoto(heroItem.id, heroItem.imageRev) : null;
  const steps = [
    { n: "01", title: "Elige", text: "Entra fácil con Google, o con tu credencial CiGo/Aura, y arma tu pedido con lo que hay hoy en el horno." },
    { n: "02", title: "Confirma", text: "Revisamos disponibilidad y te mandamos la cotización." },
    { n: "03", title: "Recoge o recibe", text: "Paga y pasa por tus papas, o te las llevamos si estás cerca." },
  ];

  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper/95 px-4 py-3 backdrop-blur lg:hidden">
        <Link to="/menu" className="min-w-0">
          <ShopLockup
            name={shop.name}
            mark={shop.mark}
            titleClass="font-display text-lg italic text-pine"
            markClass="h-8 w-8 rounded-lg object-cover"
          />
        </Link>
        <div className="flex items-center gap-3 text-sm text-ink/65">
          {isClient ? (
            <button type="button" onClick={() => void logout()}>
              Salir
            </button>
          ) : (
            <>
              <Link to="/pedir" className="font-semibold text-pine">
                Pedir
              </Link>
              <Link to="/login">Entrar</Link>
            </>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-5 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10 lg:py-10">
        <aside className="hidden lg:block">
          <div className="sticky top-8 space-y-8">
            <div>
              <ShopLockup
                name={shop.name}
                mark={shop.mark}
                titleClass="font-display text-2xl italic text-pine"
                markClass="h-11 w-11 rounded-xl object-cover"
              />
              <p className="mt-2 text-[11px] font-semibold tracking-[0.2em] text-copper uppercase">Menú digital</p>
            </div>
            <nav className="space-y-1 text-sm">
              <a href="#del-horno" className="block rounded-lg px-2 py-1.5 text-ink/70 transition hover:bg-card">
                Del horno
              </a>
              <a href="#como-pedir" className="block rounded-lg px-2 py-1.5 text-ink/70 transition hover:bg-card">
                Cómo pedir
              </a>
              <a href="#entrega" className="block rounded-lg px-2 py-1.5 text-ink/70 transition hover:bg-card">
                Entrega
              </a>
            </nav>
            <div className="space-y-2 border-t border-line pt-5 text-sm">
              <Link
                to="/pedir"
                className="block rounded-xl bg-pine px-3 py-2 text-center font-semibold text-white"
              >
                Pedir en línea
              </Link>
              <Link
                to="/promos"
                className="block rounded-xl border border-line px-3 py-2 text-center font-semibold text-ink/70"
              >
                Promociones
              </Link>
              {isClient ? (
                <Link
                  to="/mis-pedidos"
                  className="block rounded-xl border border-pine px-3 py-2 text-center font-semibold text-pine"
                >
                  Mis pedidos
                </Link>
              ) : null}
              {isClient ? (
                <button type="button" className="block w-full text-left text-ink/55" onClick={() => void logout()}>
                  Salir
                </button>
              ) : (
                <Link to="/login" className="block text-ink/55">
                  Entrar
                </Link>
              )}
              <p className="pt-3 text-[10px] tracking-[0.12em] text-ink/35 uppercase">{appVersion}</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 space-y-10 pb-28 lg:pb-4">
          <section className="relative min-h-[68vh] overflow-hidden rounded-[2rem] bg-ink text-white">
            {heroImage ? (
              <img src={heroImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#b85a28] via-[#e39a45] to-[#f6d7a2]">
                <div className="absolute inset-0 flex items-center justify-center opacity-40">
                  <PotatoArt sku={heroItem?.sku ?? "CLASICA"} />
                </div>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-ink/65 via-ink/30 to-ink/85" />
            <div className="relative flex min-h-[68vh] flex-col justify-between p-6 sm:p-9">
              <div className="flex items-start justify-between gap-3">
                <div className="rounded-2xl bg-ink/25 px-2.5 py-1.5 backdrop-blur-sm">
                  <ShopLockup
                    name={shop.name}
                    mark={shop.mark}
                    titleClass="font-display text-2xl italic text-white"
                    markClass="h-11 w-11 rounded-xl object-cover"
                  />
                </div>
                <div className="hidden gap-2 text-xs sm:flex">
                  {isClient ? (
                    <>
                      <Link
                        to="/mis-pedidos"
                        className="rounded-full bg-ink/25 px-3 py-1.5 text-white/85 backdrop-blur-sm"
                      >
                        Mis pedidos
                      </Link>
                      <Link
                        to="/perfil"
                        className="rounded-full bg-ink/25 px-3 py-1.5 text-white/85 backdrop-blur-sm"
                      >
                        Perfil
                      </Link>
                      <button
                        type="button"
                        className="rounded-full bg-ink/25 px-3 py-1.5 text-white/85 backdrop-blur-sm"
                        onClick={() => void logout()}
                      >
                        Salir
                      </button>
                    </>
                  ) : (
                    <Link to="/login" className="rounded-full bg-ink/25 px-3 py-1.5 text-white/85 backdrop-blur-sm">
                      Entrar
                    </Link>
                  )}
                </div>
              </div>
              <div className="max-w-2xl">
                <p className="text-[11px] tracking-[0.3em] text-[#e7c7a4] uppercase">
                  Papas al horno · Hecho al momento
                </p>
                <h1 className="mt-3 text-4xl leading-[1.02] font-semibold tracking-tight sm:text-6xl">
                  Para comer aquí
                  <br />o llevártelas.
                </h1>
                <p className="mt-4 max-w-md text-base leading-relaxed text-white/75">
                  {actor
                    ? "Se hornean aquí y se sirven en charola. Con CiGo, la visita queda en tu cuenta."
                    : "Se puede ver sin CiGo. Si traes la credencial, la visita queda en tu cuenta."}
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link
                    to="/pedir"
                    className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-ink"
                  >
                    Pedir en línea
                  </Link>
                  <Link
                    to="/promos"
                    className="rounded-full border border-white/40 px-5 py-2.5 text-sm font-semibold text-white"
                  >
                    Promociones
                  </Link>
                  <a
                    href="#del-horno"
                    className="rounded-full border border-white/40 px-5 py-2.5 text-sm font-semibold text-white"
                  >
                    Ver menú
                  </a>
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-[11px] text-white/55">
                <span>Recoger en el puesto</span>
                <span>·</span>
                <span>Entrega a pie</span>
              </div>
            </div>
          </section>

          {error ? (
            <p role="alert" className="text-sm text-brick">
              {error}
            </p>
          ) : null}

          <ClientAccountBanner card={card} promotions={livePromotions} linkToProfile />

          <nav className="sticky top-14 z-20 -mx-4 flex gap-2 overflow-x-auto border-b border-line bg-paper/95 px-4 py-2 backdrop-blur lg:hidden">
            <a href="#del-horno" className="shrink-0 rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-ink/65">
              Del horno
            </a>
            <a href="#como-pedir" className="shrink-0 rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-ink/65">
              Cómo pedir
            </a>
            <a href="#entrega" className="shrink-0 rounded-full bg-card px-3 py-1.5 text-xs font-semibold text-ink/65">
              Entrega
            </a>
          </nav>

          <section id="del-horno" className="scroll-mt-32">
            <MenuSectionHeading
              index="01"
              kicker="Menú"
              title="Del horno"
              text="Lo que hay hoy. Se hornea al momento; si algo se acaba, te lo decimos al confirmar."
            />
            {items.length === 0 ? (
              <p className="mt-4 text-sm text-ink/55">Todavía no hay productos publicados.</p>
            ) : (
              <div className="mt-2">
                {items.map((item, index) => {
                  const story = storyFor(item.sku);
                  return (
                    <article
                      key={item.id}
                      className="grid gap-5 border-b border-line py-6 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline justify-between gap-4">
                          <div>
                            <p className="font-mono text-[11px] text-ink/35">
                              {String(index + 1).padStart(2, "0")}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <h3 className="text-xl font-semibold text-ink">{item.name}</h3>
                              {item.seasonal ? (
                                <span className="rounded-full bg-[#f4e3c8] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-copper uppercase">
                                  De temporada
                                </span>
                              ) : null}
                              {item.eventOnly ? (
                                <span className="rounded-full border border-pine/20 bg-card px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-pine uppercase">
                                  Solo eventos
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <p className="shrink-0 text-lg font-semibold tabular-nums text-pine">
                            {menuPrice(item)}
                          </p>
                        </div>
                        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink/65">
                          {item.description || story.line}
                        </p>
                        {item.ratingCount > 0 ? (
                          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink/55">
                            <RatingStars value={item.ratingAvg} className="text-xs" />
                            <span>
                              {item.ratingAvg.toFixed(1)} · {item.ratingCount}{" "}
                              {item.ratingCount === 1 ? "reseña" : "reseñas"}
                            </span>
                          </p>
                        ) : null}
                        {item.credentialEligible && item.credentialPriceCents != null ? (
                          <p className="mt-1 text-[11px] font-semibold text-moss">
                            Precio {item.credentialLabel ?? "con credencial"} aplicado
                          </p>
                        ) : item.credentialTeaserPriceCents != null ? (
                          <p className="mt-1 text-[11px] text-copper">
                            Con {item.credentialLabel ?? "credencial"}: {money(item.credentialTeaserPriceCents)} ·{" "}
                            <Link to={actor ? "/pedir" : "/login"} className="underline">
                              únete a la beta
                            </Link>
                          </p>
                        ) : null}
                        {item.promotion?.live ? (
                          <p className="mt-2 text-xs font-semibold text-copper">{item.promotion.name}</p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink/55">
                          <span>
                            Ruta <strong className="font-semibold text-ink/75">{money(item.priceCents)}</strong>
                          </span>
                          {item.deliveryPriceCents > 0 ? (
                            <span>
                              Entrega{" "}
                              <strong className="font-semibold text-ink/75">{money(item.deliveryPriceCents)}</strong>
                            </span>
                          ) : null}
                          {item.uberPriceCents > 0 ? (
                            <span>
                              Uber Eats{" "}
                              <strong className="font-semibold text-ink/75">{money(item.uberPriceCents)}</strong>
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="mt-3 text-[11px] font-semibold tracking-[0.14em] text-pine uppercase underline underline-offset-4"
                          onClick={() => setPhoto(item)}
                        >
                          Ver ficha
                        </button>
                      </div>
                      <button
                        type="button"
                        className="group relative overflow-hidden rounded-2xl bg-paper"
                        aria-label={`Ver la foto de ${item.name}`}
                        onClick={() => setPhoto(item)}
                      >
                        {item.hasImage ? (
                          <img
                            key={item.imageRev}
                            src={itemPhoto(item.id, item.imageRev)}
                            alt=""
                            className="h-40 w-full object-cover transition duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className={`flex h-40 items-center justify-center overflow-hidden bg-gradient-to-br ${story.wash}`}>
                            <div className="scale-90">
                              <PotatoArt sku={item.sku} />
                            </div>
                          </div>
                        )}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section id="como-pedir" className="scroll-mt-32">
            <MenuSectionHeading
              index="02"
              kicker="Pedido"
              title="Cómo pedir"
              text="Sin filas y sin adivinar el tiempo. Tú pides, nosotros confirmamos."
            />
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {steps.map((step) => (
                <div key={step.n} className="rounded-2xl border border-line bg-card p-4">
                  <p className="font-mono text-[11px] text-copper">{step.n}</p>
                  <h3 className="mt-2 text-base font-semibold text-ink">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/60">{step.text}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/pedir" className="rounded-full bg-pine px-5 py-2.5 text-sm font-semibold text-white">
                Empezar pedido
              </Link>
              {!actor ? (
                <Link
                  to="/login"
                  className="rounded-full border border-pine px-5 py-2.5 text-sm font-semibold text-pine"
                >
                  Entrar
                </Link>
              ) : null}
            </div>
          </section>

          <section id="entrega" className="scroll-mt-32">
            <MenuSectionHeading
              index="03"
              kicker="Entrega"
              title="Entrega a pie"
              text="Si estás cerca del puesto, te llevamos. Si no, te decimos cómo pedir por Uber Eats o pasar a recoger."
            />
            <div className="mt-4">
              <DeliveryZoneCheck />
            </div>
          </section>

          <footer className="border-t border-line pt-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <ShopLockup
                  name={shop.name}
                  mark={shop.mark}
                  titleClass="font-display text-xl italic text-pine"
                  markClass="h-9 w-9 rounded-lg object-cover"
                />
                <p className="mt-2 max-w-xs text-xs leading-relaxed text-ink/50">
                  Papas al horno, hechas al momento. Recoge en el puesto o pide entrega a pie.
                </p>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <Link to="/pedir" className="font-semibold text-pine">
                  Pedir en línea
                </Link>
                <Link to={isClient ? "/perfil" : "/login"} className="text-ink/55">
                  {isClient ? "Mi perfil" : "Entrar"}
                </Link>
                <Link to="/privacidad" className="text-ink/55">Privacidad</Link>
                <Link to="/terminos" className="text-ink/55">Términos</Link>
                <a href="/landing/" className="text-ink/55">Conoce la plataforma</a>
              </div>
            </div>
            <p className="mt-6 text-[11px] text-ink/40">
              © {new Date().getFullYear()} {shop.name}. Todos los derechos reservados.
            </p>
          </footer>
        </main>
      </div>

      {photo ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[#1c1915]/92 p-4" onClick={() => setPhoto(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={photo.name}
            className="mx-auto grid w-full max-w-5xl items-start gap-4 md:grid-cols-[minmax(0,1.15fr)_minmax(16rem,0.85fr)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="overflow-hidden rounded-2xl bg-card">
              {photo.hasImage ? (
                <img
                  src={itemPhoto(photo.id, photo.imageRev)}
                  alt={photo.name}
                  className="max-h-[min(78dvh,48rem)] w-full object-contain"
                />
              ) : (
                <div className={`bg-gradient-to-br ${storyFor(photo.sku).wash}`}>
                  <PotatoArt sku={photo.sku} />
                </div>
              )}
            </div>
            <div className="rounded-2xl bg-card p-5 text-ink">
              <p className="text-xs font-semibold tracking-[0.16em] text-copper uppercase">Ficha</p>
              <h2 className="type-h2 mt-1 text-pine">{photo.name}</h2>
              {photo.seasonal ? (
                <span className="mt-1 inline-block rounded-full bg-[#f4e3c8] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-copper uppercase">
                  De temporada
                </span>
              ) : null}
              {photo.eventOnly ? (
                <>
                  <span className="mt-1 inline-block rounded-full border border-pine/20 bg-paper px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-pine uppercase">
                    Solo eventos
                  </span>
                  <p className="mt-1 text-xs text-ink/55">Se cotiza solo para eventos.</p>
                </>
              ) : null}
              <p className="numeric mt-2 text-xl font-semibold">{menuPrice(photo)}</p>
              {photo.credentialEligible && photo.credentialPriceCents != null ? (
                <p className="text-xs font-semibold text-moss">
                  Precio {photo.credentialLabel ?? "con credencial"} aplicado
                </p>
              ) : photo.credentialTeaserPriceCents != null ? (
                <p className="text-xs text-copper">
                  Con {photo.credentialLabel ?? "credencial"}: {money(photo.credentialTeaserPriceCents)} ·{" "}
                  <Link to={actor ? "/pedir" : "/login"} className="underline">
                    únete a la beta
                  </Link>
                </p>
              ) : null}
              {photo.promotion?.live ? <p className="text-sm text-copper">{photo.promotion.name}</p> : null}
              <div className="mt-3 grid grid-cols-3 divide-x divide-line rounded-xl border border-line text-center text-[11px]">
                <div className="px-2 py-2">
                  <p className="text-ink/45 uppercase">Ruta</p>
                  <p className="mt-0.5 font-semibold tabular-nums">{money(photo.priceCents)}</p>
                </div>
                <div className="px-2 py-2">
                  <p className="text-ink/45 uppercase">Entrega</p>
                  <p className="mt-0.5 font-semibold tabular-nums">{money(photo.deliveryPriceCents)}</p>
                </div>
                <div className="px-2 py-2">
                  <p className="text-ink/45 uppercase">Uber Eats</p>
                  <p className="mt-0.5 font-semibold tabular-nums">{money(photo.uberPriceCents)}</p>
                </div>
              </div>
              <p className="mt-3 text-ink/80">{photo.description || storyFor(photo.sku).line}</p>
              {nutritionRows(photo).length ? (
                <table className="data-table mt-4 text-sm">
                  <caption className="mb-2 text-left text-xs font-semibold tracking-wide text-ink/50 uppercase">
                    Información nutrimental
                  </caption>
                  <tbody>
                    {nutritionRows(photo).map(([label, value]) => (
                      <tr key={label} className="border-t border-line">
                        <th className="py-1.5 pr-3 text-left font-medium">{label}</th>
                        <td className="num py-1.5">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {photo.allergens ? <p className="mt-3 text-sm">Alérgenos: {photo.allergens}</p> : null}
              <div className="mt-4 border-t border-line pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Reseñas</h3>
                  {itemReviews && itemReviews.summary.count > 0 ? (
                    <span className="flex items-center gap-1 text-xs text-ink/60">
                      <RatingStars value={itemReviews.summary.average} className="text-xs" />
                      {itemReviews.summary.average.toFixed(1)} · {itemReviews.summary.count}
                    </span>
                  ) : null}
                </div>
                {!itemReviews ? (
                  <p className="mt-2 text-sm text-ink/50">Cargando reseñas…</p>
                ) : itemReviews.reviews.length === 0 ? (
                  <p className="mt-2 text-sm text-ink/55">Todavía no hay reseñas. Pide y califica este producto.</p>
                ) : (
                  <ul className="mt-2 space-y-3">
                    {itemReviews.reviews.slice(0, 6).map((review) => (
                      <li key={review.id} className="rounded-xl bg-paper px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{review.reviewer}</span>
                          <RatingStars value={review.rating} className="text-xs" />
                        </div>
                        {review.comment ? <p className="mt-1 text-sm text-ink/75">{review.comment}</p> : null}
                        <p className="mt-1 text-[11px] text-ink/40">{mexicoDateTime(review.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Button variant="secondary" className="mt-4" onClick={() => setPhoto(null)}>
                Cerrar
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {isClient ? (
        <ClientBottomNav hiddenOnDesktop />
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 p-3 backdrop-blur lg:hidden">
          <Link
            to="/pedir"
            className="block rounded-full bg-pine px-4 py-3 text-center text-sm font-semibold text-white"
          >
            Pedir en línea
          </Link>
        </div>
      )}
    </div>
  );
}

type VisitLine = { name: string; qtyMilli: number; unitPriceCents: number; lineCents: number };
type Visit = {
  id: string;
  number: number;
  when: string;
  totalCents: number;
  discountCents: number;
  payMethod: string;
  feeCents: number;
  pieces: number;
  stars: number;
  lines: VisitLine[];
};
type OrderPaymentRow = {
  id: string;
  kind: string;
  method: string;
  status: string;
  amountCents: number;
  feeCents: number;
  paidAt: string | null;
  createdAt: string;
};
type OrderTicket = {
  id: string;
  number: number;
  status: string;
  fulfillment: "DELIVERY" | "PICKUP";
  scheduledFor: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  cancelReason: string | null;
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  createdAt: string;
  lines: { itemId: string; name: string; unit: string; qtyMilli: number; unitPriceCents: number; totalCents: number }[];
  payments: OrderPaymentRow[];
};
type MergePreview = {
  monthKey: string;
  target: { id: string; displayName: string; email: string | null; did: string | null; didName: string | null; googleName: string | null };
  source: { id: string; displayName: string; email: string | null; did: string | null; didName: string | null; googleName: string | null };
  counts: {
    orders: number;
    activeOrders: number;
    sales: number;
    reviews: number;
    addresses: number;
    charges: number;
    credentials: number;
    sessions: number;
  };
  loyalty: {
    targetStars: number;
    sourceStars: number;
    starsKept: number;
    targetRedeemed: boolean;
    sourceRedeemed: boolean;
    redeemedAfter: boolean;
  };
  marketing: { target: boolean; source: boolean; statusAfter: string | null };
  access: { google: boolean; did: boolean; password: boolean; moved: string[]; retired: string[] };
};

type Profile = {
  memberSince: string;
  phone: string | null;
  nickname: string | null;
  loyalty: LoyaltyCard;
  promotions: LivePromotion[];
  totals: { visits: number; spentCents: number; pieces: number; discountCents: number };
  visits: Visit[];
  orders: OrderTicket[];
  marketing: {
    consentEmail: boolean;
    consentWhatsapp: boolean;
    status: string;
    updatedAt: string;
  } | null;
};

const ORDER_STATUS_LABEL: Record<string, string> = {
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

const PAYMENT_KIND_LABEL: Record<string, string> = {
  DEPOSIT: "Anticipo",
  BALANCE: "Saldo",
  PENALTY: "Penalización",
  REFUND: "Reembolso",
};

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  PEY: "PEY",
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
};

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PENDING: "Pendiente",
  PAID: "Pagado",
  REFUNDED: "Reembolsado",
  FAILED: "Falló",
  CANCELLED: "Cancelado",
};

export function ProfilePage() {
  const { actor, refresh } = useSession();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [nickname, setNickname] = useState("");
  const [nicknameBusy, setNicknameBusy] = useState(false);
  const [nicknameNote, setNicknameNote] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkNote, setLinkNote] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const [didBusy, setDidBusy] = useState(false);
  const [didHint, setDidHint] = useState("");
  const [mergeDidHint, setMergeDidHint] = useState("");
  const [accessOpen, setAccessOpen] = useState(false);
  const [unlinkConfirm, setUnlinkConfirm] = useState<"google" | "did" | null>(null);
  const [marketingBusy, setMarketingBusy] = useState(false);
  const [mergeProposal, setMergeProposal] = useState<{
    id: string;
    expiresAt: string;
    preview: MergePreview;
  } | null>(null);
  const [mergeWord, setMergeWord] = useState("");
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeError, setMergeError] = useState("");
  const [mergeNote, setMergeNote] = useState("");
  const [mergeEmail, setMergeEmail] = useState("");
  const [mergePassword, setMergePassword] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  async function loadProfile() {
    const data = await api<Profile>("/api/me/visits");
    setProfile(data);
    setNickname(data.nickname ?? "");
  }

  useEffect(() => {
    loadProfile().catch((err: Error) => setError(err.message));
  }, []);

  async function linkGoogle(credential: string) {
    setGoogleBusy(true);
    setLinkError("");
    setLinkNote("");
    try {
      await api("/api/auth/google/link", { method: "POST", body: JSON.stringify({ credential }) });
      await refresh();
      setLinkNote("Google vinculado a tu cuenta.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo vincular Google");
    } finally {
      setGoogleBusy(false);
    }
  }

  async function linkDid() {
    setDidBusy(true);
    setLinkError("");
    setLinkNote("");
    setDidHint("");
    try {
      const proof = await signDid("link", "paseo", setDidHint);
      await api("/api/auth/did/link", { method: "POST", body: JSON.stringify(proof) });
      await refresh();
      await loadProfile();
      setLinkNote("DID vinculado a tu cuenta.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo vincular el DID");
    } finally {
      setDidBusy(false);
    }
  }

  async function linkCigo() {
    setDidBusy(true);
    setLinkError("");
    setLinkNote("");
    setDidHint("");
    try {
      const proof = await presentCredentialForLink(setDidHint);
      await api("/api/auth/did/link", { method: "POST", body: JSON.stringify(proof) });
      await refresh();
      await loadProfile();
      setLinkNote("Credencial CiGo vinculada a tu cuenta.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo vincular CiGo");
    } finally {
      setDidBusy(false);
    }
  }

  async function unlinkGoogle() {
    setGoogleBusy(true);
    setLinkError("");
    setLinkNote("");
    try {
      await api("/api/auth/google/unlink", { method: "POST" });
      await refresh();
      await loadProfile();
      setUnlinkConfirm(null);
      setLinkNote("Google desvinculado de tu cuenta.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo desvincular Google");
    } finally {
      setGoogleBusy(false);
    }
  }

  async function unlinkDid() {
    setDidBusy(true);
    setLinkError("");
    setLinkNote("");
    try {
      await api("/api/auth/did/unlink", { method: "POST" });
      await refresh();
      await loadProfile();
      setUnlinkConfirm(null);
      setLinkNote("DID desvinculado. Las credenciales activas quedaron revocadas.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo desvincular el DID");
    } finally {
      setDidBusy(false);
    }
  }

  async function previewMerge(payload: Record<string, unknown>) {
    setMergeBusy(true);
    setMergeDidHint("");
    setMergeError("");
    setMergeNote("");
    setMergeProposal(null);
    setMergeWord("");
    try {
      const result = await api<{
        merge: { id: string; expiresAt: string; preview: MergePreview };
      }>("/api/me/merge/preview", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setMergeProposal(result.merge);
      setMergeNote("Revisa el resumen. Si todo cuadra, escribe FUSIONAR para confirmar.");
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : "No se pudo comprobar la otra cuenta");
    } finally {
      setMergeBusy(false);
    }
  }

  function mergeAuraError(err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const lower = message.toLowerCase();
    if (lower.includes("aura_locked") || lower.includes("bloqueada") || lower.includes("locked")) {
      return "Aura sigue con el vault cerrado para la firma. Abre el icono de Aura, desbloquea el vault, y si aparece la pantalla «Autorizar dapp» pulsa Aprobar. Luego vuelve a pulsar «Probar con Aura».";
    }
    if (lower.includes("domain linkage")) {
      return `${message} Revisa que /.well-known/did-configuration.json responda en este dominio.`;
    }
    if (lower.includes("needs_approval")) {
      return "Aura todavía no autorizó este sitio. En la ventana de Aura pulsa Aprobar; si no aparece, abre el icono de Aura.";
    }
    return message;
  }

  async function previewDidMerge() {
    setDidBusy(true);
    setMergeDidHint("");
    setMergeError("");
    setMergeNote("");
    try {
      const proof = await signDid("merge", "paseo", setMergeDidHint);
      setMergeDidHint("");
      await previewMerge({ method: "DID", ...proof });
    } catch (err) {
      setMergeDidHint("");
      setMergeError(mergeAuraError(err));
    } finally {
      setDidBusy(false);
    }
  }

  function previewPasswordMerge() {
    if (!mergeEmail.trim() || !mergePassword) {
      setMergeError("Escribe el correo y la contraseña de la otra cuenta.");
      return;
    }
    void previewMerge({
      method: "PASSWORD",
      email: mergeEmail.trim(),
      password: mergePassword,
    });
  }

  async function confirmMerge() {
    if (!mergeProposal || mergeWord.trim().toUpperCase() !== "FUSIONAR") return;
    setMergeBusy(true);
    setMergeError("");
    setMergeNote("");
    try {
      await api(`/api/me/merge/${mergeProposal.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({ confirmation: mergeWord }),
      });
      await refresh();
      await loadProfile();
      setMergeProposal(null);
      setMergeWord("");
      setMergePassword("");
      setMergeNote("Cuentas unificadas. Tus pedidos, visitas y lealtad ya están en esta cuenta.");
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : "No se pudieron unificar las cuentas");
    } finally {
      setMergeBusy(false);
    }
  }

  async function cancelMarketing() {
    setMarketingBusy(true);
    setLinkError("");
    setLinkNote("");
    try {
      await api("/api/me/beta-interest", {
        method: "POST",
        body: JSON.stringify({ consentEmail: false, consentWhatsapp: false }),
      });
      await loadProfile();
      setLinkNote("Cancelamos los avisos de marketing. Tus correos y mensajes de pedido siguen funcionando.");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo cancelar el consentimiento");
    } finally {
      setMarketingBusy(false);
    }
  }

  async function deleteAccount() {
    setDeleteBusy(true);
    setLinkError("");
    setLinkNote("");
    try {
      await api("/api/me", {
        method: "DELETE",
        body: JSON.stringify({ confirmation: deleteWord }),
      });
      window.location.assign("/?cuenta=eliminada");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "No se pudo eliminar la cuenta");
      setDeleteBusy(false);
    }
  }

  async function saveNickname() {
    setNicknameBusy(true);
    setNicknameNote("");
    try {
      const result = await api<{ nickname: string | null }>("/api/me/profile", {
        method: "PUT",
        body: JSON.stringify({ nickname: nickname.trim() }),
      });
      setProfile((current) => (current ? { ...current, nickname: result.nickname } : current));
      setNickname(result.nickname ?? "");
      setNicknameNote(result.nickname ? "Apodo guardado." : "Se usará tu primer nombre en las reseñas.");
    } catch (err) {
      setNicknameNote(err instanceof Error ? err.message : "No se pudo guardar el apodo");
    } finally {
      setNicknameBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="text-xs tracking-[0.12em] text-copper uppercase">Tu mesa</p>
        <h1 className="type-display mt-2 text-pine">{actor?.displayName ?? "Cliente"}</h1>
        {actor && (actor.googleName || actor.didName) ? (
          <p className="mt-1 text-xs text-ink/50">
            {actor.googleName ? `Google: ${actor.googleName}` : ""}
            {actor.googleName && actor.didName ? " · " : ""}
            {actor.didName ? `Aura: ${actor.didName}` : ""}
          </p>
        ) : null}
        <p className="mt-3 text-ink/70">
          {profile ? `Cliente desde ${profile.memberSince}` : "Cargando tus visitas…"}
          {profile?.phone ? ` · ${profile.phone}` : ""}
        </p>
        <button
          type="button"
          className="mt-3 inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-sm font-medium text-pine shadow-sm transition hover:border-pine/40 hover:bg-paper"
          onClick={() => setAccessOpen(true)}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <rect x="5" y="10" width="14" height="10" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          </svg>
          Accesos y seguridad
        </button>
      </header>
      {error ? <p role="alert" className="text-sm text-brick">{error}</p> : null}
      {profile ? (
        <>
          <ClientAccountBanner card={profile.loyalty} promotions={profile.promotions ?? []} />
          <section className="rounded-[2rem] border border-line bg-card px-5 py-4">
            <h2 className="type-h2 text-pine">Nombre público</h2>
            <p className="mt-1 text-sm text-ink/70">
              Así aparecerás en las reseñas de productos. Si lo dejas vacío, usamos tu primer nombre.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                maxLength={30}
                placeholder="Ej. PapaLover"
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
              />
              <button
                type="button"
                className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={nicknameBusy}
                onClick={() => void saveNickname()}
              >
                {nicknameBusy ? "Guardando…" : "Guardar apodo"}
              </button>
            </div>
            {nicknameNote ? <p className="mt-2 text-xs text-pine">{nicknameNote}</p> : null}
          </section>
          <section className="grid grid-cols-3 gap-3">
            <Stat label="Visitas" value={String(profile.totals.visits)} />
            <Stat label="Papas" value={String(profile.totals.pieces)} />
            <Stat label="En la mesa" value={money(profile.totals.spentCents)} />
          </section>
          {profile.totals.discountCents > 0 ? (
            <p className="text-sm text-moss">Llevas {money(profile.totals.discountCents)} de premio aplicado.</p>
          ) : null}
          <section className="space-y-3">
            <div className="flex items-end justify-between gap-2">
              <h2 className="type-h2 text-pine">Pedidos en línea</h2>
              <span className="text-xs text-ink/45">{profile.orders.length} pedidos</span>
            </div>
            {profile.orders.length === 0 ? (
              <p className="rounded-[2rem] border border-line bg-card px-5 py-6 text-ink/75">
                Todavía no tienes pedidos en línea. Cuando pidas, aquí verás el detalle y los pagos.
              </p>
            ) : (
              profile.orders.map((order) => (
                <details key={order.id} className="rounded-[2rem] border border-line bg-card px-5 py-4 [&::-webkit-details-marker]:hidden">
                  <summary className="cursor-pointer list-none">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">
                          #{order.number} · {ORDER_STATUS_LABEL[order.status] ?? order.status}
                        </p>
                        <p className="mt-0.5 text-xs text-ink/55">
                          {mexicoDateTime(order.createdAt)} · {order.fulfillment === "DELIVERY" ? "Entrega" : "Recoger"}
                          {order.scheduledFor ? ` · ${mexicoDateTime(order.scheduledFor)}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="numeric text-sm font-semibold">{money(order.totalCents)}</p>
                        <p className="text-[11px] text-ink/55">
                          Pagado {money(order.paidCents)}
                          {order.pendingCents > 0 ? ` · falta ${money(order.pendingCents)}` : ""}
                        </p>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] font-medium text-pine">Ver detalle del pedido y sus pagos</p>
                  </summary>
                  <div className="mt-3 space-y-3 border-t border-line pt-3">
                    {order.deliveryAddress ? <p className="text-xs text-ink/60">Entrega: {order.deliveryAddress}</p> : null}
                    {order.notes ? <p className="text-xs text-ink/60">Nota: {order.notes}</p> : null}
                    {order.cancelReason ? <p className="text-xs text-brick">Motivo: {order.cancelReason}</p> : null}
                    <ul className="space-y-1 text-sm">
                      {order.lines.map((line) => (
                        <li key={`${order.id}-${line.itemId}`} className="flex justify-between gap-3">
                          <span>{qty(line.qtyMilli)} {line.name}</span>
                          <span className="numeric text-ink/60">{money(line.totalCents)}</span>
                        </li>
                      ))}
                    </ul>
                    {["DELIVERED", "PICKED_UP", "CLOSED"].includes(order.status) ? (
                      <Link to="/pedir" className="text-xs font-semibold text-pine underline">
                        Calificar productos en Mis pedidos
                      </Link>
                    ) : null}
                    <div>
                      <h3 className="text-[11px] font-semibold tracking-[0.14em] text-ink/45 uppercase">Pagos</h3>
                      {order.payments.length === 0 ? (
                        <p className="mt-1 text-xs text-ink/55">Sin pagos registrados.</p>
                      ) : (
                        <ul className="mt-1 space-y-1">
                          {order.payments.map((payment) => (
                            <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2 text-xs">
                              <div className="min-w-0">
                                <p className="font-medium text-ink/80">
                                  {PAYMENT_KIND_LABEL[payment.kind] ?? payment.kind} ·{" "}
                                  {PAYMENT_METHOD_LABEL[payment.method] ?? payment.method}
                                </p>
                                <p className="text-[11px] text-ink/50">
                                  {PAYMENT_STATUS_LABEL[payment.status] ?? payment.status}
                                  {payment.paidAt
                                    ? ` · ${mexicoDateTime(payment.paidAt)}`
                                    : ` · creado ${mexicoDateTime(payment.createdAt)}`}
                                </p>
                              </div>
                              <span className="numeric shrink-0 font-medium">
                                {money(payment.amountCents)}
                                {payment.feeCents > 0
                                  ? ` + comisión ${money(payment.feeCents)}`
                                  : " · sin comisión"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </details>
              ))
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-end justify-between gap-2">
              <h2 className="type-h2 text-pine">Compras en el puesto</h2>
              <span className="text-xs text-ink/45">{profile.visits.length} tickets</span>
            </div>
            {profile.visits.length === 0 ? (
              <p className="rounded-[2rem] border border-line bg-card px-5 py-6 text-ink/75">
                Todavía no hay una papa a tu nombre. Pídela en caja y enseña la credencial de CiGo: la visita queda en este perfil.
              </p>
            ) : (
              profile.visits.map((visit) => (
                <article key={visit.id} className="rounded-[2rem] border border-line bg-card px-5 py-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm text-ink/60">{visit.when}</p>
                    <p className="numeric font-medium">{money(visit.totalCents)}</p>
                  </div>
                  <ul className="mt-3 space-y-1 text-sm">
                    {visit.lines.map((line, index) => (
                      <li key={`${visit.id}-${index}`} className="flex justify-between gap-3">
                        <span>{qty(line.qtyMilli)} {line.name}</span>
                        <span className="numeric text-ink/60">{money(line.lineCents)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-ink/50">
                    Pago: {PAYMENT_METHOD_LABEL[visit.payMethod] ?? visit.payMethod}
                    {visit.feeCents > 0 ? ` · comisión ${money(visit.feeCents)}` : " · sin comisión"}
                  </p>
                  <p className="mt-2 text-sm text-copper">
                    {visit.stars === 1 ? "1 estrella" : `${visit.stars} estrellas`}
                    {visit.discountCents > 0 ? ` · premio ${money(visit.discountCents)}` : ""}
                  </p>
                </article>
              ))
            )}
          </section>
        </>
      ) : null}
      {!profile && !error ? <Loading label="Cargando tus visitas…" /> : null}

      {accessOpen ? (
        <Modal title="Accesos y seguridad" onClose={() => setAccessOpen(false)}>
          <p className="text-sm text-ink/65">
            Entra con Google, Aura o tu credencial CiGo. Vincula los métodos para conservar pedidos, lealtad y reseñas.
          </p>
          <div className="mt-4 space-y-3">
            <div className="rounded-2xl border border-line bg-paper px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-base font-semibold text-ink/70 shadow-sm">G</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Google</p>
                    <p className="text-xs text-ink/55">Entra sin contraseña y conserva tu historial.</p>
                    {actor?.googleName ? (
                      <p className="mt-1 text-xs text-ink/65">Nombre en Google: <span className="font-medium text-ink/85">{actor.googleName}</span></p>
                    ) : null}
                  </div>
                </div>
                {actor?.googleLinked ? (
                  <span className="rounded-full bg-[#e8f3ed] px-2 py-0.5 text-[11px] font-semibold text-moss">Vinculado</span>
                ) : null}
              </div>
              {!actor?.googleLinked ? (
                <div className="mt-3">
                  <GoogleLinkButton onCredential={(credential) => void linkGoogle(credential)} />
                  {googleBusy ? <p className="mt-1 text-xs text-ink/55">Vinculando…</p> : null}
                </div>
              ) : actor?.did || actor?.hasPassword ? (
                unlinkConfirm === "google" ? (
                  <div className="mt-3 rounded-xl border border-brick/25 bg-white px-3 py-2.5">
                    <p className="text-xs leading-relaxed text-ink/70">
                      ¿Desvincular Google? Podrás seguir entrando {actor?.hasPassword ? "con tu contraseña" : "con tu DID"}.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="rounded-lg bg-brick px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        disabled={googleBusy}
                        onClick={() => void unlinkGoogle()}
                      >
                        {googleBusy ? "Desvinculando…" : "Sí, desvincular"}
                      </button>
                      <button type="button" className="rounded-lg px-3 py-1.5 text-xs text-ink/60" onClick={() => setUnlinkConfirm(null)}>
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mt-3 text-xs font-medium text-brick underline underline-offset-2"
                    onClick={() => setUnlinkConfirm("google")}
                  >
                    Desvincular Google
                  </button>
                )
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-ink/55">
                  Para desvincular Google, primero crea una contraseña o vincula tu DID.
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-line bg-paper px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pine text-[10px] font-semibold tracking-wide text-white">DID</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">DID / Aura</p>
                    <p className="text-xs text-ink/55">Tu identidad did:peranto.</p>
                    {actor?.didName ? (
                      <p className="mt-1 text-xs text-ink/65">Nombre en Aura: <span className="font-medium text-ink/85">{actor.didName}</span></p>
                    ) : null}
                  </div>
                </div>
                {actor?.did ? (
                  <span className="rounded-full bg-[#e8f3ed] px-2 py-0.5 text-[11px] font-semibold text-moss">Vinculado</span>
                ) : null}
              </div>
              {actor?.did ? (
                <>
                  <p className="mt-2 break-all rounded-xl bg-white/70 px-2 py-1 font-mono text-[11px] text-ink/60">{actor.did}</p>
                  {actor?.googleLinked || actor?.hasPassword ? (
                    unlinkConfirm === "did" ? (
                      <div className="mt-2 rounded-xl border border-brick/25 bg-white px-3 py-2.5">
                        <p className="text-xs leading-relaxed text-ink/70">
                          ¿Desvincular tu DID? Se revocarán tus credenciales activas. Podrás seguir entrando{" "}
                          {actor?.googleLinked ? "con Google" : "con tu contraseña"}.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="rounded-lg bg-brick px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                            disabled={didBusy}
                            onClick={() => void unlinkDid()}
                          >
                            {didBusy ? "Desvinculando…" : "Sí, desvincular"}
                          </button>
                          <button type="button" className="rounded-lg px-3 py-1.5 text-xs text-ink/60" onClick={() => setUnlinkConfirm(null)}>
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="mt-2 text-xs font-medium text-brick underline underline-offset-2"
                        onClick={() => setUnlinkConfirm("did")}
                      >
                        Desvincular DID
                      </button>
                    )
                  ) : (
                    <p className="mt-2 text-xs leading-relaxed text-ink/55">
                      Para desvincular tu DID, primero crea una contraseña o vincula Google.
                    </p>
                  )}
                </>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine disabled:opacity-40"
                    disabled={didBusy}
                    onClick={() => void linkDid()}
                  >
                    {didBusy ? "Firmando…" : "Vincular con Aura"}
                  </button>
                  <button
                    type="button"
                    className="rounded-xl border border-line px-3 py-2 text-xs disabled:opacity-40"
                    disabled={didBusy}
                    onClick={() => void linkCigo()}
                  >
                    Usar credencial CiGo
                  </button>
                </div>
              )}
              {didHint ? <p className="mt-2 text-xs text-pine">{didHint}</p> : null}
            </div>
            {linkError ? (
              <p role="alert" className="rounded-xl bg-[#fdf1e7] px-3 py-2 text-xs leading-relaxed text-brick">
                {linkError}
              </p>
            ) : null}
            <div id="unificar-cuenta" className="rounded-2xl border border-line bg-paper px-3 py-3">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-copper/15 text-base text-copper">⇄</span>
                <div>
                  <p className="text-sm font-semibold text-ink">Unificar otra cuenta</p>
                  <p className="text-xs text-ink/55">
                    Si tienes otra cuenta con Google, DID o contraseña distinta, trae aquí sus pedidos,
                    visitas y reseñas. Se conserva esta cuenta.
                  </p>
                </div>
              </div>
              {!mergeProposal ? (
                <div className="mt-3 space-y-2">
                  <p className="text-xs leading-relaxed text-ink/60">
                    Comprueba la otra cuenta con el método que tenga activo. La lealtad del mes conserva
                    el mayor saldo, no se suma.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-xl border border-pine px-3 py-2 text-xs font-semibold text-pine disabled:opacity-40"
                      disabled={mergeBusy || didBusy}
                      onClick={() => void previewDidMerge()}
                    >
                      {didBusy ? "Firmando…" : "Probar con Aura"}
                    </button>
                  </div>
                  <p className="text-[11px] leading-relaxed text-ink/50">
                    En Aura: desbloquea el vault si aparece bloqueada y pulsa <strong>Aprobar</strong> para
                    autorizar el sitio. Si no ves la ventana, abre el icono de Aura. Esperamos hasta 90
                    segundos.
                  </p>
                  {mergeDidHint ? (
                    <p className="rounded-lg bg-[#e8f3ed] px-2 py-1.5 text-[11px] text-pine">{mergeDidHint}</p>
                  ) : null}
                  <GoogleLinkButton onCredential={(credential) => void previewMerge({ method: "GOOGLE", credential })} />
                  <details className="rounded-xl border border-line bg-white px-3 py-2">
                    <summary className="cursor-pointer text-xs font-medium text-ink/70">
                      Usar correo y contraseña de la otra cuenta
                    </summary>
                    <div className="mt-2 space-y-2">
                      <input
                        className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                        type="email"
                        autoComplete="off"
                        placeholder="Correo de la otra cuenta"
                        value={mergeEmail}
                        onChange={(event) => setMergeEmail(event.target.value)}
                      />
                      <input
                        className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                        type="password"
                        autoComplete="off"
                        placeholder="Contraseña de la otra cuenta"
                        value={mergePassword}
                        onChange={(event) => setMergePassword(event.target.value)}
                      />
                      <button
                        type="button"
                        className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink/70 disabled:opacity-40"
                        disabled={mergeBusy}
                        onClick={previewPasswordMerge}
                      >
                        {mergeBusy ? "Comprobando…" : "Comprobar cuenta"}
                      </button>
                    </div>
                  </details>
                  {mergeError ? <p className="text-xs text-brick">{mergeError}</p> : null}
                  {mergeNote ? <p className="text-xs text-pine">{mergeNote}</p> : null}
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-copper/30 bg-white px-3 py-3">
                  <p className="text-sm font-semibold text-ink">
                    Se conserva {mergeProposal.preview.target.displayName}
                  </p>
                  <p className="mt-0.5 text-xs text-ink/60">
                    Se integra {mergeProposal.preview.source.displayName}
                    {mergeProposal.preview.source.email ? ` · ${mergeProposal.preview.source.email}` : ""}
                  </p>
                  {mergeProposal.preview.source.googleName || mergeProposal.preview.source.didName ? (
                    <p className="mt-1 text-[11px] text-ink/50">
                      {mergeProposal.preview.source.googleName ? `Google: ${mergeProposal.preview.source.googleName}` : ""}
                      {mergeProposal.preview.source.googleName && mergeProposal.preview.source.didName ? " · " : ""}
                      {mergeProposal.preview.source.didName ? `Aura: ${mergeProposal.preview.source.didName}` : ""}
                    </p>
                  ) : null}
                  <ul className="mt-2 space-y-0.5 text-xs text-ink/70">
                    <li>Pedidos: {mergeProposal.preview.counts.orders} ({mergeProposal.preview.counts.activeOrders} en curso)</li>
                    <li>Compras en puesto: {mergeProposal.preview.counts.sales}</li>
                    <li>Reseñas: {mergeProposal.preview.counts.reviews} · Direcciones: {mergeProposal.preview.counts.addresses}</li>
                    <li>
                      Lealtad de {mergeProposal.preview.monthKey}: {mergeProposal.preview.loyalty.starsKept} estrellas
                      {mergeProposal.preview.loyalty.redeemedAfter ? " · el premio de este mes ya fue usado" : ""}
                    </li>
                  </ul>
                  {mergeProposal.preview.access.moved.length ? (
                    <p className="mt-2 rounded-lg bg-[#e8f3ed] px-2 py-1.5 text-[11px] text-moss">
                      Esta cuenta también podrá entrar con: {mergeProposal.preview.access.moved.join(", ")}.
                    </p>
                  ) : null}
                  {mergeProposal.preview.access.retired.length ? (
                    <p className="mt-2 rounded-lg bg-[#fdf1e7] px-2 py-1.5 text-[11px] text-brick">
                      La otra cuenta queda suspendida y se retiran: {mergeProposal.preview.access.retired.join(", ")}.
                    </p>
                  ) : null}
                  <label className="mt-2 block text-[11px] font-medium text-ink/70">
                    Escribe FUSIONAR para confirmar
                    <input
                      className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                      value={mergeWord}
                      onChange={(event) => setMergeWord(event.target.value)}
                      placeholder="FUSIONAR"
                    />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-lg bg-brick px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                      disabled={mergeWord.trim().toUpperCase() !== "FUSIONAR" || mergeBusy}
                      onClick={() => void confirmMerge()}
                    >
                      {mergeBusy ? "Unificando…" : "Unificar cuentas"}
                    </button>
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs text-ink/60"
                      onClick={() => {
                        setMergeProposal(null);
                        setMergeWord("");
                        setMergeNote("");
                        setMergeError("");
                        setMergeDidHint("");
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="rounded-2xl border border-line bg-paper px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-copper/15 text-base text-copper">✉</span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Avisos de marketing</p>
                    <p className="text-xs text-ink/55">Beta de CiGo, promociones y novedades.</p>
                  </div>
                </div>
                {profile?.marketing?.status === "INTERESTED" ? (
                  <span className="rounded-full bg-[#e8f3ed] px-2 py-0.5 text-[11px] font-semibold text-moss">Activo</span>
                ) : null}
              </div>
              {profile?.marketing?.status === "INTERESTED" ? (
                <div className="mt-2">
                  <p className="text-xs text-ink/60">
                    Recibes avisos
                    {profile.marketing.consentEmail ? " por correo" : ""}
                    {profile.marketing.consentEmail && profile.marketing.consentWhatsapp ? " y" : ""}
                    {profile.marketing.consentWhatsapp ? " por WhatsApp" : ""}.
                  </p>
                  <button
                    type="button"
                    className="mt-2 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink/70 disabled:opacity-50"
                    disabled={marketingBusy}
                    onClick={() => void cancelMarketing()}
                  >
                    {marketingBusy ? "Cancelando…" : "Cancelar avisos de marketing"}
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-ink/55">
                  No tienes avisos de marketing activos. Si quieres recibirlos, puedes unirte desde el checkout.
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-line bg-paper px-3 py-3">
              <p className="text-sm font-semibold text-ink">Tus datos</p>
              <p className="mt-1 text-xs leading-relaxed text-ink/55">
                Descarga una copia de tu cuenta, direcciones, pedidos, lealtad y consentimientos.
              </p>
              <a
                className="mt-2 inline-block rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-pine"
                href="/api/me/export"
                download
              >
                Descargar mis datos (JSON)
              </a>
            </div>
            <div className="rounded-2xl border border-brick/25 bg-brick/5 px-3 py-3">
              <p className="text-sm font-semibold text-brick">Eliminar mi cuenta</p>
              <p className="mt-1 text-xs leading-relaxed text-ink/60">
                Se borran tus datos personales y se revocan tus credenciales. Conservamos solo los registros
                contables y de seguridad que la ley exige. Esta acción no se puede deshacer.
              </p>
              {deleteOpen ? (
                <div className="mt-3 rounded-xl border border-brick/25 bg-white px-3 py-2.5">
                  <p className="text-xs text-ink/70">
                    Escribe <strong className="font-semibold">ELIMINAR</strong> para confirmar.
                  </p>
                  <input
                    className="mt-2 w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs"
                    value={deleteWord}
                    onChange={(event) => setDeleteWord(event.target.value)}
                    placeholder="ELIMINAR"
                    autoComplete="off"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-lg bg-brick px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                      disabled={deleteBusy || deleteWord.trim().toUpperCase() !== "ELIMINAR"}
                      onClick={() => void deleteAccount()}
                    >
                      {deleteBusy ? "Eliminando…" : "Eliminar definitivamente"}
                    </button>
                    <button
                      type="button"
                      className="rounded-lg px-3 py-1.5 text-xs text-ink/60"
                      onClick={() => {
                        setDeleteOpen(false);
                        setDeleteWord("");
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="mt-2 rounded-lg border border-brick/30 bg-white px-3 py-1.5 text-xs font-medium text-brick"
                  onClick={() => {
                    setDeleteWord("");
                    setDeleteOpen(true);
                    setLinkError("");
                    setLinkNote("");
                  }}
                >
                  Quiero eliminar mi cuenta
                </button>
              )}
            </div>
          </div>
          {linkNote ? <p className="mt-3 text-sm text-moss">{linkNote}</p> : null}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink/50">
            <p>
              Método de esta sesión:{" "}
              {actor?.authMethod === "GOOGLE" ? "Google" : actor?.authMethod === "DID" ? "DID" : "Correo y contraseña"}.
            </p>
            <div className="flex flex-wrap gap-3">
              {actor?.hasPassword || actor?.email ? (
                <NavLink to="/cambiar-contrasena" className="text-pine underline" onClick={() => setAccessOpen(false)}>
                  Cambiar contraseña
                </NavLink>
              ) : null}
              <NavLink to="/privacidad" className="text-pine underline" onClick={() => setAccessOpen(false)}>
                Privacidad
              </NavLink>
              <NavLink to="/terminos" className="text-pine underline" onClick={() => setAccessOpen(false)}>
                Términos
              </NavLink>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.5rem] border border-line bg-card px-3 py-4">
      <p className="text-xs tracking-[0.1em] text-ink/50 uppercase">{label}</p>
      <p className="numeric mt-1 font-display text-2xl text-pine">{value}</p>
    </div>
  );
}

const inflightCodes = new Set<string>();

function openInCigo(link: string) {
  const android = /Android/i.test(navigator.userAgent);
  if (!android) return false;
  const url = new URL(link);
  const body = `${url.host}${url.pathname}${url.search}`;
  const fallback = encodeURIComponent(window.location.href);
  window.location.href = `intent://${body}#Intent;scheme=aura;package=app.peranto.aura;S.browser_fallback_url=${fallback};end`;
  return true;
}

export function CigoLogin({ onEnter, flat = false }: { onEnter: (actor: Actor) => void; flat?: boolean }) {
  const [search, setSearch] = useSearchParams();
  const [challenge, setChallenge] = useState<{ challengeId: string; link: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;

  async function submit(challengeId: string, value: string) {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ actor: Actor }>("/api/auth/cigo/enter", {
        method: "POST",
        body: JSON.stringify({ challengeId, code: value }),
      });
      onEnter(data.actor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "CiGo no pudo entrar");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const incoming = search.get("cigo");
    const challengeId = search.get("reto");
    if (!incoming || !challengeId || inflightCodes.has(incoming)) return;
    inflightCodes.add(incoming);
    setSearch({}, { replace: true });
    void submit(challengeId, incoming);
  }, [search, setSearch]);

  useEffect(() => {
    if (!challenge) return;
    let active = true;
    const timer = window.setInterval(() => {
      api<{ status: string; actor?: Actor }>(`/api/auth/cigo/challenge/${challenge.challengeId}`)
        .then((data) => {
          if (!active) return;
          if (data.status === "COMPLETED" && data.actor) {
            window.clearInterval(timer);
            onEnterRef.current(data.actor);
          } else if (data.status === "EXPIRED" || data.status === "INVALID") {
            window.clearInterval(timer);
            setError("El reto expiró. Prepara uno nuevo.");
            setChallenge(null);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [challenge?.challengeId]);

  async function openChallenge() {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ challengeId: string; link: string; qr: string }>("/api/auth/cigo/challenge", {
        method: "POST",
        body: "{}",
      });
      setChallenge(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo preparar el reto");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={flat ? "" : "rounded-3xl border border-line bg-card p-6 shadow-sm"}>
      <p className="text-xs tracking-[0.14em] text-copper uppercase">Cliente</p>
      <h2 className="type-h2 mt-1 text-pine">Entrar con CiGo</h2>
      <p className="mt-2 text-sm text-ink/75">
        Abre la credencial de miembro. CiGo la firma y esta página te deja en el menú, con tus puntos.
      </p>
      {error ? <p className="mt-3 text-sm text-brick">{error}</p> : null}
      {challenge ? (
        <div className="mt-4 space-y-3">
          {challenge.qr ? (
            <img src={challenge.qr} alt="Código para CiGo" className="mx-auto w-52 rounded-2xl bg-white p-2" />
          ) : null}
          {/Android/i.test(navigator.userAgent) ? (
            <Button className="w-full" onClick={() => openInCigo(challenge.link)}>
              Abrir CiGo
            </Button>
          ) : (
            <p className="text-center text-xs text-ink/60">
              Abre CiGo y usa su escáner interno (no la cámara del teléfono). Al firmar, esta página se actualizará
              sola.
            </p>
          )}
          <Button variant="secondary" className="w-full" onClick={() => setCamera((open) => !open)}>
            {camera ? "Cerrar cámara" : "Leer el código de respuesta con la cámara"}
          </Button>
          {camera ? <QrCamera autoStart onCode={(value) => void submit(challenge.challengeId, value)} /> : null}
          <textarea
            className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-xs"
            rows={3}
            aria-label="Código de respuesta de CiGo"
            placeholder="O pega el código que muestra CiGo"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <Button
            variant="accent"
            className="w-full"
            disabled={busy || code.trim().length < 10}
            onClick={() => void submit(challenge.challengeId, code)}
          >
            Entrar con este código
          </Button>
        </div>
      ) : (
        <Button className="mt-4 w-full" disabled={busy} onClick={() => void openChallenge()}>
          Preparar entrada
        </Button>
      )}
    </section>
  );
}

export function PublicMenu() {
  return <MenuPage />;
}

export function GuestShell({ actor, onLogout }: { actor: Actor; onLogout: () => void }) {
  const { shop } = useShop();
  const location = useLocation();
  const first = actor.displayName.split(" ")[0] || actor.displayName;
  const wide = location.pathname === "/pedir";
  const focusedOrder = /^\/mis-pedidos\/[^/]+$/.test(location.pathname);
  if (location.pathname === "/menu") return <MenuPage />;
  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-10 flex h-11 items-center justify-between border-b border-line/80 bg-paper px-3">
        <NavLink to="/menu" className="min-w-0 text-pine">
          <ShopLockup name={shop.name} mark={shop.mark} titleClass="font-display text-lg italic" markClass="h-7 w-7 rounded-lg object-cover" />
        </NavLink>
        <div className="flex items-center gap-3">
          <span className="max-w-[8rem] truncate text-sm text-ink/60">{first}</span>
          <button className="text-sm text-ink/60" onClick={onLogout}>Salir</button>
        </div>
      </header>
      <main
        className={`mx-auto px-3 pt-4 ${
          focusedOrder ? "max-w-3xl pb-6" : wide ? "max-w-6xl pb-40" : "max-w-3xl pb-24"
        }`}
      >
        <Routes>
          <Route path="/" element={<Navigate to="/menu" replace />} />
          <Route path="/menu" element={<MenuPage />} />
          <Route path="/pedir" element={<PedirPage />} />
          <Route path="/mis-pedidos" element={<MisPedidosPage />} />
          <Route path="/mis-pedidos/:orderId" element={<MisPedidosPage />} />
          <Route path="/perfil" element={<ProfilePage />} />
          <Route path="/cambiar-contrasena" element={<ChangePasswordPage />} />
          <Route path="*" element={<Navigate to="/menu" replace />} />
        </Routes>
      </main>
      {focusedOrder ? null : <ClientBottomNav />}
    </div>
  );
}
