import { qty, stockLabel, unitChoice } from "../format";

export type StockItem = {
  id: string;
  name: string;
  unit: string;
  stockMilli: number;
  minStockMilli: number;
};

export function isLowStock(item: StockItem) {
  return item.minStockMilli > 0 && item.stockMilli < item.minStockMilli;
}

export function StockMeter({ item }: { item: StockItem }) {
  const low = isLowStock(item);
  const ratio =
    item.minStockMilli > 0
      ? Math.min(1, item.stockMilli / item.minStockMilli)
      : item.stockMilli > 0
        ? 1
        : 0;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{stockLabel(item.stockMilli, item.unit)}</span>
        {low ? (
          <span className="shrink-0 text-xs font-medium text-brick">
            Mín {qty(item.minStockMilli)} {unitChoice(item.unit).short}
          </span>
        ) : null}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${low ? "bg-brick" : "bg-moss"}`}
          style={{ width: `${Math.round(ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}
