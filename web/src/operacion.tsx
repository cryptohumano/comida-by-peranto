import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { itemPhoto } from "./catalog";
import {
  BottomBar,
  ChipRow,
  PageHeader,
  QtyStepper,
  Segmented,
  Sheet,
  StockMeter,
  isLowStock,
} from "./components";
import {
  money,
  pieces,
  qty,
  stockLabel,
  unitChoice,
  unitsToMilli,
  unitsToMilliAllowZero,
} from "./format";
import { allowed, useSession } from "./session";
import { useToast } from "./toast";
import { useShop } from "./shop";
import { Badge, Banner, EmptyState, Loading, Pad, mexicoTime } from "./ui";

type Item = {
  id: string;
  sku: string;
  name: string;
  kind: "INSUMO" | "PRODUCTO";
  unit: string;
  costCents: number;
  priceCents: number;
  stockMilli: number;
  minStockMilli: number;
  active: boolean;
  component?: boolean;
  hasImage?: boolean;
  imageRev?: number;
  hasRecipe?: boolean;
};

type Batch = {
  id: string;
  number: number;
  productId: string;
  qtyMilli: number;
  createdAt: string;
  note: string | null;
  product: { name: string; sku: string };
};

type WasteRow = {
  id: string;
  number: number;
  itemId: string;
  qtyMilli: number;
  reason: string;
  note: string | null;
  createdAt: string;
  item: { name: string; sku: string; unit: string };
};

type AdjustmentRow = {
  id: string;
  number: number;
  beforeMilli: number;
  countedMilli: number;
  deltaMilli: number;
  valueCents: number;
  reason: string;
  note: string | null;
  createdAt: string;
  item: { name: string; sku: string; unit: string };
};

const ADJUST_REASONS = [
  { id: "COUNT", label: "Conteo físico" },
  { id: "CAPTURE", label: "Error de captura" },
  { id: "UNREGISTERED", label: "Producto no registrado" },
  { id: "OTHER", label: "Otro" },
] as const;

const ADJUST_NAME: Record<string, string> = {
  COUNT: "Conteo físico",
  CAPTURE: "Error de captura",
  UNREGISTERED: "Producto no registrado",
  OTHER: "Otro",
};

type RecipePreviewOption = {
  id: string;
  name: string;
  unit: string;
  stockMilli: number;
};

type RecipePreviewLine = {
  ingredientId: string;
  name: string;
  unit: string;
  needMilli: number;
  haveMilli: number;
  ok: boolean;
  selectedId: string;
  selectedName: string;
  options: RecipePreviewOption[];
};

type RecipeBaseLine = {
  ingredientId: string;
  qtyMilli: number;
  options: RecipePreviewOption[];
};

const WASTE_REASONS = [
  { id: "SPOILAGE" as const, label: "Descomposición" },
  { id: "OVERCOOK" as const, label: "Sobrehorneado" },
  { id: "PREP_LOSS" as const, label: "Prep." },
  { id: "THEFT" as const, label: "Faltante" },
  { id: "SALE_NOT_MADE" as const, label: "Venta no realizada" },
  { id: "OTHER" as const, label: "Otro" },
];

const WASTE_NAME: Record<string, string> = {
  SPOILAGE: "Descomposición",
  OVERCOOK: "Sobrehorneado",
  PREP_LOSS: "Pérdida de preparación",
  THEFT: "Faltante",
  SALE_NOT_MADE: "Venta no realizada",
  OTHER: "Otro",
};

const WASTE_TONE: Record<string, "bad" | "warn" | "mute" | "pine"> = {
  SPOILAGE: "warn",
  OVERCOOK: "warn",
  PREP_LOSS: "mute",
  THEFT: "bad",
  SALE_NOT_MADE: "warn",
  OTHER: "mute",
};

const PIECE_PRESETS = [1, 5, 10, 20] as const;

type Mode = "hornear" | "merma" | "existencias";

function wasteAllowsDecimal(unit: string) {
  return unit === "KG" || unit === "L";
}

function wastePresetAmounts(unit: string): string[] {
  switch (unit) {
    case "KG":
    case "L":
      return ["0.25", "0.5", "1"];
    case "G":
    case "ML":
      return ["100", "250", "500"];
    default:
      return [];
  }
}

/** Cantidad lista para el Pad / API a partir del stock en milli. */
function stockAsInput(milli: number, unit: string) {
  if (milli <= 0) return "0";
  const amount = milli / 1000;
  if (unit === "PZA") return String(Math.round(amount));
  if (unit === "G" || unit === "ML") return String(Math.round(amount));
  const raw = amount.toFixed(3).replace(/\.?0+$/, "");
  return raw || "0";
}

function safeWasteMilli(qty: string, isPiece: boolean) {
  if (!qty.trim()) return 0;
  try {
    return isPiece ? pieces(qty) : unitsToMilli(qty);
  } catch {
    return 0;
  }
}

