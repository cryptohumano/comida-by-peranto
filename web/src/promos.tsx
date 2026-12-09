import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { itemPhoto } from "./catalog";
import { money } from "./format";
import { useSession } from "./session";
import { ShopLockup, useShop } from "./shop";
import { useToast } from "./toast";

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
  priceCents: number;
  deliveryPriceCents: number;
  uberPriceCents: number;
  seasonal: boolean;
  eventOnly: boolean;
  hasImage: boolean;
  imageRev: number;
  promotion: (Partial<LivePromotion> & { name: string; live: boolean }) | null;
  ratingCount: number;
  ratingAvg: number;
};

type Coverage = {
  center: { lat: number; lng: number };
  radiusMeters: number;
  uberEatsUrl: string;
  orderUrl: string;
  preview: boolean;
};

function whatsappHref(base: string, message: string) {
  try {
    const url = new URL(base);
    url.searchParams.set("text", message);
    return url.toString();
  } catch {
    return base;
  }
}

function shortDescription(item: MenuItem) {
  const text = item.description.trim();
  if (!text) return "Hecha al momento en el horno.";
  return text.length > 110 ? `${text.slice(0, 107).trim()}…` : text;
}

function promoLabel(promo: LivePromotion | null) {
  if (!promo) return null;
  if (promo.kind === "PERCENT") {
    const off = Math.round(((promo.basePriceCents - promo.unitPriceCents) / promo.basePriceCents) * 100);
    return `${off}% de descuento`;
  }
  return "Precio especial";
}

