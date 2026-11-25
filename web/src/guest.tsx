import { useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { api } from "./api";
import { QrCamera } from "./cigo-desk";
import { money, qty } from "./format";
import type { Actor } from "./session";
import { useSession } from "./session";
import { itemPhoto } from "./catalog";
import { Button } from "./components";
import { ShopLockup, useShop } from "./shop";
import { Loading } from "./ui";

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
  listPriceCents?: number | null;
  promotion?: (Partial<LivePromotion> & { name: string; live: boolean }) | null;
  hasImage: boolean;
  imageRev: number;
};

function menuPrice(item: MenuItem) {
  if (item.listPriceCents != null && item.listPriceCents > item.priceCents) {
    return (
      <span className="inline-flex items-baseline gap-2">
        <span>{money(item.priceCents)}</span>
        <span className="text-sm text-ink/50 line-through">{money(item.listPriceCents)}</span>
      </span>
    );
  }
  return money(item.priceCents);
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

export function MenuPage() {
  const { actor } = useSession();
  const { shop } = useShop();
  const guest = actor?.role === "CLIENTE";
  const [items, setItems] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<LivePromotion[]>([]);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const livePromotions = useMemo(() => mergeLivePromotions(promotions, items), [promotions, items]);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<MenuItem | null>(null);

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

  return (
    <div className="space-y-8">
      <header className="max-w-2xl">
        <ShopLockup name={shop.name} mark={shop.mark} titleClass="font-display text-xl text-pine italic" markClass="h-11 w-11 rounded-2xl object-cover" />
        <p className="mt-5 text-xs tracking-[0.12em] text-copper uppercase">Hoy en el horno</p>
        <h1 className="type-display mt-2 text-pine">
          {guest ? "Papas para llevarse en la mirada." : "Menú"}
        </h1>
        <p className="mt-4 text-lg text-ink/75">
          {actor
            ? "Se hornean aquí y se sirven en charola. Con CiGo, la visita queda en tu cuenta."
            : "Se puede ver sin CiGo. Si traes la credencial, la visita queda en tu cuenta."}
        </p>
      </header>
      {error ? <p role="alert" className="text-sm text-brick">{error}</p> : null}
      <ClientAccountBanner card={card} promotions={livePromotions} linkToProfile />
      <div className="grid gap-6 md:grid-cols-2">
        {items.map((item) => {
          const story = storyFor(item.sku);
          return (
            <article key={item.id} className="overflow-hidden rounded-[2rem] bg-card shadow-[0_18px_50px_rgb(28_25_21_/_8%)]">
              <div className={`relative bg-gradient-to-br ${story.wash}`}>
                <p className="pointer-events-none absolute top-4 left-5 z-10 text-xs tracking-[0.2em] text-[#3b2416]/80 uppercase">{story.kicker}</p>
                {item.hasImage ? (
                  <button
                    type="button"
                    className="block w-full cursor-zoom-in"
                    aria-label={`Ver la foto de ${item.name}`}
                    onClick={() => setPhoto(item)}
                  >
                    <img key={item.imageRev} src={itemPhoto(item.id, item.imageRev)} alt="" className="h-52 w-full object-cover" />
                  </button>
                ) : (
                  <PotatoArt sku={item.sku} />
                )}
                <p className="numeric pointer-events-none absolute right-4 bottom-4 z-10 rounded-full bg-white/90 px-3 py-1 font-display text-lg text-pine">
                  {menuPrice(item)}
                </p>
              </div>
              <div className="px-5 py-5">
                <h2 className="type-h2 text-pine">{item.name}</h2>
                <p className="mt-2 leading-relaxed text-ink/75">{item.description || story.line}</p>
                {item.promotion?.live ? (
                  <p className="mt-2 text-xs font-semibold text-copper">{item.promotion.name}</p>
                ) : null}
                <Button variant="secondary" className="mt-3" onClick={() => setPhoto(item)}>Ver ficha</Button>
              </div>
            </article>
          );
        })}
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
              <p className="numeric mt-2 text-xl font-semibold">{menuPrice(photo)}</p>
              {photo.promotion?.live ? (
                <p className="text-sm text-copper">{photo.promotion.name}</p>
              ) : null}
              <p className="mt-3 text-ink/80">{photo.description || storyFor(photo.sku).line}</p>
              {nutritionRows(photo).length ? (
                <table className="data-table mt-4 text-sm">
                  <caption className="mb-2 text-left text-xs font-semibold tracking-wide text-ink/50 uppercase">Información nutrimental</caption>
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
              <Button variant="secondary" className="mt-4" onClick={() => setPhoto(null)}>Cerrar</Button>
            </div>
          </div>
        </div>
      ) : null}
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
  pieces: number;
  stars: number;
  lines: VisitLine[];
};
type Profile = {
  memberSince: string;
  phone: string | null;
  loyalty: LoyaltyCard;
  promotions: LivePromotion[];
  totals: { visits: number; spentCents: number; pieces: number; discountCents: number };
  visits: Visit[];
};

export function ProfilePage() {
  const { actor } = useSession();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Profile>("/api/me/visits")
      .then(setProfile)
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="space-y-8">
      <header>
        <p className="text-xs tracking-[0.12em] text-copper uppercase">Tu mesa</p>
        <h1 className="type-display mt-2 text-pine">{actor?.displayName ?? "Cliente"}</h1>
        <p className="mt-3 text-ink/70">
          {profile ? `Cliente desde ${profile.memberSince}` : "Cargando tus visitas…"}
          {profile?.phone ? ` · ${profile.phone}` : ""}
        </p>
      </header>
      {error ? <p role="alert" className="text-sm text-brick">{error}</p> : null}
      {profile ? (
        <>
          <ClientAccountBanner card={profile.loyalty} promotions={profile.promotions ?? []} />
          <section className="grid grid-cols-3 gap-3">
            <Stat label="Visitas" value={String(profile.totals.visits)} />
            <Stat label="Papas" value={String(profile.totals.pieces)} />
            <Stat label="En la mesa" value={money(profile.totals.spentCents)} />
          </section>
          {profile.totals.discountCents > 0 ? (
            <p className="text-sm text-moss">Llevas {money(profile.totals.discountCents)} de premio aplicado.</p>
          ) : null}
          <section className="space-y-3">
            <h2 className="type-h2 text-pine">Lo que has pedido</h2>
            {profile.visits.length === 0 ? (
              <p className="rounded-[2rem] border border-line bg-card px-5 py-6 text-ink/75">
                Todavía no hay una papa a tu nombre. Pídela en caja y enseña la credencial de CiGo: la visita queda en este perfil.
              </p>
            ) : profile.visits.map((visit) => (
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
                <p className="mt-3 text-sm text-copper">
                  {visit.stars === 1 ? "1 estrella" : `${visit.stars} estrellas`}
                  {visit.discountCents > 0 ? ` · premio ${money(visit.discountCents)}` : ""}
                </p>
              </article>
            ))}
          </section>
        </>
      ) : null}
      {!profile && !error ? <Loading label="Cargando tus visitas…" /> : null}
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
  if (!android) return;
  const url = new URL(link);
  const body = `${url.host}${url.pathname}${url.search}`;
  const fallback = encodeURIComponent(window.location.href);
  window.location.href = `intent://${body}#Intent;scheme=aura;package=app.peranto.aura;S.browser_fallback_url=${fallback};end`;
}

export function CigoLogin({ onEnter }: { onEnter: (actor: Actor) => void }) {
  const [search, setSearch] = useSearchParams();
  const [challenge, setChallenge] = useState<{ challengeId: string; link: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);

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
    <section className="rounded-3xl border border-line bg-card p-6 shadow-sm">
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
          <Button className="w-full" onClick={() => openInCigo(challenge.link)}>
            Abrir CiGo
          </Button>
          <p className="text-center text-xs text-ink/60">
            En el teléfono abre la app. En la computadora, CiGo lee el código con su cámara.
          </p>
          <Button variant="secondary" className="w-full" onClick={() => setCamera((open) => !open)}>
            {camera ? "Cerrar cámara" : "Leer el código de respuesta"}
          </Button>
          {camera ? <QrCamera onCode={(value) => void submit(challenge.challengeId, value)} /> : null}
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
  const { shop } = useShop();
  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-10 flex h-11 items-center justify-between border-b border-line/80 bg-paper px-3">
        <span className="min-w-0 text-pine">
          <ShopLockup name={shop.name} mark={shop.mark} titleClass="font-display text-lg italic" markClass="h-7 w-7 rounded-lg object-cover" />
        </span>
        <NavLink to="/login" className="text-sm text-pine">Entrar</NavLink>
      </header>
      <main className="mx-auto max-w-3xl px-3 pt-4 pb-10">
        <MenuPage />
      </main>
    </div>
  );
}

export function GuestShell({ actor, onLogout }: { actor: Actor; onLogout: () => void }) {
  const { shop } = useShop();
  const first = actor.displayName.split(" ")[0] || actor.displayName;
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
      <main className="mx-auto max-w-3xl px-3 pt-4 pb-20">
        <Routes>
          <Route path="/" element={<Navigate to="/menu" replace />} />
          <Route path="/menu" element={<MenuPage />} />
          <Route path="/perfil" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/menu" replace />} />
        </Routes>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-card/95 px-4 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-3xl justify-around text-sm">
          <NavLink to="/menu" className={({ isActive }) => (isActive ? "font-medium text-pine" : "text-ink/50")}>
            Menú
          </NavLink>
          <NavLink to="/perfil" className={({ isActive }) => (isActive ? "font-medium text-pine" : "text-ink/50")}>
            Perfil
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
