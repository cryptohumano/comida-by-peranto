export function money(cents: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

export function qty(milli: number) {
  return new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 }).format(milli / 1000);
}

export const UNIT_CHOICES = [
  { id: "KG", name: "Kilogramo", many: "kilogramos", short: "kg" },
  { id: "G", name: "Gramo", many: "gramos", short: "g" },
  { id: "L", name: "Litro", many: "litros", short: "L" },
  { id: "ML", name: "Mililitro", many: "mililitros", short: "ml" },
  { id: "PZA", name: "Pieza", many: "piezas", short: "pza" },
] as const;

export function unitChoice(id: string) {
  return UNIT_CHOICES.find((unit) => unit.id === id) ?? UNIT_CHOICES[0];
}

export function stockLabel(milli: number, unit: string) {
  const choice = unitChoice(unit);
  const amount = qty(milli);
  return `${amount} ${amount === "1" ? choice.name.toLowerCase() : choice.many}`;
}

export function perUnit(unit: string) {
  const choice = unitChoice(unit);
  return choice.id === "PZA" ? "por pieza" : `por ${choice.short}`;
}

export function gramsToDeci(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const amount = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(amount) || amount < 0 || amount > 500) throw new Error("Ese valor de la ficha no cabe");
  return Math.round(amount * 10);
}

export function deciToGrams(value: number) {
  if (!value) return "";
  const shown = (value / 10).toFixed(1);
  return shown.endsWith(".0") ? shown.slice(0, -2) : shown;
}

export function skuFromName(name: string) {
  const clean = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const base = (clean || "ART").slice(0, 12);
  return base.length >= 2 ? base : `${base}1`;
}

export function pesosToCents(value: string) {
  const amount = Number(value.replace(",", ".").trim());
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Importe inválido");
  return Math.round(amount * 100);
}

export function unitsToMilli(value: string) {
  const amount = Number(value.replace(",", ".").trim());
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Cantidad inválida");
  return Math.round(amount * 1000);
}

export function unitsToMilliAllowZero(value: string) {
  const amount = Number(value.replace(",", ".").trim() || "0");
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Cantidad inválida");
  return Math.round(amount * 1000);
}

export function pieces(value: string) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount <= 0) throw new Error("Usa piezas enteras");
  return amount * 1000;
}
