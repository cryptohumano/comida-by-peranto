import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import { presentCredential, signDid } from "./aura";
import { ComprasPage } from "./compras";
import { ActivosPage } from "./activos";
import { FinanzasPage } from "./finanzas";
import { GananciasPage } from "./ganancias";
import { MetasPage } from "./metas";
import { PedidosPage } from "./pedidos";
import { PedidosConfigPage } from "./pedidos-config";
import { PedirPage } from "./pedir";
import { PromosPage } from "./promos";
import { CigoLogin, GuestShell, MenuPage, PublicMenu } from "./guest";
import { ContabilidadPage } from "./libros";
import { Button, PasswordInput, StaffBottomNav } from "./components";
import { ChangePasswordPage } from "./change-password";
import { InventarioPage } from "./inventario";
import { OperacionPage } from "./operacion";
import { PosPage } from "./pos";
import { VentasPage } from "./ventas";
import { EstadisticasPage } from "./estadisticas";
import { TableroPage } from "./tablero";
import { AdminPage } from "./admin";
import { AuditoriaPage } from "./auditoria";
import { PrivacyPage, TermsPage } from "./legal";
import { allowed, canSeeStats, SessionProvider, useSession, type Actor } from "./session";
import { ShopLockup, ShopProvider, useShop } from "./shop";
import { ToastProvider, useToast } from "./toast";
import { appVersion } from "./version";

const NAV = [
  { to: "/menu", label: "Menú", permission: "menu.read" },
  { to: "/tablero", label: "Tablero", permission: "tablero.read" },
  { to: "/estadisticas", label: "Estadísticas", permission: "platform.did" },
  { to: "/pos", label: "Punto de venta", permission: "pos.read" },
  { to: "/ventas", label: "Ventas", permission: "sales.read" },
  { to: "/operacion", label: "Operación", permission: "inventory.read" },
  { to: "/inventario", label: "Inventario", permission: "inventory.read" },
  { to: "/compras", label: "Compras", permission: "purchases.read" },
  { to: "/finanzas", label: "Finanzas", permission: "ledger.read" },
  { to: "/activos", label: "Activos", permission: "assets.read" },
  { to: "/pedidos", label: "Pedidos", permission: "orders.read" },
  { to: "/ganancias", label: "Ganancias", permission: "reports.profit" },
  { to: "/metas", label: "Metas", permission: "reports.profit" },
  { to: "/contabilidad", label: "Contabilidad", permission: "ledger.read" },
  { to: "/admin", label: "Administración", permission: "users.read" },
  { to: "/auditoria", label: "Auditoría", permission: "audit.read" },
];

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

export function App() {
  return (
    <ShopProvider>
      <ToastProvider>
        <SessionProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/promos" element={<PromosPage />} />
            <Route path="/privacidad" element={<PrivacyPage />} />
            <Route path="/terminos" element={<TermsPage />} />
            <Route path="/*" element={<Shell />} />
          </Routes>
        </SessionProvider>
      </ToastProvider>
    </ShopProvider>
  );
}

function Home() {
  const { actor } = useSession();
  if (actor?.role === "CLIENTE") return <Navigate to="/menu" replace />;
  return <Navigate to="/tablero" replace />;
}

function Gate({ permission, children }: { permission: string; children: ReactNode }) {
  const { actor, loading } = useSession();
  if (loading) return <p className="p-8 text-pine">Cargando…</p>;
  if (!actor) return <Navigate to="/login" replace />;
  if (!allowed(actor, permission)) return <p className="p-8">Esta área no está en tu puesto.</p>;
  return children;
}

function PosGate({ children }: { children: ReactNode }) {
  const { actor, loading } = useSession();
  if (loading) return <p className="p-8 text-pine">Cargando…</p>;
  if (!actor) return <Navigate to="/login" replace />;
  if (!allowed(actor, "pos.read")) return <p className="p-8">Esta área no está en tu puesto.</p>;
  if (actor.role === "CAJERO" && !actor.did) {
    return (
      <div className="space-y-3 rounded-2xl border border-line bg-card p-5">
        <h1 className="type-h1 text-pine">Caja</h1>
        <p className="text-sm text-ink/80">
          El puesto de caja exige un <strong>did:peranto</strong> vinculado a tu cuenta. Administración debe abrir tu ficha y usar «Firmar y vincular», o tú mismo si tienes acceso allí.
        </p>
        <NavLink className="inline-block rounded-xl bg-pine px-4 py-2 text-sm text-white" to="/admin">
          Ir a administración
        </NavLink>
      </div>
    );
  }
  return children;
}

