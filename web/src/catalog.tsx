import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { CREDENTIAL_PRICE_OPTIONS, credentialPriceLabel } from "../../src/domain/credential-prices.ts";
import { deciToGrams, gramsToDeci, money, pesosToCents, qty, skuFromName, stockLabel, unitChoice, UNIT_CHOICES, unitsToMilli, unitsToMilliAllowZero } from "./format";
import { useToast } from "./toast";
import { Button } from "./components";
import { StockMeter, isLowStock } from "./components/stock";
import { Badge, Modal } from "./ui";

type Item = {
  id: string;
  sku: string;
  name: string;
  description: string;
  portion: string;
  kcal: number;
  proteinDg: number;
  fatDg: number;
  carbsDg: number;
  sodiumMg: number;
  allergens: string;
  kind: "INSUMO" | "PRODUCTO";
  unit: string;
  costCents: number;
  priceCents: number;
  deliveryPriceCents: number;
  uberPriceCents: number;
  stockMilli: number;
  minStockMilli: number;
  active: boolean;
  publicVisible: boolean;
  seasonal: boolean;
  eventOnly: boolean;
  component: boolean;
  sortOrder: number;
  credentialPrices: { id: string; schemaKey: string; label: string; priceCents: number }[];
  hasImage: boolean;
  imageRev: number;
  recipeCostCents: number | null;
  soldMilli30: number;
};

export function itemPhoto(id: string, rev: number) {
  return `/api/items/${id}/image?v=${rev}`;
}

function recipeSpend(lines: { ingredientId: string; qty: string; alternatives: string[] }[], insumos: Item[]) {
  return lines.reduce((sum, line) => {
    const insumo = insumos.find((row) => row.id === line.ingredientId);
    const amount = Number(line.qty.replace(",", "."));
    if (!insumo || !Number.isFinite(amount) || amount <= 0) return sum;
    const primary = amount * insumo.costCents;
    const alternative = Math.max(
      0,
      ...line.alternatives.map((id) => {
        const option = insumos.find((row) => row.id === id);
        return option ? amount * option.costCents : 0;
      }),
    );
    return sum + Math.round(Math.max(primary, alternative));
  }, 0);
}

function Switch({ name, defaultChecked, label }: { name: string; defaultChecked: boolean; label: string }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <span className="relative inline-flex">
        <input name={name} type="checkbox" defaultChecked={defaultChecked} className="peer sr-only" />
        <span className="block h-6 w-11 rounded-full bg-slate-200 peer-checked:bg-moss" />
        <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm text-ink/80">
      {label}
      <div className="mt-1 min-w-0">{children}</div>
    </label>
  );
}

function Measure({
  name,
  value,
  defaultValue,
  onChange,
  unit,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  unit: string;
}) {
  return (
    <span className="flex w-full overflow-hidden rounded-xl border border-line">
      <input
        name={name}
        className="min-w-0 flex-1 bg-card px-3 py-2"
        value={value}
        defaultValue={value === undefined ? defaultValue : undefined}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
      />
      <span className="border-l border-line bg-paper px-3 py-2 text-sm text-ink/60">{unitChoice(unit).short}</span>
    </span>
  );
}

function paint(source: CanvasImageSource, sw: number, sh: number, dw: number, dh: number) {
  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No se pudo preparar la imagen");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, dw, dh);
  context.drawImage(source, 0, 0, sw, sh, 0, 0, dw, dh);
  return canvas;
}

