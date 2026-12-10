import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { holderDid, saveCredential, signDid } from "./aura";
import { CatalogBoard } from "./catalog";
import { money } from "./format";
import { allowed, useSession } from "./session";
import { type Shop, useShop } from "./shop";
import { useToast } from "./toast";
import { Button, ConfirmAction, PageHeader, Segmented, Sheet } from "./components";
import { Badge, Banner, CopyId, Modal, shortId, mexicoDateTime } from "./ui";

function AccountActions({
  id,
  did,
  self,
  onChanged,
  onDeleted,
  onError,
}: {
  id: string;
  did: string | null;
  self: boolean;
  onChanged: () => void;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const toast = useToast();
  const { actor } = useSession();
  const canManage = allowed(actor, "users.manage");
  const [nextDid, setNextDid] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [revokeArmed, setRevokeArmed] = useState(false);

  if (!canManage) {
    return (
      <p className="mt-4 border-t border-line pt-3 text-sm text-ink/60">
        Solo Administración puede cambiar esta cuenta.
      </p>
    );
  }

  function saveDid(value: string | null) {
    api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify({ did: value }) })
      .then(() => { setNextDid(""); onChanged(); toast.ok(value ? "DID actualizado" : "DID quitado"); })
      .catch((err: Error) => onError(err.message));
  }

  return (
    <div className="mt-4 space-y-3 border-t border-line pt-3">
      <label className="block text-sm">
        Nuevo DID
        <input
          className="mt-1 w-full rounded-xl border border-line px-3 py-2"
          placeholder="did:peranto:paseo:0x…"
          value={nextDid}
          onChange={(event) => setNextDid(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="rounded-xl bg-pine px-3 py-2 text-sm text-white" onClick={() => {
          if (nextDid.trim().length < 10) {
            onError("Escribe el DID completo");
            return;
          }
          saveDid(nextDid.trim());
        }}>Guardar DID</button>
        {did ? <button className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => saveDid(null)}>Quitar DID</button> : null}
      </div>
      <p className="text-xs text-ink/60">Si la cuenta tenía una credencial vigente, queda revocada al cambiar o quitar el DID.</p>
      <div className="rounded-2xl border border-line px-3 py-3 text-sm">
        <p className="font-medium">Sesiones abiertas</p>
        <p className="mt-1 text-xs text-ink/60">
          Cierra todas las sesiones de esta cuenta. Si es tu propia cuenta, también se cerrará esta sesión.
        </p>
        <div className="mt-2">
          <ConfirmAction
            idleLabel="Cerrar todas las sesiones"
            confirmLabel="¿Cerrar todas?"
            armed={revokeArmed}
            tone="pine"
            onArm={() => setRevokeArmed(true)}
            onConfirm={() => {
              setRevokeArmed(false);
              api<{ revoked: number }>(`/api/users/${id}/sessions/revoke`, { method: "POST" })
                .then((result) => {
                  toast.ok(`Sesiones cerradas: ${result.revoked}`);
                  onChanged();
                })
                .catch((err: Error) => onError(err.message));
            }}
          />
        </div>
      </div>
      {self ? <p className="text-sm text-ink/60">Esta es tu cuenta.</p> : confirm ? (
        <div className="rounded-2xl bg-paper px-3 py-3 text-sm">
          <p>Se borra esta cuenta. Si tenía una credencial vigente, queda revocada.</p>
          <div className="mt-2 flex gap-2">
            <button className="rounded-xl bg-brick px-3 py-2 text-white" onClick={() => {
              api(`/api/users/${id}`, { method: "DELETE" })
                .then(() => { toast.ok("Cuenta eliminada"); onDeleted(); })
                .catch((err: Error) => onError(err.message));
            }}>Sí, eliminar</button>
            <button className="rounded-xl border border-line px-3 py-2" onClick={() => setConfirm(false)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button className="text-sm text-brick" onClick={() => setConfirm(true)}>Eliminar</button>
      )}
    </div>
  );
}

type CrmMergePreview = {
  monthKey: string;
  target: { id: string; displayName: string; email: string | null; did: string | null; didName: string | null; googleName: string | null };
  source: { id: string; displayName: string; email: string | null; did: string | null; didName: string | null; googleName: string | null };
  counts: {
    orders: number;
    activeOrders: number;
    sales: number;
    reviews: number;
    addresses: number;
    charges: number;
    credentials: number;
    sessions: number;
  };
  loyalty: {
    targetStars: number;
    sourceStars: number;
    starsKept: number;
    targetRedeemed: boolean;
    sourceRedeemed: boolean;
    redeemedAfter: boolean;
  };
  marketing: { target: boolean; source: boolean; statusAfter: string | null };
  access: { google: boolean; did: boolean; password: boolean; moved: string[]; retired: string[] };
};

function CrmPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const { actor } = useSession();
  const canMerge = allowed(actor, "users.manage");
  const [rows, setRows] = useState<{
    id: string;
    displayName: string;
    email: string | null;
    did: string | null;
    didName: string | null;
    googleName: string | null;
    status: string;
    stars: number;
    visits: number;
    spentCents: number;
    phone: string | null;
    googleLinked: boolean;
    hasPassword: boolean;
    mergedAt: string | null;
    credentials: { id: string; credHash: string; status: string; attesterDid: string; fullName: string; phone: string | null }[];
  }[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [mergeSourceId, setMergeSourceId] = useState("");
  const [mergePreview, setMergePreview] = useState<CrmMergePreview | null>(null);
  const [mergeWord, setMergeWord] = useState("");
  const [mergeBusy, setMergeBusy] = useState(false);
  const [promoteRole, setPromoteRole] = useState("CAJERO");
  const [promoteEmail, setPromoteEmail] = useState("");
  const [promotePassword, setPromotePassword] = useState("");

  function load() {
    api<{ customers: typeof rows }>("/api/crm").then((data) => setRows(data.customers)).catch((err: Error) => onError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  const open = rows.find((person) => person.id === openId) ?? null;
  const mergeCandidates = rows.filter(
    (person) =>
      person.id !== open?.id &&
      person.status === "ACTIVE" &&
      !person.mergedAt,
  );

  useEffect(() => {
    if (!open) return;
    setPromoteRole("CAJERO");
    setPromoteEmail(open.email ?? "");
    setPromotePassword("");
    setMergeSourceId("");
    setMergePreview(null);
    setMergeWord("");
  }, [open]);

  function loadMergePreview() {
    if (!open || !mergeSourceId) return;
    setMergeBusy(true);
    setMergePreview(null);
    setMergeWord("");
    api<{ preview: CrmMergePreview }>("/api/crm/merge/preview", {
      method: "POST",
      body: JSON.stringify({ targetId: open.id, sourceId: mergeSourceId }),
    })
      .then((data) => setMergePreview(data.preview))
      .catch((err: Error) => onError(err.message))
      .finally(() => setMergeBusy(false));
  }

  function confirmMerge() {
    if (!open || !mergeSourceId || mergeWord.trim().toUpperCase() !== "FUSIONAR") return;
    setMergeBusy(true);
    api("/api/crm/merge", {
      method: "POST",
      body: JSON.stringify({
        targetId: open.id,
        sourceId: mergeSourceId,
        confirmation: mergeWord,
      }),
    })
      .then(() => {
        toast.ok("Cuentas unificadas");
        setMergeSourceId("");
        setMergePreview(null);
        setMergeWord("");
        return load();
      })
      .catch((err: Error) => onError(err.message))
      .finally(() => setMergeBusy(false));
  }

  return (
    <section className="space-y-2">
      <p className="text-sm text-ink/70">La credencial, las visitas y las estrellas se abren en el detalle.</p>
      <div className="max-h-[calc(100dvh-13rem)] overflow-auto rounded-2xl border border-line bg-card">
        <table className="data-table text-left text-sm">
          <thead className="sticky top-0 bg-card text-ink/50">
            <tr>
              <th className="px-3 py-2">Cliente</th>
              <th>Estado</th>
              <th className="hidden sm:table-cell">Estrellas</th>
              <th className="num">Gasto</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((person) => (
              <tr
                key={person.id}
                role="button"
                tabIndex={0}
                aria-label={`Ver ficha de ${person.displayName}`}
                className="cursor-pointer border-t border-line"
                onClick={() => setOpenId(person.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setOpenId(person.id);
                  }
                }}
              >
                <td className="px-3 py-2">
                  <p className="font-medium">{person.displayName}</p>
                  <CopyId value={person.did} empty="Sin credencial" />
                </td>
                <td><Badge tone={person.status === "ACTIVE" ? "ok" : "bad"}>{person.status === "ACTIVE" ? "Activo" : "Suspendido"}</Badge></td>
                <td className="hidden sm:table-cell">{person.stars}</td>
                <td className="num pr-3">{money(person.spentCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open ? (
        <Sheet title={open.displayName} onClose={() => setOpenId(null)}>
          <p className="text-sm">{open.phone || "Sin teléfono"} · {open.visits} visitas · {open.stars} estrellas este mes · {money(open.spentCents)}</p>
          <p className="mt-1 text-xs text-ink/55">
            Google: {open.googleName ?? (open.googleLinked ? "vinculado, sin nombre" : "sin vincular")} · Aura:{" "}
            {open.didName ?? (open.did ? "sin nombre" : "sin DID")}
          </p>
          <p className="mt-2"><CopyId value={open.did} empty="Sin DID" /></p>
          {open.credentials.length === 0 ? <p className="mt-3 text-sm">Todavía sin credencial.</p> : null}
          <div className="mt-4 space-y-2 rounded-2xl border border-pine/25 bg-paper px-3 py-3">
            <h3 className="text-sm font-semibold text-pine">Incorporar al equipo</h3>
            <p className="text-xs text-ink/60">
              Con DID vinculado entra por Aura; se revoca Member. Sin DID, pide correo y contraseña de respaldo.
            </p>
            <label className="block text-sm">
              Puesto
              <select className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={promoteRole} onChange={(e) => setPromoteRole(e.target.value)}>
                <option value="CAJERO">Caja</option>
                <option value="OPERADOR">Horno</option>
                <option value="PEDIDOS">Pedidos</option>
                <option value="REPARTIDOR">Repartidor</option>
                <option value="AUDITOR">Auditoría</option>
                <option value="CONTADOR">Contabilidad</option>
                <option value="ADMIN">Administración</option>
              </select>
            </label>
            {open.did ? (
              <p className="rounded-xl bg-[#e7f2ea] px-3 py-2 text-xs text-pine">Entrará con el DID ya vinculado (Aura).</p>
            ) : (
              <>
                <label className="block text-sm">
                  Correo de respaldo
                  <input
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                    type="email"
                    autoComplete="off"
                    value={promoteEmail}
                    onChange={(e) => setPromoteEmail(e.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  Contraseña de respaldo
                  <input
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Mínimo 8 caracteres"
                    value={promotePassword}
                    onChange={(e) => setPromotePassword(e.target.value)}
                  />
                </label>
              </>
            )}
            <button
              type="button"
              className="w-full rounded-xl bg-pine px-3 py-2 text-sm text-white"
              onClick={() => {
                api(`/api/users/${open.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    role: promoteRole,
                    status: "ACTIVE",
                    ...(open.did
                      ? {}
                      : { email: promoteEmail, password: promotePassword }),
                  }),
                })
                  .then(() => {
                    toast.ok(`${open.displayName} ya es parte del equipo`);
                    setOpenId(null);
                    return load();
                  })
                  .catch((err: Error) => onError(err.message));
              }}
            >
              Pasar a personal
            </button>
          </div>
          {canMerge && open.status === "ACTIVE" && !open.mergedAt ? (
            <div className="mt-4 rounded-2xl border border-copper/30 bg-copper/5 px-3 py-3">
              <h3 className="text-sm font-semibold text-pine">Unificar otra cuenta</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink/60">
                Se conserva esta ficha. Los pedidos, visitas, reseñas y lealtad de la otra cuenta se integran;
                sus métodos de acceso se retiran. La lealtad del mes conserva el mayor saldo, no la suma.
              </p>
              <label className="mt-2 block text-sm">
                Cuenta que se integra
                <select
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                  value={mergeSourceId}
                  onChange={(event) => {
                    setMergeSourceId(event.target.value);
                    setMergePreview(null);
                    setMergeWord("");
                  }}
                >
                  <option value="">Elige una cuenta…</option>
                  {mergeCandidates.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName}
                      {person.email ? ` · ${person.email}` : ""}
                      {person.did ? " · DID" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="mt-2 rounded-xl border border-pine px-3 py-2 text-sm font-medium text-pine disabled:opacity-40"
                disabled={!mergeSourceId || mergeBusy}
                onClick={loadMergePreview}
              >
                {mergeBusy && !mergePreview ? "Calculando…" : "Ver resumen"}
              </button>
              {mergePreview ? (
                <div className="mt-3 rounded-xl border border-line bg-white px-3 py-3 text-xs">
                  <p className="text-sm font-semibold text-ink">
                    Se conserva {mergePreview.target.displayName}
                  </p>
                  <p className="mt-0.5 text-ink/60">
                    Se integra {mergePreview.source.displayName}
                    {mergePreview.source.email ? ` · ${mergePreview.source.email}` : ""}
                  </p>
                  {mergePreview.source.googleName || mergePreview.source.didName ? (
                    <p className="mt-1 text-[11px] text-ink/50">
                      {mergePreview.source.googleName ? `Google: ${mergePreview.source.googleName}` : ""}
                      {mergePreview.source.googleName && mergePreview.source.didName ? " · " : ""}
                      {mergePreview.source.didName ? `Aura: ${mergePreview.source.didName}` : ""}
                    </p>
                  ) : null}
                  <ul className="mt-2 space-y-0.5 text-ink/70">
                    <li>Pedidos: {mergePreview.counts.orders} ({mergePreview.counts.activeOrders} en curso)</li>
                    <li>Compras en puesto: {mergePreview.counts.sales}</li>
                    <li>Reseñas: {mergePreview.counts.reviews} · Direcciones: {mergePreview.counts.addresses}</li>
                    <li>Lealtad de {mergePreview.monthKey}: {mergePreview.loyalty.starsKept} estrellas (mayor saldo)</li>
                    <li>Marketing: {mergePreview.marketing.statusAfter === "OPTED_OUT" ? "queda dado de baja" : "sin baja"}</li>
                  </ul>
                  {mergePreview.access.retired.length ? (
                    <p className="mt-2 rounded-lg bg-[#fdf1e7] px-2 py-1.5 text-[11px] text-brick">
                      Se retiran de la cuenta integrada: {mergePreview.access.retired.join(", ")}. La cuenta
                      queda suspendida y ya no se puede usar para entrar.
                    </p>
                  ) : null}
                  <label className="mt-2 block text-[11px] font-medium text-ink/70">
                    Escribe FUSIONAR para confirmar
                    <input
                      className="mt-1 w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                      value={mergeWord}
                      onChange={(event) => setMergeWord(event.target.value)}
                      placeholder="FUSIONAR"
                    />
                  </label>
                  <button
                    type="button"
                    className="mt-2 rounded-lg bg-brick px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                    disabled={mergeWord.trim().toUpperCase() !== "FUSIONAR" || mergeBusy}
                    onClick={confirmMerge}
                  >
                    {mergeBusy ? "Unificando…" : "Unificar cuentas"}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          <AccountActions
            id={open.id}
            did={open.did}
            self={false}
            onChanged={load}
            onDeleted={() => { setOpenId(null); load(); }}
            onError={onError}
          />
          {open.credentials.map((cred) => (
            <div key={cred.id} className="mt-3 rounded-2xl bg-paper px-3 py-2 text-sm">
              <p><Badge tone={cred.status === "ACTIVE" ? "ok" : "bad"}>{cred.status === "ACTIVE" ? "Vigente" : "Revocada"}</Badge> {cred.fullName}</p>
              <p className="mt-1"><CopyId value={cred.credHash} /></p>
              <p className="mt-1 text-ink/60">Atestador <CopyId value={cred.attesterDid || null} empty="plataforma" /></p>
              {cred.status === "ACTIVE" ? (
                <div className="mt-2 flex gap-2">
                  <input
                    className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1"
                    placeholder="Motivo"
                    value={reasons[cred.id] ?? ""}
                    onChange={(event) => setReasons((current) => ({ ...current, [cred.id]: event.target.value }))}
                  />
                  <button className="text-brick" onClick={() => {
                    api(`/api/crm/credentials/${cred.id}/revoke`, {
                      method: "POST",
                      body: JSON.stringify({ reason: reasons[cred.id] || "" }),
                    }).then(() => { toast.ok("Credencial revocada"); return load(); }).catch((err: Error) => onError(err.message));
                  }}>Revocar</button>
                </div>
              ) : null}
            </div>
          ))}
        </Sheet>
      ) : null}
    </section>
  );
}

function BetaPanel({ onError }: { onError: (message: string) => void }) {
  const [leads, setLeads] = useState<{
    id: string;
    displayName: string | null;
    email: string | null;
    phone: string | null;
    consentEmail: boolean;
    consentWhatsapp: boolean;
    status: string;
    source: string;
    createdAt: string;
  }[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api<{ leads: typeof leads }>("/api/admin/beta-interest")
      .then((data) => setLeads(data.leads))
      .catch((err: Error) => onError(err.message));
  }, []);

  function copyCsv() {
    const header = "nombre,email,whatsapp,consent_email,consent_whatsapp,estado,origen,fecha";
    const rows = leads.map((lead) =>
      [
        lead.displayName ?? "",
        lead.email ?? "",
        lead.phone ?? "",
        lead.consentEmail ? "si" : "no",
        lead.consentWhatsapp ? "si" : "no",
        lead.status,
        lead.source,
        lead.createdAt,
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(","),
    );
    void navigator.clipboard?.writeText([header, ...rows].join("\n")).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  }

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-pine">Beta CiGo · lista de interés</h2>
          <p className="text-xs text-ink/55">
            {leads.length} {leads.length === 1 ? "persona" : "personas"} con consentimiento para avisos de la beta.
          </p>
        </div>
        <button className="text-xs text-pine underline" onClick={copyCsv}>
          {copied ? "Copiado" : "Copiar CSV"}
        </button>
      </div>
      <div className="max-h-72 overflow-auto rounded-2xl border border-line bg-card">
        <table className="data-table text-left text-sm">
          <thead className="sticky top-0 bg-card text-ink/50">
            <tr>
              <th className="px-3 py-2">Persona</th>
              <th>Contacto</th>
              <th className="hidden sm:table-cell">Consentimiento</th>
              <th className="hidden sm:table-cell">Fecha</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => (
              <tr key={lead.id} className="border-t border-line">
                <td className="px-3 py-2 font-medium">{lead.displayName ?? "Sin nombre"}</td>
                <td className="px-3 py-2 text-xs text-ink/60">
                  {lead.phone ? <p>WA {lead.phone}</p> : null}
                  {lead.email ? <p className="truncate">{lead.email}</p> : null}
                </td>
                <td className="hidden px-3 py-2 text-xs sm:table-cell">
                  {lead.consentEmail ? "Email " : ""}
                  {lead.consentWhatsapp ? "WhatsApp" : ""}
                </td>
                <td className="hidden px-3 py-2 text-xs sm:table-cell">{mexicoDateTime(lead.createdAt)}</td>
              </tr>
            ))}
            {leads.length === 0 ? (
              <tr>
                <td className="px-3 py-4 text-ink/50" colSpan={4}>
                  Todavía no hay interesados.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type AdminReview = {
  id: string;
  itemId: string;
  itemName: string;
  itemSku: string;
  orderId: string;
  customerName: string;
  customerNickname: string | null;
  customerEmail: string | null;
  rating: number;
  comment: string;
  status: string;
  createdAt: string;
};

function ReviewsPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<AdminReview[]>([]);

  function load() {
    api<{ reviews: AdminReview[] }>("/api/admin/reviews")
      .then((data) => setRows(data.reviews))
      .catch((err: Error) => onError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function setStatus(id: string, status: "PUBLISHED" | "HIDDEN") {
    try {
      await api(`/api/admin/reviews/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
      toast.ok(status === "HIDDEN" ? "Reseña oculta" : "Reseña publicada");
      load();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("¿Eliminar esta reseña?")) return;
    try {
      await api(`/api/admin/reviews/${id}`, { method: "DELETE" });
      toast.ok("Reseña eliminada");
      load();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  return (
    <section className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-pine">Reseñas de productos</h2>
          <p className="text-xs text-ink/55">{rows.length} reseñas. Las ocultas no se muestran al público.</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-line bg-card px-4 py-6 text-sm text-ink/55">
          Todavía no hay reseñas.
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-line bg-card px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {row.itemName}{" "}
                    <span className="font-mono text-[11px] text-ink/45">{row.itemSku}</span>
                  </p>
                  <p className="text-xs text-ink/55">
                    {row.customerName}
                    {row.customerNickname ? ` (“${row.customerNickname}”)` : ""}
                    {row.customerEmail ? ` · ${row.customerEmail}` : ""} · {mexicoDateTime(row.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-copper">
                    {"★".repeat(row.rating)}
                    {"☆".repeat(5 - row.rating)}
                  </span>
                  <Badge tone={row.status === "PUBLISHED" ? "ok" : "mute"}>
                    {row.status === "PUBLISHED" ? "Publicada" : "Oculta"}
                  </Badge>
                </div>
              </div>
              {row.comment ? <p className="mt-2 text-sm text-ink/75">{row.comment}</p> : null}
              <div className="mt-2 flex gap-3 text-xs">
                <button
                  className="text-pine underline"
                  onClick={() => void setStatus(row.id, row.status === "PUBLISHED" ? "HIDDEN" : "PUBLISHED")}
                >
                  {row.status === "PUBLISHED" ? "Ocultar" : "Publicar"}
                </button>
                <button className="text-brick underline" onClick={() => void remove(row.id)}>
                  Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function shrinkPageLogo(file: File): Promise<string> {
  return shrinkJpeg(file, 480, 0.82, 120_000, "El logo de la página tiene que ser un JPEG de menos de 120 KB");
}

function shrinkLogo(file: File): Promise<string> {
  return shrinkJpeg(file, 160, 0.7, 18_000, "El logo tiene que ser un JPEG pequeño");
}

function shrinkJpeg(file: File, maxEdge: number, quality: number, maxBytes: number, heavy: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const longest = Math.max(image.width, image.height);
      const scale = Math.min(1, maxEdge / longest);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("No se pudo preparar el logo"));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("No se pudo preparar el logo"));
          return;
        }
        if (blob.size < 32 || blob.size > maxBytes) {
          reject(new Error(heavy));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const data = String(reader.result);
          const marker = data.indexOf(",");
          resolve(marker >= 0 ? data.slice(marker + 1) : data);
        };
        reader.onerror = () => reject(new Error("No se pudo leer el logo"));
        reader.readAsDataURL(blob);
      }, "image/jpeg", quality);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Esa imagen no se pudo leer. Usa JPG o PNG."));
    };
    image.src = url;
  });
}

function DataPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [word, setWord] = useState("");
  const [restoreWord, setRestoreWord] = useState("");
  const [backup, setBackup] = useState<{ name: string; items: number; body: unknown } | null>(null);
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    onError("");
    try {
      const response = await fetch("/api/admin/backup", { credentials: "include" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo bajar el respaldo");
      const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const match = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "");
      link.href = url;
      link.download = match?.[1] || "el-irlandes.json";
      link.click();
      URL.revokeObjectURL(url);
      toast.ok("Respaldo descargado");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo bajar el respaldo");
    } finally {
      setBusy(false);
    }
  }

  function chooseFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const body = JSON.parse(String(reader.result)) as { items?: unknown };
        if (!body || typeof body !== "object" || !Array.isArray(body.items)) throw new Error("Ese archivo no es un respaldo del puesto");
        setBackup({ name: file.name, items: body.items.length, body });
        setRestoreWord("");
        setRestoreOpen(true);
        onError("");
      } catch (err) {
        onError(err instanceof Error ? err.message : "Ese archivo no es un respaldo del puesto");
      }
    };
    reader.onerror = () => onError("No se pudo leer el archivo");
    reader.readAsText(file);
  }

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-sm font-semibold text-pine">Datos del puesto</h2>
      <p className="text-sm text-ink/70">
        Respaldo baja un archivo con el catálogo, las existencias, las compras, las ventas y los libros.
        Subir respaldo reemplaza eso en este puesto. Se quedan el personal, los clientes, las credenciales, el nombre, los logos y los nodos.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-xl bg-pine px-4 py-2 text-sm text-white" disabled={busy} onClick={() => void download()}>
          Respaldo
        </button>
        <button type="button" className="rounded-xl border border-pine px-4 py-2 text-sm text-pine" disabled={busy} onClick={() => fileRef.current?.click()}>
          Subir respaldo
        </button>
        <input
          ref={fileRef}
          className="hidden"
          type="file"
          accept="application/json,.json"
          onChange={(event) => {
            chooseFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <button type="button" className="rounded-xl border border-brick px-4 py-2 text-sm text-brick" disabled={busy} onClick={() => { setWord(""); setOpen(true); }}>
          Eliminar la base de datos
        </button>
      </div>
      {restoreOpen && backup ? (
        <Modal title="Subir respaldo" onClose={() => setRestoreOpen(false)}>
          <p className="text-sm text-ink/70">
            {backup.name} trae {backup.items} artículos. Sustituye el catálogo, las existencias, las compras, las ventas y los libros de este puesto. El personal, los clientes, las credenciales, el nombre, los logos y los nodos se quedan.
          </p>
          <label className="mt-3 block text-sm">
            Escribe CARGAR
            <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={restoreWord} onChange={(event) => setRestoreWord(event.target.value)} autoComplete="off" />
          </label>
          <button
            type="button"
            className="mt-3 rounded-xl bg-pine px-4 py-2 text-sm text-white"
            disabled={busy || restoreWord !== "CARGAR"}
            onClick={() => {
              setBusy(true);
              api("/api/admin/restore", { method: "POST", body: JSON.stringify({ confirm: restoreWord, backup: backup.body }) })
                .then(() => {
                  setRestoreOpen(false);
                  toast.ok("Respaldo cargado");
                  window.setTimeout(() => window.location.assign("/admin"), 600);
                })
                .catch((err: Error) => onError(err.message))
                .finally(() => setBusy(false));
            }}
          >
            Sí, cargar este respaldo
          </button>
        </Modal>
      ) : null}
      {open ? (
        <Modal title="Eliminar la base de datos" onClose={() => setOpen(false)}>
          <p className="text-sm text-ink/70">
            El puesto queda en cero: sin insumos, sin productos, sin compras, sin ventas y sin clientes. Esta acción no se deshace desde aquí. Baja un respaldo antes si lo vas a necesitar.
          </p>
          <label className="mt-3 block text-sm">
            Escribe BORRAR
            <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={word} onChange={(event) => setWord(event.target.value)} autoComplete="off" />
          </label>
          <button
            type="button"
            className="mt-3 rounded-xl bg-brick px-4 py-2 text-sm text-white"
            disabled={busy || word !== "BORRAR"}
            onClick={() => {
              setBusy(true);
              api("/api/admin/reset", { method: "POST", body: JSON.stringify({ confirm: word }) })
                .then(() => {
                  setOpen(false);
                  toast.ok("Los datos del puesto quedaron en cero");
                  window.setTimeout(() => window.location.assign("/admin"), 600);
                })
                .catch((err: Error) => onError(err.message))
                .finally(() => setBusy(false));
            }}
          >
            Sí, eliminar los datos
          </button>
        </Modal>
      ) : null}
    </section>
  );
}

function LocalPanel({ onError }: { onError: (message: string) => void }) {
  const { shop, setShop } = useShop();
  const toast = useToast();
  const [name, setName] = useState(shop.name);
  const [mark, setMark] = useState(shop.mark);
  const [transferClabe, setTransferClabe] = useState(shop.transferClabe || shop.transferClabeFormatted.replace(/\s/g, ""));
  const [transferBeneficiary, setTransferBeneficiary] = useState(shop.transferBeneficiary);
  const [acceptCard, setAcceptCard] = useState(shop.acceptCard);
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setName(shop.name);
    setMark(shop.mark);
    setTransferClabe(shop.transferClabe || shop.transferClabeFormatted.replace(/\s/g, ""));
    setTransferBeneficiary(shop.transferBeneficiary);
    setAcceptCard(shop.acceptCard);
  }, [shop]);

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-sm font-semibold text-pine">El local</h2>
      <p className="text-sm text-ink/70">Este nombre y este logo aparecen en la página, el menú y la entrada.</p>
      <label className="block text-sm">
        Nombre del local
        <input className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="flex items-center gap-3">
        <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-line bg-paper">
          {mark ? <img src={`data:image/jpeg;base64,${mark}`} alt="Logo de la página" className="h-full w-full object-cover" /> : <span className="px-1 text-center text-xs text-ink/50">Sin logo</span>}
        </div>
        <div className="flex gap-2">
          <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => fileRef.current?.click()}>Subir logo</button>
          <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => setMark("")}>Quitar</button>
        </div>
      </div>
      <input ref={fileRef} className="hidden" type="file" accept="image/*" onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        shrinkPageLogo(file).then((next) => {
          setMark(next);
          setNote("");
        }).catch((err: Error) => onError(err.message));
      }} />
      <hr className="border-line" />
      <h3 className="text-sm font-semibold text-pine">Cobro por transferencia</h3>
      <p className="text-sm text-ink/70">
        En caja, el QR abre una página para copiar la CLABE (no sustituye CoDi del banco).
      </p>
      <label className="block text-sm">
        Titular de la cuenta
        <input
          className="mt-1 w-full rounded-xl border border-line px-3 py-2"
          value={transferBeneficiary}
          maxLength={80}
          placeholder="Nombre del beneficiario"
          onChange={(event) => setTransferBeneficiary(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        CLABE interbancaria (18 dígitos)
        <input
          className="mt-1 w-full rounded-xl border border-line px-3 py-2 font-mono"
          value={transferClabe}
          inputMode="numeric"
          autoComplete="off"
          placeholder="002010077777777771"
          onChange={(event) => setTransferClabe(event.target.value.replace(/\D/g, "").slice(0, 18))}
        />
      </label>
      <label className="mt-2 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={acceptCard} onChange={(event) => setAcceptCard(event.target.checked)} />
        <span>
          Mostrar cobro con tarjeta en caja
          <span className="mt-0.5 block text-xs text-ink/55">Sin terminal integrada: el cobro real sigue en tu datáfono o banco.</span>
        </span>
      </label>
      <button type="button" className="rounded-xl bg-pine px-4 py-2 text-sm text-white" onClick={() => {
        api<Shop>("/api/shop", {
          method: "PUT",
          body: JSON.stringify({ name, mark, transferClabe, transferBeneficiary, acceptCard }),
        })
          .then((saved) => {
            setShop(saved);
            setNote("Datos del local y cobros quedaron guardados.");
            toast.ok("Local actualizado");
          })
          .catch((err: Error) => onError(err.message));
      }}>Guardar local</button>
      {note ? <p className="text-xs text-pine">{note}</p> : null}
    </section>
  );
}

type ShopSettingsRow = {
  id: string;
  closeTime: string;
  timeZone: string;
  notifyOpenShift: boolean;
  notifyChannel: string;
  maintenanceMode: boolean;
};

type SettingsResponse = {
  settings: ShopSettingsRow;
  instance: string;
  notifications: {
    channel: string;
    telegram: boolean;
    resend: boolean;
    stored: Record<SecretField, boolean>;
  };
  publicOrigin: string;
  pey: {
    configured: boolean;
    bankAccountId: string;
    stored: Record<SecretField, boolean>;
  };
};

type SecretField =
  | "telegramBotToken"
  | "telegramChatId"
  | "resendApiKey"
  | "resendFrom"
  | "resendTo"
  | "peyApiKey"
  | "peyWebhookSecret"
  | "peyBankAccountId"
  | "peySuccessUrl"
  | "peyBackUrl";

function SettingsPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const [settings, setSettings] = useState<ShopSettingsRow | null>(null);
  const [status, setStatus] = useState<SettingsResponse["notifications"] | null>(null);
  const [instance, setInstance] = useState("");
  const [closeTime, setCloseTime] = useState("21:00");
  const [timeZone, setTimeZone] = useState("America/Mexico_City");
  const [channel, setChannel] = useState("both");
  const [notifyOpenShift, setNotifyOpenShift] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookNote, setWebhookNote] = useState("");
  const [credentials, setCredentials] = useState({
    telegramBotToken: "",
    telegramChatId: "",
    resendApiKey: "",
    resendFrom: "",
    resendTo: "",
  });
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [armedMaintenance, setArmedMaintenance] = useState(false);

  function apply(data: SettingsResponse) {
    setSettings(data.settings);
    setStatus(data.notifications);
    setInstance(data.instance);
    setCloseTime(data.settings.closeTime);
    setTimeZone(data.settings.timeZone);
    setChannel(data.settings.notifyChannel);
    setNotifyOpenShift(data.settings.notifyOpenShift);
    setArmedMaintenance(false);
  }

  function load() {
    return api<SettingsResponse>("/api/settings").then(apply).catch((err: Error) => onError(err.message));
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSettings() {
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ closeTime, timeZone, notifyOpenShift, notifyChannel: channel }),
      });
      toast.ok("Ajustes guardados");
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleMaintenance() {
    const next = !settings?.maintenanceMode;
    setArmedMaintenance(false);
    try {
      await api("/api/settings", { method: "PATCH", body: JSON.stringify({ maintenanceMode: next }) });
      toast.ok(next ? "Mantenimiento activado" : "Mantenimiento apagado");
      await load();
    } catch (err) {
      onError((err as Error).message);
    }
  }

  async function testNotice() {
    setTesting(true);
    setTestResult("");
    try {
      const data = await api<{ result: { telegram: string; resend: string } }>("/api/settings/test-notification", {
        method: "POST",
      });
      const label = (value: string) =>
        value === "ok" ? "enviado" : value === "skipped" ? "omitido" : "error";
      setTestResult(`Telegram: ${label(data.result.telegram)} · Resend: ${label(data.result.resend)}`);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function activateTelegramButtons() {
    setWebhookBusy(true);
    setWebhookNote("");
    try {
      const data = await api<{ ok: boolean; url: string; description?: string }>(
        "/api/settings/telegram-webhook",
        { method: "POST" },
      );
      setWebhookNote(data.ok ? `Botones activos. Webhook: ${data.url}` : data.description ?? "No se pudo activar");
    } catch (err) {
      onError((err as Error).message);
      setWebhookNote((err as Error).message);
    } finally {
      setWebhookBusy(false);
    }
  }

  async function saveCredentials() {
    const payload: Record<string, string> = {};
    for (const [key, value] of Object.entries(credentials)) {
      if (value.trim()) payload[key] = value.trim();
    }
    if (!Object.keys(payload).length) {
      toast.ok("Escribe al menos una credencial");
      return;
    }
    setSavingCredentials(true);
    try {
      await api("/api/settings", { method: "PATCH", body: JSON.stringify(payload) });
      setCredentials({ telegramBotToken: "", telegramChatId: "", resendApiKey: "", resendFrom: "", resendTo: "" });
      toast.ok("Credenciales guardadas cifradas");
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSavingCredentials(false);
    }
  }

  async function clearCredentials() {
    setSavingCredentials(true);
    try {
      await api("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          telegramBotToken: null,
          telegramChatId: null,
          resendApiKey: null,
          resendFrom: null,
          resendTo: null,
        }),
      });
      toast.ok("Credenciales quitadas");
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSavingCredentials(false);
    }
  }

  const credentialFields = [
    { key: "telegramBotToken", label: "Token del bot de Telegram", placeholder: "123456:ABC…" },
    { key: "telegramChatId", label: "Chat ID de Telegram", placeholder: "-1001234567890" },
    { key: "resendApiKey", label: "API key de Resend", placeholder: "re_…" },
    { key: "resendFrom", label: "Remitente de Resend", placeholder: "Comida by Peranto <avisos@tudominio.com>" },
    { key: "resendTo", label: "Destinatarios de Resend", placeholder: "uno@tudominio.com,dos@tudominio.com" },
  ] as const;

  const maintenance = Boolean(settings?.maintenanceMode);

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-pine">Ajustes operativos</h2>
          <p className="mt-1 text-sm text-ink/70">
            Cierre del día, avisos y mantenimiento. Las claves de Telegram y Resend se escriben aquí y se guardan cifradas en la base; las dejamos vacías para conservar las ya guardadas.
          </p>
        </div>
        <Badge tone={maintenance ? "bad" : "ok"}>{maintenance ? "En mantenimiento" : "Operando"}</Badge>
      </div>

      {!settings || !status ? (
        <p className="text-sm text-ink/60">Cargando ajustes…</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">Hora de cierre</span>
              <input
                type="time"
                className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                value={closeTime}
                onChange={(event) => setCloseTime(event.target.value)}
              />
              <span className="mt-1 block text-xs text-ink/55">Después de esta hora el vigilante avisa si hay un turno abierto.</span>
            </label>
            <label className="block text-sm">
              <span className="font-medium">Zona horaria</span>
              <input
                className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                value={timeZone}
                onChange={(event) => setTimeZone(event.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium">Canal de avisos</span>
              <select
                className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
              >
                <option value="none">Sin avisos</option>
                <option value="telegram">Telegram</option>
                <option value="resend">Correo (Resend)</option>
                <option value="both">Telegram y correo</option>
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={notifyOpenShift}
                onChange={(event) => setNotifyOpenShift(event.target.checked)}
              />
              <span>
                Avisar turnos abiertos después del cierre
                <span className="mt-0.5 block text-xs text-ink/55">No cierra el turno: solo avisa cada hora mientras siga abierto.</span>
              </span>
            </label>
          </div>

          <div className="space-y-2 rounded-xl bg-paper/70 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status.telegram ? "ok" : "bad"}>Telegram</Badge>
              <span className="text-ink/70">
                {status.telegram ? "credenciales listas" : "sin token y chat id"}
              </span>
              <Button
                variant="secondary"
                onClick={() => void activateTelegramButtons()}
                disabled={webhookBusy || !status.telegram}
              >
                {webhookBusy ? "Activando…" : "Activar botones en Telegram"}
              </Button>
            </div>
            {webhookNote ? <p className="text-xs text-pine">{webhookNote}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status.resend ? "ok" : "bad"}>Resend</Badge>
              <span className="text-ink/70">
                {status.resend ? "credenciales listas" : "sin api key, remitente y destinatarios"}
              </span>
            </div>
            <p className="text-xs text-ink/55">
              Canal guardado: {status.channel}. Guarda el canal antes de probar el aviso. Instancia: {instance || "desconocida"}.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-line p-3">
            <div>
              <p className="text-sm font-medium">Claves de los avisos</p>
              <p className="mt-0.5 text-xs text-ink/55">
                Se guardan cifradas; el panel nunca muestra el valor guardado. Si ya hay valor, deja el campo vacío para conservarlo.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {credentialFields.map((field) => (
                <label key={field.key} className="block text-sm">
                  <span className="font-medium">{field.label}</span>
                  <input
                    type="password"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                    placeholder={status.stored[field.key] ? "Guardada — escribe otra para reemplazar" : field.placeholder}
                    value={credentials[field.key]}
                    onChange={(event) =>
                      setCredentials((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => void saveCredentials()} disabled={savingCredentials}>
                {savingCredentials ? "Guardando…" : "Guardar claves"}
              </Button>
              <Button variant="danger" onClick={() => void clearCredentials()} disabled={savingCredentials}>
                Quitar claves
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void saveSettings()} disabled={saving}>
              {saving ? "Guardando…" : "Guardar ajustes"}
            </Button>
            <Button variant="secondary" onClick={() => void testNotice()} disabled={testing}>
              {testing ? "Probando…" : "Probar aviso"}
            </Button>
            {testResult ? <p className="text-sm text-ink/70">{testResult}</p> : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <div>
              <p className="text-sm font-medium">{maintenance ? "Mantenimiento activo" : "Mantenimiento"}</p>
              <p className="mt-0.5 text-xs text-ink/55">
                Bloquea ventas, compras, producción, merma y cambios de catálogo. Permite login y apagar este modo.
              </p>
            </div>
            <ConfirmAction
              idleLabel={maintenance ? "Apagar mantenimiento" : "Activar mantenimiento"}
              confirmLabel={maintenance ? "Sí, apagar" : "Sí, activar"}
              armed={armedMaintenance}
              tone={maintenance ? "pine" : "brick"}
              onArm={() => setArmedMaintenance(true)}
              onConfirm={() => void toggleMaintenance()}
            />
          </div>
        </>
      )}
    </section>
  );
}

function PeyPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<SettingsResponse["pey"] | null>(null);
  const [publicOrigin, setPublicOrigin] = useState("");
  const [values, setValues] = useState({
    peyApiKey: "",
    peyWebhookSecret: "",
    peyBankAccountId: "",
    peySuccessUrl: "",
    peyBackUrl: "",
  });
  const [saving, setSaving] = useState(false);

  function load() {
    return api<SettingsResponse>("/api/settings")
      .then((data) => {
        setStatus(data.pey);
        setPublicOrigin(data.publicOrigin);
      })
      .catch((err: Error) => onError(err.message));
  }

  useEffect(() => {
    void load();
  }, []);

  async function save() {
    const payload: Record<string, string> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value.trim()) payload[key] = value.trim();
    }
    if (!Object.keys(payload).length) {
      toast.ok("Escribe al menos un valor");
      return;
    }
    setSaving(true);
    try {
      await api("/api/settings", { method: "PATCH", body: JSON.stringify(payload) });
      setValues({ peyApiKey: "", peyWebhookSecret: "", peyBankAccountId: "", peySuccessUrl: "", peyBackUrl: "" });
      toast.ok("Pey guardado");
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function clear() {
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          peyApiKey: null,
          peyWebhookSecret: null,
          peyBankAccountId: null,
          peySuccessUrl: null,
          peyBackUrl: null,
        }),
      });
      toast.ok("Pey desactivado");
      await load();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const fields = [
    { key: "peyApiKey", label: "API key de Pey", placeholder: "pey_…", secret: true },
    { key: "peyWebhookSecret", label: "Secreto del webhook", placeholder: "whsec_…", secret: true },
    { key: "peyBankAccountId", label: "ID de cuenta bancaria (opcional)", placeholder: "ULID de Pey", secret: false },
    { key: "peySuccessUrl", label: "URL al pagar (opcional)", placeholder: "https://…", secret: false },
    { key: "peyBackUrl", label: "URL al cancelar (opcional)", placeholder: "https://…", secret: false },
  ] as const;

  const webhookUrl = publicOrigin ? `${publicOrigin.replace(/\/$/, "")}/api/webhooks/pey` : "";

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-pine">Pey · CoDi</h2>
          <p className="mt-1 text-sm text-ink/70">
            QR CoDi y links de pago en caja. Las claves se guardan cifradas; los campos nunca muestran el valor guardado.
          </p>
        </div>
        <Badge tone={status?.configured ? "ok" : "bad"}>
          {status?.configured ? "Configurado" : "Sin configurar"}
        </Badge>
      </div>

      {!status ? (
        <p className="text-sm text-ink/60">Cargando Pey…</p>
      ) : (
        <>
          <div className="space-y-2 rounded-xl bg-paper/70 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status.stored.peyApiKey ? "ok" : "bad"}>API key</Badge>
              <Badge tone={status.stored.peyWebhookSecret ? "ok" : "bad"}>Webhook</Badge>
              <Badge tone={status.bankAccountId ? "ok" : "mute"}>Cuenta bancaria</Badge>
              <span className="text-ink/70">
                {status.bankAccountId ? "se enviará como bankAccountId" : "se usa la cuenta ligada a la API key"}
              </span>
            </div>
            {webhookUrl ? (
              <p className="text-xs text-ink/55">
                URL del webhook en el portal de Pey: <code className="rounded bg-card px-1">{webhookUrl}</code>
              </p>
            ) : null}
            <p className="text-xs text-ink/55">
              Sin URLs de retorno se usan <code>{publicOrigin}/?pey=success</code> y <code>{publicOrigin}/?pey=cancelled</code>.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((field) => (
              <label key={field.key} className="block text-sm">
                <span className="font-medium">{field.label}</span>
                <input
                  type={field.secret ? "password" : "text"}
                  autoComplete="off"
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                  placeholder={status.stored[field.key] ? "Guardado — escribe otro para reemplazar" : field.placeholder}
                  value={values[field.key]}
                  onChange={(event) =>
                    setValues((prev) => ({ ...prev, [field.key]: event.target.value }))
                  }
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void save()} disabled={saving}>
              {saving ? "Guardando…" : "Guardar Pey"}
            </Button>
            <Button variant="danger" onClick={() => void clear()} disabled={saving}>
              Desactivar Pey
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function isoToLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultPromoWindow() {
  const start = new Date();
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { startsAt: isoToLocalInput(start.toISOString()), endsAt: isoToLocalInput(end.toISOString()) };
}

function formatPromoWhen(iso: string) {
  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Mexico_City",
  }).format(new Date(iso));
}

type PromotionAdmin = {
  id: string;
  name: string;
  itemId: string;
  itemName: string;
  kind: "PERCENT" | "PRICE";
  discountBps: number;
  priceCents: number;
  startsAt: string;
  endsAt: string;
  active: boolean;
  live: boolean;
  preview?: { unitPriceCents: number; basePriceCents: number };
};

function PromotionsPanel({ onError }: { onError: (message: string) => void }) {
  const toast = useToast();
  const defaults = defaultPromoWindow();
  const [products, setProducts] = useState<{ id: string; name: string; priceCents: number }[]>([]);
  const [rows, setRows] = useState<PromotionAdmin[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [itemId, setItemId] = useState("");
  const [kind, setKind] = useState<"PERCENT" | "PRICE">("PERCENT");
  const [discountPct, setDiscountPct] = useState("10");
  const [pricePesos, setPricePesos] = useState("");
  const [startsAt, setStartsAt] = useState(defaults.startsAt);
  const [endsAt, setEndsAt] = useState(defaults.endsAt);
  const [active, setActive] = useState(true);

  async function load() {
    const [stock, promos] = await Promise.all([
      api<{ items: { id: string; name: string; kind: string; priceCents: number; active: boolean }[] }>("/api/items"),
      api<{ promotions: PromotionAdmin[] }>("/api/promotions"),
    ]);
    setProducts(stock.items.filter((item) => item.kind === "PRODUCTO" && item.active));
    setRows(promos.promotions);
    setItemId((current) => current || stock.items.find((item) => item.kind === "PRODUCTO")?.id || "");
  }

  useEffect(() => {
    load().catch((err: Error) => onError(err.message));
  }, [onError]);

  function resetForm() {
    setEditingId(null);
    setName("");
    const win = defaultPromoWindow();
    setStartsAt(win.startsAt);
    setEndsAt(win.endsAt);
    setKind("PERCENT");
    setDiscountPct("10");
    setPricePesos("");
    setActive(true);
  }

  function startEdit(row: PromotionAdmin) {
    setEditingId(row.id);
    setName(row.name);
    setItemId(row.itemId);
    setKind(row.kind);
    setDiscountPct(String(row.discountBps / 100));
    setPricePesos(row.kind === "PRICE" ? String((row.priceCents / 100).toFixed(2)) : "");
    setStartsAt(isoToLocalInput(row.startsAt));
    setEndsAt(isoToLocalInput(row.endsAt));
    setActive(row.active);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const body: Record<string, unknown> = {
      name,
      itemId,
      kind,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      active,
    };
    if (kind === "PERCENT") {
      body.discountBps = Math.round(Number(discountPct.replace(",", ".")) * 100);
    } else {
      body.priceCents = Math.round(Number(pricePesos.replace(",", ".")) * 100);
    }
    try {
      if (editingId) {
        await api(`/api/promotions/${editingId}`, { method: "PATCH", body: JSON.stringify(body) });
        toast.ok("Promoción actualizada");
      } else {
        await api("/api/promotions", { method: "POST", body: JSON.stringify(body) });
        toast.ok("Promoción creada");
      }
      resetForm();
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo guardar la promoción");
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-sm font-semibold text-pine">Promociones</h2>
      <p className="text-sm text-ink/70">
        Precio especial o descuento por producto. Solo aplican entre la fecha de inicio y fin que definas (hora de México).
      </p>
      <form className="grid gap-2 md:grid-cols-2" onSubmit={(event) => void save(event)}>
        <input className="rounded-xl border border-line px-3 py-2 md:col-span-2" placeholder="Nombre (ej. Semana del chef)" aria-label="Nombre de la promoción" value={name} onChange={(e) => setName(e.target.value)} required />
        <select className="rounded-xl border border-line px-3 py-2" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
          <option value="">Producto</option>
          {products.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {money(item.priceCents)}
            </option>
          ))}
        </select>
        <select className="rounded-xl border border-line px-3 py-2" value={kind} onChange={(e) => setKind(e.target.value as "PERCENT" | "PRICE")}>
          <option value="PERCENT">Descuento %</option>
          <option value="PRICE">Precio fijo</option>
        </select>
        {kind === "PERCENT" ? (
          <input className="rounded-xl border border-line px-3 py-2" placeholder="Descuento %" aria-label="Descuento porcentual" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
        ) : (
          <input className="rounded-xl border border-line px-3 py-2" placeholder="Precio promocional (pesos)" aria-label="Precio promocional en pesos" value={pricePesos} onChange={(e) => setPricePesos(e.target.value)} />
        )}
        <label className="text-sm">
          Empieza
          <input type="datetime-local" className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
        </label>
        <label className="text-sm">
          Termina
          <input type="datetime-local" className="mt-1 w-full rounded-xl border border-line px-3 py-2" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
        </label>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Activa (si está desmarcada no se aplica aunque esté en fechas)
        </label>
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <button type="submit" className="rounded-xl bg-pine px-4 py-2 text-white">
            {editingId ? "Guardar cambios" : "Crear promoción"}
          </button>
          {editingId ? (
            <button type="button" className="rounded-xl border border-line px-4 py-2" onClick={resetForm}>
              Cancelar edición
            </button>
          ) : null}
        </div>
      </form>
      <ul className="divide-y divide-line text-sm">
        {rows.length === 0 ? <li className="py-3 text-ink/60">No hay promociones. Crea una arriba.</li> : null}
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div>
              <p className="font-medium">{row.name}</p>
              <p className="text-ink/70">{row.itemName}</p>
              <p className="text-xs text-ink/50">
                {formatPromoWhen(row.startsAt)} → {formatPromoWhen(row.endsAt)}
              </p>
              <p className="mt-1 text-xs">
                <Badge tone={row.live ? "ok" : row.active ? "warn" : "bad"}>
                  {row.live ? "En curso" : row.active ? "Programada o vencida" : "Pausada"}
                </Badge>
                {row.preview ? (
                  <span className="ml-2 text-ink/60">
                    Cobro {money(row.preview.unitPriceCents)}
                    {row.preview.unitPriceCents < row.preview.basePriceCents ? ` (lista ${money(row.preview.basePriceCents)})` : ""}
                  </span>
                ) : null}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="text-pine underline" onClick={() => startEdit(row)}>
                Editar
              </button>
              <ConfirmAction
                idleLabel="Borrar"
                confirmLabel="¿Seguro?"
                armed={armedDelete === row.id}
                tone="brick"
                onArm={() => setArmedDelete(row.id)}
                onConfirm={() => {
                  setArmedDelete(null);
                  api(`/api/promotions/${row.id}`, { method: "DELETE" })
                    .then(() => { toast.ok("Promoción eliminada"); if (editingId === row.id) resetForm(); return load(); })
                    .catch((err: Error) => onError(err.message));
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function IssuerPanel({ onError }: { onError: (message: string) => void }) {
  const { shop } = useShop();
  const toast = useToast();
  const [nodes, setNodes] = useState<{ id: string; address: string; name: string }[]>([]);
  const [service, setService] = useState("");
  const [address, setAddress] = useState("");
  const [pas, setPas] = useState("");
  const [mxnz, setMxnz] = useState("");
  const [nodeName, setNodeName] = useState("El Irlandés");
  const [fullName, setFullName] = useState("");
  const [subjectDid, setSubjectDid] = useState("");
  const [nodeAddress, setNodeAddress] = useState("");
  const [issued, setIssued] = useState<{ link: string; jwt: string; note: string } | null>(null);
  const [brand, setBrand] = useState({ logo: "", ink: "#143126", accent: "#C4622D" });
  const [brandNote, setBrandNote] = useState("");
  const [program, setProgram] = useState({ starsPerPiece: "1", monthGoal: "8", rewardKind: "DISCOUNT", discountBps: "10", giftName: "Una papa de cortesía" });
  const logoInput = useRef<HTMLInputElement>(null);

  async function load() {
    const [desk, rules, mark] = await Promise.all([
      api<{ serviceDid: string; address: string; pas: string; mxnz: string; nodes: { id: string; address: string; name: string }[] }>("/api/issuer"),
      api<{ program: { starsPerPiece: number; monthGoal: number; rewardKind: string; discountBps: number; giftName: string } }>("/api/loyalty/program"),
      api<{ logo: string; ink: string; accent: string }>("/api/issuer/brand"),
    ]);
    setService(desk.serviceDid);
    setAddress(desk.address);
    setPas(desk.pas);
    setMxnz(desk.mxnz);
    setNodes(desk.nodes);
    setNodeAddress((current) => current || desk.nodes.find((node) => node.name === "El Irlandés")?.address || desk.nodes[0]?.address || "");
    setBrand({ logo: mark.logo, ink: mark.ink || "#143126", accent: mark.accent || "#C4622D" });
    setProgram({
      starsPerPiece: String(rules.program.starsPerPiece),
      monthGoal: String(rules.program.monthGoal),
      rewardKind: rules.program.rewardKind,
      discountBps: String(rules.program.discountBps / 100),
      giftName: rules.program.giftName,
    });
  }

  useEffect(() => {
    load().catch((err: Error) => onError(err.message));
  }, [onError]);

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-card p-4">
      <h2 className="text-sm font-semibold text-pine">Emisor y lealtad</h2>
      <p className="text-sm text-ink/70">El nodo lo publica el atestador del well-known. El logo y los colores de aquí entran en las próximas credenciales.</p>
      <div className="rounded-2xl border border-line bg-paper p-3 text-sm">
        <p className="font-medium">Atestador</p>
        <p className="mt-1 text-xs text-ink/60">Cuenta</p>
        <CopyId value={service || null} empty="Sin llave de servicio" />
        <p className="mt-2 text-xs text-ink/60">Dirección</p>
        <CopyId value={address || null} empty="Sin dirección" />
        <div className="mt-2 flex gap-4">
          <p><span className="text-ink/60">PAS</span> {pas || "—"}</p>
          <p><span className="text-ink/60">MXNZ</span> {mxnz || "—"}</p>
        </div>
        {pas === "0" ? <p className="mt-2 text-xs text-ink/60">Sin PAS no se puede publicar otro nodo. Los que ya existen están abajo.</p> : null}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        api("/api/issuer/nodes", { method: "POST", body: JSON.stringify({ name: nodeName }) })
          .then(() => { toast.ok("Nodo publicado"); return load(); })
          .catch((err: Error) => onError(err.message));
      }}>
        <input className="rounded-xl border border-line px-3 py-2" value={nodeName} onChange={(e) => setNodeName(e.target.value)} />
        <button className="rounded-xl bg-pine px-4 py-2 text-white">Crear nodo</button>
      </form>
      <ul className="space-y-1 text-sm">
        {nodes.map((node) => (
          <li key={node.id} className="flex flex-wrap items-center gap-2">
            <span>{node.name}</span>
            <CopyId value={node.address} />
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line p-3">
          <p className="text-sm font-medium">Logo de la credencial</p>
          <div className="mt-2 flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-line bg-paper">
            {brand.logo ? <img src={`data:image/jpeg;base64,${brand.logo}`} alt="Logo de la credencial" className="h-full w-full object-cover" /> : <span className="text-xs text-ink/50">Sin logo</span>}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => logoInput.current?.click()}>Subir logo</button>
            <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => setBrand((current) => ({ ...current, logo: "" }))}>Quitar</button>
          </div>
          <input ref={logoInput} className="hidden" type="file" accept="image/*" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            shrinkLogo(file).then((logo) => {
              setBrand((current) => ({ ...current, logo }));
              setBrandNote("");
            }).catch((err: Error) => onError(err.message));
          }} />
        </div>
        <div className="rounded-2xl border border-line p-3">
          <p className="text-sm font-medium">Colores</p>
          <div className="mt-2 flex gap-3">
            <label className="text-xs text-ink/70">Tarjeta
              <input className="mt-1 block h-10 w-16" type="color" value={brand.ink.toLowerCase()} onChange={(event) => setBrand((current) => ({ ...current, ink: event.target.value }))} />
            </label>
            <label className="text-xs text-ink/70">Detalle
              <input className="mt-1 block h-10 w-16" type="color" value={brand.accent.toLowerCase()} onChange={(event) => setBrand((current) => ({ ...current, accent: event.target.value }))} />
            </label>
            <span className="h-10 flex-1 self-end rounded-xl" style={{ background: `linear-gradient(135deg, ${brand.ink}, ${brand.accent})` }} />
          </div>
          <button type="button" className="mt-3 rounded-xl bg-pine px-4 py-2 text-sm text-white" onClick={() => {
            api("/api/issuer/brand", { method: "PUT", body: JSON.stringify(brand) })
              .then(() => { setBrandNote("Logo y colores guardados. Las próximas credenciales los llevan."); toast.ok("Marca de la credencial guardada"); })
              .catch((err: Error) => onError(err.message));
          }}>Guardar marca</button>
          {brandNote ? <p className="mt-2 text-xs text-pine">{brandNote}</p> : null}
        </div>
      </div>
      <form className="grid gap-2 md:grid-cols-2" onSubmit={(event) => {
        event.preventDefault();
        api<{ link: string; jwt: string; note: string }>("/api/issuer/credentials", {
          method: "POST",
          body: JSON.stringify({ fullName, subjectDid, nodeAddress }),
        }).then((issued) => { setIssued(issued); toast.ok("Credencial emitida"); }).catch((err: Error) => onError(err.message));
      }}>
        <input className="rounded-xl border border-line px-3 py-2" placeholder="Nombre del cliente" aria-label="Nombre del cliente" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <input className="rounded-xl border border-line px-3 py-2" placeholder="did:peranto:paseo:0x…" aria-label="DID del cliente" value={subjectDid} onChange={(e) => setSubjectDid(e.target.value)} />
        <select className="rounded-xl border border-line px-3 py-2" value={nodeAddress} onChange={(e) => setNodeAddress(e.target.value)}>
          <option value="">Sin nodo</option>
          {nodes.map((node) => <option key={node.id} value={node.address}>{node.name} · {shortId(node.address)}</option>)}
        </select>
        <button type="button" className="rounded-xl border border-line px-3 py-2" onClick={() => {
          holderDid("paseo").then(setSubjectDid).catch((err: Error) => onError(err.message));
        }}>Leer DID de Aura</button>
        <Button type="submit" variant="accent" className="md:col-span-2">Emitir credencial</Button>
      </form>
      {issued ? (
        <div className="text-sm">
          <p>{issued.note}</p>
          <button className="mt-2 underline" onClick={() => void saveCredential(issued.jwt, shop.name).catch((err: Error) => onError(err.message))}>Guardar en Aura</button>
        </div>
      ) : null}
      <form
        className="space-y-3 border-t border-line pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          api("/api/loyalty/program", {
            method: "PUT",
            body: JSON.stringify({
              starsPerPiece: Number(program.starsPerPiece),
              monthGoal: Number(program.monthGoal),
              rewardKind: program.rewardKind,
              discountBps: Math.round(Number(program.discountBps) * 100),
              giftName: program.giftName,
            }),
          })
            .then(() => {
              toast.ok("Lealtad guardada");
              return load();
            })
            .catch((err: Error) => onError(err.message));
        }}
      >
        <div>
          <h3 className="text-sm font-semibold text-pine">Programa de lealtad</h3>
          <p className="mt-1 text-sm text-ink/70">
            En caja, si identificas al cliente con su DID, cada pieza vendida suma estrellas en el mes (Ciudad de México).
            Cuando llega a la meta, en esa misma compra se aplica el premio (solo una vez por mes).
          </p>
        </div>
        <label className="block text-sm">
          <span className="font-medium">Estrellas por papa</span>
          <input
            className="mt-1 w-full rounded-xl border border-line px-3 py-2"
            inputMode="numeric"
            value={program.starsPerPiece}
            onChange={(e) => setProgram({ ...program, starsPerPiece: e.target.value })}
          />
          <span className="mt-1 block text-xs text-ink/55">Cuántas estrellas gana por cada pieza en el ticket.</span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Meta del mes</span>
          <input
            className="mt-1 w-full rounded-xl border border-line px-3 py-2"
            inputMode="numeric"
            value={program.monthGoal}
            onChange={(e) => setProgram({ ...program, monthGoal: e.target.value })}
          />
          <span className="mt-1 block text-xs text-ink/55">
            Estrellas que debe juntar en el mes para activar el premio (ej. 8 → como en la tarjeta del menú).
          </span>
        </label>
        <label className="block text-sm">
          <span className="font-medium">Tipo de premio</span>
          <select
            className="mt-1 w-full rounded-xl border border-line px-3 py-2"
            value={program.rewardKind}
            onChange={(e) => setProgram({ ...program, rewardKind: e.target.value })}
          >
            <option value="DISCOUNT">Descuento en esa compra</option>
            <option value="GIFT">Regalo (producto de cortesía)</option>
          </select>
        </label>
        {program.rewardKind === "DISCOUNT" ? (
          <label className="block text-sm">
            <span className="font-medium">Descuento (%)</span>
            <input
              className="mt-1 w-full rounded-xl border border-line px-3 py-2"
              inputMode="decimal"
              value={program.discountBps}
              onChange={(e) => setProgram({ ...program, discountBps: e.target.value })}
            />
            <span className="mt-1 block text-xs text-ink/55">
              Porcentaje sobre el total de la compra donde alcanza la meta (10 = diez por ciento).
            </span>
          </label>
        ) : (
          <label className="block text-sm">
            <span className="font-medium">Nombre del regalo</span>
            <input
              className="mt-1 w-full rounded-xl border border-line px-3 py-2"
              value={program.giftName}
              onChange={(e) => setProgram({ ...program, giftName: e.target.value })}
            />
            <span className="mt-1 block text-xs text-ink/55">Texto que ve el cliente y el cajero al canjear.</span>
          </label>
        )}
        <button type="submit" className="w-full rounded-xl border border-pine bg-paper px-3 py-2.5 font-medium text-pine">
          Guardar lealtad
        </button>
      </form>
    </section>
  );
}

