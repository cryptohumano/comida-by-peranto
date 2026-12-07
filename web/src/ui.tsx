import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useToast } from "./toast";

export function Banner({ error }: { error: string }) {
  const toast = useToast();
  const shown = useRef("");
  useEffect(() => {
    if (!error || error === shown.current) return;
    shown.current = error;
    toast.bad(error);
  }, [error, toast]);
  if (!error) return null;
  return <p role="alert" className="rounded-xl bg-[#f8e4df] px-3 py-2 text-sm text-brick">{error}</p>;
}

export function Loading({ label = "Cargando…" }: { label?: string }) {
  return (
    <p role="status" className="px-1 py-3 text-sm text-ink/60">
      {label}
    </p>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-card/60 px-4 py-8 text-center text-sm text-ink/60">
      {children}
    </div>
  );
}

const TONE = {
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-amber-50 text-amber-800",
  bad: "bg-rose-50 text-brick",
  mute: "bg-slate-100 text-slate-600",
  pine: "bg-pine text-white",
} as const;

export function Badge({ children, tone = "mute" }: { children: ReactNode; tone?: keyof typeof TONE }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div
      className="sticky top-12 z-10 -mx-3 flex gap-1 overflow-x-auto bg-paper px-3 py-2 md:-mx-6 md:px-6"
      role="tablist"
      aria-label="Secciones"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${value === tab.id ? "bg-pine text-[#f6f1e6]" : "bg-card text-ink/70"}`}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[min(78dvh,40rem)] w-full max-w-lg overflow-y-auto rounded-3xl bg-card p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="type-h2 text-pine">{title}</h2>
          <button type="button" className="min-w-11 rounded-xl px-2 py-1 text-sm text-ink/60 hover:bg-paper" onClick={onClose} autoFocus>
            Cerrar
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

export function shortId(value: string) {
  const tail = 5;
  const mark = value.indexOf("0x");
  const head = mark >= 0 ? value.slice(0, mark + 6) : value.slice(0, 8);
  if (head.length + 3 + tail >= value.length) return value;
  return `${head}...${value.slice(-tail)}`;
}

export function CopyId({ value, empty = "Sin identificador" }: { value: string | null; empty?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-ink/60">{empty}</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span className="truncate font-mono text-xs text-ink/70" title={value}>{shortId(value)}</span>
      <button
        type="button"
        className="shrink-0 text-xs underline"
        onClick={(event) => {
          event.stopPropagation();
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          });
        }}
      >
        {copied ? "Copiado" : "Copiar"}
      </button>
    </span>
  );
}

export function Pad({
  value,
  onChange,
  decimal,
  compact = false,
  clear = false,
}: {
  value: string;
  onChange: (next: string) => void;
  decimal: boolean;
  compact?: boolean;
  /** Tecla C y atajo “borrar todo” (merma, caja). */
  clear?: boolean;
}) {
  function press(key: string) {
    if (key === "C") {
      onChange("");
      return;
    }
    if (key === "⌫") {
      onChange(value.slice(0, -1));
      return;
    }
    if (key === ".") {
      if (!decimal || value.includes(".")) return;
      onChange(value ? `${value}.` : "0.");
      return;
    }
    if (value.replace(".", "").length >= 8) return;
    onChange(value === "0" ? key : `${value}${key}`);
  }

  const gap = compact ? "gap-1" : "gap-1.5";
  const h = compact ? "h-8" : "h-11 sm:h-12";
  const digitKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const footLeft = clear ? "C" : decimal ? "." : "";

  return (
    <div>
      <div className={`grid grid-cols-3 ${gap}`}>
        {digitKeys.map((key) => (
          <button
            key={key}
            type="button"
            className={`rounded-2xl bg-paper text-lg font-medium ${h}`}
            onClick={() => press(key)}
          >
            {key}
          </button>
        ))}
        {footLeft ? (
          <button type="button" className={`rounded-2xl bg-paper text-lg font-medium ${h}`} onClick={() => press(footLeft)}>
            {footLeft}
          </button>
        ) : (
          <span />
        )}
        <button type="button" className={`rounded-2xl bg-paper text-lg font-medium ${h}`} onClick={() => press("0")}>
          0
        </button>
        <button
          type="button"
          className={`rounded-2xl bg-paper text-lg font-medium ${h}`}
          aria-label="Borrar último dígito"
          onClick={() => press("⌫")}
        >
          ⌫
        </button>
      </div>
      {clear && decimal ? (
        <button
          type="button"
          className={`mt-1.5 w-full rounded-2xl border border-line bg-paper text-sm font-semibold text-ink/70 ${compact ? "py-1.5" : "py-2.5"}`}
          onClick={() => onChange("")}
        >
          Borrar todo
        </button>
      ) : null}
    </div>
  );
}

export function mexicoToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function mexicoTime(value: string | Date) {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

export function mexicoDateTime(value: string | Date) {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

/** Valor para un input datetime-local en hora de la Ciudad de México. */
export function mexicoDateTimeInput(value: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: string) => parts.find((row) => row.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

/** Convierte un datetime-local de México a ISO UTC. */
export function mexicoInputToIso(value: string) {
  if (!value.trim()) throw new Error("Fecha y hora obligatorias");
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${withSeconds}-06:00`);
  if (Number.isNaN(date.getTime())) throw new Error("Fecha y hora inválidas");
  return date.toISOString();
}

export function monthTitle(day: string) {
  const label = new Intl.DateTimeFormat("es-MX", {
    month: "long",
    year: "numeric",
    timeZone: "America/Mexico_City",
  }).format(new Date(`${day.slice(0, 7)}-15T12:00:00-06:00`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
