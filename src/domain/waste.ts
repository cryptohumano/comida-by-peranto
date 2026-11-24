export const WASTE_REASONS = [
  "SPOILAGE",
  "OVERCOOK",
  "PREP_LOSS",
  "THEFT",
  "SALE_NOT_MADE",
  "OTHER",
] as const;

export type WasteReason = (typeof WASTE_REASONS)[number];

export const WASTE_LABELS: Record<WasteReason, string> = {
  SPOILAGE: "Descomposición",
  OVERCOOK: "Sobrehorneado",
  PREP_LOSS: "Pérdida de preparación",
  THEFT: "Faltante",
  SALE_NOT_MADE: "Venta no realizada",
  OTHER: "Otro",
};

export function isWasteReason(value: unknown): value is WasteReason {
  return typeof value === "string" && (WASTE_REASONS as readonly string[]).includes(value);
}
