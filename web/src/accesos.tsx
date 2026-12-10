import { useEffect, useState } from "react";
import { api } from "./api";
import { allowed, useSession } from "./session";
import { Badge, Banner, mexicoTime } from "./ui";

type AccessSession = {
  id: string;
  actorId: string;
  actorName: string;
  role: string | null;
  authMethod: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
};

type AccessEvent = {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string;
  role: string | null;
  method: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
};

type AccessData = {
  sessions: AccessSession[];
  events: AccessEvent[];
};

const ROLE: Record<string, string> = {
  ADMIN: "Administración",
  CONTADOR: "Contabilidad",
  OPERADOR: "Horno",
  CAJERO: "Caja",
  PEDIDOS: "Pedidos",
  REPARTIDOR: "Repartidor",
  AUDITOR: "Auditoría",
  CLIENTE: "Cliente",
};

const METHOD: Record<string, string> = {
  PASSWORD: "Contraseña",
  DID: "DID",
  GOOGLE: "Google",
};

const EVENT: Record<string, string> = {
  "auth.login": "Entrada",
  "auth.logout": "Salida",
  "auth.login.failed": "Intento fallido",
  "auth.session.expired": "Sesión expirada",
  "auth.sessions.revoked": "Sesiones revocadas",
  "access.ip.view": "IP consultada",
};

function deviceLabel(userAgent: string | null) {
  if (!userAgent) return "—";
  const ua = userAgent.toLowerCase();
  const browser = ua.includes("edg/")
    ? "Edge"
    : ua.includes("firefox")
      ? "Firefox"
      : ua.includes("chrome") && !ua.includes("chromium")
        ? "Chrome"
        : ua.includes("safari")
          ? "Safari"
          : "Navegador";
  const system = ua.includes("android")
    ? "Android"
    : ua.includes("iphone") || ua.includes("ipad")
      ? "iOS"
      : ua.includes("windows")
        ? "Windows"
        : ua.includes("mac os")
          ? "macOS"
          : ua.includes("linux")
            ? "Linux"
            : null;
  return system ? `${browser} · ${system}` : browser;
}

function actionTone(action: string) {
  if (action === "auth.login.failed") return "bad";
  if (action === "auth.logout" || action === "auth.session.expired" || action === "access.ip.view") return "mute";
  return "ok";
}

export function AccessPanel() {
  const { actor } = useSession();
  const [data, setData] = useState<AccessData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const canSeeIp = allowed(actor, "users.manage");

  async function load() {
    setBusy(true);
    setError("");
    try {
      setData(await api<AccessData>("/api/audit/access"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los accesos");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function reveal(kind: "session" | "event", id: string) {
    try {
      const row = await api<{ ip: string }>(`/api/audit/access/${kind}/${id}/ip`);
      setRevealed((prev) => ({ ...prev, [`${kind}:${id}`]: row.ip }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo ver la IP");
    }
  }

  function ipCell(kind: "session" | "event", id: string, masked: string | null) {
    const full = revealed[`${kind}:${id}`];
    if (full) return <span className="font-mono text-xs">{full}</span>;
    return (
      <span className="inline-flex items-center gap-2 font-mono text-xs">
        {masked ?? "—"}
        {canSeeIp && masked ? (
          <button
            type="button"
            className="rounded-lg border border-line px-2 py-0.5 text-[11px] no-underline"
            onClick={() => void reveal(kind, id)}
          >
            Ver IP
          </button>
        ) : null}
      </span>
    );
  }

  if (!data) {
    return (
      <div className="space-y-3">
        <Banner error={error} />
        <p className="text-sm text-ink/60">Cargando accesos…</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Banner error={error} />
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-card px-3 py-2 text-sm">
        <p className="text-ink/70">
          Registro de seguridad: entradas, salidas y sesiones activas. Las IP se muestran enmascaradas.
        </p>
        <button
          type="button"
          className="rounded-xl border border-line px-3 py-1 disabled:opacity-40"
          disabled={busy}
          onClick={() => void load()}
        >
          {busy ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h2 className="text-sm font-semibold text-pine">Sesiones activas</h2>
          <Badge tone="ok">{data.sessions.length}</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-ink/50">
              <tr>
                <th className="px-3 py-2">Persona</th>
                <th className="hidden sm:table-cell">Método</th>
                <th>IP</th>
                <th className="hidden md:table-cell">Equipo</th>
                <th>Inicio</th>
                <th className="hidden sm:table-cell">Última actividad</th>
                <th>Expira</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((session) => (
                <tr key={session.id} className="border-t border-line align-top">
                  <td className="px-3 py-2">
                    <p className="font-medium">{session.actorName}</p>
                    <p className="text-xs text-ink/55">{session.role ? ROLE[session.role] ?? session.role : "—"}</p>
                    <p className="text-xs text-ink/45 sm:hidden">{METHOD[session.authMethod] ?? session.authMethod}</p>
                  </td>
                  <td className="hidden px-3 py-2 sm:table-cell">{METHOD[session.authMethod] ?? session.authMethod}</td>
                  <td className="px-3 py-2">{ipCell("session", session.id, session.ip)}</td>
                  <td className="hidden px-3 py-2 text-xs text-ink/60 md:table-cell">{deviceLabel(session.userAgent)}</td>
                  <td className="px-3 py-2 text-xs text-ink/60">{mexicoTime(session.createdAt)}</td>
                  <td className="hidden px-3 py-2 text-xs text-ink/60 sm:table-cell">{mexicoTime(session.lastSeenAt)}</td>
                  <td className="px-3 py-2 text-xs text-ink/60">{mexicoTime(session.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.sessions.length === 0 ? (
          <p className="px-3 py-6 text-sm text-ink/60">No hay sesiones activas.</p>
        ) : null}
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h2 className="text-sm font-semibold text-pine">Últimos accesos</h2>
          <Badge tone="mute">{data.events.length}</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-ink/50">
              <tr>
                <th className="px-3 py-2">Cuándo</th>
                <th>Persona</th>
                <th>Evento</th>
                <th className="hidden sm:table-cell">Método</th>
                <th>IP</th>
                <th className="hidden md:table-cell">Equipo</th>
              </tr>
            </thead>
            <tbody>
              {data.events.map((event) => (
                <tr key={event.id} className="border-t border-line align-top">
                  <td className="px-3 py-2 text-xs text-ink/60">{mexicoTime(event.createdAt)}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium">{event.actorName}</p>
                    <p className="text-xs text-ink/55">{event.role ? ROLE[event.role] ?? event.role : "—"}</p>
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={actionTone(event.action)}>{EVENT[event.action] ?? event.action}</Badge>
                  </td>
                  <td className="hidden px-3 py-2 sm:table-cell">{event.method ? METHOD[event.method] ?? event.method : "—"}</td>
                  <td className="px-3 py-2">{ipCell("event", event.id, event.ip)}</td>
                  <td className="hidden px-3 py-2 text-xs text-ink/60 md:table-cell">{deviceLabel(event.userAgent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.events.length === 0 ? (
          <p className="px-3 py-6 text-sm text-ink/60">Todavía no hay entradas o salidas registradas.</p>
        ) : null}
      </section>

      {canSeeIp ? (
        <p className="text-xs text-ink/50">
          Ver una IP completa queda registrado en la auditoría como “IP consultada”.
        </p>
      ) : null}
    </div>
  );
}