function DidGate({ children }: { children: ReactNode }) {
  const { actor, loading } = useSession();
  const { shop } = useShop();
  if (loading) return <p className="p-8 text-pine">Cargando…</p>;
  if (!actor) return <Navigate to="/login" replace />;
  if (!canSeeStats(actor, shop.appEnv)) {
    return (
      <p className="p-8">
        Las estadísticas se abren con el DID de administración, caja, horno o contabilidad.
        {shop.appEnv !== "production" ? " En desarrollo también puedes entrar con tu cuenta de puesto." : ""}
      </p>
    );
  }
  return children;
}

function Shell() {
  const { actor, loading, setActor } = useSession();
  const { shop } = useShop();
  const navigate = useNavigate();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    document.body.classList.toggle("menu-open", navOpen);
    return () => document.body.classList.remove("menu-open");
  }, [navOpen]);
  if (loading) return <p className="p-8">Cargando…</p>;
  if (!actor) {
    if (location.pathname === "/" || location.pathname === "/menu") return <PublicMenu />;
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (actor.mustChangePassword) {
    return (
      <main className="min-h-screen">
        <ChangePasswordPage />
      </main>
    );
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    setActor(null);
    navigate("/login");
  }

  if (actor.role === "CLIENTE") return <GuestShell actor={actor} onLogout={() => void logout()} />;

  const links = NAV.filter((item) => item.permission === "platform.did" ? canSeeStats(actor, shop.appEnv) : allowed(actor, item.permission));
  const section = links.find((item) => location.pathname.startsWith(item.to))?.label ?? shop.name;
  const dev = shop.appEnv !== "production";

  return (
    <div className="min-h-screen">
      <header
        className={`sticky top-0 z-20 flex h-12 items-center gap-2 border-b px-3 backdrop-blur ${
          dev ? "border-fuchsia-900 bg-fuchsia-700 text-white" : "border-line bg-paper/95"
        }`}
      >
        <button
          className={`rounded-xl border px-3 py-1 text-sm ${dev ? "border-white/30 bg-white/10 text-white" : "border-line bg-card"}`}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          {navOpen ? "Cerrar" : "Menú"}
        </button>
        <p className={`type-h2 ${dev ? "text-white" : "text-pine"}`}>{section}</p>
        <p className={`ml-auto truncate text-sm ${dev ? "text-white/80" : "text-ink/60"}`}>{actor.displayName}</p>
      </header>
      {shop.maintenance ? (
        <div
          role="status"
          data-no-print
          className="border-b border-amber-300 bg-amber-50 px-3 py-2 text-center text-sm text-amber-900"
        >
          Puesto en mantenimiento: no se pueden registrar operaciones hasta que se desactive.
        </div>
      ) : null}
      {actor.role === "AUDITOR" ? (
        <div
          role="status"
          data-no-print
          className="border-b border-sky-300 bg-sky-50 px-3 py-2 text-center text-sm text-sky-900"
        >
          Modo auditoría: puedes consultar toda la información, pero no modificar nada.
        </div>
      ) : null}
      {/* El menú va por encima de barras fijas y modales; las barras se ocultan con body.menu-open. */}
      {navOpen ? (
        <div className="fixed inset-0 z-[60] bg-ink/70 backdrop-blur-sm" onClick={() => setNavOpen(false)}>
          <aside className="flex h-full w-64 max-w-[80vw] flex-col bg-pine text-[#f6f1e6]" onClick={(event) => event.stopPropagation()}>
            <div className="px-5 py-5">
              <ShopLockup name={shop.name} mark={shop.mark} titleClass="font-display text-3xl italic leading-none" markClass="h-10 w-10 rounded-xl object-cover" />
              <p className="mt-1 text-sm text-[#e7c7a4]">Papas al horno</p>
            </div>
            <nav className="flex flex-1 flex-col gap-1 overflow-auto px-3">
              {links.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `rounded-xl px-3 py-2 text-sm ${isActive ? "bg-[#f4efe4] text-pine" : "text-[#f6f1e6]/85 hover:bg-white/10"}`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="border-t border-white/10 px-5 py-4 text-sm">
              <p className="font-medium">{actor.displayName}</p>
              <p className="text-[#e7c7a4]">{ROLE[actor.role] ?? actor.role}</p>
              <NavLink to="/cambiar-contrasena" className="mt-3 block text-[#f6f1e6]/80 underline">
                Cambiar contraseña
              </NavLink>
              <button className="mt-2 text-left text-[#f6f1e6]/80 underline" onClick={() => void logout()}>
                Cerrar sesión
              </button>
              <p className="mt-4 text-[10px] tracking-[0.12em] text-[#f6f1e6]/45 uppercase">{appVersion}</p>
            </div>
          </aside>
        </div>
      ) : null}
      <main className="px-3 py-3 pb-16 md:px-6 md:pb-3">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/cambiar-contrasena" element={<ChangePasswordPage />} />
          <Route path="/menu" element={<Gate permission="menu.read"><MenuPage /></Gate>} />
          <Route path="/tablero" element={<Gate permission="tablero.read"><TableroPage /></Gate>} />
          <Route path="/estadisticas" element={<DidGate><EstadisticasPage /></DidGate>} />
          <Route path="/pos" element={<PosGate><PosPage /></PosGate>} />
          <Route path="/ventas" element={<Gate permission="sales.read"><VentasPage /></Gate>} />
          <Route path="/operacion" element={<Gate permission="inventory.read"><OperacionPage /></Gate>} />
          <Route path="/inventario" element={<Gate permission="inventory.read"><InventarioPage /></Gate>} />
          <Route path="/compras" element={<Gate permission="purchases.read"><ComprasPage /></Gate>} />
          <Route path="/finanzas" element={<Gate permission="ledger.read"><FinanzasPage /></Gate>} />
          <Route path="/activos" element={<Gate permission="assets.read"><ActivosPage /></Gate>} />
          <Route path="/ganancias" element={<Gate permission="reports.profit"><GananciasPage /></Gate>} />
          <Route path="/metas" element={<Gate permission="reports.profit"><MetasPage /></Gate>} />
          <Route path="/pedidos" element={<Gate permission="orders.read"><PedidosPage /></Gate>} />
          <Route path="/pedidos/config" element={<Gate permission="orders.settings.read"><PedidosConfigPage /></Gate>} />
          <Route path="/pedir" element={<Gate permission="menu.read"><PedirPage /></Gate>} />
          <Route path="/contabilidad" element={<Gate permission="ledger.read"><ContabilidadPage /></Gate>} />
          <Route path="/admin" element={<Gate permission="users.read"><AdminPage /></Gate>} />
          <Route path="/auditoria" element={<Gate permission="audit.read"><AuditoriaPage /></Gate>} />
        </Routes>
      </main>
      <StaffBottomNav actor={actor} />
    </div>
  );
}

type GoogleCredentialResponse = { credential?: string };
type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        ux_mode?: "popup" | "redirect";
        login_uri?: string;
      }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
};

