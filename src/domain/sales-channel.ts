/** Precios por canal de venta. RUTA usa priceCents; los demás tienen precio propio. */

export const SALES_CHANNELS = ["RUTA", "DOMICILIO", "UBER_EATS"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

type PricedItem = {
  priceCents: number;
  deliveryPriceCents?: number | null;
  uberPriceCents?: number | null;
};

export function isSalesChannel(value: unknown): value is SalesChannel {
  return typeof value === "string" && (SALES_CHANNELS as readonly string[]).includes(value);
}

/** Si el precio del canal no está capturado, se usa el de ruta para no dejar una venta sin precio. */
export function channelPriceCents(item: PricedItem, channel: SalesChannel): number {
  if (channel === "DOMICILIO" && item.deliveryPriceCents && item.deliveryPriceCents > 0) {
    return item.deliveryPriceCents;
  }
  if (channel === "UBER_EATS" && item.uberPriceCents && item.uberPriceCents > 0) {
    return item.uberPriceCents;
  }
  return item.priceCents;
}

export function netCents(grossCents: number, feeCents: number): number {
  return grossCents - feeCents;
}
