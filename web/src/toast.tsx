import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type Tone = "ok" | "bad";
type Toast = { id: number; text: string; tone: Tone };

const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((text: string, tone: Tone = "ok") => {
    const id = nextId.current++;
    setToasts((rows) => [...rows.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((rows) => rows.filter((row) => row.id !== id));
    }, tone === "bad" ? 6000 : 3800);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex flex-col items-center gap-2 px-3 sm:top-16" aria-live="polite">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            role="status"
            className={`pointer-events-auto w-full max-w-sm rounded-2xl px-4 py-3 text-sm shadow-lg ${toast.tone === "bad" ? "bg-brick text-white" : "bg-pine text-[#f6f1e6]"}`}
          >
            {toast.text}
          </p>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  return useMemo(() => ({
    ok: (text: string) => push(text, "ok"),
    bad: (text: string) => push(text, "bad"),
  }), [push]);
}