function inAppBrowser() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /(FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter|Snapchat|Pinterest|MicroMessenger|LinkedIn|TikTok)/i.test(ua);
}

function GoogleLoginButton({
  onEnter,
  flat = false,
  nextPath = null,
}: {
  onEnter: (actor: Actor) => void;
  flat?: boolean;
  nextPath?: string | null;
}) {
  const [config, setConfig] = useState<{ enabled: boolean; clientId: string | null; redirectLogin?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;
  const blocked = inAppBrowser();

  useEffect(() => {
    api<{ enabled: boolean; clientId: string | null; redirectLogin?: boolean }>("/api/auth/google/config")
      .then(setConfig)
      .catch(() => setConfig({ enabled: false, clientId: null }));
  }, []);

  useEffect(() => {
    if (blocked || !config?.enabled || !config.clientId) return;
    const container = document.getElementById("google-signin");
    if (!container) return;
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const redirect = Boolean(config.redirectLogin) && mobile;
    if (redirect && nextPath) {
      const secure = window.location.protocol === "https:";
      document.cookie = `irlandes_login_next=${encodeURIComponent(nextPath)}; Path=/; Max-Age=600; SameSite=${
        secure ? "None" : "Lax"
      }${secure ? "; Secure" : ""}`;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const google = (window as unknown as { google?: GoogleIdentity }).google;
      if (!google) {
        setError("No se pudo cargar Google.");
        return;
      }
      google.accounts.id.initialize({
        client_id: config.clientId!,
        ux_mode: redirect ? "redirect" : "popup",
        ...(redirect
          ? {
              login_uri: `${window.location.origin}/api/auth/google/redirect`,
            }
          : {}),
        callback: (response) => {
          if (redirect) return;
          if (!response.credential) {
            setError("Google no devolvió credencial.");
            return;
          }
          setBusy(true);
          setError("");
          api<{ actor: Actor }>("/api/auth/google", {
            method: "POST",
            body: JSON.stringify({ credential: response.credential }),
          })
            .then((data) => onEnterRef.current(data.actor))
            .catch((err: Error) => setError(err.message))
            .finally(() => setBusy(false));
        },
      });
      google.accounts.id.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        locale: "es",
        width: 320,
      });
    };
    script.onerror = () => setError("No se pudo cargar Google.");
    document.body.appendChild(script);
    return () => {
      script.remove();
      container.innerHTML = "";
    };
  }, [blocked, config, nextPath]);

  if (blocked) {
    return (
      <div className={flat ? "" : "rounded-3xl border border-line bg-card p-6 shadow-sm"}>
        <h2 className="type-h2">Abre esta página en tu navegador</h2>
        <p className="mt-1 text-sm text-ink/60">
          Google no permite iniciar sesión dentro de WhatsApp, Instagram u otra app. Abre el enlace en Chrome o Safari
          para entrar con Google.
        </p>
        <button
          type="button"
          className="mt-3 rounded-xl border border-pine px-4 py-2 text-sm font-semibold text-pine"
          onClick={() => {
            void navigator.clipboard?.writeText(window.location.href);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
          }}
        >
          {copied ? "Enlace copiado" : "Copiar enlace"}
        </button>
      </div>
    );
  }

  if (!config?.enabled) return null;

  return (
    <div className={flat ? "" : "rounded-3xl border border-line bg-card p-6 shadow-sm"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="type-h2">Entra fácil con Google</h2>
        <span className="rounded-full bg-[#e8f3ed] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-moss uppercase">
          Recomendado
        </span>
      </div>
      <p className="mt-1 text-sm text-ink/60">
        Sin contraseña. Tus pedidos y lealtad quedan en tu cuenta. Después puedes vincular tu credencial CiGo.
      </p>
      <div id="google-signin" className="mt-4 flex justify-center" />
      {busy ? <p className="mt-2 text-sm text-ink/60">Conectando…</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-brick">{error}</p> : null}
    </div>
  );
}

function LoginPage() {
  const { actor, loading, setActor } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const rawNext = new URLSearchParams(location.search).get("next");
  const nextPath =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/login")
      ? rawNext
      : null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [network, setNetwork] = useState("paseo");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [auraHint, setAuraHint] = useState("");
  const auraBusyRef = useRef(false);
  const { shop } = useShop();
  const toast = useToast();
  useEffect(() => {
    const google = new URLSearchParams(window.location.search).get("google");
    if (google === "csrf") {
      setError("No pudimos validar el acceso con Google. Intenta de nuevo.");
    } else if (google === "error") {
      setError("No se pudo entrar con Google. Intenta de nuevo o usa otro método.");
    }
  }, []);
  if (!loading && actor) {
    return (
      <Navigate
        to={
          actor.mustChangePassword
            ? "/cambiar-contrasena"
            : actor.role === "CLIENTE"
              ? nextPath ?? "/menu"
              : "/tablero"
        }
        replace
      />
    );
  }

  async function enter(next: Actor) {
    setActor(next);
    navigate(
      next.mustChangePassword
        ? "/cambiar-contrasena"
        : next.role === "CLIENTE"
          ? nextPath ?? "/menu"
          : "/tablero",
    );
  }

  async function onPassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api<{ actor: Actor }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      await enter(data.actor);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo entrar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy(false);
    }
  }

  async function onAura() {
    if (auraBusyRef.current) return;
    auraBusyRef.current = true;
    setBusy(true);
    setError("");
    setAuraHint("");
    try {
      const proof = await signDid("login", network, setAuraHint);
      const data = await api<{ actor: Actor }>("/api/auth/did/verify", {
        method: "POST",
        body: JSON.stringify(proof),
      });
      await enter(data.actor);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Aura no pudo firmar";
      setError(message);
      toast.bad(message);
    } finally {
      auraBusyRef.current = false;
      setBusy(false);
    }
  }

  async function onCredential() {
    if (auraBusyRef.current) return;
    auraBusyRef.current = true;
    setBusy(true);
    setError("");
    setAuraHint("");
    try {
      const proof = await presentCredential(setAuraHint);
      const data = await api<{ actor: Actor }>("/api/auth/did/verify", {
        method: "POST",
        body: JSON.stringify(proof),
      });
      await enter(data.actor);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "No se pudo presentar la credencial";
      const message =
        raw.includes("Faltan holderDid") || raw.includes("Presentación inválida")
          ? `${raw} Si tu credencial está en CiGo, usa «Entrar con CiGo» en lugar de la presentación de Aura.`
          : raw;
      setError(message);
      toast.bad(message);
    } finally {
      auraBusyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden bg-pine px-10 py-14 text-[#f6f1e6] lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full border border-white/10" />
        <div className="relative">
          <p className="text-xs tracking-[0.24em] text-[#e7c7a4] uppercase">Puesto de papas</p>
          <h1 className="mt-4">
            <ShopLockup
              name={shop.name}
              mark={shop.mark}
              titleClass="font-display text-5xl italic leading-none text-white"
              markClass="h-16 w-16 rounded-2xl object-cover"
            />
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-[#f6f1e6]/75">
            Papas al horno, hechas al momento. Entra para pedir, ver tus visitas y llevar tu cuenta.
          </p>
          <NavLink
            to="/menu"
            className="mt-8 inline-flex rounded-full border border-white/30 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Ver el menú
          </NavLink>
        </div>
        <p className="relative text-xs text-[#e7c7a4]">
          Clientes con Google; CiGo y Aura para tu credencial. Personal con DID o correo.
        </p>
      </section>

      <main className="flex min-h-screen items-start justify-center px-4 py-6 sm:px-6 lg:items-center lg:px-12 lg:py-8">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <ShopLockup
              name={shop.name}
              mark={shop.mark}
              titleClass="font-display text-xl italic text-pine"
              markClass="h-9 w-9 rounded-lg object-cover"
            />
            <NavLink to="/menu" className="text-sm text-ink/50">
              Menú
            </NavLink>
          </div>

          <div className="rounded-[2rem] border border-line bg-card p-5 shadow-[0_24px_60px_rgb(28_25_21_/_10%)] sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-[0.18em] text-copper uppercase">Acceso</p>
                <h2 className="type-h1 mt-1 text-pine">Entrar</h2>
                <p className="mt-1 text-sm text-ink/60">Clientes y personal del puesto.</p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <GoogleLoginButton flat onEnter={(next) => void enter(next)} nextPath={nextPath} />

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="text-[10px] tracking-[0.18em] text-ink/35 uppercase">o con tu credencial</span>
                <span className="h-px flex-1 bg-line" />
              </div>

              <CigoLogin flat onEnter={(next) => void enter(next)} />

              <div>
                <button
                  type="button"
                  className="w-full rounded-xl border border-pine px-4 py-2.5 text-sm font-semibold text-pine disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void onAura()}
                >
                  {busy ? "Conectando con Aura…" : "Entrar con Aura"}
                </button>
                <details className="mt-2 text-xs text-ink/50">
                  <summary className="cursor-pointer">Red del DID</summary>
                  <select
                    className="mt-2 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
                    value={network}
                    onChange={(e) => setNetwork(e.target.value)}
                  >
                    <option value="paseo">paseo</option>
                    <option value="hardhat">hardhat</option>
                    <option value="localhost">localhost</option>
                    <option value="baseSepolia">baseSepolia</option>
                    <option value="arbitrumSepolia">arbitrumSepolia</option>
                  </select>
                </details>
              </div>

              <details className="rounded-xl border border-line bg-paper px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold text-ink/70">
                  Personal del puesto · correo y contraseña
                </summary>
                <form onSubmit={onPassword} className="mt-3 space-y-3">
                  <label className="block text-sm">
                    Correo
                    <input
                      aria-label="Correo"
                      autoComplete="username"
                      className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                  <PasswordInput
                    label="Contraseña"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                  />
                  <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                    Entrar con contraseña
                  </Button>
                </form>
              </details>

              <details className="text-xs text-ink/55">
                <summary className="cursor-pointer font-semibold text-pine">Presentar credencial Member</summary>
                <p className="mt-2 leading-relaxed">
                  Prueba quién eres sin contraseña y enlaza lealtad.
                </p>
                <button
                  type="button"
                  className="mt-2 rounded-xl border border-line px-4 py-2 text-sm disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void onCredential()}
                >
                  {busy ? "Esperando credencial…" : "Presentar credencial"}
                </button>
              </details>

              {error ? (
                <p role="alert" className="text-sm text-brick">
                  {error}
                </p>
              ) : null}
              {auraHint ? <p className="text-sm text-pine">{auraHint}</p> : null}
            </div>
          </div>
          <p className="mt-4 text-center text-[11px] leading-relaxed text-ink/40">
            Al entrar aceptas que tu visita quede en tu cuenta. No compartimos tus datos.
          </p>
          <p className="mt-2 text-center text-[11px] text-ink/50">
            <a href="/landing/" className="underline">Conoce la plataforma</a> ·{" "}
            <Link to="/privacidad" className="underline">Aviso de Privacidad</Link> ·{" "}
            <Link to="/terminos" className="underline">Términos y Condiciones</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
