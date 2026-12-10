import { useEffect, useRef, useState } from "react";
import { api } from "./api";

type GoogleCredentialResponse = { credential?: string };

type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        ux_mode?: "popup" | "redirect";
      }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
};

/**
 * Botón oficial de Google para vincular una cuenta ya autenticada.
 * No inicia sesión: entrega el ID token al callback para que el servidor
 * lo valide y lo asocie al actor actual.
 */
export function GoogleLinkButton({ onCredential }: { onCredential: (credential: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const callbackRef = useRef(onCredential);
  callbackRef.current = onCredential;

  useEffect(() => {
    let active = true;
    async function setup() {
      const config = await api<{ enabled: boolean; clientId: string | null }>("/api/auth/google/config").catch(() => null);
      if (!active || !config?.enabled || !config.clientId) return;
      setEnabled(true);
      if (!(window as unknown as { google?: GoogleIdentity }).google) {
        const existing = document.getElementById("google-gsi") as HTMLScriptElement | null;
        const script = existing ?? document.createElement("script");
        if (!existing) {
          script.id = "google-gsi";
          script.src = "https://accounts.google.com/gsi/client";
          script.async = true;
          script.defer = true;
          document.body.appendChild(script);
        }
        await new Promise<void>((resolve, reject) => {
          if ((window as unknown as { google?: GoogleIdentity }).google) {
            resolve();
            return;
          }
          script.addEventListener("load", () => resolve(), { once: true });
          script.addEventListener("error", () => reject(new Error("No se pudo cargar Google")), { once: true });
        });
      }
      if (!active) return;
      const google = (window as unknown as { google?: GoogleIdentity }).google;
      if (!google || !container.current) return;
      google.accounts.id.initialize({
        client_id: config.clientId,
        ux_mode: "popup",
        callback: (response) => {
          if (response.credential) callbackRef.current(response.credential);
          else setError("Google no devolvió credencial.");
        },
      });
      google.accounts.id.renderButton(container.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        locale: "es",
        width: 280,
      });
    }
    void setup().catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => {
      active = false;
      if (container.current) container.current.innerHTML = "";
    };
  }, []);

  if (!enabled) return null;
  return (
    <div>
      <div ref={container} className="flex justify-start" />
      {error ? <p className="mt-1 text-xs text-brick">{error}</p> : null}
    </div>
  );
}
