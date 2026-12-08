import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { money, pesosToCents } from "./format";
import { allowed, useSession } from "./session";
import { useToast } from "./toast";
import { Button, PageHeader, Segmented, Sheet } from "./components";
import { Badge, Banner, mexicoDateTime, mexicoTime, mexicoToday, monthTitle } from "./ui";

type Trial = {
  balanced: boolean;
  debit: number;
  credit: number;
  rows: { code: string; name: string; debit: number; credit: number; balance: number }[];
};
type Entry = {
  id: string;
  number: number;
  postedAt: string;
  description: string;
  sourceType: string;
  createdBy: string;
  lines: { code: string; name: string; debit: number; credit: number }[];
};
const SOURCE: Record<string, string> = {
  OPENING: "Apertura",
  PURCHASE: "Compra",
  PRODUCTION: "Horno",
  SALE: "Venta",
  WASTE: "Merma",
  MANUAL: "Ajuste",
  SHIFT: "Turno",
  PAYMENT: "Pago",
  FINANCE: "Finanzas",
};

function shiftMonth(day: string, delta: number) {
  const [year, month, date] = day.split("-").map(Number);
  const cursor = new Date(Date.UTC(year!, month! - 1 + delta, 1));
  const last = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
  const kept = Math.min(date!, last);
  return `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}-${String(kept).padStart(2, "0")}`;
}

