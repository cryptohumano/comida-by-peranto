import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { convertAmount, familyUnits, quoteFinalPrice, replayPurchaseLine } from "../../src/domain/measure.ts";
import { money, pesosToCents, qty, unitChoice, UNIT_CHOICES } from "./format";
import { useToast } from "./toast";
import { PageHeader, Segmented } from "./components";
import { Badge, Banner, Modal, Pad } from "./ui";

type Item = {
  id: string;
  name: string;
  unit: string;
  kind: string;
  sku?: string;
};
type Supplier = { id: string; name: string };
type Purchase = {
  id: string;
  number: number;
  status: string;
  payWith: string;
  orderedAt: string;
  supplier: { id: string; name: string };
  lines: { qtyMilli: number; unitCostCents: number; valueCents?: number; item: { id: string; name: string; unit: string } }[];
};
type Draft = {
  key: string;
  itemId: string;
  name: string;
  qty: string;
  qtyUnit: string;
  total: string;
  totalCents: number;
};

const PAY: Record<string, string> = { CAJA: "Caja", BANCO: "Banco", CREDITO: "A crédito" };
const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "mute" }> = {
  ORDERED: { label: "Pedida", tone: "warn" },
  RECEIVED: { label: "Recibida", tone: "ok" },
  CANCELLED: { label: "Cancelada", tone: "mute" },
};

function measureOf(unit: string) {
  const choice = unitChoice(unit);
  const question = unit === "PZA" ? "Cuántas piezas" : unit === "G" || unit === "KG" ? "Cuánto pesó" : "Cuánto compraste";
  return {
    question,
    short: choice.short,
    decimal: unit !== "PZA",
  };
}

function lineTotal(line: { qtyMilli: number; unitCostCents: number; valueCents?: number }) {
  if (line.valueCents && line.valueCents > 0) return line.valueCents;
  return Math.round((line.qtyMilli / 1000) * line.unitCostCents);
}

function pesosInput(cents: number) {
  const value = Math.max(0, cents) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function amountLabel(amount: number) {
  return new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 }).format(amount);
}

function UnitSwitch({
  units,
  value,
  active,
  onChange,
}: {
  units: string[];
  value: string;
  active: boolean;
  onChange: (unit: string) => void;
}) {
  if (units.length < 2) return null;
  return (
    <span className="mt-1 flex gap-1">
      {units.map((unit) => (
        <button
          key={unit}
          type="button"
          className={`rounded-full px-2 py-0.5 text-xs ${value === unit ? (active ? "bg-white text-pine" : "bg-pine text-white") : active ? "bg-white/20" : "bg-slate-200 text-ink/70"}`}
          onClick={(event) => {
            event.stopPropagation();
            onChange(unit);
          }}
        >
          {unitChoice(unit).short}
        </button>
      ))}
    </span>
  );
}

