import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { PageHeader } from "./components";
import { money, pesosToCents } from "./format";
import { useToast } from "./toast";
import { Banner } from "./ui";

type Service = {
  id: string;
  name: string;
  depositPct: number;
  kitchenPayment: string | null;
  paymentHoldMinutes: number;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  pickupMinOrderCents: number;
  deliveryMinOrderCents: number;
  deliveryFeeCents: number;
  freeDeliveryAboveCents: number;
  pickupSlotMinutes: number;
  pickupSlotCapacity: number;
  deliverySlotMinutes: number;
  deliverySlotCapacity: number;
  leadTimeMinutes: number;
  maxDaysAhead: number;
  active: boolean;
};

type Rule = {
  id?: string;
  serviceType: string;
  actor: string;
  priority: number;
  minMinutes: number | null;
  maxMinutes: number | null;
  minDaysBefore: number | null;
  maxDaysBefore: number | null;
  kitchenStarted: boolean | null;
  penaltyPct: number;
  refundPct: number;
  label: string;
  active: boolean;
};

type Config = {
  services: Service[];
  rules: Rule[];
  settings: { enabled: boolean; soundEnabled: boolean; peyFeeCents: number; maxActive: number; maxPerDay: number };
};

function Field({
  label,
  value,
  onChange,
  suffix,
  type = "number",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  type?: "number" | "text";
}) {
  return (
    <label className="block text-xs font-medium text-ink/60">
      {label}
      <div className="mt-1 flex items-center gap-1 rounded-xl border border-line bg-card px-3 py-2">
        <input
          className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none"
          inputMode={type === "number" ? "decimal" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {suffix ? <span className="text-xs text-ink/45">{suffix}</span> : null}
      </div>
    </label>
  );
}

export function PedidosConfigPage() {
  const toast = useToast();
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Config>("/api/orders/config")
      .then(setConfig)
      .catch((err: Error) => setError(err.message));
  }, []);

  function patchService(id: string, patch: Partial<Service>) {
    setConfig((current) =>
      current
        ? { ...current, services: current.services.map((row) => (row.id === id ? { ...row, ...patch } : row)) }
        : current,
    );
  }

  function patchRule(index: number, patch: Partial<Rule>) {
    setConfig((current) =>
      current
        ? { ...current, rules: current.rules.map((row, i) => (i === index ? { ...row, ...patch } : row)) }
        : current,
    );
  }

  async function save() {
    if (!config) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/orders/config", {
        method: "PUT",
        body: JSON.stringify({
          settings: config.settings,
          services: config.services.map((row) => ({
            ...row,
            pickupMinOrderCents: row.pickupMinOrderCents,
            deliveryMinOrderCents: row.deliveryMinOrderCents,
            deliveryFeeCents: row.deliveryFeeCents,
            freeDeliveryAboveCents: row.freeDeliveryAboveCents,
          })),
          rules: config.rules.map((row) => ({ ...row, id: undefined })),
        }),
      });
      toast.ok("Configuración guardada");
      const next = await api<Config>("/api/orders/config");
      setConfig(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar";
      setError(message);
      toast.bad(message);
    } finally {
      setBusy(false);
    }
  }

  if (!config) {
    return (
      <div className="space-y-3">
        <PageHeader title="Configuración de pedidos" />
        <Banner error={error} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <PageHeader
        title="Configuración de pedidos"
        subtitle="Reglas del negocio, servicios y cancelación"
        action={<Link className="rounded-xl border border-line px-3 py-2 text-sm" to="/pedidos">Volver a pedidos</Link>}
      />
      <Banner error={error} />

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <h2 className="text-sm font-bold text-ink">General</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={config.settings.enabled}
              onChange={(event) =>
                setConfig({ ...config, settings: { ...config.settings, enabled: event.target.checked } })
              }
            />
            Pedidos en línea activos
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={config.settings.soundEnabled}
              onChange={(event) =>
                setConfig({ ...config, settings: { ...config.settings, soundEnabled: event.target.checked } })
              }
            />
            Sonido en la app
          </label>
          <Field
            label="Comisión PEY por cargo"
            value={(config.settings.peyFeeCents / 100).toFixed(2)}
            suffix="MXN"
            onChange={(value) =>
              setConfig({ ...config, settings: { ...config.settings, peyFeeCents: pesosToCents(value) } })
            }
          />
          <Field
            label="Máximo de pedidos activos"
            value={String(config.settings.maxActive)}
            onChange={(value) =>
              setConfig({ ...config, settings: { ...config.settings, maxActive: Number(value) || 1 } })
            }
          />
          <Field
            label="Máximo de pedidos por día"
            value={String(config.settings.maxPerDay)}
            onChange={(value) =>
              setConfig({ ...config, settings: { ...config.settings, maxPerDay: Number(value) || 1 } })
            }
          />
        </div>
      </section>

      {config.services.map((service) => (
        <section key={service.id} className="rounded-2xl border border-line bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">{service.name}</h2>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={service.active}
                onChange={(event) => patchService(service.id, { active: event.target.checked })}
              />
              Activo
            </label>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="Anticipo"
              value={String(service.depositPct)}
              suffix="%"
              onChange={(value) => patchService(service.id, { depositPct: Number(value) || 0 })}
            />
            <label className="block text-xs font-medium text-ink/60">
              Pago para pasar a cocina
              <select
                className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink"
                value={service.kitchenPayment ?? (service.depositPct > 0 ? "DEPOSIT" : "FULL")}
                onChange={(event) => patchService(service.id, { kitchenPayment: event.target.value })}
              >
                <option value="FULL">Total pagado</option>
                <option value="DEPOSIT">Anticipo pagado</option>
                <option value="NONE">Sin pago previo</option>
              </select>
            </label>
            <Field
              label="Reservar la hora por"
              value={String(service.paymentHoldMinutes ?? 5)}
              suffix="min"
              onChange={(value) => patchService(service.id, { paymentHoldMinutes: Number(value) || 5 })}
            />
            <Field
              label="Mínimo pickup"
              value={(service.pickupMinOrderCents / 100).toFixed(2)}
              suffix="MXN"
              onChange={(value) => patchService(service.id, { pickupMinOrderCents: pesosToCents(value) })}
            />
            <Field
              label="Mínimo delivery"
              value={(service.deliveryMinOrderCents / 100).toFixed(2)}
              suffix="MXN"
              onChange={(value) => patchService(service.id, { deliveryMinOrderCents: pesosToCents(value) })}
            />
            <Field
              label="Envío"
              value={(service.deliveryFeeCents / 100).toFixed(2)}
              suffix="MXN"
              onChange={(value) => patchService(service.id, { deliveryFeeCents: pesosToCents(value) })}
            />
            <Field
              label="Envío gratis desde"
              value={(service.freeDeliveryAboveCents / 100).toFixed(2)}
              suffix="MXN"
              onChange={(value) => patchService(service.id, { freeDeliveryAboveCents: pesosToCents(value) })}
            />
            <Field
              label="Lead time"
              value={String(service.leadTimeMinutes)}
              suffix="min"
              onChange={(value) => patchService(service.id, { leadTimeMinutes: Number(value) || 0 })}
            />
            <Field
              label="Días hacia adelante"
              value={String(service.maxDaysAhead)}
              suffix="días"
              onChange={(value) => patchService(service.id, { maxDaysAhead: Number(value) || 1 })}
            />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={service.pickupEnabled}
                  onChange={(event) => patchService(service.id, { pickupEnabled: event.target.checked })}
                />
                Pickup
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={service.deliveryEnabled}
                  onChange={(event) => patchService(service.id, { deliveryEnabled: event.target.checked })}
                />
                Delivery
              </label>
            </div>
          </div>
        </section>
      ))}

      <section className="rounded-2xl border border-line bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">Reglas de cancelación</h2>
            <p className="mt-0.5 text-xs text-ink/55">La primera regla que coincide aplica. Se evalúan por prioridad.</p>
          </div>
          <button
            type="button"
            className="rounded-xl border border-pine px-3 py-1.5 text-xs font-semibold text-pine"
            onClick={() =>
              setConfig({
                ...config,
                rules: [
                  ...config.rules,
                  {
                    serviceType: "ALL",
                    actor: "CUSTOMER",
                    priority: 50,
                    minMinutes: 5,
                    maxMinutes: null,
                    minDaysBefore: null,
                    maxDaysBefore: null,
                    kitchenStarted: true,
                    penaltyPct: 50,
                    refundPct: 50,
                    label: "Nueva regla",
                    active: true,
                  },
                ],
              })
            }
          >
            Agregar regla
          </button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs">
            <thead>
              <tr className="text-left text-ink/50">
                <th className="pb-1 font-medium">Regla</th>
                <th className="pb-1 font-medium">Servicio</th>
                <th className="pb-1 font-medium">Actor</th>
                <th className="pb-1 font-medium">Prioridad</th>
                <th className="pb-1 font-medium">Min</th>
                <th className="pb-1 font-medium">Máx</th>
                <th className="pb-1 font-medium">Cocina</th>
                <th className="pb-1 font-medium">Penalización</th>
                <th className="pb-1 font-medium">Activa</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {config.rules.map((rule, index) => (
                <tr key={`${rule.id ?? "new"}-${index}`} className="border-t border-line/70">
                  <td className="py-1.5 pr-2">
                    <input
                      className="w-36 rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.label}
                      onChange={(event) => patchRule(index, { label: event.target.value })}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <select
                      className="rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.serviceType}
                      onChange={(event) => patchRule(index, { serviceType: event.target.value })}
                    >
                      <option value="ALL">Todos</option>
                      <option value="NORMAL">Normal</option>
                      <option value="EVENT">Evento</option>
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <select
                      className="rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.actor}
                      onChange={(event) => patchRule(index, { actor: event.target.value })}
                    >
                      <option value="CUSTOMER">Cliente</option>
                      <option value="ADMIN">Admin</option>
                      <option value="OPERATOR">Operador</option>
                      <option value="SYSTEM">Sistema</option>
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      className="w-16 rounded-lg border border-line bg-card px-2 py-1"
                      value={String(rule.priority)}
                      onChange={(event) => patchRule(index, { priority: Number(event.target.value) || 0 })}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      className="w-16 rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.minMinutes ?? ""}
                      onChange={(event) =>
                        patchRule(index, { minMinutes: event.target.value === "" ? null : Number(event.target.value) })
                      }
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      className="w-16 rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.maxMinutes ?? ""}
                      onChange={(event) =>
                        patchRule(index, { maxMinutes: event.target.value === "" ? null : Number(event.target.value) })
                      }
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <select
                      className="rounded-lg border border-line bg-card px-2 py-1"
                      value={rule.kitchenStarted === null ? "any" : rule.kitchenStarted ? "yes" : "no"}
                      onChange={(event) =>
                        patchRule(index, {
                          kitchenStarted:
                            event.target.value === "any" ? null : event.target.value === "yes",
                        })
                      }
                    >
                      <option value="any">Cualquiera</option>
                      <option value="yes">Sí</option>
                      <option value="no">No</option>
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      className="w-16 rounded-lg border border-line bg-card px-2 py-1"
                      value={String(rule.penaltyPct)}
                      onChange={(event) => patchRule(index, { penaltyPct: Number(event.target.value) || 0 })}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      type="checkbox"
                      checked={rule.active}
                      onChange={(event) => patchRule(index, { active: event.target.checked })}
                    />
                  </td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      className="text-brick"
                      onClick={() =>
                        setConfig({ ...config, rules: config.rules.filter((_, i) => i !== index) })
                      }
                    >
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          className="rounded-xl bg-pine px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? "Guardando…" : "Guardar configuración"}
        </button>
      </div>
    </div>
  );
}
