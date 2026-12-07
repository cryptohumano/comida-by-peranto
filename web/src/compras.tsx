import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { convertAmount, familyUnits, quoteFinalPrice, replayPurchaseLine } from "../../src/domain/measure.ts";
import { money, pesosToCents, qty, unitChoice, UNIT_CHOICES } from "./format";
import { useToast } from "./toast";
import { PageHeader, Segmented } from "./components";
import { Badge, Banner, mexicoDateTime, mexicoDateTimeInput, mexicoInputToIso, Modal, Pad } from "./ui";

type Item = {
  id: string;
  name: string;
  unit: string;
  kind: string;
  active: boolean;
  sku?: string;
};
type Supplier = { id: string; name: string };
type Purchase = {
  id: string;
  number: number;
  status: string;
  payWith: string;
  orderedAt: string;
  receivedAt: string | null;
  supplier: { id: string; name: string };
  lines: { qtyMilli: number; unitCostCents: number; valueCents?: number; description?: string | null; item: { id: string; name: string; unit: string } }[];
};
type Draft = {
  key: string;
  itemId: string;
  name: string;
  description: string;
  qty: string;
  qtyUnit: string;
  total: string;
  totalCents: number;
};

const PAY: Record<string, string> = {
  CAJA: "Caja",
  CAJA_INSUMOS: "Reserva de insumos",
  BANCO: "Banco",
  CREDITO: "A crédito",
};
function cashPurse(value: string): "CAJA" | "CAJA_INSUMOS" | "BANCO" | null {
  return value === "CAJA" || value === "CAJA_INSUMOS" || value === "BANCO" ? value : null;
}