function mxDayKey(iso: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export function OperacionPage({ stockOnly }: { stockOnly?: boolean } = {}) {
  const { shop } = useShop();
  const { actor } = useSession();
  const toast = useToast();
  const feedRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>(stockOnly ? "existencias" : "hornear");
  const [items, setItems] = useState<Item[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [wastes, setWastes] = useState<WasteRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [productId, setProductId] = useState("");
  const [pieceCount, setPieceCount] = useState(1);
  const [prodNote, setProdNote] = useState("");
  const [recipeBase, setRecipeBase] = useState<RecipeBaseLine[]>([]);
  const [recipeChoices, setRecipeChoices] = useState<Record<string, string>>({});

  const [wasteId, setWasteId] = useState("");
  const [wasteReason, setWasteReason] = useState<(typeof WASTE_REASONS)[number]["id"]>("SPOILAGE");
  const [wasteNote, setWasteNote] = useState("");
  const [wasteQty, setWasteQty] = useState("1");
  const [editWaste, setEditWaste] = useState<WasteRow | null>(null);
  const [editReason, setEditReason] = useState<(typeof WASTE_REASONS)[number]["id"]>("SPOILAGE");
  const [editNote, setEditNote] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const [stockFilter, setStockFilter] = useState<"TODOS" | "BAJO">("TODOS");
  const [stockSearch, setStockSearch] = useState("");
  const [wasteSearch, setWasteSearch] = useState("");

  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>([]);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustId, setAdjustId] = useState("");
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason, setAdjustReason] = useState<(typeof ADJUST_REASONS)[number]["id"]>("COUNT");
  const [adjustNote, setAdjustNote] = useState("");
  const [adjustBusy, setAdjustBusy] = useState(false);

  const canProduce = allowed(actor, "production.run");
  const canWaste = allowed(actor, "waste.record");
  const canAdjust = allowed(actor, "inventory.adjust");
  const canCatalog = allowed(actor, "catalog.manage");
  const canPurchases = allowed(actor, "purchases.manage");

  const recipeLines = useMemo<RecipePreviewLine[]>(
    () =>
      recipeBase.map((line) => {
        const needMilli = line.qtyMilli * pieceCount;
        const requested = recipeChoices[line.ingredientId];
        const selected =
          line.options.find((option) => option.id === requested) ??
          line.options.find((option) => option.stockMilli >= needMilli) ??
          line.options[0];
        return {
          ingredientId: line.ingredientId,
          name: line.options.map((option) => option.name).join(" o ") || "Insumo",
          unit: selected?.unit ?? "PZA",
          needMilli,
          haveMilli: selected?.stockMilli ?? 0,
          ok: Boolean(selected) && (selected?.stockMilli ?? 0) >= needMilli,
          selectedId: selected?.id ?? "",
          selectedName: selected?.name ?? "Insumo",
          options: line.options,
        };
      }),
    [recipeBase, pieceCount, recipeChoices],
  );

  const shortages = useMemo(
    () =>
      recipeLines
        .filter((line) => !line.ok)
        .map(
          (line) =>
            `${line.selectedName}: hay ${stockLabel(line.haveMilli, line.unit)}, se necesitan ${stockLabel(line.needMilli, line.unit)}`,
        ),
    [recipeLines],
  );

  async function load() {
    setLoading(true);
    try {
    const data = await api<{ items: Item[] }>("/api/items");
    setItems(data.items);
    const productList = data.items.filter((row) => row.kind === "PRODUCTO" && row.active);
    setProductId((cur) => (cur && productList.some((p) => p.id === cur) ? cur : productList[0]?.id ?? ""));
    setWasteId((cur) => (cur && data.items.some((p) => p.id === cur) ? cur : data.items[0]?.id ?? ""));
    const tasks: Promise<void>[] = [];
    if (canProduce) {
      tasks.push(api<{ batches: Batch[] }>("/api/production").then((r) => setBatches(r.batches)));
    }
    if (canWaste) {
      tasks.push(api<{ records: WasteRow[] }>("/api/waste").then((r) => setWastes(r.records)));
    }
    if (canAdjust) {
      tasks.push(
        api<{ adjustments: AdjustmentRow[] }>("/api/inventory/adjustments").then((r) =>
          setAdjustments(r.adjustments),
        ),
      );
    }
    await Promise.all(tasks);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, [canProduce, canWaste, canAdjust]);

  const products = useMemo(
    () => items.filter((item) => item.kind === "PRODUCTO" && item.active),
    [items],
  );
  const selectedProduct = products.find((p) => p.id === productId);
  const wasteItem = items.find((p) => p.id === wasteId);
  const wasteIsPiece = wasteItem?.unit === "PZA";

  const todayKey = mxDayKey(new Date().toISOString());
  const batchesToday = useMemo(
    () => batches.filter((batch) => mxDayKey(batch.createdAt) === todayKey),
    [batches, todayKey],
  );
  const batchesTodayProduct = useMemo(
    () => batchesToday.filter((batch) => batch.productId === productId),
    [batchesToday, productId],
  );
  const wastesToday = useMemo(
    () => wastes.filter((row) => mxDayKey(row.createdAt) === todayKey),
    [wastes, todayKey],
  );

  const wasteQtyMilli = useMemo(
    () => safeWasteMilli(wasteQty, wasteIsPiece),
    [wasteQty, wasteIsPiece],
  );

  const wastePieceMax = wasteItem ? Math.max(0, Math.round(wasteItem.stockMilli / 1000)) : 0;

  const prevWasteId = useRef(wasteId);
  useEffect(() => {
    if (prevWasteId.current === wasteId) return;
    prevWasteId.current = wasteId;
    if (!wasteItem) return;
    setWasteQty(wasteItem.unit === "PZA" ? (wastePieceMax > 0 ? "1" : "0") : "");
  }, [wasteId, wasteItem, wastePieceMax]);

  function selectWasteItem(id: string) {
    setWasteId(id);
  }

  const wasteOverStock = Boolean(wasteItem && wasteQtyMilli > wasteItem.stockMilli);

  const wastePickerItems = useMemo(() => {
    let rows = items.filter((i) => i.active);
    const q = wasteSearch.trim().toLowerCase();
    if (q) {
      rows = rows.filter((item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q));
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [items, wasteSearch]);

  const stockSummary = useMemo(() => {
    const active = items.filter((i) => i.active);
    const low = active.filter(isLowStock);
    const productsLow = low.filter((i) => i.kind === "PRODUCTO").length;
    return { total: active.length, low: low.length, productsLow };
  }, [items]);

  useEffect(() => {
    setRecipeChoices({});
  }, [productId]);

  useEffect(() => {
    if (!productId || !selectedProduct?.hasRecipe) {
      setRecipeBase([]);
      return;
    }
    api<{ lines: { ingredientId: string; qtyMilli: number; alternatives?: { ingredientId: string }[] }[] }>(`/api/items/${productId}/recipe`)
      .then((data) => {
        const lines = data.lines.map((line) => {
          const optionIds = [line.ingredientId, ...(line.alternatives ?? []).map((alternative) => alternative.ingredientId)];
          const options = optionIds
            .map((id) => items.find((row) => row.id === id))
            .filter((row): row is Item => Boolean(row));
          return {
            ingredientId: line.ingredientId,
            qtyMilli: line.qtyMilli,
            options: options.map((option) => ({
              id: option.id,
              name: option.name,
              unit: option.unit,
              stockMilli: option.stockMilli,
            })),
          };
        });
        setRecipeBase(lines);
      })
      .catch(() => setRecipeBase([]));
  }, [productId, items, selectedProduct?.hasRecipe]);

  const stockRows = useMemo(() => {
    let rows = items.filter((item) => item.active);
    if (stockFilter === "BAJO") rows = rows.filter(isLowStock);
    const q = stockSearch.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q),
      );
    }
    return rows.sort((a, b) => {
      const aLow = isLowStock(a);
      const bLow = isLowStock(b);
      if (aLow !== bLow) return aLow ? -1 : 1;
      return a.name.localeCompare(b.name, "es");
    });
  }, [items, stockFilter, stockSearch]);

  useEffect(() => {
    if (mode === "hornear" && !canProduce) setMode(canWaste ? "merma" : "existencias");
    if (mode === "merma" && !canWaste) setMode(canProduce ? "hornear" : "existencias");
  }, [mode, canProduce, canWaste]);

  const modeOptions = useMemo(() => {
    const opts: { id: Mode; label: string }[] = [];
    if (canProduce) opts.push({ id: "hornear", label: "Hornear" });
    if (canWaste) opts.push({ id: "merma", label: "Merma" });
    opts.push({ id: "existencias", label: "Existencias" });
    return opts;
  }, [canProduce, canWaste]);

  function repeatLastBatch() {
    const lastForProduct = batches.find((b) => b.productId === productId);
    const last = lastForProduct ?? batches[0];
    if (!last) {
      toast.bad("No hay lotes anteriores");
      return;
    }
    setProductId(last.productId);
    setPieceCount(Math.max(1, Math.round(last.qtyMilli / 1000)));
    toast.ok(`Lote #${last.number}: ${last.product.name}`);
  }

  async function submitProduction() {
    if (!productId || !selectedProduct?.hasRecipe || shortages.length > 0) return;
    setBusy(true);
    setError("");
    try {
      const choices = Object.fromEntries(
        recipeLines
          .filter((line) => line.options.length > 1 && line.selectedId)
          .map((line) => [line.ingredientId, line.selectedId]),
      );
      await api("/api/production", {
        method: "POST",
        body: JSON.stringify({
          productId,
          qtyMilli: pieces(String(pieceCount)),
          ...(prodNote.trim() ? { note: prodNote.trim() } : {}),
          ...(Object.keys(choices).length ? { choices } : {}),
        }),
      });
      setPieceCount(1);
      setProdNote("");
      setRecipeChoices({});
      toast.ok(`+${pieceCount} ${selectedProduct?.name ?? "producto"}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se produjo");
    } finally {
      setBusy(false);
    }
  }

  async function submitWaste() {
    if (!wasteId || !wasteQty.trim()) {
      setError("Escribe la cantidad");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const qtyMilli = wasteIsPiece ? pieces(wasteQty) : unitsToMilli(wasteQty);
      await api("/api/waste", {
        method: "POST",
        body: JSON.stringify({ itemId: wasteId, qtyMilli, reason: wasteReason, note: wasteNote.trim() || undefined }),
      });
      setWasteQty(wasteIsPiece ? "1" : "");
      setWasteNote("");
      toast.ok(`Merma de ${wasteItem?.name ?? "artículo"} registrada`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se registró merma");
    } finally {
      setBusy(false);
    }
  }

  function openWasteEdit(row: WasteRow) {
    setEditWaste(row);
    setEditReason(row.reason as (typeof WASTE_REASONS)[number]["id"]);
    setEditNote(row.note ?? "");
    setError("");
  }

  async function saveWasteEdit() {
    if (!editWaste) return;
    setEditBusy(true);
    setError("");
    try {
      await api(`/api/waste/${editWaste.id}`, {
        method: "PATCH",
        body: JSON.stringify({ reason: editReason, note: editNote.trim() || undefined }),
      });
      toast.ok(`Merma #${editWaste.number} corregida`);
      setEditWaste(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se corrigió la merma");
    } finally {
      setEditBusy(false);
    }
  }

  const adjustItem = items.find((item) => item.id === adjustId);
  let adjustCountedMilli: number | null = null;
  try {
    if (adjustItem && adjustQty.trim()) {
      adjustCountedMilli =
        adjustItem.unit === "PZA"
          ? (() => {
              const amount = Number(adjustQty);
              if (!Number.isInteger(amount) || amount < 0) throw new Error("Usa piezas enteras");
              return amount * 1000;
            })()
          : unitsToMilliAllowZero(adjustQty);
    }
  } catch {
    adjustCountedMilli = null;
  }
  const adjustDeltaMilli =
    adjustItem && adjustCountedMilli !== null ? adjustCountedMilli - adjustItem.stockMilli : 0;
  const adjustValueCents =
    adjustItem && adjustCountedMilli !== null
      ? Math.round((Math.abs(adjustDeltaMilli) * adjustItem.costCents) / 1000)
      : 0;

  function openAdjust(item: Item) {
    setAdjustId(item.id);
    setAdjustQty(stockAsInput(item.stockMilli, item.unit));
    setAdjustReason("COUNT");
    setAdjustNote("");
    setError("");
    setAdjustOpen(true);
  }

  async function submitAdjust() {
    if (!adjustItem) return;
    if (adjustCountedMilli === null) {
      setError("Escribe una existencia contada válida");
      return;
    }
    if (adjustDeltaMilli === 0) {
      setError("La existencia contada coincide con el sistema");
      return;
    }
    setAdjustBusy(true);
    setError("");
    try {
      await api("/api/inventory/adjust", {
        method: "POST",
        body: JSON.stringify({
          itemId: adjustItem.id,
          countedMilli: adjustCountedMilli,
          reason: adjustReason,
          note: adjustNote.trim() || undefined,
        }),
      });
      toast.ok(`Existencia de ${adjustItem.name} ajustada`);
      setAdjustOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se ajustó la existencia");
    } finally {
      setAdjustBusy(false);
    }
  }

  const produceDisabled =
    !productId || !selectedProduct?.hasRecipe || shortages.length > 0 || pieceCount < 1;
  const wasteDisabled =
    !wasteId ||
    !wasteQty.trim() ||
    wasteQtyMilli <= 0 ||
    wasteOverStock ||
    (wasteIsPiece && wastePieceMax <= 0);
  const recipeReady = recipeLines.length > 0 && shortages.length === 0;

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col md:pb-0">
      <header className="sticky top-12 z-10 -mx-3 border-b border-line/80 bg-paper/95 px-3 py-2 backdrop-blur-md md:top-0 md:mx-0 md:rounded-2xl md:border md:bg-card/95">
        <p className="text-xs font-bold tracking-wider text-copper uppercase">{shop.name}</p>
        <div className="flex items-end justify-between gap-2">
          <PageHeader
            title={stockOnly ? "Inventario" : "Operación"}
            subtitle={stockOnly ? "Existencias del puesto" : "Horno, merma y stock"}
          />
          {!stockOnly && mode === "hornear" && canProduce ? (
            <span className="shrink-0 rounded-full bg-[#e7f2ea] px-2.5 py-1 text-xs font-semibold text-moss">
              {batchesToday.length} lote{batchesToday.length === 1 ? "" : "s"} hoy
            </span>
          ) : null}
          {!stockOnly && mode === "merma" && canWaste ? (
            <span className="shrink-0 rounded-full bg-brick/10 px-2.5 py-1 text-xs font-semibold text-brick">
              {wastesToday.length} merma{wastesToday.length === 1 ? "" : "s"} hoy
            </span>
          ) : null}
          {mode === "existencias" ? (
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                stockSummary.low > 0 ? "bg-brick/10 text-brick" : "bg-[#e7f2ea] text-moss"
              }`}
            >
              {stockSummary.low > 0 ? `${stockSummary.low} bajo mín.` : "Stock ok"}
            </span>
          ) : null}
        </div>
      </header>

      {stockOnly ? null : (
        <div className="mt-2">
          <Segmented
            options={modeOptions}
            value={mode}
            onChange={(id) => {
              const next = id as Mode;
              setMode(next);
              if (next === "existencias") {
                feedRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              } else {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
          />
        </div>
      )}
      <Banner error={error} />
      {loading ? <Loading label="Cargando operación…" /> : null}

      <div
        className={`mt-2 min-h-0 flex-1 overflow-y-auto ${
          !stockOnly && ((mode === "hornear" && canProduce) || (mode === "merma" && canWaste))
            ? "pb-36 md:pb-0"
            : "pb-24 md:pb-0"
        }`}
      >
        {mode === "hornear" && canProduce ? (
          <div className="space-y-3">
            {selectedProduct ? (
              <section className="relative overflow-hidden rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="pointer-events-none absolute -top-8 -right-8 h-28 w-28 rounded-full bg-pine/10 blur-2xl" />
                <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Consola del horno</p>
                <h2 className="type-h2 text-pine">{selectedProduct.name}</h2>
                <p className="mt-1 text-sm text-ink/70">
                  En almacén: <strong>{stockLabel(selectedProduct.stockMilli, selectedProduct.unit)}</strong>
                  {batchesTodayProduct.length > 0 ? (
                    <>
                      {" "}
                      · <span className="text-moss">{batchesTodayProduct.length} lote(s) hoy</span>
                    </>
                  ) : null}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-full border border-line bg-paper px-3 py-1 text-xs font-semibold text-pine"
                    onClick={repeatLastBatch}
                  >
                    Repetir último lote
                  </button>
                  {shortages.length > 0 && canPurchases ? (
                    <Link className="rounded-full bg-copper/15 px-3 py-1 text-xs font-semibold text-copper" to="/compras">
                      Ir a compras
                    </Link>
                  ) : null}
                </div>
                {recipeReady ? (
                  <p className="mt-2 text-xs font-medium text-moss">Receta cubierta para {pieceCount} pza.</p>
                ) : shortages.length > 0 ? (
                  <p className="mt-2 text-xs font-medium text-brick">Faltan insumos para hornear</p>
                ) : null}
              </section>
            ) : null}

            {products.length === 0 ? (
              <EmptyState>No hay productos activos. Crea uno en catálogo con receta.</EmptyState>
            ) : (
              <ProductPicker products={products} productId={productId} onSelect={setProductId} />
            )}

            {selectedProduct && !selectedProduct.hasRecipe ? (
              <p className="rounded-xl border border-brick/30 bg-brick/5 px-3 py-2 text-sm text-brick">
                Sin receta. En catálogo agrega insumos antes de hornear.
              </p>
            ) : null}

            {recipeLines.length > 0 ? (
              <section className="rounded-2xl border border-line bg-card p-3 shadow-sm">
                <h3 className="text-xs font-semibold tracking-wide text-ink/50 uppercase">
                  Receta · {pieceCount} {pieceCount === 1 ? "pieza" : "piezas"}
                </h3>
                <p className="mt-1 text-[11px] text-ink/50">
                  Si una línea tiene alternativas, elige la que vas a usar en este lote.
                </p>
                <ul className="mt-2 space-y-1.5">
                  {recipeLines.map((line) => (
                    <li
                      key={line.ingredientId}
                      className={`rounded-lg px-2 py-2 text-sm ${
                        line.ok ? "bg-[#e7f2ea]/80 text-ink" : "bg-brick/10 text-brick"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{line.name}</span>
                          {line.options.length > 1 ? (
                            <span className="text-[11px] text-ink/50">Se usará: {line.selectedName}</span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums">
                          {stockLabel(line.haveMilli, line.unit)}
                          <span className="text-ink/60"> / </span>
                          {stockLabel(line.needMilli, line.unit)}
                        </span>
                      </div>
                      {line.options.length > 1 ? (
                        <label className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink/60">
                          Usar para este lote
                          <select
                            className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2 py-1 text-xs text-ink"
                            value={line.selectedId}
                            onChange={(event) =>
                              setRecipeChoices((current) => ({
                                ...current,
                                [line.ingredientId]: event.target.value,
                              }))
                            }
                          >
                            {line.options.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name} · {stockLabel(option.stockMilli, option.unit)}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-ink/80">Piezas del horno</h3>
                <div className="flex gap-1">
                  {PIECE_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={pieceCount === n}
                      className={`min-h-8 rounded-full px-3 py-1 text-xs font-semibold ${
                        pieceCount === n ? "bg-pine text-white" : "bg-paper text-ink/60"
                      }`}
                      onClick={() => setPieceCount(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <QtyStepper value={pieceCount} onChange={setPieceCount} />
            </div>

            <label className="block text-sm">
              Nota (opcional)
              <input
                className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2"
                value={prodNote}
                onChange={(e) => setProdNote(e.target.value)}
                placeholder="Turno, horno, lote especial…"
              />
            </label>

            <section>
              <h3 className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Últimos lotes</h3>
              {batches.length === 0 ? (
                <EmptyState>Todavía no hay producción registrada.</EmptyState>
              ) : (
                <ul className="mt-2 space-y-2">
                  {batches.slice(0, 8).map((batch) => (
                    <li
                      key={batch.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 text-sm shadow-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">
                          #{batch.number} · {batch.product.name}
                        </p>
                        <p className="text-xs text-ink/55">
                          <span className="numeric">{batch.qtyMilli / 1000} pza</span> · {mexicoTime(batch.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="shrink-0 text-xs font-semibold text-pine underline"
                        onClick={() => {
                          setProductId(batch.productId);
                          setPieceCount(Math.max(1, Math.round(batch.qtyMilli / 1000)));
                        }}
                      >
                        Usar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {mode === "merma" && canWaste ? (
          <div className="space-y-3">
            {wasteItem ? (
              <section className="relative overflow-hidden rounded-2xl border border-line bg-card p-4 shadow-sm">
                <div className="pointer-events-none absolute -top-8 -right-8 h-28 w-28 rounded-full bg-brick/10 blur-2xl" />
                <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Registro de merma</p>
                <h2 className="type-h2 text-brick">{wasteItem.name}</h2>
                <p className="mt-1 text-sm text-ink/70">
                  En almacén: <strong>{stockLabel(wasteItem.stockMilli, wasteItem.unit)}</strong>
                </p>
              </section>
            ) : null}

            <input
              className="w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
              aria-label="Buscar artículo o SKU"
              placeholder="Buscar artículo o SKU…"
              value={wasteSearch}
              onChange={(e) => setWasteSearch(e.target.value)}
            />

            {wastePickerItems.length === 0 ? (
              <EmptyState>Ningún artículo coincide.</EmptyState>
            ) : (
              <ItemGrid
                items={wastePickerItems}
                selectedId={wasteId}
                onSelect={selectWasteItem}
                subtitle={(item) => stockLabel(item.stockMilli, item.unit)}
                accent="brick"
              />
            )}

            <WasteQtySection
              item={wasteItem}
              value={wasteQty}
              onChange={setWasteQty}
              pieceMax={wastePieceMax}
            />

            <ChipRow
              label="Motivo"
              value={wasteReason}
              onChange={setWasteReason}
              options={WASTE_REASONS.map((r) => ({ id: r.id, label: r.label }))}
            />

            {wasteReason === "SALE_NOT_MADE" ? (
              <label className="block text-sm">
                ¿Qué pasó con la venta? (opcional)
                <input
                  className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2"
                  placeholder="Ej. el cliente no llegó"
                  value={wasteNote}
                  onChange={(event) => setWasteNote(event.target.value)}
                  maxLength={120}
                />
              </label>
            ) : null}

            <section>
              <h3 className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Últimas mermas</h3>
              {wastes.length === 0 ? (
                <EmptyState>Sin mermas recientes.</EmptyState>
              ) : (
                <ul className="mt-2 space-y-2">
                  {wastes.slice(0, 8).map((row) => {
                    const thumb = items.find((i) => i.id === row.itemId);
                    return (
                    <li
                      key={row.id}
                      className="flex gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 text-sm shadow-sm"
                    >
                      {thumb ? (
                        <ItemThumb item={thumb} className="h-12 w-12 shrink-0 rounded-xl" />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-paper text-xs text-ink/60">
                          {row.item.sku.slice(0, 2)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              #{row.number} · {row.item.name}
                            </p>
                            <p className="text-xs text-ink/55">
                              <span className="numeric">{stockLabel(row.qtyMilli, row.item.unit)}</span> · {mexicoTime(row.createdAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge tone={WASTE_TONE[row.reason] ?? "mute"}>
                              {WASTE_NAME[row.reason] ?? row.reason}
                            </Badge>
                            {canWaste ? (
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-pine underline"
                                onClick={() => openWasteEdit(row)}
                              >
                                Corregir
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {mode === "existencias" ? (
          <div ref={feedRef} className="space-y-3">
            <section className="relative overflow-hidden rounded-2xl border border-line bg-card p-4 shadow-sm">
              <div className="pointer-events-none absolute -bottom-6 -left-6 h-24 w-24 rounded-full bg-moss/10 blur-2xl" />
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Existencias</p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-paper/80 px-2 py-2">
                  <p className="text-xs text-ink/50 uppercase">Artículos</p>
                  <p className="numeric text-lg font-bold text-pine">{stockSummary.total}</p>
                </div>
                <div className="rounded-xl bg-paper/80 px-2 py-2">
                  <p className="text-xs text-ink/50 uppercase">Bajo mín.</p>
                  <p className={`text-lg font-bold ${stockSummary.low ? "text-brick" : "text-moss"}`}>
                    <span className="numeric">{stockSummary.low}</span>
                  </p>
                </div>
                <div className="rounded-xl bg-paper/80 px-2 py-2">
                  <p className="text-xs text-ink/50 uppercase">Prod. crítico</p>
                  <p className="numeric text-lg font-bold text-copper">{stockSummary.productsLow}</p>
                </div>
              </div>
              <div className="mt-3 space-y-2 border-t border-line/60 pt-3">
                <input
                  className="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                  aria-label="Buscar por nombre o SKU"
                  placeholder="Buscar por nombre o SKU…"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                />
                <Segmented
                  options={[
                    { id: "TODOS", label: "Todos" },
                    { id: "BAJO", label: "Bajo mínimo" },
                  ]}
                  value={stockFilter}
                  onChange={(id) => setStockFilter(id as "TODOS" | "BAJO")}
                />
              </div>
            </section>

            {canCatalog ? (
              <p className="text-sm">
                <Link className="font-medium text-pine underline" to="/admin">
                  Editar catálogo
                </Link>
                {canPurchases ? (
                  <>
                    {" · "}
                    <Link className="font-medium text-pine underline" to="/compras">
                      Compras
                    </Link>
                  </>
                ) : null}
              </p>
            ) : null}

            <ul className="space-y-2">
              {stockRows.map((item) => (
                <li
                  key={item.id}
                  className={`flex gap-3 rounded-2xl border bg-card px-3 py-2.5 shadow-sm ${
                    isLowStock(item) ? "border-brick/30" : "border-line"
                  }`}
                >
                  <ItemThumb item={item} className="h-14 w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-ink">{item.name}</p>
                      <span className="shrink-0 font-mono text-xs text-ink/60">{item.sku}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink/55">
                      <span>{item.kind === "PRODUCTO" ? "Producto" : "Insumo"}</span>
                      <span>·</span>
                      <span className="numeric">Costo {money(item.costCents)}</span>
                      {item.kind === "PRODUCTO" ? (
                        <>
                          <span>·</span>
                          <span className="numeric">Precio {money(item.priceCents)}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="mt-1.5">
                      <StockMeter item={item} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3">
                      {isLowStock(item) && canPurchases ? (
                        <Link className="text-xs font-semibold text-copper underline" to="/compras">
                          Reponer
                        </Link>
                      ) : null}
                      {canAdjust ? (
                        <button
                          type="button"
                          className="text-xs font-semibold text-pine underline"
                          onClick={() => openAdjust(item)}
                        >
                          Ajustar existencia
                        </button>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {stockRows.length === 0 ? (
              <EmptyState>Nada que mostrar con este filtro.</EmptyState>
            ) : null}

            {adjustments.length > 0 ? (
              <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
                <h2 className="text-sm font-bold text-ink">Últimos ajustes de existencia</h2>
                <p className="mt-0.5 text-xs text-ink/55">
                  No son compras: la diferencia se registra en la cuenta Ajuste de inventario.
                </p>
                <ul className="mt-2 divide-y divide-line/70 text-xs">
                  {adjustments.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-ink">
                          <span className="font-mono text-ink/45">#{row.number}</span> {row.item.name}
                        </p>
                        <p className="text-ink/55">
                          {stockLabel(row.beforeMilli, row.item.unit)} → {stockLabel(row.countedMilli, row.item.unit)}
                          {" · "}
                          {ADJUST_NAME[row.reason] ?? row.reason}
                          {row.note ? ` · ${row.note}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={`font-semibold tabular-nums ${row.deltaMilli > 0 ? "text-moss" : "text-brick"}`}>
                          {row.deltaMilli > 0 ? "+" : "−"}
                          {stockLabel(Math.abs(row.deltaMilli), row.item.unit)}
                        </p>
                        <p className="text-ink/45">
                          {money(row.valueCents)} · {mexicoTime(row.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>

      {mode === "hornear" && canProduce ? (
        <BottomBar
          label={produceDisabled && shortages.length > 0 ? "Faltan insumos" : "Producir"}
          disabled={produceDisabled}
          busy={busy}
          onClick={() => void submitProduction()}
        />
      ) : null}
      {mode === "merma" && canWaste ? (
        <BottomBar
          label={wasteOverStock ? "Sin stock suficiente" : "Registrar merma"}
          variant="brick"
          disabled={wasteDisabled}
          busy={busy}
          onClick={() => void submitWaste()}
        />
      ) : null}

      {editWaste ? (
        <Sheet title={`Corregir merma #${editWaste.number}`} onClose={() => setEditWaste(null)}>
          <p className="text-sm text-ink/70">
            {editWaste.item.name} ·{" "}
            <span className="numeric">{stockLabel(editWaste.qtyMilli, editWaste.item.unit)}</span>
          </p>
          <p className="mt-1 text-xs text-ink/50">
            Solo cambia el motivo y la nota. La cantidad, el costo y el asiento contable no se modifican.
          </p>
          <div className="mt-3">
            <ChipRow
              label="Motivo"
              value={editReason}
              onChange={setEditReason}
              options={WASTE_REASONS.map((r) => ({ id: r.id, label: r.label }))}
            />
          </div>
          <label className="mt-3 block text-sm">
            Nota
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2"
              placeholder="Opcional"
              value={editNote}
              onChange={(event) => setEditNote(event.target.value)}
              maxLength={240}
            />
          </label>
          <Banner error={error} />
          <button
            type="button"
            className="mt-3 w-full rounded-xl bg-pine px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={editBusy}
            onClick={() => void saveWasteEdit()}
          >
            {editBusy ? "Guardando…" : "Guardar corrección"}
          </button>
        </Sheet>
      ) : null}

      {adjustOpen && adjustItem ? (
        <Sheet title={`Ajustar existencia · ${adjustItem.name}`} onClose={() => setAdjustOpen(false)}>
          <p className="text-xs text-ink/55">
            En el sistema: <strong>{stockLabel(adjustItem.stockMilli, adjustItem.unit)}</strong>. Escribe lo que
            realmente contaste. Esto no registra una compra.
          </p>
          <label className="mt-3 block text-sm">
            Existencia contada
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-lg"
              inputMode="decimal"
              value={adjustQty}
              onChange={(event) => setAdjustQty(event.target.value)}
            />
            <span className="mt-1 block text-xs text-ink/50">
              Unidad: {unitChoice(adjustItem.unit).short}
            </span>
          </label>
          <label className="mt-3 block text-sm">
            Motivo
            <select
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2"
              value={adjustReason}
              onChange={(event) =>
                setAdjustReason(event.target.value as (typeof ADJUST_REASONS)[number]["id"])
              }
            >
              {ADJUST_REASONS.map((reason) => (
                <option key={reason.id} value={reason.id}>
                  {reason.label}
                </option>
              ))}
            </select>
          </label>
          <label className="mt-3 block text-sm">
            Nota
            <input
              className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2"
              placeholder="Opcional"
              value={adjustNote}
              onChange={(event) => setAdjustNote(event.target.value)}
            />
          </label>
          <div className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm">
            <div className="flex justify-between">
              <span>Diferencia</span>
              <span
                className={`font-semibold tabular-nums ${
                  adjustDeltaMilli > 0 ? "text-moss" : adjustDeltaMilli < 0 ? "text-brick" : "text-ink/50"
                }`}
              >
                {adjustDeltaMilli === 0
                  ? "Sin diferencia"
                  : `${adjustDeltaMilli > 0 ? "+" : "−"}${stockLabel(Math.abs(adjustDeltaMilli), adjustItem.unit)}`}
              </span>
            </div>
            <div className="flex justify-between text-ink/60">
              <span>Valor del ajuste</span>
              <span className="tabular-nums">{money(adjustValueCents)}</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink/50">
            Si sobra, entra a inventario contra Ajuste de inventario. Si falta, se carga a Ajuste de inventario.
          </p>
          <Banner error={error} />
          <button
            type="button"
            className="mt-3 w-full rounded-xl bg-pine px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={adjustBusy || adjustCountedMilli === null || adjustDeltaMilli === 0}
            onClick={() => void submitAdjust()}
          >
            {adjustBusy ? "Guardando…" : "Guardar ajuste"}
          </button>
        </Sheet>
      ) : null}
    </div>
  );
}

type PickerItem = Pick<Item, "id" | "name" | "sku" | "unit" | "stockMilli" | "hasImage" | "imageRev" | "hasRecipe" | "component">;

function ItemThumb({
  item,
  className = "h-24 w-full rounded-none",
}: {
  item: PickerItem & { sku: string };
  className?: string;
}) {
  if (item.hasImage) {
    return (
      <img
        src={itemPhoto(item.id, item.imageRev ?? 0)}
        alt=""
        className={`object-cover ${className}`}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br from-pine/15 to-copper/10 font-display text-sm text-pine italic ${className}`}
    >
      {item.sku.slice(0, 3)}
    </div>
  );
}

function ItemGrid({
  items,
  selectedId,
  onSelect,
  subtitle,
  accent = "pine",
}: {
  items: PickerItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  subtitle: (item: PickerItem) => string;
  accent?: "pine" | "brick";
}) {
  const ring = accent === "brick" ? "border-brick ring-brick/30" : "border-pine ring-pine/30";
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`overflow-hidden rounded-2xl border text-left shadow-sm transition active:scale-[0.98] ${
              selected ? `${ring} ring-2` : "border-line bg-card"
            }`}
          >
            <ItemThumb item={item} className="h-20 w-full" />
            <div className="p-2">
              <p className="truncate text-sm font-semibold text-ink">{item.name}</p>
              <p className="mt-0.5 text-xs text-ink/55">{subtitle(item)}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ProductPicker({
  products,
  productId,
  onSelect,
}: {
  products: Item[];
  productId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink/50 uppercase">Producto</h3>
      <ItemGrid
        items={products}
        selectedId={productId}
        onSelect={onSelect}
        subtitle={(product) =>
          `${qty(product.stockMilli)} en almacén${!product.hasRecipe ? " · sin receta" : ""}${product.component ? " · componente" : ""}`
        }
      />
    </div>
  );
}

function WasteQtySection({
  item,
  value,
  onChange,
  pieceMax,
}: {
  item: Item | undefined;
  value: string;
  onChange: (v: string) => void;
  pieceMax: number;
}) {
  if (!item) {
    return (
      <p className="rounded-2xl border border-dashed border-line px-3 py-4 text-center text-sm text-ink/60">
        Elige un artículo para indicar la cantidad.
      </p>
    );
  }

  const isPiece = item.unit === "PZA";
  const unitShort = unitChoice(item.unit).short;
  const milli = safeWasteMilli(value, isPiece);
  const over = milli > item.stockMilli;
  const maxLabel = stockLabel(item.stockMilli, item.unit);
  const setAll = () => {
    if (item.stockMilli <= 0) return;
    onChange(stockAsInput(item.stockMilli, item.unit));
  };

  const piecePresets = PIECE_PRESETS.filter((n) => n <= pieceMax);
  const showMaxChip = pieceMax > 0 && !PIECE_PRESETS.some((n) => n === pieceMax);

  const measurePresets = wastePresetAmounts(item.unit).filter((amount) => {
    try {
      return unitsToMilli(amount) <= item.stockMilli;
    } catch {
      return false;
    }
  });

  return (
    <section
      className={`rounded-2xl border bg-card p-3 shadow-sm ${over ? "border-brick/40 ring-1 ring-brick/20" : "border-line"}`}
    >
      <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Cantidad a descontar</p>

      <div className={`mt-2 rounded-xl px-3 py-3 ${over ? "bg-brick/10" : "bg-paper"}`}>
        <p className="text-xs text-ink/55">Disponible: {maxLabel}</p>
        <p className={`mt-1 font-display text-4xl leading-none tabular-nums ${over ? "text-brick" : "text-brick"}`}>
          {value || "0"}
          <span className="ml-1.5 text-2xl text-ink/45">{unitShort}</span>
        </p>
        {milli > 0 && !over ? (
          <p className="mt-2 text-xs text-moss">Descontarás {stockLabel(milli, item.unit)}</p>
        ) : null}
        {over ? <p className="mt-2 text-xs font-semibold text-brick">Supera lo que hay en almacén</p> : null}
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="min-h-8 rounded-full border border-brick/35 bg-brick/5 px-3 py-1 text-xs font-semibold text-brick disabled:opacity-40"
          disabled={item.stockMilli <= 0}
          onClick={setAll}
        >
          Todo
        </button>
        {isPiece ? (
          <>
            {piecePresets.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={Number(value) === n}
                className={`min-h-8 rounded-full px-3 py-1 text-xs font-semibold ${
                  Number(value) === n ? "bg-brick text-white" : "bg-paper text-ink/60"
                }`}
                onClick={() => onChange(String(n))}
              >
                {n}
              </button>
            ))}
            {showMaxChip ? (
              <button
                type="button"
                aria-pressed={Number(value) === pieceMax}
                className={`min-h-8 rounded-full px-3 py-1 text-xs font-semibold ${
                  Number(value) === pieceMax ? "bg-brick text-white" : "bg-paper text-ink/60"
                }`}
                onClick={() => onChange(String(pieceMax))}
              >
                Máx. ({pieceMax})
              </button>
            ) : null}
          </>
        ) : (
          measurePresets.map((amount) => (
            <button
              key={amount}
              type="button"
              aria-pressed={value === amount}
              className={`min-h-8 rounded-full px-3 py-1 text-xs font-semibold ${
                value === amount ? "bg-brick text-white" : "bg-paper text-ink/60"
              }`}
              onClick={() => onChange(amount)}
            >
              {amount} {unitShort}
            </button>
          ))
        )}
      </div>

      {isPiece ? (
        <WastePieceQty value={value} onChange={onChange} max={Math.max(1, pieceMax)} />
      ) : (
        <div className="mt-3">
          <Pad value={value} onChange={onChange} decimal={wasteAllowsDecimal(item.unit)} clear />
        </div>
      )}
    </section>
  );
}

function WastePieceQty({
  value,
  onChange,
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  max: number;
}) {
  const parsed = Number(value);
  const n = Number.isFinite(parsed) && parsed > 0 ? Math.min(max, Math.round(parsed)) : Math.min(1, max);
  return (
    <div className="mt-3 flex justify-center">
      <QtyStepper value={n} min={max > 0 ? 1 : 0} max={Math.max(1, max)} onChange={(next) => onChange(String(next))} />
    </div>
  );
}