const PERM: Record<string, string> = {
  "menu.read": "Ver el menú",
  "tablero.read": "Ver tablero",
  "inventory.read": "Ver existencias",
  "pos.read": "Ver caja",
  "pos.sell": "Cobrar",
  "sales.read": "Ver ventas",
  "pos.void": "Cancelar ventas",
  "shift.manage": "Abrir y cerrar turno",
  "production.run": "Producir",
  "waste.record": "Registrar merma",
  "purchases.manage": "Comprar insumos",
  "purchases.read": "Ver compras",
  "catalog.manage": "Editar catálogo",
  "catalog.read": "Ver catálogo",
  "ledger.read": "Ver libros",
  "ledger.post": "Hacer asientos",
  "reports.profit": "Ver ganancias",
  "users.manage": "Administrar personas",
  "users.read": "Ver personas",
  "audit.read": "Ver auditoría",
  "orders.settings.read": "Ver configuración de pedidos",
};

export function AdminPage() {
  const toast = useToast();
  const { actor, refresh } = useSession();
  const [users, setUsers] = useState<{ id: string; displayName: string; email: string | null; role: string; status: string; did: string | null }[]>([]);
  const [matrix, setMatrix] = useState<{ permission: string; roles: string[] }[]>([]);
  const [name, setName] = useState("");
  const [newDid, setNewDid] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("CAJERO");
  const [network, setNetwork] = useState("paseo");
  const [error, setError] = useState("");
  const [linked, setLinked] = useState("");
  const [tab, setTab] = useState("personal");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRole, setEditingRole] = useState("CAJERO");
  const [armedStatus, setArmedStatus] = useState(false);
  const roleName: Record<string, string> = {
    ADMIN: "Administración",
    CONTADOR: "Contabilidad",
    OPERADOR: "Horno",
    CAJERO: "Caja",
    PEDIDOS: "Pedidos",
    REPARTIDOR: "Repartidor",
    AUDITOR: "Auditoría",
    CLIENTE: "Cliente",
  };
  const editing = users.find((user) => user.id === editingId) ?? null;

  useEffect(() => {
    setArmedStatus(false);
    if (editing) setEditingRole(editing.role);
  }, [editing]);

  const editingPermissions = useMemo(() => {
    if (!editingRole) return [];
    return matrix
      .filter((row) => row.roles.includes(editingRole))
      .map((row) => PERM[row.permission] ?? row.permission);
  }, [editingRole, matrix]);

  async function load() {
    const [people, perms] = await Promise.all([
      api<{ users: typeof users }>("/api/users"),
      api<{ matrix: typeof matrix }>("/api/permissions"),
    ]);
    setUsers(people.users);
    setMatrix(perms.matrix);
  }

  useEffect(() => {
    load().catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="space-y-3">
      <PageHeader title="Administración" subtitle="Personal, catálogo, clientes y configuración del puesto." />
      <Segmented
        options={[
          { id: "personal", label: "Personal" },
          { id: "catalogo", label: "Catálogo" },
          { id: "clientes", label: "Clientes" },
          { id: "resenas", label: "Reseñas" },
          { id: "config", label: "Configuración" },
        ]}
        value={tab}
        onChange={setTab}
      />
      <Banner error={error} />
      {tab === "personal" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-card px-3 py-2">
            <p className="text-sm text-ink/70">Cambia la contraseña de tu propia cuenta de administración.</p>
            <Link className="text-sm font-semibold text-pine underline" to="/cambiar-contrasena">
              Cambiar mi contraseña
            </Link>
          </div>
          <p className="text-sm text-ink/60">
            Lo elegante: alta con <strong>DID vinculado</strong> y entrada por Aura. Correo y contraseña son opcionales (rescate).
          </p>
          <form
            className="grid gap-2 rounded-2xl border border-line bg-card p-3 sm:grid-cols-2 lg:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault();
              api("/api/users", {
                method: "POST",
                body: JSON.stringify({
                  displayName: name,
                  did: newDid.trim() || undefined,
                  email: email.trim() || undefined,
                  password: password.trim() || undefined,
                  role,
                }),
              })
                .then(() => {
                  setName("");
                  setNewDid("");
                  setEmail("");
                  setPassword("");
                  toast.ok("Persona creada");
                  return load();
                })
                .catch((err: Error) => setError(err.message));
            }}
          >
            <input className="rounded-xl border border-line px-3 py-2" placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
            <input
              className="rounded-xl border border-line px-3 py-2 font-mono text-sm"
              placeholder="did:peranto:paseo:0x…"
              value={newDid}
              onChange={(e) => setNewDid(e.target.value)}
            />
            <select className="rounded-xl border border-line px-3 py-2" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="CAJERO">Caja</option>
              <option value="OPERADOR">Horno</option>
              <option value="PEDIDOS">Pedidos</option>
              <option value="REPARTIDOR">Repartidor</option>
              <option value="AUDITOR">Auditoría</option>
              <option value="CONTADOR">Contabilidad</option>
              <option value="ADMIN">Administración</option>
            </select>
            <input className="rounded-xl border border-line px-3 py-2 sm:col-span-2" placeholder="Correo (opcional)" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="rounded-xl border border-line px-3 py-2" placeholder="Contraseña (opcional)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="rounded-xl border border-pine px-3 py-2 sm:col-span-3 lg:col-span-1">Crear persona</button>
          </form>
          <div className="max-h-[calc(100dvh-18rem)] overflow-auto rounded-2xl border border-line bg-card">
            <table className="data-table text-left text-sm">
              <thead className="sticky top-0 bg-card text-ink/50">
                <tr>
                  <th className="px-3 py-2">Persona</th>
                  <th>Puesto</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-t border-line">
                    <td className="px-3 py-2">
                      <p className="font-medium">{user.displayName}</p>
                      <p className="text-xs text-ink/50">{user.email || "Sin correo"}</p>
                      <CopyId value={user.did} empty="Sin DID" />
                    </td>
                    <td>{roleName[user.role] ?? user.role}</td>
                    <td><Badge tone={user.status === "ACTIVE" ? "ok" : "bad"}>{user.status === "ACTIVE" ? "Activo" : "Suspendido"}</Badge></td>
                    <td className="num pr-3">
                      <button className="text-sm underline" onClick={() => setEditingId(user.id)}>Editar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editing ? (
            <Sheet title={editing.displayName} onClose={() => setEditingId(null)}>
              <p className="text-sm text-ink/70">{editing.email || "Sin correo"}</p>
              <label className="mt-3 block text-sm">
                Puesto (rol)
                <select
                  className="mt-1 w-full rounded-xl border border-line px-3 py-2"
                  value={editingRole}
                  onChange={(e) => setEditingRole(e.target.value)}
                >
                  <option value="CAJERO">Caja</option>
                  <option value="OPERADOR">Horno</option>
                  <option value="PEDIDOS">Pedidos</option>
                  <option value="REPARTIDOR">Repartidor</option>
                  <option value="AUDITOR">Auditoría</option>
                  <option value="CONTADOR">Contabilidad</option>
                  <option value="ADMIN">Administración</option>
                </select>
              </label>
              {editingPermissions.length > 0 ? (
                <ul className="mt-2 max-h-32 overflow-y-auto rounded-xl bg-paper px-3 py-2 text-xs text-ink/70">
                  {editingPermissions.map((label) => (
                    <li key={label}>· {label}</li>
                  ))}
                </ul>
              ) : null}
              <Button
                className="mt-2 w-full"
                disabled={editingRole === editing.role}
                onClick={() => {
                  api(`/api/users/${editing.id}`, { method: "PATCH", body: JSON.stringify({ role: editingRole }) })
                    .then(() => {
                      toast.ok("Puesto actualizado");
                      if (editing.id === actor?.id) void refresh();
                      return load();
                    })
                    .catch((err: Error) => setError(err.message));
                }}
              >
                Guardar puesto
              </Button>
              <p className="mt-2"><Badge tone={editing.status === "ACTIVE" ? "ok" : "bad"}>{editing.status === "ACTIVE" ? "Activo" : "Suspendido"}</Badge></p>
              <p className="mt-2"><CopyId value={editing.did} empty="Sin DID" /></p>
              <div className="mt-3">
                <ConfirmAction
                  idleLabel={editing.status === "ACTIVE" ? "Suspender" : "Reactivar"}
                  confirmLabel="¿Seguro?"
                  armed={armedStatus}
                  tone={editing.status === "ACTIVE" ? "brick" : "pine"}
                  onArm={() => setArmedStatus(true)}
                  onConfirm={() => {
                    setArmedStatus(false);
                    api(`/api/users/${editing.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ status: editing.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" }),
                    }).then(() => { toast.ok(editing.status === "ACTIVE" ? "Cuenta suspendida" : "Cuenta reactivada"); return load(); }).catch((err: Error) => setError(err.message));
                  }}
                />
              </div>
              <AccountActions
                id={editing.id}
                did={editing.did}
                self={editing.id === actor?.id}
                onChanged={() => {
                  if (editing.id === actor?.id) void refresh();
                  return load();
                }}
                onDeleted={() => { setEditingId(null); return load(); }}
                onError={setError}
              />
            </Sheet>
          ) : null}
          <p className="text-sm text-ink/60">
            Los permisos los define el sistema por puesto; aquí asignas el rol de cada persona. Solo administración puede gestionar personal.
          </p>
          <div className="max-h-48 overflow-auto rounded-2xl border border-line bg-card">
            <table className="data-table text-left text-sm">
              <thead className="sticky top-0 bg-card text-ink/50">
                <tr>
                  <th className="px-3 py-2">Permiso</th>
                  <th>Puestos</th>
                </tr>
              </thead>
              <tbody>
                {matrix.map((row) => (
                  <tr key={row.permission} className="border-t border-line">
                    <td className="px-3 py-2">{PERM[row.permission] ?? row.permission}</td>
                    <td>{row.roles.map((roleId) => roleName[roleId] ?? roleId).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {tab === "catalogo" ? (
        <>
          <PromotionsPanel onError={setError} />
          <CatalogBoard onError={setError} />
        </>
      ) : null}
      {tab === "clientes" ? (
        <div className="space-y-4">
          <CrmPanel onError={setError} />
          <BetaPanel onError={setError} />
        </div>
      ) : null}
      {tab === "resenas" ? <ReviewsPanel onError={setError} /> : null}
      {tab === "config" ? (
        <>
          <SettingsPanel onError={setError} />
          <PeyPanel onError={setError} />
          <LocalPanel onError={setError} />
          <DataPanel onError={setError} />
          <IssuerPanel onError={setError} />
          <section className="rounded-2xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold text-pine">Vincular mi DID</h2>
        <p className="mt-1 text-sm text-ink/70">Firma un reto con la llave controladora de did:peranto. El permiso sigue viviendo aquí.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <select className="rounded-xl border border-line px-3 py-2" value={network} onChange={(e) => setNetwork(e.target.value)}>
            <option value="paseo">paseo</option>
            <option value="hardhat">hardhat</option>
            <option value="localhost">localhost</option>
          </select>
          <button className="rounded-xl bg-pine px-4 py-2 text-white" onClick={() => {
            signDid("link", network)
              .then((proof) => api<{ did: string }>("/api/auth/did/link", { method: "POST", body: JSON.stringify(proof) }))
              .then(async (result) => {
                setLinked(result.did);
                toast.ok("DID vinculado");
                await refresh();
              })
              .catch((err: Error) => setError(err.message));
          }}>Firmar y vincular</button>
        </div>
        <p className="mt-2"><CopyId value={linked || actor?.did || null} empty="Todavía sin vincular" /></p>
          </section>
        </>
      ) : null}
    </div>
  );
}