function blobOf(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

async function shrinkImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxEdge = 1600;
  const longest = Math.max(bitmap.width, bitmap.height);
  const fit = Math.min(1, maxEdge / longest);
  const targetW = Math.max(1, Math.round(bitmap.width * fit));
  const targetH = Math.max(1, Math.round(bitmap.height * fit));
  let canvas = paint(bitmap, bitmap.width, bitmap.height, bitmap.width, bitmap.height);
  let width = bitmap.width;
  let height = bitmap.height;
  bitmap.close();
  while (width > targetW * 2 || height > targetH * 2) {
    const nextW = Math.max(targetW, Math.round(width / 2));
    const nextH = Math.max(targetH, Math.round(height / 2));
    canvas = paint(canvas, width, height, nextW, nextH);
    width = nextW;
    height = nextH;
  }
  if (width !== targetW || height !== targetH) canvas = paint(canvas, width, height, targetW, targetH);
  let blob: Blob | null = null;
  for (const quality of [0.9, 0.82, 0.74]) {
    blob = await blobOf(canvas, quality);
    if (blob && blob.size <= 800_000) break;
  }
  if (!blob || blob.size > 800_000) throw new Error("La imagen sigue siendo muy pesada. Prueba con otra.");
  const data = await blob.arrayBuffer();
  const bytes = new Uint8Array(data);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

function ProductImageField({ item, onError, onSaved }: { item: Item; onError: (message: string) => void; onSaved: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  async function store(imageData: string | null) {
    setSaving(true);
    try {
      await api(`/api/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ imageData }) });
      await onSaved();
      toast.ok(imageData ? "Foto actualizada" : "Foto quitada");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se guardó la imagen");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {item.hasImage ? (
        <img key={item.imageRev} src={itemPhoto(item.id, item.imageRev)} alt="" className="h-16 w-24 rounded-xl object-cover" />
      ) : (
        <div className="flex h-16 w-24 items-center justify-center rounded-xl bg-paper text-xs text-ink/50">Sin foto</div>
      )}
      <button type="button" className="rounded-xl border border-pine px-3 py-2 text-sm" disabled={saving} onClick={() => input.current?.click()}>
        {saving ? "Guardando…" : item.hasImage ? "Cambiar imagen" : "Agregar imagen"}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          shrinkImage(file).then(store).catch((err: Error) => onError(err.message));
        }}
      />
      {item.hasImage ? (
        <button type="button" className="text-sm text-brick" disabled={saving} onClick={() => void store(null)}>Quitar imagen</button>
      ) : null}
    </div>
  );
}

export function CatalogBoard({
  onError,
  compact = false,
}: {
  onError: (message: string) => void;
  /** Vista móvil en /inventario: menos métricas y sin exportar. */
  compact?: boolean;
}) {
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("TODOS");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [editUnit, setEditUnit] = useState("KG");
  const [recipe, setRecipe] = useState<{ ingredientId: string; qty: string; alternatives: string[] }[]>([]);
  const [sku, setSku] = useState("");
  const [skuTouched, setSkuTouched] = useState(false);
  const [name, setName] = useState("");
  const [minimum, setMinimum] = useState("0");
  const [newKind, setNewKind] = useState("INSUMO");
  const [unit, setUnit] = useState("KG");
  const [cost, setCost] = useState("0");
  const [price, setPrice] = useState("0");
  const [blurb, setBlurb] = useState("");
  const [newEventOnly, setNewEventOnly] = useState(false);
  const [newComponent, setNewComponent] = useState(false);
  const [dropArmed, setDropArmed] = useState(false);
  const [sortKey, setSortKey] = useState<"name" | "stock" | "money">("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(0);
  const [scan, setScan] = useState("");
  const [ordering, setOrdering] = useState(false);
  const [orderRows, setOrderRows] = useState<Item[]>([]);
  const [credentialPrices, setCredentialPrices] = useState<{ schemaKey: string; label: string; price: string }[]>([]);

  async function load() {
    const data = await api<{ items: Item[] }>("/api/items");
    setItems(data.items);
    setEditing((current) => current ? data.items.find((item) => item.id === current.id) ?? null : null);
  }

  useEffect(() => {
    load().catch((err: Error) => onError(err.message));
  }, [onError]);

  const shown = useMemo(() => {
    const text = query.trim().toLowerCase();
    const rows = items.filter((item) => {
      if (kind === "BAJO") {
        if (!isLowStock(item)) return false;
      } else if (kind !== "TODOS" && item.kind !== kind) return false;
      if (!text) return true;
      return item.name.toLowerCase().includes(text) || item.sku.toLowerCase().includes(text);
    });
    const dir = sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (sortKey === "stock") return (a.stockMilli - b.stockMilli) * dir;
      if (sortKey === "money") {
        const left = a.kind === "PRODUCTO" ? a.priceCents : a.costCents;
        const right = b.kind === "PRODUCTO" ? b.priceCents : b.costCents;
        return (left - right) * dir;
      }
      return a.name.localeCompare(b.name, "es") * dir;
    });
    return rows;
  }, [items, query, kind, sortKey, sortDir]);
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const pageRows = shown.slice(page * pageSize, page * pageSize + pageSize);
  const lowItems = items.filter((item) => item.active && isLowStock(item));
  const stockValue = items.reduce((sum, item) => sum + Math.round((item.stockMilli * item.costCents) / 1000), 0);
  const margins = items.flatMap((item) => {
    if (item.kind !== "PRODUCTO" || item.priceCents <= 0) return [];
    const unitCost = item.recipeCostCents ?? item.costCents;
    return [(item.priceCents - unitCost) / item.priceCents];
  });
  const averageMargin = margins.length ? margins.reduce((sum, value) => sum + value, 0) / margins.length : 0;

  function orderBy(key: "name" | "stock" | "money") {
    setPage(0);
    if (sortKey === key) setSortDir((dir) => dir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function startOrdering() {
    setOrderRows(items.filter((item) => item.kind === "PRODUCTO"));
    setOrdering(true);
  }

  function moveOrder(index: number, delta: number) {
    setOrderRows((rows) => {
      const target = index + delta;
      if (target < 0 || target >= rows.length) return rows;
      const next = [...rows];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addCredentialPrice() {
    const used = new Set(credentialPrices.map((rule) => rule.schemaKey));
    const next = CREDENTIAL_PRICE_OPTIONS.find((option) => !used.has(option.id));
    if (!next) return;
    setCredentialPrices((rows) => [...rows, { schemaKey: next.id, label: next.label, price: "" }]);
  }

  function updateCredentialPrice(index: number, patch: Partial<{ schemaKey: string; label: string; price: string }>) {
    setCredentialPrices((rows) => rows.map((rule, rowIndex) => (rowIndex === index ? { ...rule, ...patch } : rule)));
  }

  function removeCredentialPrice(index: number) {
    setCredentialPrices((rows) => rows.filter((_, rowIndex) => rowIndex !== index));
  }

  async function saveOrder() {
    await api("/api/items/reorder", {
      method: "POST",
      body: JSON.stringify({ ids: orderRows.map((item) => item.id) }),
    });
    setOrdering(false);
    await load();
    toast.ok("Orden del menú guardado");
  }

  function startCreate(nextKind: "INSUMO" | "PRODUCTO") {
    setSkuTouched(false);
    setSku("");
    setName("");
    setMinimum("0");
    setCost("0");
    setPrice("0");
    setBlurb("");
    setNewKind(nextKind);
    setUnit(nextKind === "PRODUCTO" ? "PZA" : "KG");
    setCreating(true);
  }

  function exportCatalog() {
    const header = ["clave", "nombre", "tipo", "unidad", "existencias", "minimo", "costo", "precio", "temporada", "orden"];
    const body = shown.map((item) => [item.sku, item.name, item.kind, item.unit, String(item.stockMilli / 1000), String(item.minStockMilli / 1000), (item.costCents / 100).toFixed(2), (item.priceCents / 100).toFixed(2), item.seasonal ? "si" : "no", String(item.sortOrder)]);
    const csv = [header, ...body].map((row) => row.map((cell) => `"${cell.replaceAll("\"", "\"\"")}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "catalogo-el-irlandes.csv";
    link.click();
    URL.revokeObjectURL(url);
    toast.ok("Catálogo exportado");
  }

  function findScanned(event: FormEvent) {
    event.preventDefault();
    const code = scan.trim().toLowerCase();
    const item = items.find((row) => row.sku.toLowerCase() === code || row.name.toLowerCase() === code);
    if (!item) {
      onError("No hay un artículo con esa clave");
      return;
    }
    setScan("");
    void openRecipe(item).catch((err: Error) => onError(err.message));
  }
  const insumos = items.filter((item) => item.kind === "INSUMO" || (item.kind === "PRODUCTO" && item.component));

  async function openRecipe(item: Item) {
    const data = await api<{
      lines: { ingredientId: string; qtyMilli: number; alternatives?: { ingredientId: string }[] }[];
    }>(`/api/items/${item.id}/recipe`);
    setRecipe(
      data.lines.map((line) => ({
        ingredientId: line.ingredientId,
        qty: String(line.qtyMilli / 1000),
        alternatives: (line.alternatives ?? []).map((alternative) => alternative.ingredientId),
      })),
    );
    setEditUnit(item.unit);
    setDropArmed(false);
    setCredentialPrices(
      item.credentialPrices.map((rule) => ({
        schemaKey: rule.schemaKey,
        label: rule.label,
        price: (rule.priceCents / 100).toFixed(2),
      })),
    );
    setEditing(item);
  }

  function whole(value: string, label: string) {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const amount = Number(trimmed.replace(",", "."));
    if (!Number.isInteger(amount) || amount < 0) throw new Error(`${label} va en números enteros`);
    return amount;
  }

  async function save(item: Item, form: FormData) {
    await api(`/api/items/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        sku: String(form.get("sku") || item.sku),
        name: String(form.get("name") || item.name),
        costCents: pesosToCents(String(form.get("cost") || "0")),
        priceCents: form.get("price") === null ? item.priceCents : pesosToCents(String(form.get("price") || "0")),
        deliveryPriceCents:
          form.get("deliveryPrice") === null
            ? item.deliveryPriceCents
            : pesosToCents(String(form.get("deliveryPrice") || "0")),
        uberPriceCents:
          form.get("uberPrice") === null
            ? item.uberPriceCents
            : pesosToCents(String(form.get("uberPrice") || "0")),
        unit: String(form.get("unit") || item.unit),
        minStockMilli: unitsToMilliAllowZero(String(form.get("min") || "0")),
        active: form.get("active") === "on",
        ...(item.kind === "PRODUCTO"
          ? {
              publicVisible: form.get("publicVisible") === "on",
              seasonal: form.get("seasonal") === "on",
              eventOnly: form.get("eventOnly") === "on",
              component: form.get("component") === "on",
              sortOrder: whole(String(form.get("sortOrder") ?? item.sortOrder), "El orden"),
              credentialPrices: credentialPrices
                .map((rule) => ({
                  schemaKey: rule.schemaKey,
                  label: rule.label.trim(),
                  priceCents: pesosToCents(rule.price || "0"),
                }))
                .filter((rule) => rule.priceCents > 0),
              description: String(form.get("description") ?? ""),
              portion: String(form.get("portion") ?? ""),
              allergens: String(form.get("allergens") ?? ""),
              kcal: whole(String(form.get("kcal") ?? ""), "La energía"),
              proteinDg: gramsToDeci(String(form.get("protein") ?? "")),
              fatDg: gramsToDeci(String(form.get("fat") ?? "")),
              carbsDg: gramsToDeci(String(form.get("carbs") ?? "")),
              sodiumMg: whole(String(form.get("sodium") ?? ""), "El sodio"),
            }
          : {}),
      }),
    });
    await load();
    toast.ok("Artículo guardado");
  }

  async function removeItem(item: Item) {
    await api(`/api/items/${item.id}`, { method: "DELETE" });
    setEditing(null);
    setDropArmed(false);
    await load();
    toast.ok("Artículo eliminado");
  }

  const liveCost = editing?.kind === "PRODUCTO" ? recipeSpend(recipe, insumos) : editing?.costCents ?? 0;
  const liveMargin = editing && editing.priceCents > 0 ? (editing.priceCents - liveCost) / editing.priceCents : null;
  const gapMilli = editing ? Math.max(0, editing.minStockMilli - editing.stockMilli) : 0;
  const suggestMilli = editing ? Math.max(gapMilli, editing.soldMilli30) : 0;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded-xl bg-pine px-3 py-2 text-sm font-semibold text-white" onClick={() => startCreate("INSUMO")}>+ Nuevo insumo</button>
        <button className="rounded-xl border border-pine px-3 py-2 text-sm font-semibold text-pine" onClick={() => startCreate("PRODUCTO")}>+ Nuevo producto</button>
        {!compact ? (
          <Link to="/operacion" className="rounded-xl border border-line bg-card px-3 py-2 text-sm font-medium">Ajuste / Merma</Link>
        ) : null}
        {!compact ? (
          <button className="rounded-xl border border-line bg-card px-3 py-2 text-sm font-medium" onClick={exportCatalog}>Exportar</button>
        ) : null}
      </div>
      {compact ? null : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-line bg-card p-4">
          <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Insumos activos</p>
          <p className="mt-2 text-3xl font-bold">{items.filter((item) => item.kind === "INSUMO" && item.active).length}</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-4">
          <p className="text-xs font-semibold tracking-wide text-amber-800 uppercase">Stock crítico</p>
          <p className="mt-2 text-3xl font-bold">{lowItems.length}</p>
          <p className="mt-1 text-xs text-ink/60">{lowItems.slice(0, 3).map((item) => item.name).join(", ") || "Sin alertas"}</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-4">
          <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Valor de existencias</p>
          <p className="mt-2 text-2xl font-bold">{money(stockValue)}</p>
        </article>
        <article className="rounded-2xl border border-line bg-card p-4">
          <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Margen de recetas</p>
          <p className="mt-2 text-3xl font-bold">{margins.length ? `${(averageMargin * 100).toFixed(1)}%` : "—"}</p>
        </article>
      </div>}
      <div className={editing ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]" : ""}>
      <div className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <input className="min-w-40 flex-1 rounded-xl border border-line px-3 py-2 text-sm" placeholder="Buscar por clave o nombre" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
          {[["TODOS", "Todos"], ["INSUMO", "Insumos base"], ["PRODUCTO", "Productos terminados"], ["BAJO", "Stock bajo"]].map(([id, label]) => (
            <button key={id} className={`rounded-full px-3 py-1 text-sm font-medium ${kind === id ? "bg-pine text-white" : "bg-slate-100 text-ink/70"}`} onClick={() => { setKind(id!); setPage(0); }}>
              {label}
            </button>
          ))}
          {items.some((item) => item.kind === "PRODUCTO") ? (
            <button
              type="button"
              className="rounded-full border border-pine px-3 py-1 text-sm font-medium text-pine"
              onClick={startOrdering}
            >
              Ordenar menú
            </button>
          ) : null}
        </div>
        <div className="overflow-x-auto">
        <table className="data-table text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-ink/50 uppercase">
            <tr>
              <th className="px-3 py-2"><button type="button" onClick={() => orderBy("name")}>Artículo</button></th>
              <th className="hidden px-3 py-2 sm:table-cell">Tipo</th>
              <th className="px-3 py-2"><button type="button" onClick={() => orderBy("stock")}>Existencias</button></th>
              <th className="hidden px-3 py-2 md:table-cell"><button type="button" onClick={() => orderBy("money")}>Precio</button></th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {pageRows.map((item) => (
              <tr key={item.id} className="border-t border-line hover:bg-slate-50">
                <td className="px-3 py-2">
                  <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                    {item.name}
                    {item.seasonal ? <Badge tone="warn">De temporada</Badge> : null}
                    {item.kind === "PRODUCTO" && item.eventOnly ? <Badge tone="warn">Solo eventos</Badge> : null}
                    {item.kind === "PRODUCTO" && item.component ? <Badge tone="mute">Componente</Badge> : null}
                    {item.kind === "PRODUCTO" && !item.publicVisible ? <Badge tone="mute">Solo POS</Badge> : null}
                  </p>
                  <p className="font-mono text-xs text-ink/50">{item.sku}</p>
                </td>
                <td className="hidden px-3 py-2 sm:table-cell">
                  <Badge tone={item.kind === "PRODUCTO" ? "pine" : "mute"}>{item.kind === "INSUMO" ? "Insumo" : "Producto"}</Badge>
                </td>
                <td className="px-3 py-2"><StockMeter item={item} /></td>
                <td className="hidden px-3 py-2 font-semibold md:table-cell">
                  {item.kind === "PRODUCTO" ? (
                    <span className="block">
                      {money(item.priceCents)}
                      <span className="block text-[11px] font-normal text-ink/55">
                        Dom {money(item.deliveryPriceCents)} · Uber {money(item.uberPriceCents)}
                      </span>
                    </span>
                  ) : (
                    money(item.costCents)
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <button className="font-semibold text-pine" onClick={() => void openRecipe(item).catch((err: Error) => onError(err.message))}>Ficha</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {shown.length === 0 ? <p className="px-3 py-6 text-sm text-ink/60">Nada coincide con la búsqueda.</p> : null}
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-xs text-ink/60">
          <p>La cantidad comprada se anota en Compras. Las piezas del menú salen de Hornear.</p>
          <div className="flex items-center gap-2">
            <button type="button" className="rounded-lg border border-line px-2 py-1" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button>
            <span>{page + 1} / {pageCount}</span>
            <button type="button" className="rounded-lg border border-line px-2 py-1" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)}>Siguiente</button>
          </div>
        </div>
      </div>
      {creating ? (
        <Modal title="Nuevo artículo" onClose={() => setCreating(false)}>
          <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault();
            api("/api/items", {
              method: "POST",
              body: JSON.stringify({
                sku, name, kind: newKind, unit,
                costCents: pesosToCents(cost),
                priceCents: newKind === "PRODUCTO" ? pesosToCents(price) : 0,
                minStockMilli: unitsToMilliAllowZero(minimum),
                description: newKind === "PRODUCTO" ? blurb : "",
                eventOnly: newKind === "PRODUCTO" && newEventOnly,
                component: newKind === "PRODUCTO" && newComponent,
              }),
            }).then(() => {
              setCreating(false);
              setSku("");
              setName("");
              setNewEventOnly(false);
              setNewComponent(false);
              toast.ok("Artículo agregado");
              return load();
            }).catch((err: Error) => onError(err.message));
          }}>
            <Field label="Nombre">
              <input className="w-full rounded-xl border border-line px-3 py-2" value={name} onChange={(event) => {
                const next = event.target.value;
                setName(next);
                if (!skuTouched) setSku(skuFromName(next));
              }} />
            </Field>
            <Field label="Clave">
              <input className="w-full rounded-xl border border-line px-3 py-2 uppercase" value={sku} onChange={(event) => { setSkuTouched(true); setSku(event.target.value.toUpperCase()); }} />
              <p className="mt-1 text-xs text-ink/50">Sale del nombre. Puedes cambiarla antes de guardar.</p>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Tipo">
                <select className="w-full min-w-0 rounded-xl border border-line px-3 py-2" value={newKind} onChange={(event) => setNewKind(event.target.value)}>
                  <option value="INSUMO">Insumo</option>
                  <option value="PRODUCTO">Producto</option>
                </select>
              </Field>
              <Field label="Se mide en">
                <select className="w-full min-w-0 rounded-xl border border-line px-3 py-2" value={unit} onChange={(event) => setUnit(event.target.value)}>
                  {UNIT_CHOICES.map((option) => <option key={option.id} value={option.id}>{option.name} ({option.short})</option>)}
                </select>
              </Field>
            </div>
            {newKind === "PRODUCTO" ? (
              <div className="grid gap-2">
                <Field label="Precio en el menú">
                  <Measure value={price} onChange={setPrice} unit={unit} />
                  <p className="mt-1 text-xs text-ink/50">Lo que paga el cliente por cada {unitChoice(unit).name.toLowerCase()}.</p>
                </Field>
                <Field label={`Costo de cada ${unitChoice(unit).name.toLowerCase()}`}>
                  <Measure value={cost} onChange={setCost} unit={unit} />
                  <p className="mt-1 text-xs text-ink/50">Lo que cuesta producirla. Si luego cargas la receta, el escandallo calcula el costo.</p>
                </Field>
                <Field label="Texto en el menú">
                  <textarea className="w-full rounded-xl border border-line px-3 py-2" rows={3} maxLength={2000} value={blurb} onChange={(event) => setBlurb(event.target.value)} placeholder="La frase que ve el cliente bajo el nombre" />
                </Field>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm text-ink/75">
                    <input
                      type="checkbox"
                      checked={newEventOnly}
                      onChange={(event) => setNewEventOnly(event.target.checked)}
                    />
                    Solo eventos
                  </label>
                  <label className="flex items-center gap-2 text-sm text-ink/75">
                    <input
                      type="checkbox"
                      checked={newComponent}
                      onChange={(event) => setNewComponent(event.target.checked)}
                    />
                    Es componente
                  </label>
                </div>
              </div>
            ) : (
              <Field label={`Costo de compra de cada ${unitChoice(unit).name.toLowerCase()}`}>
                <Measure value={cost} onChange={setCost} unit={unit} />
                <p className="mt-1 text-xs text-ink/50">Es el precio de una sola unidad, no la cantidad que compraste. Esa cantidad se anota en Compras.</p>
              </Field>
            )}
            <Field label="Avisar si baja de">
              <Measure value={minimum} onChange={setMinimum} unit={unit} />
            </Field>
            <Button type="submit">Agregar al catálogo</Button>
          </form>
        </Modal>
      ) : null}
      {editing ? (
        <aside className="min-w-0 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-2xl border border-line bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">{editing.kind === "PRODUCTO" ? "Producto terminado" : "Insumo base"}</p>
              <h2 className="text-xl font-bold">{editing.name}</h2>
            </div>
            <button className="text-sm text-ink/60" onClick={() => setEditing(null)}>Cerrar</button>
          </div>
          <p className="mt-2 text-sm text-ink/70">
            Hay {stockLabel(editing.stockMilli, editing.unit)}.{" "}
            {editing.kind === "INSUMO" ? (
              <>La cantidad comprada se anota en <Link className="font-semibold text-pine underline" to="/compras">Compras</Link>: cuántos entraron y a cómo salió cada uno. Recibir la orden es lo que suma el almacén.</>
            ) : (
              <>El precio de abajo es el del menú. Las piezas a la venta salen de <Link className="font-semibold text-pine underline" to="/operacion">Hornear</Link>.</>
            )}
          </p>
          <form key={editing.id} className="grid gap-2" onSubmit={(event) => {
            event.preventDefault();
            save(editing, new FormData(event.currentTarget)).catch((err: Error) => onError(err.message));
          }}>
            <Field label="Nombre">
              <input name="name" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.name} />
            </Field>
            <Field label="Clave">
              <input name="sku" className="w-full rounded-xl border border-line px-3 py-2 uppercase" defaultValue={editing.sku} />
            </Field>
            {editing.kind === "PRODUCTO" ? (
              <div className="grid gap-2">
                <Field label="Precio en ruta y menú">
                  <Measure name="price" defaultValue={(editing.priceCents / 100).toFixed(2)} unit={editUnit} />
                  <p className="mt-1 text-xs text-ink/50">Lo que paga el cliente en el puesto o en la ruta.</p>
                </Field>
                <Field label="Precio a domicilio">
                  <Measure name="deliveryPrice" defaultValue={(editing.deliveryPriceCents / 100).toFixed(2)} unit={editUnit} />
                  <p className="mt-1 text-xs text-ink/50">Entrega a pie dentro del radio de 1 km.</p>
                </Field>
                <Field label="Precio en Uber Eats">
                  <Measure name="uberPrice" defaultValue={(editing.uberPriceCents / 100).toFixed(2)} unit={editUnit} />
                  <p className="mt-1 text-xs text-ink/50">Se usa al registrar las ventas de la plataforma.</p>
                </Field>
                <Field label={`Costo de cada ${unitChoice(editUnit).name.toLowerCase()}`}>
                  <Measure name="cost" defaultValue={(editing.costCents / 100).toFixed(2)} unit={editUnit} />
                  <p className="mt-1 text-xs text-ink/50">Costo en almacén. El horno lo actualiza al producir, y el escandallo muestra el de la receta.</p>
                </Field>
                <Field label="Texto en el menú">
                  <textarea name="description" rows={4} maxLength={2000} className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.description} placeholder="La frase que ve el cliente bajo el nombre" />
                  <p className="mt-1 text-xs text-ink/50">Hasta 2000 caracteres.</p>
                </Field>
                <fieldset className="rounded-2xl border border-line p-3">
                  <legend className="px-1 text-sm font-semibold">Ficha nutrimental</legend>
                  <p className="mb-2 text-xs text-ink/60">Se muestra junto a la foto grande. Deja en blanco lo que no tengas.</p>
                  <Field label="Porción">
                    <input name="portion" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.portion} placeholder="1 pieza (380 g)" />
                  </Field>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Field label="Energía (kcal)">
                      <input name="kcal" inputMode="numeric" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.kcal || ""} />
                    </Field>
                    <Field label="Proteínas (g)">
                      <input name="protein" inputMode="decimal" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={deciToGrams(editing.proteinDg)} />
                    </Field>
                    <Field label="Grasas (g)">
                      <input name="fat" inputMode="decimal" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={deciToGrams(editing.fatDg)} />
                    </Field>
                    <Field label="Carbohidratos (g)">
                      <input name="carbs" inputMode="decimal" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={deciToGrams(editing.carbsDg)} />
                    </Field>
                    <Field label="Sodio (mg)">
                      <input name="sodium" inputMode="numeric" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.sodiumMg || ""} />
                    </Field>
                  </div>
                  <div className="mt-2">
                    <Field label="Alérgenos">
                      <input name="allergens" className="w-full rounded-xl border border-line px-3 py-2" defaultValue={editing.allergens} placeholder="Leche, gluten" />
                    </Field>
                  </div>
                </fieldset>
              </div>
            ) : (
              <Field label={`Costo de compra de cada ${unitChoice(editUnit).name.toLowerCase()}`}>
                <Measure name="cost" defaultValue={(editing.costCents / 100).toFixed(2)} unit={editUnit} />
                <p className="mt-1 text-xs text-ink/50">Precio de una sola unidad. La cantidad del pedido va en Compras.</p>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field label="Se mide en">
                <select name="unit" className="w-full min-w-0 rounded-xl border border-line px-3 py-2" value={editUnit} disabled={editing.stockMilli !== 0} onChange={(event) => setEditUnit(event.target.value)}>
                  {UNIT_CHOICES.map((option) => <option key={option.id} value={option.id}>{option.name} ({option.short})</option>)}
                </select>
              </Field>
              <Field label="Avisar si baja de">
                <Measure name="min" defaultValue={String(editing.minStockMilli / 1000)} unit={editUnit} />
              </Field>
            </div>
            {editing.kind === "PRODUCTO" ? (
              <div className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
                <Field label="Orden en el menú">
                  <input
                    name="sortOrder"
                    inputMode="numeric"
                    className="w-full rounded-xl border border-line px-3 py-2"
                    defaultValue={editing.sortOrder}
                  />
                  <p className="mt-1 text-xs text-ink/50">
                    Menor número aparece primero. También puedes usar «Ordenar menú».
                  </p>
                </Field>
                <div className="flex items-end pb-1">
                  <Switch name="publicVisible" defaultChecked={editing.publicVisible} label="Visible en menú" />
                </div>
                <div className="flex items-end pb-1">
                  <Switch name="seasonal" defaultChecked={editing.seasonal} label="De temporada" />
                </div>
                <div className="flex items-end pb-1">
                  <Switch name="eventOnly" defaultChecked={editing.eventOnly} label="Solo eventos" />
                </div>
                <div className="flex items-end pb-1">
                  <Switch name="component" defaultChecked={editing.component} label="Es componente" />
                </div>
              </div>
            ) : null}
            {editing.kind === "PRODUCTO" && editing.eventOnly ? (
              <p className="text-xs text-ink/55">
                Solo eventos: se muestra en el menú y se puede cotizar, pero no se puede pedir en la tienda normal.
              </p>
            ) : null}
            {editing.kind === "PRODUCTO" && editing.component ? (
              <p className="text-xs text-ink/55">
                Componente: no se muestra en el menú ni se vende en caja. Se produce en Hornear y se usa como
                ingrediente de otro producto.
              </p>
            ) : null}
            {editing.kind === "PRODUCTO" ? (
              <fieldset className="rounded-2xl border border-line p-3">
                <legend className="px-1 text-sm font-semibold">Precios con credencial</legend>
                <p className="mb-2 text-xs text-ink/60">
                  Si el cliente tiene esa credencial verificable activa, paga este precio. El menú lo muestra como
                  precio de la beta.
                </p>
                {credentialPrices.length === 0 ? (
                  <p className="mb-2 text-xs text-ink/50">Sin precios especiales.</p>
                ) : null}
                {credentialPrices.map((rule, index) => (
                  <div
                    key={`${rule.schemaKey}-${index}`}
                    className="mb-2 grid gap-2 sm:grid-cols-2 sm:items-end"
                  >
                    <label className="block min-w-0 text-xs">
                      Credencial
                      <select
                        className="mt-1 w-full min-w-0 rounded-xl border border-line px-2 py-2 text-sm"
                        value={rule.schemaKey}
                        onChange={(event) => updateCredentialPrice(index, { schemaKey: event.target.value })}
                      >
                        {CREDENTIAL_PRICE_OPTIONS.map((option) => (
                          <option
                            key={option.id}
                            value={option.id}
                            disabled={
                              option.id !== rule.schemaKey &&
                              credentialPrices.some((row, rowIndex) => rowIndex !== index && row.schemaKey === option.id)
                            }
                          >
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block min-w-0 text-xs">
                      Precio
                      <input
                        className="mt-1 w-full min-w-0 rounded-xl border border-line px-2 py-2 text-sm"
                        inputMode="decimal"
                        placeholder="35.00"
                        value={rule.price}
                        onChange={(event) => updateCredentialPrice(index, { price: event.target.value })}
                      />
                    </label>
                    <label className="block min-w-0 text-xs">
                      Etiqueta
                      <input
                        className="mt-1 w-full min-w-0 rounded-xl border border-line px-2 py-2 text-sm"
                        placeholder={credentialPriceLabel(rule.schemaKey)}
                        value={rule.label}
                        onChange={(event) => updateCredentialPrice(index, { label: event.target.value })}
                      />
                    </label>
                    <button
                      type="button"
                      className="justify-self-start rounded-xl border border-line px-3 py-2 text-sm text-brick"
                      onClick={() => removeCredentialPrice(index)}
                    >
                      Quitar
                    </button>
                  </div>
                ))}
                {credentialPrices.length < CREDENTIAL_PRICE_OPTIONS.length ? (
                  <button type="button" className="text-xs font-semibold text-pine underline" onClick={addCredentialPrice}>
                    + Agregar credencial
                  </button>
                ) : null}
              </fieldset>
            ) : null}
            <Switch name="active" defaultChecked={editing.active} label="Activo en el puesto" />
            <button className="rounded-xl bg-moss px-3 py-2 font-semibold text-white">Guardar</button>
          </form>
          {dropArmed ? (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm">
              <p>Se borra {editing.name} del catálogo. Si ya tiene compras, ventas o existencias, el puesto lo conserva y conviene apagarlo.</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="rounded-xl bg-brick px-3 py-2 text-white" onClick={() => void removeItem(editing).catch((err: Error) => onError(err.message))}>Eliminar</button>
                <button type="button" className="rounded-xl border border-line bg-card px-3 py-2" onClick={() => setDropArmed(false)}>Cancelar</button>
              </div>
            </div>
          ) : (
            <button type="button" className="mt-4 text-sm text-brick" onClick={() => setDropArmed(true)}>Eliminar del catálogo</button>
          )}
          {editing.kind === "PRODUCTO" ? (
            <div className="mt-4 space-y-3 border-t border-line pt-3">
              <ProductImageField item={editing} onError={onError} onSaved={load} />
              <div className="rounded-2xl bg-slate-50 p-3 text-sm">
                <p className="font-semibold">Escandallo por cada {unitChoice(editUnit).name.toLowerCase()}</p>
                <p className="mt-2 flex justify-between"><span>Costo de producción</span><span className="font-semibold">{money(liveCost)}</span></p>
                {editing.component ? (
                  <p className="mt-1 text-xs text-ink/55">
                    Producto componente: no se vende directo. Se usa como ingrediente de otro producto.
                  </p>
                ) : (
                  <>
                    <p className="mt-1 flex justify-between"><span>Precio al público</span><span className="font-semibold">{money(editing.priceCents)}</span></p>
                    <p className="mt-1 flex justify-between"><span>Ganancia</span><span className="font-semibold">{money(editing.priceCents - liveCost)}</span></p>
                    <p className="mt-1 flex justify-between"><span>Margen bruto</span><span className={`font-semibold ${liveMargin !== null && liveMargin < 0 ? "text-brick" : "text-moss"}`}>{liveMargin === null ? "—" : `${(liveMargin * 100).toFixed(1)}%`}</span></p>
                  </>
                )}
              </div>
              <p className="text-sm text-ink/70">Receta por cada {unitChoice(editUnit).name.toLowerCase()}</p>
              <p className="text-xs text-ink/50">
                Una línea puede tener alternativas del mismo tipo de unidad. La producción usa la que haya y el
                costo de receta toma la más cara.
              </p>
              {recipe.map((line, index) => {
                const insumo = insumos.find((row) => row.id === line.ingredientId);
                const usedIngredients = new Set(recipe.flatMap((row) => [row.ingredientId, ...row.alternatives]));
                const alternativeOptions = insumos.filter(
                  (option) =>
                    option.unit === insumo?.unit &&
                    option.id !== line.ingredientId &&
                    option.id !== editing.id &&
                    (!usedIngredients.has(option.id) || line.alternatives.includes(option.id)),
                );
                return (
                  <div key={`${line.ingredientId}-${index}`} className="space-y-2 rounded-xl border border-line/70 p-2">
                    <div className="flex gap-2">
                      <select
                        className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2"
                        value={line.ingredientId}
                        onChange={(event) => setRecipe((rows) => rows.map((row, i) => i === index ? { ...row, ingredientId: event.target.value, alternatives: [] } : row))}
                      >
                        <optgroup label="Insumos">
                          {insumos.filter((option) => option.kind === "INSUMO").map((option) => (
                            <option key={option.id} value={option.id}>{option.name} · {unitChoice(option.unit).short}</option>
                          ))}
                        </optgroup>
                        <optgroup label="Productos componente">
                          {insumos.filter((option) => option.kind === "PRODUCTO" && option.id !== editing.id).map((option) => (
                            <option key={option.id} value={option.id}>{option.name} · componente</option>
                          ))}
                        </optgroup>
                      </select>
                      <span className="w-36">
                        <Measure
                          value={line.qty}
                          unit={insumo?.unit ?? "KG"}
                          onChange={(value) => setRecipe((rows) => rows.map((row, i) => i === index ? { ...row, qty: value } : row))}
                        />
                      </span>
                      <button
                        type="button"
                        className="shrink-0 rounded-xl px-2 text-sm text-brick"
                        onClick={() => setRecipe((rows) => rows.filter((_, i) => i !== index))}
                      >
                        Quitar
                      </button>
                    </div>
                    {line.alternatives.map((alternativeId, alternativeIndex) => (
                      <div key={`${alternativeId}-${alternativeIndex}`} className="flex items-center gap-2 pl-3">
                        <span className="text-xs font-semibold text-ink/40">o</span>
                        <select
                          className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2"
                          value={alternativeId}
                          onChange={(event) =>
                            setRecipe((rows) =>
                              rows.map((row, i) =>
                                i === index
                                  ? {
                                      ...row,
                                      alternatives: row.alternatives.map((id, j) => (j === alternativeIndex ? event.target.value : id)),
                                    }
                                  : row,
                              ),
                            )
                          }
                        >
                          {alternativeOptions
                            .filter((option) => option.id === alternativeId || !line.alternatives.includes(option.id))
                            .map((option) => (
                              <option key={option.id} value={option.id}>{option.name} · {unitChoice(option.unit).short}</option>
                            ))}
                        </select>
                        <span className="shrink-0 text-[11px] text-ink/45">misma cantidad</span>
                        <button
                          type="button"
                          className="shrink-0 rounded-xl px-2 text-xs text-brick"
                          onClick={() =>
                            setRecipe((rows) =>
                              rows.map((row, i) =>
                                i === index
                                  ? { ...row, alternatives: row.alternatives.filter((_, j) => j !== alternativeIndex) }
                                  : row,
                              ),
                            )
                          }
                        >
                          Quitar
                        </button>
                      </div>
                    ))}
                    {alternativeOptions.some((option) => !line.alternatives.includes(option.id)) ? (
                      <button
                        type="button"
                        className="ml-3 text-xs font-medium text-pine underline underline-offset-2"
                        onClick={() => {
                          const option = alternativeOptions.find((row) => !line.alternatives.includes(row.id));
                          if (!option) return;
                          setRecipe((rows) =>
                            rows.map((row, i) =>
                              i === index ? { ...row, alternatives: [...row.alternatives, option.id] } : row,
                            ),
                          );
                        }}
                      >
                        + Agregar alternativa
                      </button>
                    ) : null}
                  </div>
                );
              })}
              <div className="flex gap-2">
                <button type="button" className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => {
                  const used = new Set(recipe.flatMap((row) => [row.ingredientId, ...row.alternatives]));
                  const next = insumos.find((option) => option.id !== editing.id && !used.has(option.id));
                  setRecipe((rows) => [...rows, { ingredientId: next?.id ?? "", qty: "1", alternatives: [] }]);
                }}>
                  Agregar insumo o componente
                </button>
                <button type="button" className="rounded-xl bg-pine px-3 py-2 text-sm text-white" onClick={() => {
                  api(`/api/items/${editing.id}/recipe`, {
                    method: "PUT",
                    body: JSON.stringify({
                      lines: recipe.filter((line) => line.ingredientId).map((line) => ({
                        ingredientId: line.ingredientId,
                        qtyMilli: unitsToMilli(line.qty),
                        alternatives: line.alternatives.filter(Boolean),
                      })),
                    }),
                  }).then(() => toast.ok("Receta guardada")).catch((err: Error) => onError(err.message));
                }}>Guardar receta</button>
              </div>
            </div>
          ) : null}
          <p className="mt-4 text-sm text-ink/70">
            {suggestMilli > 0
              ? `En 30 días salieron ${stockLabel(editing.soldMilli30, editing.unit)}. Para cubrir el mínimo y esa salida, reponer ${stockLabel(suggestMilli, editing.unit)}.`
              : "El nivel está por encima del mínimo y no hubo salida en 30 días."}
          </p>
        </aside>
      ) : null}
      </div>
      {ordering ? (
        <Modal title="Orden del menú" onClose={() => setOrdering(false)}>
          <p className="text-sm text-ink/65">
            Los productos de arriba aparecen primero en el menú público. Los inactivos no se muestran, pero conservan
            su lugar.
          </p>
          <ul className="mt-3 space-y-2">
            {orderRows.map((item, index) => (
              <li key={item.id} className="flex items-center gap-2 rounded-xl border border-line bg-card px-3 py-2">
                <span className="w-6 text-xs text-ink/40">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="text-[11px] text-ink/50">
                    {item.sku}
                    {item.active ? "" : " · inactivo"}
                    {item.seasonal ? " · de temporada" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="rounded-lg border border-line px-2 py-1 text-sm disabled:opacity-30"
                  disabled={index === 0}
                  onClick={() => moveOrder(index, -1)}
                  aria-label={`Subir ${item.name}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-line px-2 py-1 text-sm disabled:opacity-30"
                  disabled={index === orderRows.length - 1}
                  onClick={() => moveOrder(index, 1)}
                  aria-label={`Bajar ${item.name}`}
                >
                  ↓
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white"
              onClick={() => void saveOrder().catch((err: Error) => onError(err.message))}
            >
              Guardar orden
            </button>
            <button type="button" className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => setOrdering(false)}>
              Cancelar
            </button>
          </div>
        </Modal>
      ) : null}
      <form className="sticky bottom-0 z-20 -mx-3 flex gap-2 border-t border-line bg-paper/95 px-3 py-3 backdrop-blur md:-mx-6 md:px-6" onSubmit={findScanned}>
        <input className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-sm" placeholder="Escanear clave o código de barras" value={scan} onChange={(event) => setScan(event.target.value)} autoComplete="off" />
        <button className="rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white">Abrir</button>
      </form>
    </section>
  );
}