function PurchaseHint({
  itemUnit,
  qty,
  qtyUnit,
  total,
}: {
  itemUnit: string;
  qty: string;
  qtyUnit: string;
  total: string;
}) {
  const amount = Number(qty.replace(",", "."));
  const pesos = Number(total.replace(",", "."));
  if (!(amount > 0) || !(pesos > 0)) {
    return <p className="mb-2 text-xs text-ink/70">Anota la cantidad en su unidad y el precio final de esa cantidad. 1000 ml son 1 litro y 1000 g son 1 kg.</p>;
  }
  try {
    const quote = quoteFinalPrice({ qty: amount, qtyUnit, totalPesos: pesos, stockUnit: itemUnit });
    const other = familyUnits(qtyUnit).find((unit) => unit !== qtyUnit);
    const otherAmount = other ? convertAmount(amount, qtyUnit, other) : null;
    const left = `${amountLabel(amount)} ${unitChoice(qtyUnit).short}`;
    const conversion = other && otherAmount !== null ? `${left} = ${amountLabel(otherAmount)} ${unitChoice(other).short}. ` : "";
    const stored = `${amountLabel(quote.inStock)} ${unitChoice(itemUnit).short}`;
    return (
      <p className="mb-2 text-xs text-ink/70">
        {conversion}Entran {stored} al almacén. Precio final {money(quote.totalCents)}.
      </p>
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Revisa cantidad y precio";
    if (message === "Esas unidades no se convierten") {
      return <p className="mb-2 text-xs text-ink/70">Anota la cantidad en su unidad y el precio final de esa cantidad. 1000 ml son 1 litro y 1000 g son 1 kg.</p>;
    }
    return <p className="mb-2 text-xs text-brick">{message}</p>;
  }
}

function OrderActions({
  purchase,
  cajaCents,
  bancoCents,
  onEdit,
  onReceive,
  onCancel,
  onFund,
}: {
  purchase: Purchase;
  cajaCents: number;
  bancoCents: number;
  onEdit: () => void;
  onReceive: () => void;
  onCancel: () => void;
  onFund: (into: "CAJA" | "BANCO", cents: number, total: number) => void;
}) {
  const total = purchase.lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const into = purchase.payWith === "BANCO" ? "BANCO" : purchase.payWith === "CAJA" ? "CAJA" : null;
  const have = into === "BANCO" ? bancoCents : cajaCents;
  const short = into && total > have ? total - have : 0;
  const place = into === "BANCO" ? "el banco" : "caja";
  return (
    <div className="mt-4 grid gap-2">
      <button className="rounded-xl bg-pine px-3 py-2 text-white" onClick={onEdit}>Modificar</button>
      {short > 0 ? (
        <p className="rounded-2xl bg-copper/15 px-3 py-2 text-sm">
          En {place} hay {money(have)} y esta orden son {money(total)}. Mete la diferencia para recibirla, o en Modificar márcala a crédito y págalo después.
        </p>
      ) : null}
      {short > 0 && into ? (
        <button className="rounded-xl bg-copper px-3 py-2 text-white" onClick={() => onFund(into, short, total)}>
          Meter {money(short)} y recibir
        </button>
      ) : (
        <button className="rounded-xl bg-moss px-3 py-2 text-white" onClick={onReceive}>Recibir y meter al almacén</button>
      )}
      <button className="rounded-xl border border-line px-3 py-2" onClick={onCancel}>Cancelar</button>
    </div>
  );
}

export function ComprasPage() {
  const toast = useToast();
  const [tab, setTab] = useState("anotar");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [newShop, setNewShop] = useState("");
  const [addingShop, setAddingShop] = useState(false);
  const [itemId, setItemId] = useState("");
  const [field, setField] = useState<"precio" | "cantidad">("cantidad");
  const [qtyUnit, setQtyUnit] = useState("KG");
  const [cost, setCost] = useState("");
  const [amount, setAmount] = useState("");
  const [payWith, setPayWith] = useState("CAJA");
  const [draft, setDraft] = useState<Draft[]>([]);
  const [filter, setFilter] = useState("TODAS");
  const [open, setOpen] = useState<Purchase | null>(null);
  const [editing, setEditing] = useState<{ id: string; number: number } | null>(null);
  const keepUnits = useRef(false);
  const [paying, setPaying] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [cajaCents, setCajaCents] = useState(0);
  const [bancoCents, setBancoCents] = useState(0);
  const [funds, setFunds] = useState<{ into: "CAJA" | "BANCO"; amount: string; receiveId: string | null; orderTotal: number } | null>(null);
  const [itemSearch, setItemSearch] = useState("");
  const [otrosLabel, setOtrosLabel] = useState("");
  const [newInsumo, setNewInsumo] = useState<{ name: string; unit: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [people, stock, orders] = await Promise.all([
      api<{ suppliers: Supplier[] }>("/api/suppliers"),
      api<{ items: Item[] }>("/api/items"),
      api<{ purchases: Purchase[]; cajaCents?: number; bancoCents?: number }>("/api/purchases"),
    ]);
    const insumos = stock.items.filter((item) => item.kind === "INSUMO");
    setSuppliers(people.suppliers);
    setItems(insumos);
    setPurchases(orders.purchases);
    setCajaCents(orders.cajaCents ?? 0);
    setBancoCents(orders.bancoCents ?? 0);
    setSupplierId((current) => current || people.suppliers[0]?.id || "");
    setItemId((current) => current || insumos[0]?.id || "");
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  const itemSearchNorm = itemSearch.trim().toLowerCase();
  const filteredItems = useMemo(() => {
    if (!itemSearchNorm) return items;
    return items.filter((row) =>
      row.name.toLowerCase().includes(itemSearchNorm)
      || (row.sku ?? "").toLowerCase().includes(itemSearchNorm),
    );
  }, [items, itemSearchNorm]);
  const catalogMiss = itemSearchNorm.length >= 2 && filteredItems.length === 0;

  const item = items.find((row) => row.id === itemId) ?? null;
  const lineLabel = item?.sku === "OTROS" && otrosLabel ? `Otros: ${otrosLabel}` : item?.name ?? "";
  const measure = measureOf(qtyUnit);
  const shown = field === "precio" ? cost : amount;
  const draftTotal = draft.reduce((sum, line) => sum + line.totalCents, 0);
  const options = familyUnits(item?.unit ?? qtyUnit);

  useEffect(() => {
    if (!item) return;
    if (keepUnits.current) {
      keepUnits.current = false;
      return;
    }
    setQtyUnit(item.unit);
    setAmount("");
    setCost("");
    setField("cantidad");
  }, [item?.id]);

  function readQuote() {
    if (!item) throw new Error("Elige el insumo");
    return quoteFinalPrice({
      qty: Number(amount.replace(",", ".")),
      qtyUnit,
      totalPesos: Number(cost.replace(",", ".")),
      stockUnit: item.unit,
    });
  }

  function changeQtyUnit(next: string) {
    const current = Number(amount.replace(",", "."));
    if (amount && current > 0 && next !== qtyUnit) {
      try {
        const converted = convertAmount(current, qtyUnit, next);
        setAmount(String(Math.round(converted * 1_000_000) / 1_000_000));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Esa unidad no corresponde");
        return;
      }
    }
    setQtyUnit(next);
  }
  const visible = useMemo(
    () => purchases.filter((purchase) => filter === "TODAS" || purchase.status === filter),
    [purchases, filter],
  );

  function setShown(next: string) {
    if (field === "precio") setCost(next);
    else setAmount(next);
  }

  async function createInsumoFromCompras(name: string, unit: string) {
    setBusy(true);
    setError("");
    try {
      const created = await api<{ item: Item }>("/api/purchases/insumos", {
        method: "POST",
        body: JSON.stringify({ name, unit }),
      });
      await load();
      setItemId(created.item.id);
      setItemSearch("");
      setOtrosLabel("");
      setNewInsumo(null);
      toast.ok(`${name} quedó en el catálogo`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se agregó al catálogo");
    } finally {
      setBusy(false);
    }
  }

  async function useOtrosInsumo(label: string) {
    setBusy(true);
    setError("");
    try {
      const data = await api<{ item: Item }>("/api/purchases/otros-insumo");
      await load();
      setItemId(data.item.id);
      setOtrosLabel(label);
      setItemSearch("");
      setNewInsumo(null);
      toast.ok(`Se anotará en «Otros gastos»: ${label}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo usar Otros");
    } finally {
      setBusy(false);
    }
  }

  function addLine() {
    let quote;
    try {
      quote = readQuote();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa precio y cantidad");
      return;
    }
    if (!item) return;
    setError("");
    setDraft((rows) => [...rows, {
      key: `${item.id}-${rows.length}`,
      itemId: item.id,
      name: lineLabel,
      qty: amount,
      qtyUnit,
      total: cost,
      totalCents: quote.totalCents,
    }]);
    setAmount("");
    setCost("");
    setField("cantidad");
    if (item.sku === "OTROS") setOtrosLabel("");
  }

  function orderLines() {
    if (!supplierId) throw new Error("Elige el comercio");
    const lines = [...draft];
    if (item && amount && cost) {
      const quote = readQuote();
      lines.push({
        key: "current",
        itemId: item.id,
        name: lineLabel,
        qty: amount,
        qtyUnit,
        total: cost,
        totalCents: quote.totalCents,
      });
    }
    if (!lines.length) throw new Error("Anota al menos un insumo");
    return lines;
  }

  function linePayload(lines: Draft[]) {
    return {
      supplierId,
      payWith,
      lines: lines.map((line) => ({
        itemId: line.itemId,
        qty: line.qty,
        qtyUnit: line.qtyUnit,
        total: line.total,
      })),
    };
  }

  function editDraftLine(line: Draft) {
    if (line.itemId !== itemId) keepUnits.current = true;
    setItemId(line.itemId);
    setQtyUnit(line.qtyUnit);
    setAmount(line.qty);
    setCost(line.total);
    setField("cantidad");
    setDraft((rows) => rows.filter((row) => row.key !== line.key));
  }

  function beginEdit(purchase: Purchase) {
    if (purchase.status !== "ORDERED") return;
    setSupplierId(purchase.supplier.id);
    setAddingShop(false);
    setPayWith(purchase.payWith);
    setDraft(purchase.lines.map((line, index) => {
      const replay = replayPurchaseLine({
        qtyMilli: line.qtyMilli,
        valueCents: line.valueCents ?? 0,
        unitCostCents: line.unitCostCents,
        stockUnit: line.item.unit,
      });
      return {
        key: `${line.item.id}-${index}`,
        itemId: line.item.id,
        name: line.item.name,
        qty: replay.qty,
        qtyUnit: replay.qtyUnit,
        total: replay.total,
        totalCents: replay.totalCents,
      };
    }));
    setAmount("");
    setCost("");
    setEditing({ id: purchase.id, number: purchase.number });
    setOpen(null);
    setError("");
    setTab("anotar");
  }

  function discardEdit() {
    setEditing(null);
    setDraft([]);
    setAmount("");
    setCost("");
    setError("");
  }

  async function saveOrder(receive: boolean) {
    let lines: Draft[];
    try {
      lines = orderLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la línea");
      return;
    }
    if (receive && payWith !== "CREDITO") {
      const into = payWith === "BANCO" ? "BANCO" : "CAJA";
      const have = into === "BANCO" ? bancoCents : cajaCents;
      const need = lines.reduce((sum, line) => sum + line.totalCents, 0);
      if (need > have) {
        setFunds({ into, amount: pesosInput(need - have), receiveId: null, orderTotal: need });
        setError(`En ${payWith === "BANCO" ? "el banco" : "caja"} hay ${money(have)} y esta compra son ${money(need)}. Mete el dinero y vuelve a recibirla.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const created = await api<{ purchase: { id: string } }>("/api/purchases", {
        method: "POST",
        body: JSON.stringify(linePayload(lines)),
      });
      if (receive) await api(`/api/purchases/${created.purchase.id}/receive`, { method: "POST" });
      setDraft([]);
      setAmount("");
      setCost("");
      setEditing(null);
      await load();
      setTab("ordenes");
      toast.ok(receive ? "Compra recibida. Ya está en el almacén." : "Pedido guardado. Falta recibirlo cuando llegue.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se guardó la compra");
    } finally {
      setBusy(false);
    }
  }

  async function saveChanges() {
    if (!editing) return;
    let lines: Draft[];
    try {
      lines = orderLines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la línea");
      return;
    }
    const number = editing.number;
    setBusy(true);
    setError("");
    try {
      await api(`/api/purchases/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(linePayload(lines)),
      });
      setDraft([]);
      setAmount("");
      setCost("");
      setEditing(null);
      await load();
      setTab("ordenes");
      toast.ok(`Orden #${number} actualizada. Sigue pedida hasta que la recibas.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo modificar la orden");
    } finally {
      setBusy(false);
    }
  }

  function askFunds(into: "CAJA" | "BANCO", cents: number, receiveId: string | null, orderTotal: number) {
    setFunds({ into, amount: cents > 0 ? pesosInput(cents) : "", receiveId, orderTotal });
    setError("");
  }

  async function saveFunds() {
    if (!funds) return;
    let amountCents = 0;
    try {
      amountCents = pesosToCents(funds.amount || "0");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Importe inválido");
      return;
    }
    if (amountCents <= 0) {
      setError("Escribe cuánto metes");
      return;
    }
    const have = funds.into === "BANCO" ? bancoCents : cajaCents;
    const covered = Boolean(funds.receiveId) && have + amountCents >= funds.orderTotal;
    const receiveId = funds.receiveId;
    const into = funds.into;
    setBusy(true);
    setError("");
    try {
      await api("/api/funds", { method: "POST", body: JSON.stringify({ into, amountCents }) });
      await load();
      setFunds(null);
      if (receiveId && covered) {
        await api(`/api/purchases/${receiveId}/receive`, { method: "POST" });
        setOpen(null);
        setTab("ordenes");
        toast.ok("Dinero metido y compra recibida. Ya está en el almacén.");
        await load();
      } else if (receiveId) {
        toast.ok("Dinero metido. Todavía no alcanza para recibir esta orden.");
      } else {
        toast.ok(into === "CAJA" ? "Dinero metido a caja." : "Dinero metido al banco.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo meter el dinero");
    } finally {
      setBusy(false);
    }
  }

  async function act(path: string, message: string) {
    setError("");
    try {
      await api(path, { method: "POST" });
      setOpen(null);
      toast.ok(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar la orden");
    }
  }

  return (
    <div className="flex h-[calc(100dvh-4.5rem)] flex-col gap-2">
      <PageHeader title="Compras" subtitle="Órdenes a comercios e insumos al almacén." />
      <Segmented
        options={[{ id: "anotar", label: "Anotar" }, { id: "ordenes", label: "Órdenes" }]}
        value={tab}
        onChange={setTab}
      />
      <Banner error={error} />
      {tab === "anotar" ? (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_18rem] sm:grid-rows-1">
          <section className="min-h-0 space-y-2 overflow-auto">
            {editing ? (
              <p className="rounded-2xl bg-pine/10 px-3 py-2 text-sm text-pine">Estás modificando la orden #{editing.number}. Cambia el comercio, el pago o los insumos y guarda. Sigue pedida hasta que la recibas o la canceles.</p>
            ) : (
              <p className="text-sm text-ink/70">Anota el comercio, el insumo, cuánto pesó o cuántas piezas, y el precio final de esa cantidad. Recibir ahora los mete al almacén. Guardar pedido los deja en espera hasta que lleguen.</p>
            )}
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Comercio</p>
              {suppliers.length ? (
                <div className="mt-1 flex gap-1.5 overflow-x-auto pb-1">
                  {suppliers.map((supplier) => (
                    <button
                      key={supplier.id}
                      className={`shrink-0 rounded-full px-3 py-1 text-sm ${supplierId === supplier.id && !addingShop ? "bg-pine text-[#f6f1e6]" : "bg-card"}`}
                      onClick={() => { setAddingShop(false); setSupplierId(supplier.id); }}
                    >
                      {supplier.name}
                    </button>
                  ))}
                  <button className={`shrink-0 rounded-full px-3 py-1 text-sm ${addingShop ? "bg-copper text-white" : "bg-card"}`} onClick={() => setAddingShop(true)}>
                    Otro comercio
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-sm text-ink/70">Todavía no hay comercios. Escribe el primero.</p>
              )}
              {addingShop || suppliers.length === 0 ? (
                <form className="mt-2 flex gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  if (!newShop.trim()) {
                    setError("Escribe el nombre del comercio");
                    return;
                  }
                  api<{ supplier: Supplier }>("/api/suppliers", { method: "POST", body: JSON.stringify({ name: newShop }) })
                    .then((created) => {
                      setNewShop("");
                      setAddingShop(false);
                      setSupplierId(created.supplier.id);
                      toast.ok("Comercio agregado");
                      return load();
                    })
                    .catch((err: Error) => setError(err.message));
                }}>
                  <input className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2" placeholder="Nombre del comercio" value={newShop} onChange={(event) => setNewShop(event.target.value)} />
                  <button className="rounded-xl bg-pine px-3 py-2 text-sm text-white">Agregar comercio</button>
                </form>
              ) : null}
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Pago</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {(["CAJA", "BANCO", "CREDITO"] as const).map((key) => (
                  <button key={key} className={`rounded-2xl px-3 py-1.5 text-left text-sm ${payWith === key ? "bg-moss text-white" : "bg-card"}`} onClick={() => setPayWith(key)}>
                    <span className="block font-medium">{PAY[key]}</span>
                    <span className="block text-xs">{key === "CREDITO" ? "Se paga después" : money(key === "BANCO" ? bancoCents : cajaCents)}</span>
                  </button>
                ))}
                </div>
              <p className="mt-2 text-xs text-ink/60">Para meter, sacar o anotar un gasto, abre <Link className="font-semibold text-pine underline" to="/finanzas">Finanzas</Link>.</p>
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Insumo</p>
              <input
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                placeholder="Buscar en el catálogo"
                value={itemSearch}
                onChange={(event) => setItemSearch(event.target.value)}
              />
              {catalogMiss ? (
                <div className="mt-2 rounded-2xl border border-copper/40 bg-copper/10 px-3 py-2 text-sm">
                  <p className="text-ink/80">«{itemSearch.trim()}» no está en el catálogo.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-xl bg-pine px-3 py-1.5 text-white"
                      onClick={() => setNewInsumo({ name: itemSearch.trim(), unit: "KG" })}
                    >
                      Crear insumo
                    </button>
                    <button
                      type="button"
                      className="rounded-xl border border-pine px-3 py-1.5 text-pine"
                      onClick={() => void useOtrosInsumo(itemSearch.trim())}
                    >
                      Registrar en Otros
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                {(itemSearchNorm ? filteredItems : items).map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={`shrink-0 rounded-full px-3 py-1 text-sm ${itemId === row.id ? "bg-pine text-[#f6f1e6]" : row.sku === "OTROS" ? "border border-dashed border-ink/30 bg-card" : "bg-card"}`}
                    onClick={() => {
                      setItemId(row.id);
                      setOtrosLabel("");
                      if (row.sku === "OTROS" && itemSearch.trim()) setOtrosLabel(itemSearch.trim());
                    }}
                  >
                    {row.name}
                  </button>
                ))}
              </div>
              {item?.sku === "OTROS" && otrosLabel ? (
                <p className="mt-1 text-xs text-pine">En esta línea: {otrosLabel} (suma a «Otros gastos»)</p>
              ) : null}
            </div>
            {draft.length ? (
              <ul className="space-y-1 text-sm">
                {draft.map((line) => (
                  <li key={line.key} className="flex items-center justify-between rounded-2xl bg-card px-3 py-2">
                    <span>{amountLabel(Number(line.qty))} {unitChoice(line.qtyUnit).short} de {line.name}</span>
                    <span className="flex items-center gap-3">
                      <span>{money(line.totalCents)}</span>
                      <button className="text-pine" onClick={() => editDraftLine(line)}>Cambiar</button>
                      <button className="text-brick" onClick={() => setDraft((rows) => rows.filter((row) => row.key !== line.key))}>Quitar</button>
                    </span>
                  </li>
                ))}
                <li className="px-3 text-right font-medium">Esta compra {money(draftTotal)}</li>
              </ul>
            ) : null}
          </section>
          <section className="rounded-3xl border border-line bg-card p-2 sm:self-start sm:p-3">
            <div className="mb-2 grid gap-1">
              <div className={`rounded-xl px-3 py-2 text-left ${field === "cantidad" ? "bg-pine text-white" : "bg-paper"}`}>
                <button type="button" className="block w-full text-left" onClick={() => setField("cantidad")}>
                  <span className="block text-xs">{measure.question}</span>
                  <span className="font-display text-3xl">{amount || "0"} {measure.short}</span>
                </button>
                <UnitSwitch units={options} value={qtyUnit} active={field === "cantidad"} onChange={changeQtyUnit} />
              </div>
              <div className={`rounded-xl px-3 py-2 text-left ${field === "precio" ? "bg-pine text-white" : "bg-paper"}`}>
                <button type="button" className="block w-full text-left" onClick={() => setField("precio")}>
                  <span className="block text-xs">Precio final</span>
                  <span className="font-display text-3xl">${cost || "0"}</span>
                </button>
              </div>
            </div>
            <PurchaseHint itemUnit={item?.unit ?? qtyUnit} qty={amount} qtyUnit={qtyUnit} total={cost} />
            {newInsumo ? (
              <Modal title="Nuevo insumo" onClose={() => setNewInsumo(null)}>
                <p className="text-sm text-ink/70">Queda en el catálogo para la próxima compra y el inventario.</p>
                <label className="mt-3 block text-sm">
                  Nombre
                  <input
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                    value={newInsumo.name}
                    onChange={(event) => setNewInsumo((row) => row ? { ...row, name: event.target.value } : row)}
                  />
                </label>
                <label className="mt-3 block text-sm">
                  Se mide en
                  <select
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                    value={newInsumo.unit}
                    onChange={(event) => setNewInsumo((row) => row ? { ...row, unit: event.target.value } : row)}
                  >
                    {UNIT_CHOICES.map((option) => (
                      <option key={option.id} value={option.id}>{option.name} ({option.short})</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="mt-4 w-full rounded-xl bg-pine px-3 py-2 text-white disabled:opacity-40"
                  disabled={busy || newInsumo.name.trim().length < 2}
                  onClick={() => void createInsumoFromCompras(newInsumo.name.trim(), newInsumo.unit)}
                >
                  Agregar al catálogo
                </button>
              </Modal>
            ) : null}
            <Pad compact value={shown} onChange={setShown} decimal={field === "precio" || measure.decimal} />
            <div className="mt-2 grid gap-2">
              <button className="rounded-xl border border-pine px-3 py-1.5 text-sm" onClick={addLine}>Sumar a la orden</button>
              {editing ? (
                <>
                  <button className="rounded-xl bg-pine px-3 py-1.5 text-sm text-white" disabled={busy} onClick={() => void saveChanges()}>Guardar cambios</button>
                  <button className="rounded-xl border border-line px-3 py-1.5 text-sm" disabled={busy} onClick={discardEdit}>Descartar</button>
                </>
              ) : (
                <>
                  <button className="rounded-xl bg-moss px-3 py-1.5 text-sm text-white" disabled={busy} onClick={() => void saveOrder(true)}>Recibir ahora</button>
                  <button className="rounded-xl border border-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => void saveOrder(false)}>Guardar pedido</button>
                </>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex gap-1.5 overflow-x-auto">
            {[["TODAS", "Todas"], ["ORDERED", "Pedidas"], ["RECEIVED", "Recibidas"], ["CANCELLED", "Canceladas"]].map(([id, label]) => (
              <button key={id} className={`shrink-0 rounded-full px-3 py-1 text-sm ${filter === id ? "bg-pine text-[#f6f1e6]" : "bg-card"}`} onClick={() => setFilter(id!)}>
                {label}
              </button>
            ))}
            <button className="shrink-0 rounded-full bg-card px-3 py-1 text-sm" onClick={() => setPaying(true)}>Abonar</button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-line bg-card">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-card text-ink/50">
                <tr>
                  <th className="px-3 py-2">Folio</th>
                  <th>Comercio</th>
                  <th>Estado</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((purchase) => {
                  const state = STATUS[purchase.status] ?? { label: purchase.status, tone: "mute" as const };
                  const total = purchase.lines.reduce((sum, line) => sum + lineTotal(line), 0);
                  return (
                    <tr key={purchase.id} className="cursor-pointer border-t border-line" onClick={() => setOpen(purchase)}>
                      <td className="px-3 py-2">#{purchase.number}</td>
                      <td>{purchase.supplier.name}</td>
                      <td><Badge tone={state.tone}>{state.label}</Badge></td>
                      <td className="pr-3 text-right">{money(total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length === 0 ? <p className="px-3 py-6 text-sm text-ink/60">No hay órdenes en este estado.</p> : null}
          </div>
        </div>
      )}
      {open ? (
        <Modal title={`Orden #${open.number}`} onClose={() => setOpen(null)}>
          <p className="text-sm">{open.supplier.name} · {PAY[open.payWith] ?? open.payWith}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {open.lines.map((line, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>{qty(line.qtyMilli)} {unitChoice(line.item.unit).short} {line.item.name}</span>
                <span>{money(lineTotal(line))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-right font-display text-3xl text-copper">
            {money(open.lines.reduce((sum, line) => sum + lineTotal(line), 0))}
          </p>
          {open.status === "ORDERED" ? (
            <OrderActions
              purchase={open}
              cajaCents={cajaCents}
              bancoCents={bancoCents}
              onEdit={() => beginEdit(open)}
              onReceive={() => void act(`/api/purchases/${open.id}/receive`, "Compra recibida. Ya está en el almacén.")}
              onCancel={() => void act(`/api/purchases/${open.id}/cancel`, "Orden cancelada")}
              onFund={(into, cents, total) => askFunds(into, cents, open.id, total)}
            />
          ) : (
            <p className="mt-4 text-sm text-ink/70">
              {open.status === "RECEIVED"
                ? "Ya se recibió. El almacén y el pago quedaron asentados, así que esta orden no se modifica."
                : "Está cancelada, así que no se modifica."}
            </p>
          )}
        </Modal>
      ) : null}
      {funds ? (
        <Modal title="Meter dinero" onClose={() => setFunds(null)}>
          <p className="text-sm text-ink/70">
            {funds.receiveId
              ? `Entra a ${funds.into === "BANCO" ? "el banco" : "caja"}, que es como se va a pagar esta orden. Con eso se recibe y los insumos pasan al almacén.`
              : "Este dinero queda en caja o en el banco para pagar compras. No es una venta."}
          </p>
          {funds.receiveId ? null : (
            <div className="mt-3 flex gap-1.5">
              {(["CAJA", "BANCO"] as const).map((key) => (
                <button key={key} className={`rounded-full px-3 py-1 text-sm ${funds.into === key ? "bg-moss text-white" : "bg-paper"}`} onClick={() => setFunds({ ...funds, into: key })}>
                  {PAY[key]} · {money(key === "BANCO" ? bancoCents : cajaCents)}
                </button>
              ))}
            </div>
          )}
          <p className="my-3 text-center font-display text-2xl text-pine">${funds.amount || "0"}</p>
          <Pad value={funds.amount} onChange={(amount) => setFunds({ ...funds, amount })} decimal />
          <button className="mt-3 w-full rounded-xl bg-pine px-3 py-2 text-white" disabled={busy} onClick={() => void saveFunds()}>
            {funds.receiveId ? `Meter a ${funds.into === "BANCO" ? "el banco" : "caja"} y recibir la orden` : `Meter a ${funds.into === "BANCO" ? "el banco" : "caja"}`}
          </button>
        </Modal>
      ) : null}
      {paying ? (
        <Modal title="Abonar a proveedores" onClose={() => setPaying(false)}>
          <p className="text-sm text-ink/70">Sale de caja y baja lo que se debe por compras a crédito.</p>
          <p className="my-3 text-center font-display text-2xl text-pine">{payAmount || "0"}</p>
          <Pad value={payAmount} onChange={setPayAmount} decimal />
          <button className="mt-3 w-full rounded-xl bg-pine px-3 py-2 text-white" onClick={() => {
            api("/api/payments/supplier", { method: "POST", body: JSON.stringify({ amountCents: pesosToCents(payAmount || "0"), from: "CAJA" }) })
              .then(() => { setPayAmount(""); setPaying(false); toast.ok("Abono registrado"); })
              .catch((err: Error) => setError(err.message));
          }}>Abonar desde caja</button>
        </Modal>
      ) : null}
    </div>
  );
}
