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
};

const emptyShop = (): Shop => ({
  name: SHOP_NAME,
  mark: "",
  transferClabe: "",
  transferBeneficiary: "",
  transferClabeFormatted: "",
  transferQr: "",
  acceptCard: false,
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
    document.title = shop.name;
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
  return <ShopContext.Provider value={{ shop, setShop }}>{children}</ShopContext.Provider>;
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
