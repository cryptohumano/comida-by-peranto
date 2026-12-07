import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "./api";
import { Button, PasswordInput } from "./components";
import { useSession, type Actor } from "./session";

export function ChangePasswordPage() {
  const { actor, setActor } = useSession();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const forced = Boolean(actor?.mustChangePassword);
  const hasPassword = Boolean(actor?.hasPassword);
  const home = actor?.role === "CLIENTE" ? "/menu" : "/tablero";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (hasPassword && !current) {
      setError("Escribe tu contraseña actual");
      return;
    }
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

  if (!hasPassword && !actor.email) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <section className="space-y-3 rounded-2xl border border-line bg-card p-6">
          <h1 className="type-h1 text-pine">Contraseña</h1>
          <p className="text-sm text-ink/70">
            Tu cuenta no tiene correo, así que la contraseña no serviría para entrar. Pide a administración que agregue
            un correo a tu ficha.
          </p>
          <Link className="inline-block text-sm text-pine underline" to={home}>
            Volver
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-2xl border border-line bg-card p-6">
        <div>
          <h1 className="type-h1 text-pine">
            {forced ? "Cambia tu contraseña" : hasPassword ? "Cambiar contraseña" : "Crea una contraseña"}
          </h1>
          <p className="mt-1 text-sm text-ink/70">
            {forced
              ? "Por seguridad, define una contraseña nueva antes de seguir operando."
              : hasPassword
                ? "Actualiza la contraseña con la que entras usando tu correo."
                : "Tu cuenta entra con DID o Google. Agrega una contraseña para poder entrar también con tu correo."}
          </p>
        </div>
        {hasPassword ? (
          <PasswordInput
            label="Contraseña actual"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
          />
        ) : null}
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
          {busy ? "Guardando…" : hasPassword ? "Guardar contraseña" : "Crear contraseña"}
        </Button>
        {!forced ? (
          <Link className="block text-center text-sm text-pine underline" to={home}>
            Cancelar
          </Link>
        ) : null}
      </form>
    </div>
  );
}
