export const EXPENSE_CATEGORIES = [
  { id: "INSUMOS", label: "Insumos" },
  { id: "TRANSPORTE", label: "Transporte" },
  { id: "SERVICIOS", label: "Servicios" },
  { id: "OTROS", label: "Otros gastos" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["id"];

const IDS = new Set<string>(EXPENSE_CATEGORIES.map((category) => category.id));

export function expenseCategoryOf(value: unknown): ExpenseCategory {
  const id = typeof value === "string" ? value.trim().toUpperCase() : "";
  return IDS.has(id) ? (id as ExpenseCategory) : "OTROS";
}

export function expenseCategoryLabel(value: string | null | undefined) {
  return EXPENSE_CATEGORIES.find((category) => category.id === value)?.label ?? "Gasto";
}