export function PromosPage() {
  const { actor } = useSession();
  const { shop } = useShop();
  const toast = useToast();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<LivePromotion[]>([]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api<{ items: MenuItem[]; promotions?: LivePromotion[] }>("/api/public/menu"),
      api<{ coverage: Coverage | null }>("/api/public/coverage").catch(() => ({ coverage: null })),
    ])
      .then(([menu, cover]) => {
        setItems(menu.items);
        setPromotions(menu.promotions ?? []);
        setCoverage(cover.coverage);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const catalogItems = useMemo(
    () => items.filter((item) => item.priceCents > 1 && item.sku !== "SERVILLETAP"),
    [items],
  );
  const livePromotions = useMemo(
    () => promotions.filter((promo) => promo.live && catalogItems.some((item) => item.id === promo.itemId)),
    [promotions, catalogItems],
  );
  const promoByItem = useMemo(
    () => new Map(livePromotions.map((promo) => [promo.itemId, promo])),
    [livePromotions],
  );
  const regularItems = useMemo(
    () => catalogItems.filter((item) => !item.eventOnly),
    [catalogItems],
  );
  const eventItem = useMemo(
    () => catalogItems.find((item) => item.eventOnly) ?? null,
    [catalogItems],
  );

  const heroItem = useMemo(() => {
    const promoItem = livePromotions
      .map((promo) => catalogItems.find((item) => item.id === promo.itemId))
      .find((item): item is MenuItem => Boolean(item));
    return promoItem ?? regularItems.find((item) => item.seasonal) ?? regularItems.find((item) => item.hasImage) ?? regularItems[0] ?? null;
  }, [catalogItems, livePromotions, regularItems]);

  const heroPromo = heroItem ? promoByItem.get(heroItem.id) ?? null : null;
  const heroPrice = heroPromo?.unitPriceCents ?? heroItem?.priceCents ?? 0;
  const featured = useMemo(() => {
    if (livePromotions.length) {
      return livePromotions
        .map((promo) => regularItems.find((item) => item.id === promo.itemId))
        .filter((item): item is MenuItem => Boolean(item))
        .slice(0, 4);
    }
    return regularItems.slice(0, 4);
  }, [livePromotions, regularItems]);

  const whatsappBase = coverage?.orderUrl && !coverage.preview ? coverage.orderUrl : "";
  const whatsappHelp = whatsappBase
    ? whatsappHref(whatsappBase, `Hola, necesito ayuda con un pedido en línea de ${shop.name}.`)
    : null;
  const uberEatsUrl = coverage?.uberEatsUrl && !coverage.preview ? coverage.uberEatsUrl : null;
  const shareUrl = typeof window !== "undefined" ? window.location.href : "";

  async function share() {
    const text = `Mira las promociones de ${shop.name}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: shop.name, text, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      toast.ok("Link copiado");
    } catch {
      toast.bad("No se pudo compartir. Copia el link del navegador.");
    }
  }

  return (
    <div className="min-h-screen bg-paper pb-24 lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-3">
          <Link to="/menu" className="min-w-0 text-pine">
            <ShopLockup
              name={shop.name}
              mark={shop.mark}
              titleClass="font-display text-lg italic"
              markClass="h-8 w-8 rounded-lg object-cover"
            />
          </Link>
          <nav className="flex items-center gap-2 text-sm">
            <Link to="/menu" className="hidden rounded-full px-3 py-1.5 text-ink/60 sm:block">
              Menú
            </Link>
            <Link to="/promos" className="rounded-full bg-pine px-3 py-1.5 font-semibold text-white">
              Promos
            </Link>
            <Link
              to={actor ? "/perfil" : "/login"}
              className="hidden rounded-full border border-line px-3 py-1.5 text-ink/60 sm:block"
            >
              {actor ? "Mi perfil" : "Entrar"}
            </Link>
            <Link
              to="/pedir"
              className="rounded-full bg-copper px-3 py-1.5 font-semibold text-white shadow-sm"
            >
              Pedir en línea
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-3 py-5">
        {error ? (
          <p role="alert" className="rounded-2xl border border-brick/30 bg-[#ffdad6] px-4 py-3 text-sm text-[#93000a]">
            {error}
          </p>
        ) : null}

        <section className="grid gap-5 overflow-hidden rounded-[2rem] border border-line bg-card p-4 shadow-sm sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.9fr)] lg:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-copper/15 px-3 py-1 text-[10px] font-semibold tracking-[0.14em] text-copper uppercase">
                {heroPromo ? "Promoción" : heroItem?.seasonal ? "De temporada" : "Para hoy"}
              </span>
              {heroPromo ? (
                <span className="rounded-full bg-pine px-3 py-1 text-[10px] font-semibold text-white">
                  {promoLabel(heroPromo) ?? heroPromo.name}
                </span>
              ) : null}
            </div>
            <h1 className="mt-3 text-4xl leading-[1.02] font-semibold tracking-tight text-pine sm:text-5xl">
              {heroItem ? heroItem.name : "Pide en línea"}
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-ink/65 sm:text-base">
              {heroItem ? shortDescription(heroItem) : "Lo que hay hoy en el horno, directo a tu mesa."}
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <span className="text-3xl font-semibold tabular-nums text-ink">{money(heroPrice)}</span>
              {heroPromo && heroPromo.basePriceCents > heroPromo.unitPriceCents ? (
                <span className="pb-1 text-base text-ink/45 line-through">{money(heroPromo.basePriceCents)}</span>
              ) : null}
              <span className="pb-1 text-xs text-ink/50">MXN</span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link
                to="/pedir"
                className="rounded-full bg-pine px-5 py-3 text-sm font-semibold text-white shadow-sm"
              >
                Pedir en línea
              </Link>
              <button
                type="button"
                className="rounded-full border border-line bg-paper px-4 py-3 text-sm font-semibold text-ink/65"
                onClick={() => void share()}
              >
                Compartir
              </button>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-ink/50">
              Pago con CoDi sin comisión o link. Entrega a pie o recoge en el puesto.
            </p>
          </div>

          <div className="relative overflow-hidden rounded-[1.6rem] bg-paper">
            {heroItem?.hasImage ? (
              <img
                src={itemPhoto(heroItem.id, heroItem.imageRev)}
                alt={heroItem.name}
                className="h-64 w-full object-cover sm:h-80 lg:h-[22rem]"
              />
            ) : (
              <div className="flex h-64 items-center justify-center bg-gradient-to-br from-[#f6d7a2] via-[#e39a45] to-[#b85a28] text-6xl sm:h-80 lg:h-[22rem]">
                🥔
              </div>
            )}
            {heroItem?.ratingCount ? (
              <span className="absolute right-3 bottom-3 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-pine">
                ★ {heroItem.ratingAvg.toFixed(1)} · {heroItem.ratingCount}
              </span>
            ) : null}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["🔥", "Hecho al momento"],
            ["🪙", "CoDi sin comisión"],
            ["🛵", "Entrega a 1 km"],
            ["🛍️", "Recoge en el puesto"],
          ].map(([icon, text]) => (
            <div key={text} className="rounded-2xl border border-line bg-card px-3 py-3 text-center">
              <p className="text-xl" aria-hidden>
                {icon}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-ink/60">{text}</p>
            </div>
          ))}
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">Del horno</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-pine">
                {livePromotions.length ? "Promociones de hoy" : "Para hoy"}
              </h2>
            </div>
            <Link to="/menu" className="text-xs font-semibold text-pine underline">
              Ver menú completo
            </Link>
          </div>

          {loading ? (
            <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink/55">Cargando el menú…</p>
          ) : featured.length === 0 ? (
            <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink/55">
              Todavía no hay productos publicados.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((item) => {
                const promo = promoByItem.get(item.id) ?? null;
                const price = promo?.unitPriceCents ?? item.priceCents;
                return (
                  <article key={item.id} className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
                    <div className="relative bg-paper">
                      {item.hasImage ? (
                        <img
                          src={itemPhoto(item.id, item.imageRev)}
                          alt={item.name}
                          className="h-36 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center bg-gradient-to-br from-[#f6d7a2] to-[#b85a28] text-4xl">
                          🥔
                        </div>
                      )}
                      <span className="absolute top-2 left-2 rounded-full bg-white/95 px-2 py-0.5 text-[9px] font-semibold tracking-[0.1em] text-copper uppercase">
                        {promo ? promoLabel(promo) ?? "Promo" : item.seasonal ? "De temporada" : "Favorito"}
                      </span>
                    </div>
                    <div className="p-3">
                      <h3 className="line-clamp-1 text-sm font-semibold text-ink">{item.name}</h3>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-ink/55">
                        {shortDescription(item)}
                      </p>
                      <div className="mt-2 flex items-end justify-between gap-2">
                        <div>
                          <p className="text-base font-semibold tabular-nums text-pine">{money(price)}</p>
                          {promo && promo.basePriceCents > price ? (
                            <p className="text-[10px] text-ink/40 line-through">{money(promo.basePriceCents)}</p>
                          ) : null}
                        </div>
                        <Link
                          to="/pedir"
                          className="rounded-full bg-pine px-3 py-1.5 text-[11px] font-semibold text-white"
                        >
                          Pedir
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
              {featured.length < 4 ? (
                <Link
                  to="/menu"
                  className="flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-paper p-4 text-center"
                >
                  <span className="text-3xl" aria-hidden>
                    🍽️
                  </span>
                  <span className="mt-2 text-sm font-semibold text-pine">Ver menú completo</span>
                  <span className="mt-1 text-[11px] text-ink/55">Más productos y precios</span>
                </Link>
              ) : null}
            </div>
          )}
        </section>

        {eventItem ? (
          <section className="grid gap-4 rounded-[2rem] border border-copper/30 bg-[#fff8eb] p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-center">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">Eventos</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-pine">Para mesas grandes</h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink/65">
                {eventItem.name} es solo para eventos. Elige <strong>Evento</strong> al pedir en línea y te
                cotizamos con anticipo.
              </p>
              <p className="mt-2 text-lg font-semibold tabular-nums text-pine">{money(eventItem.priceCents)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  to="/pedir"
                  className="rounded-full bg-pine px-4 py-2.5 text-sm font-semibold text-white"
                >
                  Cotizar evento
                </Link>
                {whatsappHelp ? (
                  <a
                    href={whatsappHref(
                      whatsappBase,
                      `Hola, quiero cotizar ${eventItem.name} para un evento en ${shop.name}.`,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full border border-pine px-4 py-2.5 text-sm font-semibold text-pine"
                  >
                    Ayuda por WhatsApp
                  </a>
                ) : null}
              </div>
            </div>
            {eventItem.hasImage ? (
              <img
                src={itemPhoto(eventItem.id, eventItem.imageRev)}
                alt={eventItem.name}
                className="h-40 w-full rounded-2xl object-cover lg:h-36"
              />
            ) : null}
          </section>
        ) : null}

        <section className="grid gap-3 sm:grid-cols-3">
          {[
            ["01", "Elige", "Arma tu pedido con lo que hay hoy."],
            ["02", "Paga", "CoDi sin comisión, link o efectivo al recoger."],
            ["03", "Recibe", "Entrega a pie o recoge en el puesto."],
          ].map(([step, title, text]) => (
            <div key={step} className="rounded-2xl border border-line bg-card p-4">
              <p className="text-[10px] font-semibold tracking-[0.18em] text-copper uppercase">{step}</p>
              <p className="mt-1 text-lg font-semibold text-pine">{title}</p>
              <p className="mt-1 text-sm leading-relaxed text-ink/60">{text}</p>
            </div>
          ))}
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
          <div>
            <p className="text-sm font-semibold text-pine">¿Necesitas ayuda?</p>
            <p className="mt-0.5 text-xs text-ink/55">
              WhatsApp solo para dudas. Para pedir, usa la tienda en línea.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/pedir" className="rounded-full bg-pine px-4 py-2.5 text-sm font-semibold text-white">
              Pedir en línea
            </Link>
            {whatsappHelp ? (
              <a
                href={whatsappHelp}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink/65"
              >
                WhatsApp
              </a>
            ) : null}
            {uberEatsUrl ? (
              <a
                href={uberEatsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink/65"
              >
                Uber Eats
              </a>
            ) : null}
          </div>
        </section>

        <footer className="border-t border-line pt-5 pb-3 text-xs text-ink/50">
          <p className="font-semibold text-ink/70">{shop.name}</p>
          <p className="mt-1">Pedidos en línea, promociones y entrega a pie.</p>
          <p className="mt-1">Pago con CoDi sin comisión.</p>
        </footer>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 p-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] text-ink/45 uppercase">Pide en línea</p>
            <p className="text-sm font-semibold text-pine">{heroItem ? money(heroPrice) : "Desde $50"}</p>
          </div>
          <Link
            to="/pedir"
            className="rounded-full bg-pine px-5 py-2.5 text-sm font-semibold text-white"
          >
            Pedir ahora
          </Link>
        </div>
      </div>
    </div>
  );
}
