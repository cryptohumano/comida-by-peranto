import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";

export const SHOP_NAME = "El Irlandés";

export type Shop = {
  name: string;
  mark: string;
  transferClabe: string;
  transferBeneficiary: string;
  transferClabeFormatted: string;
  transferQr: string;
  acceptCard: boolean;
  maintenance: boolean;
  appEnv: string;
  instance: string;
};

const emptyShop = (): Shop => ({
  name: SHOP_NAME,
  mark: "",
  transferClabe: "",
  transferBeneficiary: "",
  transferClabeFormatted: "",
  transferQr: "",
  acceptCard: false,
  maintenance: false,
  appEnv: "production",
  instance: "",
});

const ShopContext = createContext<{ shop: Shop; setShop: (shop: Shop) => void }>({
  shop: emptyShop(),
  setShop: () => {},
});

export function ShopProvider({ children }: { children: ReactNode }) {
  const [shop, setShop] = useState<Shop>(emptyShop);
  useEffect(() => {
    api<Shop>("/api/shop").then(setShop).catch(() => {});
  }, []);
  useEffect(() => {
    let active = true;
    async function refreshHealth() {
      try {
        const health = await api<{ maintenance?: boolean }>("/api/health");
        if (active) setShop((current) => ({ ...current, maintenance: Boolean(health.maintenance) }));
      } catch {
        if (active) setShop((current) => ({ ...current, maintenance: false }));
      }
    }
    void refreshHealth();
    const timer = window.setInterval(() => void refreshHealth(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    document.title = shop.name;
    const description = `${shop.name} · Pedidos en línea, menú y entrega.`;
    function setMeta(name: string, content: string) {
      let element =
        document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`) ??
        document.head.querySelector<HTMLMetaElement>(`meta[property="${name}"]`);
      if (!element) {
        element = document.createElement("meta");
        element.setAttribute(name.startsWith("og:") ? "property" : "name", name);
        document.head.append(element);
      }
      element.setAttribute("content", content);
    }
    setMeta("description", description);
    setMeta("og:title", shop.name);
    setMeta("og:site_name", shop.name);
    setMeta("og:description", description);
    const selector = "link[data-shop-icon]";
    const current = document.querySelector<HTMLLinkElement>(selector);
    if (!shop.mark) {
      current?.remove();
      return;
    }
    const link = current ?? document.createElement("link");
    link.rel = "icon";
    link.dataset.shopIcon = "1";
    link.href = `data:image/jpeg;base64,${shop.mark}`;
    if (!current) document.head.append(link);
  }, [shop]);
  return (
    <ShopContext.Provider value={{ shop, setShop }}>
      {shop.appEnv !== "production" ? (
        <div className="bg-fuchsia-700 px-3 py-1 text-center text-[11px] font-bold uppercase tracking-[0.18em] text-white">
          Ambiente de desarrollo · {shop.instance || "dev"}
        </div>
      ) : null}
      {children}
    </ShopContext.Provider>
  );
}

export function useShop() {
  return useContext(ShopContext);
}

export function ShopLockup({
  name,
  mark,
  titleClass,
  markClass,
}: {
  name: string;
  mark: string;
  titleClass: string;
  markClass: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {mark ? <img src={`data:image/jpeg;base64,${mark}`} alt="" className={markClass} /> : null}
      <span className={`truncate ${titleClass}`}>{name}</span>
    </span>
  );
}