function cashName(value: string) {
  return value === "BANCO" ? "el banco" : value === "CAJA_INSUMOS" ? "la reserva de insumos" : "la caja de cambio";
}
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
  reservaCents,
  bancoCents,
  onEdit,
  onReceive,
  onCancel,
  onFund,
}: {
  purchase: Purchase;
  cajaCents: number;
  reservaCents: number;
  bancoCents: number;
  onEdit: () => void;
  onReceive: () => void;
  onCancel: () => void;
  onFund: (into: "CAJA" | "CAJA_INSUMOS" | "BANCO", cents: number, total: number) => void;
}) {
  const total = purchase.lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const into = cashPurse(purchase.payWith);
  const have = into === "BANCO" ? bancoCents : into === "CAJA_INSUMOS" ? reservaCents : cajaCents;
  const short = into && total > have ? total - have : 0;
  const place = cashName(purchase.payWith);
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
  const [orderedAt, setOrderedAt] = useState(() => mexicoDateTimeInput());
  const [orderedAtTouched, setOrderedAtTouched] = useState(false);
  const [receiveAt, setReceiveAt] = useState(() => mexicoDateTimeInput());
  const [draft, setDraft] = useState<Draft[]>([]);
  const [filter, setFilter] = useState("TODAS");
  const [open, setOpen] = useState<Purchase | null>(null);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [supplierEdit, setSupplierEdit] = useState(false);
  const [supplierDraft, setSupplierDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; number: number } | null>(null);
  const keepUnits = useRef(false);
  const draftSeq = useRef(0);
  const [paying, setPaying] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payAt, setPayAt] = useState(() => mexicoDateTimeInput());
  const [payFrom, setPayFrom] = useState<"CAJA" | "CAJA_INSUMOS" | "BANCO">("CAJA");
  const [cajaCents, setCajaCents] = useState(0);
  const [reservaCents, setReservaCents] = useState(0);
  const [bancoCents, setBancoCents] = useState(0);
  const [funds, setFunds] = useState<{ into: "CAJA" | "CAJA_INSUMOS" | "BANCO"; amount: string; receiveId: string | null; orderTotal: number; receivedAt: string } | null>(null);
  const [itemSearch, setItemSearch] = useState("");
  const [otrosDescription, setOtrosDescription] = useState("");
  const [newInsumo, setNewInsumo] = useState<{ name: string; unit: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const [people, stock, orders] = await Promise.all([
      api<{ suppliers: Supplier[] }>("/api/suppliers"),
      api<{ items: Item[] }>("/api/items"),
      api<{ purchases: Purchase[]; cajaCents?: number; reservaCents?: number; bancoCents?: number }>("/api/purchases"),
    ]);
    const insumos = stock.items.filter((item) => item.kind === "INSUMO" && item.active);
    setSuppliers(people.suppliers);
    setItems(insumos);
    setPurchases(orders.purchases);
    setCajaCents(orders.cajaCents ?? 0);
    setReservaCents(orders.reservaCents ?? 0);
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
    const isOtros = item.sku === "OTROS";
    setAmount(isOtros ? "1" : "");
    setCost("");
    setField(isOtros ? "precio" : "cantidad");
    if (!isOtros) setOtrosDescription("");
  }, [item?.id]);

  function nextDraftKey() {
    draftSeq.current += 1;
    return `draft-${draftSeq.current}`;
  }

  function readQuote() {
    if (!item) throw new Error("Elige el insumo o gasto");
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
  const openTotal = open ? open.lines.reduce((sum, line) => sum + lineTotal(line), 0) : 0;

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
      setOtrosDescription("");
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
      setQtyUnit("PZA");
      setAmount("1");
      setCost("");
      setField("precio");
      setOtrosDescription(label);
      setItemSearch("");
      setNewInsumo(null);
      toast.ok(`Se anotará como gasto: ${label}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo usar Otros");
    } finally {
      setBusy(false);
    }
  }

  function addLine() {
    if (!item) {
      setError("Elige el insumo o gasto");
      return;
    }
    const isOtros = item.sku === "OTROS";
    if (isOtros && !otrosDescription.trim()) {
      setError("Escribe el concepto del gasto");
      return;
    }
    let quote;
    try {
      quote = readQuote();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa precio y cantidad");
      return;
    }
    setError("");
    const key = nextDraftKey();
    setDraft((rows) => [...rows, {
      key,
      itemId: item.id,
      name: item.name,
      description: isOtros ? otrosDescription.trim() : "",
      qty: amount,
      qtyUnit,
      total: cost,
      totalCents: quote.totalCents,
    }]);
    setAmount(isOtros ? "1" : "");
    setCost("");
    setField(isOtros ? "precio" : "cantidad");
    if (isOtros) setOtrosDescription("");
  }

  function orderLines() {
    if (!supplierId) throw new Error("Elige el comercio");
    const lines = [...draft];
    const isOtros = item?.sku === "OTROS";
    if (item && amount && cost) {
      if (isOtros && !otrosDescription.trim()) throw new Error("Escribe el concepto del gasto");
      const quote = readQuote();
      lines.push({
        key: nextDraftKey(),
        itemId: item.id,
        name: item.name,
        description: isOtros ? otrosDescription.trim() : "",
        qty: amount,
        qtyUnit,
        total: cost,
        totalCents: quote.totalCents,
      });
    }
    if (!lines.length) {
      if (isOtros) throw new Error("Escribe el total del gasto");
      if (catalogMiss) throw new Error("Si es otro gasto, elige «Anotar como gasto» y escribe el total");
      throw new Error("Anota al menos un insumo o gasto");
    }
    const otros = items.find((row) => row.sku === "OTROS");
    if (otros && lines.some((line) => line.itemId === otros.id && !line.description.trim())) {
      throw new Error("Completa el concepto de cada gasto en «Otros gastos»");
    }
    return lines;
  }

  function linePayload(lines: Draft[], orderedAtIso: string) {
    return {
      supplierId,
      payWith,
      orderedAt: orderedAtIso,
      lines: lines.map((line) => ({
        itemId: line.itemId,
        description: line.description,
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
    setOtrosDescription(line.description);
    setField("cantidad");
    setDraft((rows) => rows.filter((row) => row.key !== line.key));
  }

  function beginEdit(purchase: Purchase) {
    if (purchase.status !== "ORDERED") return;
    setSupplierId(purchase.supplier.id);
    setAddingShop(false);
    setPayWith(purchase.payWith);
    setOrderedAt(mexicoDateTimeInput(new Date(purchase.orderedAt)));
    setOrderedAtTouched(true);
    setDraft(purchase.lines.map((line) => {
      const replay = replayPurchaseLine({
        qtyMilli: line.qtyMilli,
        valueCents: line.valueCents ?? 0,
        unitCostCents: line.unitCostCents,
        stockUnit: line.item.unit,
      });
      return {
        key: nextDraftKey(),
        itemId: line.item.id,
        name: line.item.name,
        description: line.description ?? "",
        qty: replay.qty,
        qtyUnit: replay.qtyUnit,
        total: replay.total,
        totalCents: replay.totalCents,
      };
    }));
    setAmount("");
    setCost("");
    setOtrosDescription("");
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
    setOtrosDescription("");
    setOrderedAt(mexicoDateTimeInput());
    setOrderedAtTouched(false);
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
    const chosenOrderedAt = orderedAtTouched ? orderedAt : mexicoDateTimeInput();
    let orderedAtIso: string;
    try {
      orderedAtIso = mexicoInputToIso(chosenOrderedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    if (receive && payWith !== "CREDITO") {
      const into = cashPurse(payWith) ?? "CAJA";
      const have = into === "BANCO" ? bancoCents : into === "CAJA_INSUMOS" ? reservaCents : cajaCents;
      const need = lines.reduce((sum, line) => sum + line.totalCents, 0);
      if (need > have) {
        setFunds({ into, amount: pesosInput(need - have), receiveId: null, orderTotal: need, receivedAt: chosenOrderedAt });
        setError(`En ${cashName(payWith)} hay ${money(have)} y esta compra son ${money(need)}. Mete el dinero y vuelve a recibirla.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const created = await api<{ purchase: { id: string; number: number } }>("/api/purchases", {
        method: "POST",
        body: JSON.stringify(linePayload(lines, orderedAtIso)),
      });
      if (receive) {
        await api(`/api/purchases/${created.purchase.id}/receive`, {
          method: "POST",
          body: JSON.stringify({ receivedAt: orderedAtIso }),
        });
      }
      setDraft([]);
      setAmount("");
      setCost("");
      setOtrosDescription("");
      setOrderedAt(mexicoDateTimeInput());
      setOrderedAtTouched(false);
      setEditing(null);
      await load();
      setFilter("TODAS");
      setTab("ordenes");
      toast.ok(receive ? `Compra #${created.purchase.number} recibida. Ya está en el almacén.` : `Pedido #${created.purchase.number} guardado. Falta recibirlo cuando llegue.`);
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
    const chosenOrderedAt = orderedAtTouched ? orderedAt : mexicoDateTimeInput();
    let orderedAtIso: string;
    try {
      orderedAtIso = mexicoInputToIso(chosenOrderedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    const number = editing.number;
    setBusy(true);
    setError("");
    try {
      await api(`/api/purchases/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(linePayload(lines, orderedAtIso)),
      });
      setDraft([]);
      setAmount("");
      setCost("");
      setOtrosDescription("");
      setOrderedAt(mexicoDateTimeInput());
      setOrderedAtTouched(false);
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

  function askFunds(
    into: "CAJA" | "CAJA_INSUMOS" | "BANCO",
    cents: number,
    receiveId: string | null,
    orderTotal: number,
    receivedAt: string,
  ) {
    setFunds({ into, amount: cents > 0 ? pesosInput(cents) : "", receiveId, orderTotal, receivedAt });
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
    let receivedAtIso: string;
    try {
      receivedAtIso = mexicoInputToIso(funds.receivedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    const have = funds.into === "BANCO" ? bancoCents : funds.into === "CAJA_INSUMOS" ? reservaCents : cajaCents;
    const covered = Boolean(funds.receiveId) && have + amountCents >= funds.orderTotal;
    const receiveId = funds.receiveId;
    const into = funds.into;
    setBusy(true);
    setError("");
    try {
      await api("/api/funds", {
        method: "POST",
        body: JSON.stringify({ into, amountCents, occurredAt: receivedAtIso }),
      });
      await load();
      setFunds(null);
      if (receiveId && covered) {
        await api(`/api/purchases/${receiveId}/receive`, {
          method: "POST",
          body: JSON.stringify({ receivedAt: receivedAtIso }),
        });
        setOpen(null);
        setTab("ordenes");
        toast.ok("Dinero metido y compra recibida. Ya está en el almacén.");
        await load();
      } else if (receiveId) {
        toast.ok("Dinero metido. Todavía no alcanza para recibir esta orden.");
      } else {
        toast.ok(`Dinero metido a ${cashName(into)}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo meter el dinero");
    } finally {
      setBusy(false);
    }
  }

  function receiveOrder(purchase: Purchase) {
    let receivedAtIso: string;
    try {
      receivedAtIso = mexicoInputToIso(receiveAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
      return;
    }
    void act(
      `/api/purchases/${purchase.id}/receive`,
      "Compra recibida. Ya está en el almacén.",
      { receivedAt: receivedAtIso },
    );
  }

  async function changeSupplier(purchase: Purchase) {
    if (!supplierDraft) {
      setError("Elige el comercio");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/api/purchases/${purchase.id}/supplier`, {
        method: "POST",
        body: JSON.stringify({ supplierId: supplierDraft }),
      });
      setOpen(null);
      setSupplierEdit(false);
      toast.ok("Comercio actualizado");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se cambió el comercio");
    } finally {
      setBusy(false);
    }
  }

  async function act(path: string, message: string, body?: Record<string, unknown>) {
    setError("");
    try {
      await api(path, {
        method: "POST",
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      setOpen(null);
      toast.ok(message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar la orden");
    }
  }

  return (
    <div className="flex min-h-[calc(100dvh-4.5rem)] w-full min-w-0 flex-col gap-2 overflow-x-hidden sm:h-[calc(100dvh-4.5rem)]">
      <PageHeader title="Compras" subtitle="Órdenes a comercios e insumos al almacén." />
      <Segmented
        options={[{ id: "anotar", label: "Anotar" }, { id: "ordenes", label: "Órdenes" }]}
        value={tab}
        onChange={setTab}
      />
      <Banner error={error} />
      {tab === "anotar" ? (
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:min-h-0 sm:flex-1 sm:grid-cols-[minmax(0,1fr)_18rem] sm:grid-rows-1">
          <section className="min-h-0 w-full min-w-0 space-y-2 sm:overflow-auto">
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
                {(["CAJA", "CAJA_INSUMOS", "BANCO", "CREDITO"] as const).map((key) => (
                  <button key={key} className={`rounded-2xl px-3 py-1.5 text-left text-sm ${payWith === key ? "bg-moss text-white" : "bg-card"}`} onClick={() => setPayWith(key)}>
                    <span className="block font-medium">{PAY[key]}</span>
                    <span className="block text-xs">
                      {key === "CREDITO"
                        ? "Se paga después"
                        : money(key === "BANCO" ? bancoCents : key === "CAJA_INSUMOS" ? reservaCents : cajaCents)}
                    </span>
                  </button>
                ))}
                </div>
              <p className="mt-2 text-xs text-ink/60">Para meter, sacar o anotar un gasto, abre <Link className="font-semibold text-pine underline" to="/finanzas">Finanzas</Link>.</p>
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Fecha y hora</p>
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={orderedAt}
                onChange={(event) => {
                  setOrderedAt(event.target.value);
                  setOrderedAtTouched(true);
                }}
              />
              <p className="mt-1 text-xs text-ink/60">
                Cuándo se hizo la compra. Si recibes ahora, también se usa para el almacén y el pago.
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">Insumo o gasto</p>
              <input
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                placeholder="Buscar insumo o escribir el gasto"
                value={itemSearch}
                onChange={(event) => setItemSearch(event.target.value)}
              />
              {catalogMiss ? (
                <div className="mt-2 rounded-2xl border border-copper/40 bg-copper/10 px-3 py-2 text-sm">
                  <p className="text-ink/80">«{itemSearch.trim()}» no está en el catálogo.</p>
                  <p className="mt-1 text-xs text-ink/60">
                    Si es un gasto suelto, anótalo en Finanzas &gt; Gasto. No lo registres como compra de insumo.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="rounded-xl bg-pine px-3 py-1.5 text-white"
                      onClick={() => setNewInsumo({ name: itemSearch.trim(), unit: "KG" })}
                    >
                      Crear insumo
                    </button>
                    <Link
                      to="/finanzas?kind=expense"
                      className="rounded-xl border border-pine px-3 py-1.5 text-pine"
                    >
                      Anotar en Finanzas
                    </Link>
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
                      setOtrosDescription(row.sku === "OTROS" && itemSearch.trim() ? itemSearch.trim() : "");
                    }}
                  >
                    {row.name}
                  </button>
                ))}
              </div>
              {item?.sku === "OTROS" ? (
                <label className="mt-2 block text-sm">
                  Concepto del gasto
                  <input
                    className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                    placeholder="Ej. garrafón de agua, limpieza…"
                    maxLength={120}
                    value={otrosDescription}
                    onChange={(event) => setOtrosDescription(event.target.value)}
                  />
                  <span className="mt-1 block text-xs text-ink/60">Es el concepto de esta línea y es obligatorio. Se guarda en la compra y suma a «Otros gastos».</span>
                </label>
              ) : null}
            </div>
            {draft.length ? (
              <ul className="space-y-1 text-sm">
                {draft.map((line) => (
                  <li key={line.key} className="flex items-center justify-between gap-2 rounded-2xl bg-card px-3 py-2">
                    <span className="min-w-0">
                      <span className="block break-words">{amountLabel(Number(line.qty))} {unitChoice(line.qtyUnit).short} de {line.name}</span>
                      {line.description ? <span className="block break-words text-xs text-ink/60">{line.description}</span> : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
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
          <section className="w-full min-w-0 rounded-3xl border border-line bg-card p-2 sm:self-start sm:p-3">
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
                  <span className="block text-xs">{item?.sku === "OTROS" ? "Total del gasto" : "Precio final"}</span>
                  <span className="font-display text-3xl">${cost || "0"}</span>
                </button>
              </div>
            </div>
            {item?.sku === "OTROS" ? (
              <p className="mb-2 text-xs text-ink/70">El concepto es la descripción. La cantidad puede quedar en 1 pza; escribe el total del gasto.</p>
            ) : (
              <PurchaseHint itemUnit={item?.unit ?? qtyUnit} qty={amount} qtyUnit={qtyUnit} total={cost} />
            )}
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
              <button className="rounded-xl border border-pine px-3 py-1.5 text-sm" onClick={addLine}>{item?.sku === "OTROS" ? "Sumar gasto" : "Sumar a la orden"}</button>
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
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="flex gap-1.5 overflow-x-auto">
            {[["TODAS", "Todas"], ["ORDERED", "Pedidas"], ["RECEIVED", "Recibidas"], ["CANCELLED", "Canceladas"]].map(([id, label]) => (
              <button key={id} className={`shrink-0 rounded-full px-3 py-1 text-sm ${filter === id ? "bg-pine text-[#f6f1e6]" : "bg-card"}`} onClick={() => setFilter(id!)}>
                {label}
              </button>
            ))}
            <button className="shrink-0 rounded-full bg-card px-3 py-1 text-sm" onClick={() => { setPayAt(mexicoDateTimeInput()); setPaying(true); }}>Abonar</button>
          </div>
          <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-2xl border border-line bg-card">
            <table className="data-table text-left text-sm">
              <thead className="sticky top-0 bg-card text-ink/50">
                <tr>
                  <th className="px-3 py-2">Folio</th>
                  <th>Comercio</th>
                  <th>Fecha</th>
                  <th>Estado</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((purchase) => {
                  const state = STATUS[purchase.status] ?? { label: purchase.status, tone: "mute" as const };
                  const total = purchase.lines.reduce((sum, line) => sum + lineTotal(line), 0);
                  return (
                    <tr
                      key={purchase.id}
                      className="cursor-pointer border-t border-line"
                      onClick={() => {
                        setOpen(purchase);
                        setCancelArmed(false);
                        setSupplierEdit(false);
                        setError("");
                        setReceiveAt(mexicoDateTimeInput());
                      }}
                    >
                      <td className="px-3 py-2">#{purchase.number}</td>
                      <td>{purchase.supplier.name}</td>
                      <td className="whitespace-nowrap text-xs text-ink/65">
                        <span className="block">Pedida: {mexicoDateTime(purchase.orderedAt)}</span>
                        {purchase.receivedAt ? (
                          <span className="block text-ink/50">Recibida: {mexicoDateTime(purchase.receivedAt)}</span>
                        ) : null}
                      </td>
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
          <p className="text-sm">
            {open.supplier.name} · {PAY[open.payWith] ?? open.payWith}
            {open.status === "RECEIVED" ? (
              <button
                type="button"
                className="ml-2 text-xs font-medium text-pine underline"
                onClick={() => {
                  setSupplierDraft(open.supplier.id);
                  setSupplierEdit(true);
                  setError("");
                }}
              >
                Cambiar comercio
              </button>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-ink/60">Pedida: {mexicoDateTime(open.orderedAt)}</p>
          {open.receivedAt ? (
            <p className="text-xs text-ink/60">Recibida: {mexicoDateTime(open.receivedAt)}</p>
          ) : null}
          {supplierEdit ? (
            <div className="mt-3 rounded-2xl bg-paper p-3">
              <label className="block text-xs font-medium text-ink/60">
                Comercio
                <select
                  className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink"
                  value={supplierDraft}
                  onChange={(event) => setSupplierDraft(event.target.value)}
                >
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                  ))}
                </select>
              </label>
              <p className="mt-1 text-xs text-ink/60">Si falta el comercio, agrégalo en Anotar → Otro comercio.</p>
              {error ? <p className="mt-2 rounded-xl bg-brick/10 px-3 py-2 text-sm text-brick">{error}</p> : null}
              <div className="mt-2 flex gap-2">
                <button
                  className="rounded-xl bg-pine px-3 py-2 text-sm text-white disabled:opacity-40"
                  disabled={busy || !supplierDraft}
                  onClick={() => void changeSupplier(open)}
                >
                  Guardar comercio
                </button>
                <button
                  className="rounded-xl border border-line px-3 py-2 text-sm"
                  onClick={() => {
                    setSupplierEdit(false);
                    setError("");
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : null}
          <ul className="mt-3 space-y-1 text-sm">
            {open.lines.map((line, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>
                  <span className="block">{qty(line.qtyMilli)} {unitChoice(line.item.unit).short} {line.item.name}</span>
                  {line.description ? <span className="block text-xs text-ink/60">{line.description}</span> : null}
                </span>
                <span>{money(lineTotal(line))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-right font-display text-3xl text-copper">
            {money(openTotal)}
          </p>
          {open.status === "ORDERED" ? (
            <>
              <label className="mt-4 block text-xs font-medium text-ink/60">
                Fecha y hora de recepción
                <input
                  type="datetime-local"
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2 text-sm text-ink"
                  value={receiveAt}
                  onChange={(event) => setReceiveAt(event.target.value)}
                />
              </label>
              <OrderActions
                purchase={open}
                cajaCents={cajaCents}
                reservaCents={reservaCents}
                bancoCents={bancoCents}
                onEdit={() => beginEdit(open)}
                onReceive={() => receiveOrder(open)}
                onCancel={() => void act(`/api/purchases/${open.id}/cancel`, "Orden cancelada. No se movió el almacén.")}
                onFund={(into, cents, total) => askFunds(into, cents, open.id, total, receiveAt)}
              />
            </>
          ) : open.status === "RECEIVED" ? (
            <div className="mt-4 grid gap-2">
              <p className="text-sm text-ink/70">
                Ya entró al almacén y el pago quedó asentado. Si fue una compra repetida, puedes anularla aquí:
                se descuenta del almacén y se revierte el pago.
              </p>
              {error && !supplierEdit ? <p className="rounded-xl bg-brick/10 px-3 py-2 text-sm text-brick">{error}</p> : null}
              {cancelArmed ? (
                <>
                  <p className="rounded-2xl bg-brick/10 px-3 py-2 text-sm text-brick">
                    Se quitarán los insumos del almacén y{" "}
                    {open.payWith === "CREDITO"
                      ? `bajará ${money(openTotal)} lo que se debe al proveedor`
                      : `regresará ${money(openTotal)} a ${cashName(open.payWith)}`}.
                    El asiento de reverso se anota solo. Esta acción no se puede deshacer.
                  </p>
                  <button
                    className="rounded-xl bg-brick px-3 py-2 text-white"
                    onClick={() => void act(
                      `/api/purchases/${open.id}/cancel`,
                      open.payWith === "CREDITO"
                        ? "Compra anulada. Se revirtieron el almacén y la deuda con el proveedor."
                        : `Compra anulada. Se revirtieron el almacén y el pago en ${cashName(open.payWith)}.`,
                    )}
                  >
                    Sí, anular la compra
                  </button>
                  <button className="rounded-xl border border-line px-3 py-2" onClick={() => setCancelArmed(false)}>
                    Mejor no
                  </button>
                </>
              ) : (
                <button className="rounded-xl border border-brick px-3 py-2 text-brick" onClick={() => setCancelArmed(true)}>
                  Anular compra
                </button>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-ink/70">
              Está cancelada, así que no se modifica.
            </p>
          )}
        </Modal>
      ) : null}
      {funds ? (
        <Modal title="Meter dinero" onClose={() => setFunds(null)}>
          <p className="text-sm text-ink/70">
            {funds.receiveId
              ? `Entra a ${cashName(funds.into)}, que es como se va a pagar esta orden. Con eso se recibe y los insumos pasan al almacén.`
              : "Este dinero queda en la caja de cambio, la reserva de insumos o el banco para pagar compras. No es una venta."}
          </p>
          {funds.receiveId ? null : (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(["CAJA", "CAJA_INSUMOS", "BANCO"] as const).map((key) => (
                <button key={key} className={`rounded-full px-3 py-1 text-sm ${funds.into === key ? "bg-moss text-white" : "bg-paper"}`} onClick={() => setFunds({ ...funds, into: key })}>
                  {PAY[key]} · {money(key === "BANCO" ? bancoCents : key === "CAJA_INSUMOS" ? reservaCents : cajaCents)}
                </button>
              ))}
            </div>
          )}
          <p className="my-3 text-center font-display text-2xl text-pine">${funds.amount || "0"}</p>
          <Pad value={funds.amount} onChange={(amount) => setFunds({ ...funds, amount })} decimal />
          <button className="mt-3 w-full rounded-xl bg-pine px-3 py-2 text-white" disabled={busy} onClick={() => void saveFunds()}>
            {funds.receiveId ? `Meter a ${cashName(funds.into)} y recibir la orden` : `Meter a ${cashName(funds.into)}`}
          </button>
        </Modal>
      ) : null}
      {paying ? (
        <Modal title="Abonar a proveedores" onClose={() => setPaying(false)}>
          <p className="text-sm text-ink/70">Sale de la cuenta que elijas y baja lo que se debe por compras a crédito.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(["CAJA", "CAJA_INSUMOS", "BANCO"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`rounded-full px-3 py-1 text-sm ${payFrom === key ? "bg-moss text-white" : "bg-paper"}`}
                onClick={() => setPayFrom(key)}
              >
                {PAY[key]} · {money(key === "BANCO" ? bancoCents : key === "CAJA_INSUMOS" ? reservaCents : cajaCents)}
              </button>
            ))}
          </div>
          <p className="my-3 text-center font-display text-2xl text-pine">{payAmount || "0"}</p>
          <Pad value={payAmount} onChange={setPayAmount} decimal />
          <label className="mt-3 block text-xs font-medium text-ink/60">
            Fecha y hora del abono
            <input
              type="datetime-local"
              className="mt-1 w-full rounded-xl border border-line px-3 py-2 text-sm text-ink"
              value={payAt}
              onChange={(event) => setPayAt(event.target.value)}
            />
          </label>
          <button className="mt-3 w-full rounded-xl bg-pine px-3 py-2 text-white" onClick={() => {
            let occurredAt: string;
            try {
              occurredAt = mexicoInputToIso(payAt);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Revisa la fecha y hora");
              return;
            }
            api("/api/payments/supplier", {
              method: "POST",
              body: JSON.stringify({ amountCents: pesosToCents(payAmount || "0"), from: payFrom, occurredAt }),
            })
              .then(() => { setPayAmount(""); setPaying(false); toast.ok("Abono registrado"); })
              .catch((err: Error) => setError(err.message));
          }}>Abonar desde {cashName(payFrom)}</button>
        </Modal>
      ) : null}
    </div>
  );
}
