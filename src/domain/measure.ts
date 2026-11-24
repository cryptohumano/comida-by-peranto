const SCALE: Record<string, { family: string; base: number }> = {
  ML: { family: "volumen", base: 1 },
  L: { family: "volumen", base: 1000 },
  G: { family: "masa", base: 1 },
  KG: { family: "masa", base: 1000 },
  PZA: { family: "conteo", base: 1 },
};

export function familyUnits(unit: string) {
  const family = SCALE[unit]?.family;
  if (!family) return [unit];
  return Object.entries(SCALE).filter(([, row]) => row.family === family).map(([id]) => id);
}

export function commercialUnit(unit: string) {
  return familyUnits(unit).reduce((best, next) => (SCALE[next].base > SCALE[best].base ? next : best), unit);
}

export function convertAmount(amount: number, from: string, to: string) {
  const left = SCALE[from];
  const right = SCALE[to];
  if (!left || !right || left.family !== right.family) throw new Error("Esas unidades no se convierten");
  return (amount * left.base) / right.base;
}

export function quotePurchase(input: {
  qty: number;
  qtyUnit: string;
  pricePesos: number;
  priceUnit: string;
  stockUnit: string;
}) {
  if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error("Cantidad inválida");
  if (!Number.isFinite(input.pricePesos) || input.pricePesos < 0) throw new Error("Precio inválido");
  if (input.qtyUnit === "PZA" && !Number.isInteger(input.qty)) throw new Error("Las piezas van enteras");
  const inPriceUnit = convertAmount(input.qty, input.qtyUnit, input.priceUnit);
  const totalCents = Math.round(inPriceUnit * input.pricePesos * 100);
  const inStock = convertAmount(input.qty, input.qtyUnit, input.stockUnit);
  const qtyMilli = Math.round(inStock * 1000);
  if (qtyMilli <= 0) throw new Error("Esa cantidad es demasiado pequeña para el almacén");
  if (totalCents <= 0) throw new Error("El importe de la línea tiene que ser mayor a cero");
  const unitCostCents = Math.max(1, Math.round((totalCents * 1000) / qtyMilli));
  return { totalCents, qtyMilli, unitCostCents, inPriceUnit, inStock };
}

export function quoteFinalPrice(input: {
  qty: number;
  qtyUnit: string;
  totalPesos: number;
  stockUnit: string;
}) {
  if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error("Cantidad inválida");
  if (!Number.isFinite(input.totalPesos) || input.totalPesos < 0) throw new Error("Precio inválido");
  if (input.qtyUnit === "PZA" && !Number.isInteger(input.qty)) throw new Error("Las piezas van enteras");
  const inStock = convertAmount(input.qty, input.qtyUnit, input.stockUnit);
  const qtyMilli = Math.round(inStock * 1000);
  const totalCents = Math.round(input.totalPesos * 100);
  if (qtyMilli <= 0) throw new Error("Esa cantidad es demasiado pequeña para el almacén");
  if (totalCents <= 0) throw new Error("El precio final tiene que ser mayor a cero");
  const unitCostCents = Math.max(1, Math.round((totalCents * 1000) / qtyMilli));
  return { totalCents, qtyMilli, unitCostCents, inStock };
}

function plain(value: number) {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return String(rounded);
}

export function replayPurchaseLine(input: {
  qtyMilli: number;
  valueCents: number;
  unitCostCents: number;
  stockUnit: string;
}) {
  const qtyInStock = input.qtyMilli / 1000;
  const totalCents = input.valueCents > 0 ? input.valueCents : Math.round(qtyInStock * input.unitCostCents);
  const larger = commercialUnit(input.stockUnit);
  const inLarger = convertAmount(qtyInStock, input.stockUnit, larger);
  const qtyUnit = inLarger >= 1 ? larger : input.stockUnit;
  const qty = qtyUnit === input.stockUnit ? qtyInStock : inLarger;
  return {
    qty: plain(qty),
    qtyUnit,
    total: plain(totalCents / 100),
    totalCents,
  };
}
