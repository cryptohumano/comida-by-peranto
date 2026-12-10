import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { can, isRole, type Permission } from "../../src/domain/permissions.ts";
import { api } from "./api";

export type Actor = {
  id: string;
  displayName: string;
  email: string | null;
  did: string | null;
  didName: string | null;
  googleLinked: boolean;
  googleName: string | null;
  address: string | null;
  phone: string | null;
  role: string;
  status: string;
  authMethod: "PASSWORD" | "DID" | "GOOGLE" | null;
  mustChangePassword: boolean;
  hasPassword: boolean;
  permissions: string[];
};

type Session = {
  actor: Actor | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setActor: (actor: Actor | null) => void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [actor, setActor] = useState<Actor | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      const data = await api<{ actor: Actor | null }>("/api/auth/me");
      setActor(data.actor);
    } catch {
      setActor(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    function onFocus() {
      void refresh();
    }
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  return (
    <SessionContext.Provider value={{ actor, loading, refresh, setActor }}>{children}</SessionContext.Provider>
  );
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Sesión fuera de lugar");
  return value;
}

export function allowed(actor: Actor | null, permission: string) {
  if (!actor) return false;
  const key = permission as Permission;
  if (actor.permissions.includes(key)) return true;
  // Sesiones abiertas antes de un permiso nuevo: alinear con el rol en el servidor.
  return isRole(actor.role) && can(actor.role, key);
}

const PLATFORM = new Set(["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "AUDITOR"]);

export function platformDid(actor: Actor | null) {
  return Boolean(actor && actor.authMethod === "DID" && actor.did && PLATFORM.has(actor.role));
}

/** En desarrollo se puede abrir el tablero con la cuenta de puesto; en producción exige DID. */
export function canSeeStats(actor: Actor | null, appEnv: string) {
  if (!actor) return false;
  if (platformDid(actor)) return true;
  return appEnv !== "production" && PLATFORM.has(actor.role) && allowed(actor, "tablero.read");
}
