import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import { presentCredential, signDid } from "./aura";
import { ComprasPage } from "./compras";
import { FinanzasPage } from "./finanzas";
import { GananciasPage } from "./ganancias";
import { CigoLogin, GuestShell, MenuPage, PublicMenu } from "./guest";
import { ContabilidadPage } from "./libros";
import { Button, PasswordInput, StaffBottomNav } from "./components";
import { InventarioPage } from "./inventario";
import { OperacionPage } from "./operacion";
import { PosPage } from "./pos";
import { VentasPage } from "./ventas";
import { EstadisticasPage } from "./estadisticas";
import { TableroPage } from "./tablero";
import { AdminPage } from "./admin";
import { AuditoriaPage } from "./auditoria";
import { allowed, platformDid, SessionProvider, useSession, type Actor } from "./session";
import { ShopLockup, ShopProvider, useShop } from "./shop";
import { ToastProvider, useToast } from "./toast";

const NAV = [
  { to: "/menu", label: "Menú", permission: "menu.read" },
  { to: "/tablero", label: "Tablero", permission: "tablero.read" },
  { to: "/estadisticas", label: "Estadísticas", permission: "platform.did" },
  { to: "/pos", label: "Punto de venta", permission: "pos.sell" },
  { to: "/ventas", label: "Ventas", permission: "sales.read" },
  { to: "/operacion", label: "Operación", permission: "inventory.read" },
  { to: "/inventario", label: "Inventario", permission: "inventory.read" },
  { to: "/compras", label: "Compras", permission: "purchases.manage" },
  { to: "/finanzas", label: "Finanzas", permission: "ledger.read" },
  { to: "/ganancias", label: "Ganancias", permission: "reports.profit" },
  { to: "/contabilidad", label: "Contabilidad", permission: "ledger.read" },
  { to: "/admin", label: "Administración", permission: "users.manage" },
  { to: "/auditoria", label: "Auditoría", permission: "audit.read" },
];

const ROLE: Record<string, string> = {
  ADMIN: "Administración",
  CONTADOR: "Contabilidad",
  OPERADOR: "Horno",
  CAJERO: "Caja",
  CLIENTE: "Cliente",
};

