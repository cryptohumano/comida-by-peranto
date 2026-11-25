import { useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

/** Campo de contraseña con botón para mostrar/ocultar y etiqueta accesible. */
export function PasswordInput({
  label,
  value,
  onChange,
  autoComplete = "current-password",
  hint,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  autoComplete?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block text-sm">
      {label}
      <span className="mt-1 flex overflow-hidden rounded-xl border border-line bg-paper focus-within:border-pine">
        <input
          className="min-w-0 flex-1 bg-transparent px-3 py-2"
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="shrink-0 border-l border-line px-3 text-xs text-ink/70 hover:bg-card"
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? "Ocultar" : "Ver"}
        </button>
      </span>
      {hint ? <span className="mt-1 block text-xs text-ink/60">{hint}</span> : null}
    </label>
  );
}

/** Botón único para toda la app: misma altura, radio y estados. */
export function Button({
  variant = "primary",
  type = "button",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "accent" | "danger";
}) {
  const tones = {
    primary: "bg-pine text-[#f6f1e6] hover:bg-pine/90",
    secondary: "border border-pine bg-card text-pine hover:bg-paper",
    accent: "bg-copper text-white hover:bg-copper/90",
    danger: "bg-brick text-white hover:bg-brick/90",
  } as const;
  return (
    <button
      type={type}
      className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${tones[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/** Tarjeta de métrica (tablero, finanzas). */
export function StatCard({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <article className="rounded-2xl border border-line bg-card p-4">
      <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">{title}</p>
      <p className="numeric mt-1 font-display text-2xl text-pine">{value}</p>
      {note ? <p className="mt-1 text-xs text-ink/60">{note}</p> : null}
    </article>
  );
}

/** Encabezado compacto: jerarquía clara sin abusar de la itálica. */
export function PageHeader({
  title,
  subtitle,
  action,
  eyebrow,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <header className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {eyebrow ? <p className="text-xs font-semibold tracking-wide text-copper uppercase">{eyebrow}</p> : null}
        <h1 className="type-h1 text-pine">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-ink/70">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

/** Selector de modo (Hornear | Merma | …), estilo chip horizontal. */
export function Segmented({
  options,
  value,
  onChange,
}: {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex max-w-full flex-wrap gap-1 pb-1" role="tablist">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          role="tab"
          aria-selected={value === opt.id}
          className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm ${
            value === opt.id ? "bg-pine text-[#f6f1e6]" : "bg-card text-ink/70"
          }`}
          onClick={() => onChange(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** Fila horizontal de chips seleccionables. */
export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string; hint?: string }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
}) {
  return (
    <div>
      {label ? (
        <p className="text-xs font-semibold tracking-wide text-ink/50 uppercase">{label}</p>
      ) : null}
      <div className={`flex gap-1.5 overflow-x-auto pb-1 ${label ? "mt-1" : ""}`}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={value === opt.id}
            className={`shrink-0 rounded-full px-3 py-1.5 text-left text-sm ${
              value === opt.id ? "bg-pine text-[#f6f1e6]" : "bg-card"
            }`}
            onClick={() => onChange(opt.id)}
          >
            <span className="block font-medium">{opt.label}</span>
            {opt.hint ? <span className="block text-xs opacity-80">{opt.hint}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

export function QtyStepper({
  value,
  onChange,
  min = 1,
  max = 9999,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="h-10 w-10 rounded-full border border-line bg-card text-lg"
        aria-label="Menos"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <span className="min-w-[2.5rem] text-center text-xl font-semibold">{value}</span>
      <button
        type="button"
        className="h-10 w-10 rounded-full border border-line bg-card text-lg"
        aria-label="Más"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
    </div>
  );
}

/** Panel inferior o centrado; sustituto de modales largos en móvil. */
export function Sheet({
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
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50 p-3 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-card p-4"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="type-h2 text-pine">{title}</h2>
          <button
            type="button"
            className="min-w-11 rounded-xl px-2 py-1 text-sm text-ink/60 hover:bg-paper"
            onClick={onClose}
            autoFocus
          >
            Cerrar
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

/** Barra fija inferior con CTA principal (reservar espacio con pb en el contenedor padre). */
export function BottomBar({
  label,
  disabled,
  busy,
  onClick,
  secondary,
  variant = "moss",
}: {
  label: string;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
  secondary?: ReactNode;
  variant?: "moss" | "brick";
}) {
  return (
    <div data-fixed-bar className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-card/95 px-3 py-3 backdrop-blur md:static md:z-auto md:border-t-0 md:bg-transparent md:p-0">
      {secondary ? <div className="mb-2">{secondary}</div> : null}
      <Button
        variant={variant === "brick" ? "danger" : "accent"}
        className="w-full py-3"
        disabled={disabled || busy}
        onClick={onClick}
      >
        {busy ? "Guardando…" : label}
      </Button>
    </div>
  );
}

/** Confirmación en dos toques (anular, deshacer). */
export function ConfirmAction({
  idleLabel,
  confirmLabel,
  armed,
  onArm,
  onConfirm,
  disabled,
  tone = "brick",
}: {
  idleLabel: string;
  confirmLabel: string;
  armed: boolean;
  onArm: () => void;
  onConfirm: () => void;
  disabled?: boolean;
  tone?: "brick" | "pine";
}) {
  const color = tone === "brick" ? "text-brick" : "text-pine";
  return (
    <button
      type="button"
      className={`shrink-0 text-sm font-medium ${color} disabled:opacity-40`}
      disabled={disabled}
      onClick={() => (armed ? onConfirm() : onArm())}
    >
      {armed ? confirmLabel : idleLabel}
    </button>
  );
}