function monthCells(day: string) {
  const [year, month] = day.split("-").map(Number);
  const first = new Date(Date.UTC(year!, month! - 1, 1));
  const pad = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: pad }, () => null);
  for (let date = 1; date <= count; date += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function ContabilidadPage() {
  const toast = useToast();
  const { actor } = useSession();
  const [tab, setTab] = useState("dia");
  const [day, setDay] = useState(mexicoToday);
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [entries, setEntries] = useState<Entry[]>([]);
  const [books, setBooks] = useState<Trial | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const [description, setDescription] = useState("");
  const [debitCode, setDebitCode] = useState("1100");
  const [creditCode, setCreditCode] = useState("4100");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");

  async function loadDay(next = day) {
    const [journal, trial, calendar] = await Promise.all([
      api<{ entries: Entry[] }>(`/api/ledger/entries?day=${next}`),
      api<Trial>("/api/ledger/trial-balance"),
      api<{ days: { day: string; count: number }[] }>(`/api/ledger/days?month=${next.slice(0, 7)}`),
    ]);
    setEntries(journal.entries);
    setBooks(trial);
    setMarks(Object.fromEntries(calendar.days.map((row) => [row.day, row.count])));
  }

  useEffect(() => {
    loadDay().catch((err: Error) => setError(err.message));
  }, [day]);

  const cells = monthCells(day);

  const balanceNote = books?.balanced
    ? `Libros cuadrados · movimientos acumulados por ${money(books.debit)} (cargo = abono).`
    : "Los libros no cuadran.";

  return (
    <div className="space-y-3">
      <PageHeader title="Contabilidad" subtitle={balanceNote} />
      <p className="text-xs text-ink/55">
        El total acumulado es la suma histórica de cargos y abonos. No es efectivo, ingresos ni saldo. Los saldos
        reales están en la pestaña Balanza.
      </p>
      <Segmented
        options={[{ id: "dia", label: "Por día" }, { id: "balanza", label: "Balanza" }, { id: "ajuste", label: "Ajuste" }]}
        value={tab}
        onChange={setTab}
      />
      <Banner error={error} />
      {tab === "dia" ? (
        <div className="grid gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
          <section className="rounded-2xl border border-line bg-card p-3">
            <div className="flex items-center justify-between">
              <button className="px-2" onClick={() => setDay(shiftMonth(day, -1))} aria-label="Mes anterior">‹</button>
              <p>{monthTitle(day)}</p>
              <button className="px-2" onClick={() => setDay(shiftMonth(day, 1))} aria-label="Mes siguiente">›</button>
            </div>
            <div className="mt-2 grid grid-cols-7 text-center text-xs text-ink/60">
              {["L", "M", "M", "J", "V", "S", "D"].map((label, index) => <span key={`${label}${index}`}>{label}</span>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1 text-center text-sm">
              {cells.map((cell, index) => cell ? (
                <button
                  key={cell}
                  className={`h-9 rounded-xl ${cell === day ? "bg-pine text-[#f6f1e6]" : "hover:bg-paper"}`}
                  onClick={() => setDay(cell)}
                >
                  {Number(cell.slice(-2))}
                  {marks[cell] ? <span className={`mx-auto mt-0.5 block h-1 w-1 rounded-full ${cell === day ? "bg-[#e7c7a4]" : "bg-copper"}`} /> : null}
                </button>
              ) : <span key={`empty-${index}`} />)}
            </div>
          </section>
          <section className="max-h-[calc(100dvh-12rem)] overflow-auto rounded-2xl border border-line bg-card">
            <table className="data-table text-left text-sm">
              <thead className="sticky top-0 bg-card text-ink/50">
                <tr>
                  <th className="px-3 py-2">Hora</th>
                  <th>Movimiento</th>
                  <th>Origen</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr
                    key={entry.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Ver asiento #${entry.number}`}
                    className="cursor-pointer border-t border-line"
                    onClick={() => setOpen(entry)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setOpen(entry);
                      }
                    }}
                  >
                    <td className="px-3 py-2">{mexicoTime(entry.postedAt)}</td>
                    <td>{entry.description}</td>
                    <td><Badge tone={entry.sourceType === "MANUAL" ? "warn" : "mute"}>{SOURCE[entry.sourceType] ?? entry.sourceType}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {entries.length === 0 ? <p className="px-3 py-6 text-sm text-ink/60">Este día no tiene movimientos.</p> : null}
          </section>
        </div>
      ) : null}
      {tab === "balanza" ? (
        <div className="max-h-[calc(100dvh-11rem)] overflow-auto rounded-2xl border border-line bg-card">
          <table className="data-table text-left text-sm">
            <thead className="sticky top-0 bg-card text-ink/50">
              <tr>
                <th className="px-3 py-2">Cuenta</th>
                <th>Cargo</th>
                <th>Abono</th>
                <th>Saldo</th>
              </tr>
            </thead>
            <tbody>
              {books?.rows.map((row) => (
                <tr key={row.code} className="border-t border-line">
                  <td className="px-3 py-2">{row.code} {row.name}</td>
                  <td>{money(row.debit)}</td>
                  <td>{money(row.credit)}</td>
                  <td>{money(row.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {tab === "ajuste" ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-2xl border border-line bg-card p-4">
            <h2 className="text-sm font-semibold text-pine">Asiento manual</h2>
            <p className="mt-2 text-sm text-ink/75">
              Es una nota que escribes tú cuando el movimiento no nació de una venta, una compra, el horno o una merma.
              Sirve para corregir o anotar algo que pasó fuera de esas pantallas. El cargo y el abono tienen que ser el mismo dinero:
              lo que entra a una cuenta sale de otra.
            </p>
            {allowed(actor, "ledger.post") ? (
              <form className="mt-3 grid gap-2" onSubmit={(event) => {
                event.preventDefault();
                const cents = pesosToCents(amount);
                api("/api/ledger/entries", {
                  method: "POST",
                  body: JSON.stringify({
                    description,
                    lines: [
                      { code: debitCode, debit: cents, credit: 0 },
                      { code: creditCode, debit: 0, credit: cents },
                    ],
                  }),
                }).then(() => { setDescription(""); setAmount(""); toast.ok("Ajuste anotado"); return loadDay(); }).catch((err: Error) => setError(err.message));
              }}>
                <input className="rounded-xl border border-line px-3 py-2" placeholder="Qué pasó" aria-label="Concepto del ajuste" value={description} onChange={(event) => setDescription(event.target.value)} />
                <label className="text-sm">Entra a
                  <select className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={debitCode} onChange={(event) => setDebitCode(event.target.value)}>
                    {books?.rows.map((row) => <option key={row.code} value={row.code}>{row.code} {row.name}</option>)}
                  </select>
                </label>
                <label className="text-sm">Sale de
                  <select className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={creditCode} onChange={(event) => setCreditCode(event.target.value)}>
                    {books?.rows.map((row) => <option key={row.code} value={row.code}>{row.code} {row.name}</option>)}
                  </select>
                </label>
                <input className="rounded-xl border border-line px-3 py-2" placeholder="Pesos" aria-label="Importe en pesos" value={amount} onChange={(event) => setAmount(event.target.value)} />
                <Button type="submit">Anotar el ajuste</Button>
              </form>
            ) : <p className="mt-3 text-sm">Esta cuenta puede ver el ajuste, no anotarlo.</p>}
          </section>
          <section className="rounded-2xl border border-line bg-card p-4 text-sm">
            <h2 className="text-sm font-semibold text-pine">Ventas y anulaciones</h2>
            <p className="mt-2 text-ink/75">
              Para revisar tickets o anular una venta usa las pantallas de ventas o de caja; ya no se hace desde aquí.
            </p>
            <p className="mt-3 flex flex-wrap gap-3">
              <Link className="font-medium text-pine underline" to="/ventas">
                Ver ventas
              </Link>
              <Link className="font-medium text-pine underline" to="/pos">
                Punto de venta
              </Link>
            </p>
          </section>
        </div>
      ) : null}
      {open ? (
        <Sheet title={`#${open.number} ${open.description}`} onClose={() => setOpen(null)}>
          <p className="text-sm text-ink/60">{mexicoDateTime(open.postedAt)} · {SOURCE[open.sourceType] ?? open.sourceType} · {open.createdBy}</p>
          <ul className="mt-3 space-y-2 text-sm">
            {open.lines.map((line, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>{line.code} {line.name}</span>
                <span>{line.debit ? `cargo ${money(line.debit)}` : `abono ${money(line.credit)}`}</span>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
    </div>
  );
}