export function App() {
  return (
    <ShopProvider>
      <ToastProvider>
        <SessionProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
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
  if (!allowed(actor, "pos.sell")) return <p className="p-8">Esta área no está en tu puesto.</p>;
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
  if (loading) return <p className="p-8 text-pine">Cargando…</p>;
  if (!actor) return <Navigate to="/login" replace />;
  if (!platformDid(actor)) {
    return <p className="p-8">Las estadísticas se abren con el DID de administración, caja, horno o contabilidad.</p>;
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
    return <Navigate to="/login" replace />;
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

  const links = NAV.filter((item) => item.permission === "platform.did" ? platformDid(actor) : allowed(actor, item.permission));
  const section = links.find((item) => location.pathname.startsWith(item.to))?.label ?? shop.name;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-line bg-paper/95 px-3 backdrop-blur">
        <button
          className="rounded-xl border border-line bg-card px-3 py-1 text-sm"
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          {navOpen ? "Cerrar" : "Menú"}
        </button>
        <p className="type-h2 text-pine">{section}</p>
        <p className="ml-auto truncate text-sm text-ink/60">{actor.displayName}</p>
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
              <button className="mt-3 text-left text-[#f6f1e6]/80 underline" onClick={() => void logout()}>
                Cerrar sesión
              </button>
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
          <Route path="/compras" element={<Gate permission="purchases.manage"><ComprasPage /></Gate>} />
          <Route path="/finanzas" element={<Gate permission="ledger.read"><FinanzasPage /></Gate>} />
          <Route path="/ganancias" element={<Gate permission="reports.profit"><GananciasPage /></Gate>} />
          <Route path="/contabilidad" element={<Gate permission="ledger.read"><ContabilidadPage /></Gate>} />
          <Route path="/admin" element={<Gate permission="users.manage"><AdminPage /></Gate>} />
          <Route path="/auditoria" element={<Gate permission="audit.read"><AuditoriaPage /></Gate>} />
        </Routes>
      </main>
      <StaffBottomNav actor={actor} />
    </div>
  );
}

function LoginPage() {
  const { actor, loading, setActor } = useSession();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [network, setNetwork] = useState("paseo");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [auraHint, setAuraHint] = useState("");
  const auraBusyRef = useRef(false);
  const { shop } = useShop();
  const toast = useToast();
  if (!loading && actor) return <Navigate to={actor.role === "CLIENTE" ? "/menu" : "/tablero"} replace />;

  async function enter(next: Actor) {
    setActor(next);
    navigate(next.mustChangePassword ? "/cambiar-contrasena" : next.role === "CLIENTE" ? "/menu" : "/tablero");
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
      const message = err instanceof Error ? err.message : "No se pudo presentar la credencial";
      setError(message);
      toast.bad(message);
    } finally {
      auraBusyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-6 py-12 md:grid-cols-2">
      <section>
        <p className="text-sm tracking-[0.18em] text-copper uppercase">Puesto de papas</p>
        <h1 className="mt-3">
          <ShopLockup name={shop.name} mark={shop.mark} titleClass="type-display italic text-pine" markClass="h-16 w-16 rounded-2xl object-cover" />
        </h1>
        <p className="mt-5 max-w-md text-lg text-ink/80">
          Clientes: DID o Member. Personal del puesto: mismo DID vinculado en Admin; el correo solo si lo dejaron como respaldo.
        </p>
        <NavLink to="/menu" className="mt-4 inline-block text-sm text-pine underline">Ver el menú</NavLink>
      </section>
      <div className="space-y-4">
      <CigoLogin onEnter={(next) => void enter(next)} />
      <form onSubmit={onPassword} className="rounded-3xl border border-line bg-card p-6 shadow-sm">
        <h2 className="type-h2">Entrar</h2>
        <label className="mt-4 block text-sm">
          Correo
          <input aria-label="Correo" autoComplete="username" className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <div className="mt-3">
          <PasswordInput label="Contraseña" value={password} onChange={setPassword} autoComplete="current-password" />
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-brick">{error}</p> : null}
        {auraHint ? <p className="mt-3 text-sm text-pine">{auraHint}</p> : null}
        <Button type="submit" variant="primary" className="mt-4 w-full" disabled={busy}>
          Entrar con contraseña
        </Button>
        <div className="my-4 h-px bg-line" />
        <label className="block text-sm">
          Red del DID
          <select className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2" value={network} onChange={(e) => setNetwork(e.target.value)}>
            <option value="paseo">paseo</option>
            <option value="hardhat">hardhat</option>
            <option value="localhost">localhost</option>
            <option value="baseSepolia">baseSepolia</option>
            <option value="arbitrumSepolia">arbitrumSepolia</option>
          </select>
        </label>
        <div className="mt-3 grid gap-2">
          <button
            type="button"
            className="rounded-xl border border-pine px-4 py-2 text-pine disabled:opacity-50"
            disabled={busy}
            onClick={() => void onAura()}
          >
            {busy ? "Conectando con Aura…" : "Entrar con Aura"}
          </button>
          <p className="text-xs text-ink/60">
            Firma un reto con tu DID. Si es la primera vez, Aura pedirá autorizar este sitio (una ventana).
          </p>
          <button
            type="button"
            className="rounded-xl border border-line px-4 py-2 disabled:opacity-50"
            disabled={busy}
            onClick={() => void onCredential()}
          >
            {busy ? "Esperando credencial…" : "Presentar credencial Member"}
          </button>
          <p className="text-xs text-ink/60">
            Presenta tu Member de este local: prueba quién eres sin contraseña y enlaza lealtad.
          </p>
        </div>
      </form>
      </div>
    </div>
  );
}

function ChangePasswordPage() {
  const { actor, setActor } = useSession();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (next.length < 12) {
      setError("La contraseña necesita al menos 12 caracteres");
      return;
    }
    if (next !== confirm) {
      setError("Las contraseñas no coinciden");
      return;
    }
    setBusy(true);
    try {
      const data = await api<{ actor: Actor }>("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      setActor(data.actor);
      navigate(data.actor.role === "CLIENTE" ? "/menu" : "/tablero", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar la contraseña");
    } finally {
      setBusy(false);
    }
  }

  if (!actor) return <Navigate to="/login" replace />;
  if (!actor.mustChangePassword) {
    return <Navigate to={actor.role === "CLIENTE" ? "/menu" : "/tablero"} replace />;
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-line bg-card p-6">
        <div>
          <h1 className="type-h1 text-pine">Cambia tu contraseña</h1>
          <p className="mt-1 text-sm text-ink/70">
            Por seguridad, define una contraseña nueva antes de seguir operando.
          </p>
        </div>
        <PasswordInput
          label="Contraseña actual"
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
        />
        <PasswordInput
          label="Contraseña nueva"
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          hint="Mínimo 12 caracteres"
        />
        <PasswordInput
          label="Repite la contraseña nueva"
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
          hint={confirm && next === confirm ? "Coinciden ✓" : "Deben coincidir"}
        />
        {error ? <p role="alert" className="text-sm text-brick">{error}</p> : null}
        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? "Guardando…" : "Guardar contraseña"}
        </Button>
      </form>
    </div>
  );
}
