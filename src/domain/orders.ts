import QRCode from "qrcode";
import { env } from "../config/env.ts";
import { db } from "../prisma/db.ts";
import { AppError } from "./errors.ts";
import { distanceMeters as distanceBetween, withinDeliveryZone } from "./coverage.ts";
import { audit, openShiftIdFor } from "./ops.ts";
import { nextNumber, postJournal, type SystemKey, type Tx } from "./ledger.ts";
import { lineValue } from "./money.ts";
import { channelPriceCents, type SalesChannel } from "./sales-channel.ts";
import { activePromotionsByItem, effectiveUnitPriceCents } from "./promotions.ts";
import { mexicoDay } from "./stats.ts";
import { isOpenAt, localMinuteOfDay, nextOpenAt, normalizeShopHours, type ShopHour } from "./schedule.ts";

const DAY_MS = 86_400_000;
const ACTIVE_STATUSES = [
  "REQUESTED",
  "QUOTED",
  "ACCEPTED",
  "PENDING_DEPOSIT",
  "CONFIRMED",
  "IN_KITCHEN",
  "READY",
  "OUT_FOR_DELIVERY",
] as const;
const PAYMENT_PENDING_STATUSES = ["PENDING_DEPOSIT", "CONFIRMED"] as const;

type Fulfillment = "DELIVERY" | "PICKUP";
type ServiceTypeId = "NORMAL" | "EVENT";
type OrderActor = "CUSTOMER" | "ADMIN" | "OPERATOR" | "SYSTEM";

type OrderLineInput = { itemId: string; qtyMilli: number; notes?: string };
type KitchenPayment = "NONE" | "DEPOSIT" | "FULL";

function kitchenPaymentOf(service: { kitchenPayment: string | null; depositPct: number }): KitchenPayment {
  if (service.kitchenPayment === "NONE" || service.kitchenPayment === "DEPOSIT" || service.kitchenPayment === "FULL") {
    return service.kitchenPayment;
  }
  return service.depositPct > 0 ? "DEPOSIT" : "FULL";
}

function paymentRequiredCents(
  order: { depositCents: number; totalCents: number },
  service: { kitchenPayment: string | null; depositPct: number },
) {
  const rule = kitchenPaymentOf(service);
  if (rule === "NONE") return 0;
  if (rule === "DEPOSIT") return order.depositCents;
  return order.totalCents;
}

function paymentHoldMinutesOf(service: { paymentHoldMinutes: number }) {
  return Math.max(1, Math.round(service.paymentHoldMinutes || 5));
}

function currency(centsValue: number) {
  return `$${(Math.max(0, centsValue) / 100).toFixed(2)}`;
}

function startOfMexicoDay(day = mexicoDay()) {
  return new Date(`${day}T00:00:00-06:00`);
}

function cents(value: number) {
  if (!Number.isInteger(value) || value < 0) return 0;
  return value;
}

function serviceId(value: unknown): ServiceTypeId {
  return value === "EVENT" ? "EVENT" : "NORMAL";
}

function fulfillmentOf(value: unknown): Fulfillment {
  if (value === "PICKUP") return "PICKUP";
  if (value === "DELIVERY") return "DELIVERY";
  throw new AppError("Elige entrega o recoger");
}

function channelOf(fulfillment: Fulfillment): SalesChannel {
  return fulfillment === "DELIVERY" ? "DOMICILIO" : "RUTA";
}

function time(value: unknown, label: string): Date | null {
  if (value === undefined || value === null || value === "") return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new AppError(`${label} no es válida`);
  return date;
}

function noteOf(value: unknown, required: boolean) {
  const note = typeof value === "string" ? value.trim() : "";
  if (required && !note) throw new AppError("Escribe el motivo");
  if (note.length > 240) throw new AppError("La nota es demasiado larga");
  return note;
}

function event(
  tx: Tx,
  orderId: string,
  type: string,
  fromStatus: string | null,
  toStatus: string | null,
  actorId: string | null,
  note?: string,
) {
  return tx.orm.public.OrderEvent.create({
    orderId,
    type,
    fromStatus,
    toStatus,
    actorId,
    note: note?.trim() || null,
  });
}

/** Crea los servicios y reglas por defecto una sola vez. */
export async function ensureOrderDefaults() {
  const existing = await db.orm.public.ServiceType.all();
  if (!existing.some((row) => row.id === "NORMAL")) {
    await db.orm.public.ServiceType.create({
      id: "NORMAL",
      name: "Pedido normal",
      depositPct: 0,
      kitchenPayment: "FULL",
      paymentHoldMinutes: 5,
      pickupEnabled: true,
      deliveryEnabled: true,
      pickupMinOrderCents: 0,
      deliveryMinOrderCents: 10_000,
      deliveryFeeCents: 2_000,
      freeDeliveryAboveCents: 30_000,
      pickupSlotMinutes: 15,
      pickupSlotCapacity: 10,
      deliverySlotMinutes: 30,
      deliverySlotCapacity: 6,
      leadTimeMinutes: 30,
      maxDaysAhead: 3,
    });
  }
  if (!existing.some((row) => row.id === "EVENT")) {
    await db.orm.public.ServiceType.create({
      id: "EVENT",
      name: "Evento",
      depositPct: 30,
      kitchenPayment: "DEPOSIT",
      paymentHoldMinutes: 5,
      pickupEnabled: true,
      deliveryEnabled: true,
      pickupMinOrderCents: 0,
      deliveryMinOrderCents: 0,
      deliveryFeeCents: 0,
      freeDeliveryAboveCents: 0,
      pickupSlotMinutes: 60,
      pickupSlotCapacity: 3,
      deliverySlotMinutes: 60,
      deliverySlotCapacity: 2,
      leadTimeMinutes: 1_440,
      maxDaysAhead: 90,
    });
  }
  const ruleCount = await db.orm.public.CancellationRule.aggregate((agg) => ({ n: agg.count() }));
  if ((ruleCount.n ?? 0) === 0) {
    const rules = [
      {
        serviceType: "ALL",
        actor: "CUSTOMER",
        priority: 10,
        minMinutes: 0,
        maxMinutes: 5,
        kitchenStarted: null,
        penaltyPct: 0,
        refundPct: 100,
        label: "Cliente: primeros 5 minutos",
      },
      {
        serviceType: "ALL",
        actor: "CUSTOMER",
        priority: 20,
        minMinutes: 5,
        kitchenStarted: true,
        penaltyPct: 50,
        refundPct: 50,
        label: "Cliente: después de 5 min con cocina",
      },
      {
        serviceType: "ALL",
        actor: "CUSTOMER",
        priority: 30,
        minMinutes: 5,
        kitchenStarted: false,
        penaltyPct: 0,
        refundPct: 100,
        label: "Cliente: después de 5 min sin cocina",
      },
      {
        serviceType: "ALL",
        actor: "ADMIN",
        priority: 10,
        penaltyPct: 0,
        refundPct: 100,
        label: "Negocio: cancelación",
      },
      {
        serviceType: "ALL",
        actor: "OPERATOR",
        priority: 10,
        penaltyPct: 0,
        refundPct: 100,
        label: "Operador: cancelación",
      },
      {
        serviceType: "ALL",
        actor: "SYSTEM",
        priority: 10,
        kitchenStarted: true,
        penaltyPct: 50,
        refundPct: 50,
        label: "No-show",
      },
      {
        serviceType: "EVENT",
        actor: "CUSTOMER",
        priority: 5,
        minDaysBefore: 7,
        penaltyPct: 0,
        refundPct: 100,
        label: "Evento: más de 7 días",
      },
      {
        serviceType: "EVENT",
        actor: "CUSTOMER",
        priority: 6,
        minDaysBefore: 3,
        maxDaysBefore: 6,
        penaltyPct: 50,
        refundPct: 50,
        label: "Evento: 3 a 6 días",
      },
      {
        serviceType: "EVENT",
        actor: "CUSTOMER",
        priority: 7,
        maxDaysBefore: 2,
        penaltyPct: 100,
        refundPct: 0,
        label: "Evento: menos de 3 días",
      },
    ];
    for (const rule of rules) {
      await db.orm.public.CancellationRule.create(rule);
    }
  }
}

export async function orderConfig(client: Tx | typeof db = db) {
  const [services, rules, settings, hours] = await Promise.all([
    client.orm.public.ServiceType.orderBy((row) => row.id.asc()).all(),
    client.orm.public.CancellationRule.where({ active: true }).orderBy((row) => row.priority.asc()).all(),
    client.orm.public.ShopSettings.where({ id: "shop" }).first(),
    client.orm.public.ShopHour.orderBy((row) => row.dayOfWeek.asc()).orderBy((row) => row.startMinute.asc()).all(),
  ]);
  const hoursEnabled = settings?.orderHoursEnabled ?? false;
  const now = new Date();
  return {
    services,
    rules,
    hours,
    schedule: {
      enabled: hoursEnabled && hours.length > 0,
      openNow: !hoursEnabled || !hours.length ? true : isOpenAt(now, hours),
      nextOpenAt: hoursEnabled && hours.length ? nextOpenAt(now, hours)?.toISOString() ?? null : null,
    },
    settings: {
      enabled: settings?.orderEnabled ?? false,
      hoursEnabled,
      soundEnabled: settings?.orderSoundEnabled ?? true,
      peyFeeCents: settings?.orderPeyFeeCents ?? 250,
      maxActive: settings?.orderMaxActive ?? 2,
      maxPerDay: settings?.orderMaxPerDay ?? 3,
    },
  };
}

export async function updateOrderConfig(
  tx: Tx,
  input: {
    actorId: string;
    settings?: {
      enabled?: boolean;
      hoursEnabled?: boolean;
      soundEnabled?: boolean;
      peyFeeCents?: number;
      maxActive?: number;
      maxPerDay?: number;
    };
    hours?: ShopHour[];
    services?: {
      id: string;
      name?: string;
      depositPct?: number;
      kitchenPayment?: string;
      paymentHoldMinutes?: number;
      pickupEnabled?: boolean;
      deliveryEnabled?: boolean;
      pickupMinOrderCents?: number;
      deliveryMinOrderCents?: number;
      deliveryMinSuggested?: boolean;
      deliveryFeeCents?: number;
      freeDeliveryAboveCents?: number;
      pickupSlotMinutes?: number;
      pickupSlotCapacity?: number;
      deliverySlotMinutes?: number;
      deliverySlotCapacity?: number;
      leadTimeMinutes?: number;
      maxDaysAhead?: number;
      active?: boolean;
    }[];
    rules?: {
      id?: string;
      serviceType?: string;
      actor?: string;
      priority?: number;
      minMinutes?: number | null;
      maxMinutes?: number | null;
      minDaysBefore?: number | null;
      maxDaysBefore?: number | null;
      kitchenStarted?: boolean | null;
      penaltyBase?: string;
      penaltyPct?: number;
      refundPct?: number;
      creditPct?: number;
      retainPct?: number;
      chargePct?: number;
      active?: boolean;
      label?: string;
    }[];
  },
) {
  const settingsUpdate: {
    orderEnabled?: boolean;
    orderHoursEnabled?: boolean;
    orderSoundEnabled?: boolean;
    orderPeyFeeCents?: number;
    orderMaxActive?: number;
    orderMaxPerDay?: number;
  } = {};
  if (input.settings?.enabled !== undefined) settingsUpdate.orderEnabled = input.settings.enabled;
  if (input.settings?.hoursEnabled !== undefined) settingsUpdate.orderHoursEnabled = input.settings.hoursEnabled;
  if (input.settings?.soundEnabled !== undefined) settingsUpdate.orderSoundEnabled = input.settings.soundEnabled;
  if (input.settings?.peyFeeCents !== undefined) settingsUpdate.orderPeyFeeCents = cents(input.settings.peyFeeCents);
  if (input.settings?.maxActive !== undefined) settingsUpdate.orderMaxActive = Math.max(1, Math.round(input.settings.maxActive));
  if (input.settings?.maxPerDay !== undefined) settingsUpdate.orderMaxPerDay = Math.max(1, Math.round(input.settings.maxPerDay));
  if (Object.keys(settingsUpdate).length) {
    const existing = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
    if (existing) await tx.orm.public.ShopSettings.where({ id: "shop" }).update(settingsUpdate);
    else await tx.orm.public.ShopSettings.create({ id: "shop", ...settingsUpdate });
  }
  const currentSettings = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
  const hoursEnabled = settingsUpdate.orderHoursEnabled ?? currentSettings?.orderHoursEnabled ?? false;
  if (input.hours) {
    let normalized: ShopHour[];
    try {
      normalized = normalizeShopHours(input.hours);
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : "Horario inválido");
    }
    if (hoursEnabled && normalized.length === 0) {
      throw new AppError("Activa al menos un horario o desactiva el uso de horario");
    }
    await tx.orm.public.ShopHour.where((row) => row.id.isNotNull()).deleteAll();
    for (const row of normalized) {
      await tx.orm.public.ShopHour.create({
        dayOfWeek: row.dayOfWeek,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
      });
    }
  } else if (hoursEnabled) {
    const count = await tx.orm.public.ShopHour.aggregate((agg) => ({ n: agg.count() }));
    if ((count.n ?? 0) === 0) {
      throw new AppError("Activa al menos un horario o desactiva el uso de horario");
    }
  }
  for (const service of input.services ?? []) {
    const current = await tx.orm.public.ServiceType.where({ id: service.id }).first();
    if (!current) continue;
    await tx.orm.public.ServiceType.where({ id: service.id }).update({
      ...(service.name !== undefined ? { name: service.name } : {}),
      ...(service.depositPct !== undefined ? { depositPct: Math.min(100, Math.max(0, Math.round(service.depositPct))) } : {}),
      ...(service.kitchenPayment !== undefined
        ? {
            kitchenPayment:
              service.kitchenPayment === "NONE" || service.kitchenPayment === "DEPOSIT" || service.kitchenPayment === "FULL"
                ? service.kitchenPayment
                : "FULL",
          }
        : {}),
      ...(service.paymentHoldMinutes !== undefined
        ? { paymentHoldMinutes: Math.min(120, Math.max(1, Math.round(service.paymentHoldMinutes))) }
        : {}),
      ...(service.pickupEnabled !== undefined ? { pickupEnabled: service.pickupEnabled } : {}),
      ...(service.deliveryEnabled !== undefined ? { deliveryEnabled: service.deliveryEnabled } : {}),
      ...(service.pickupMinOrderCents !== undefined ? { pickupMinOrderCents: cents(service.pickupMinOrderCents) } : {}),
      ...(service.deliveryMinOrderCents !== undefined ? { deliveryMinOrderCents: cents(service.deliveryMinOrderCents) } : {}),
      ...(service.deliveryMinSuggested !== undefined ? { deliveryMinSuggested: service.deliveryMinSuggested } : {}),
      ...(service.deliveryFeeCents !== undefined ? { deliveryFeeCents: cents(service.deliveryFeeCents) } : {}),
      ...(service.freeDeliveryAboveCents !== undefined ? { freeDeliveryAboveCents: cents(service.freeDeliveryAboveCents) } : {}),
      ...(service.pickupSlotMinutes !== undefined ? { pickupSlotMinutes: Math.max(1, Math.round(service.pickupSlotMinutes)) } : {}),
      ...(service.pickupSlotCapacity !== undefined ? { pickupSlotCapacity: Math.max(1, Math.round(service.pickupSlotCapacity)) } : {}),
      ...(service.deliverySlotMinutes !== undefined ? { deliverySlotMinutes: Math.max(1, Math.round(service.deliverySlotMinutes)) } : {}),
      ...(service.deliverySlotCapacity !== undefined ? { deliverySlotCapacity: Math.max(1, Math.round(service.deliverySlotCapacity)) } : {}),
      ...(service.leadTimeMinutes !== undefined ? { leadTimeMinutes: Math.max(0, Math.round(service.leadTimeMinutes)) } : {}),
      ...(service.maxDaysAhead !== undefined ? { maxDaysAhead: Math.max(1, Math.round(service.maxDaysAhead)) } : {}),
      ...(service.active !== undefined ? { active: service.active } : {}),
    });
  }
  if (input.rules) {
    await tx.orm.public.CancellationRule.where((row) => row.id.isNotNull()).deleteAll();
    for (const rule of input.rules) {
      await tx.orm.public.CancellationRule.create({
        serviceType: rule.serviceType ?? "ALL",
        actor: rule.actor ?? "CUSTOMER",
        priority: Math.round(rule.priority ?? 100),
        minMinutes: rule.minMinutes ?? null,
        maxMinutes: rule.maxMinutes ?? null,
        minDaysBefore: rule.minDaysBefore ?? null,
        maxDaysBefore: rule.maxDaysBefore ?? null,
        kitchenStarted: rule.kitchenStarted ?? null,
        penaltyBase: rule.penaltyBase === "SUBTOTAL" ? "SUBTOTAL" : "TOTAL",
        penaltyPct: Math.min(100, Math.max(0, Math.round(rule.penaltyPct ?? 0))),
        refundPct: Math.min(100, Math.max(0, Math.round(rule.refundPct ?? 100))),
        creditPct: Math.min(100, Math.max(0, Math.round(rule.creditPct ?? 0))),
        retainPct: Math.min(100, Math.max(0, Math.round(rule.retainPct ?? 0))),
        chargePct: Math.min(100, Math.max(0, Math.round(rule.chargePct ?? 0))),
        active: rule.active ?? true,
        label: rule.label?.trim() || "Regla",
      });
    }
  }
  await audit(tx, {
    actorId: input.actorId,
    action: "orders.config",
    entity: "OrderSettings",
    detail: { settings: Boolean(input.settings), services: input.services?.length ?? 0, rules: input.rules?.length ?? 0 },
  });
  return orderConfig(tx);
}

async function serviceOf(tx: Tx, id: ServiceTypeId) {
  const service = await tx.orm.public.ServiceType.where({ id }).first();
  if (!service || !service.active) throw new AppError("Ese servicio no está disponible");
  return service;
}

async function credentialSchemasFor(tx: Tx, customerId: string) {
  const customer = await tx.orm.public.Actor.where({ id: customerId }).select("did").first();
  const [own, byDid] = await Promise.all([
    tx.orm.public.IssuedCredential.where({ actorId: customerId, status: "ACTIVE" }).select("schemaKey").all(),
    customer?.did
      ? tx.orm.public.IssuedCredential.where({ subjectDid: customer.did, status: "ACTIVE" })
          .select("schemaKey")
          .all()
      : Promise.resolve([]),
  ]);
  return new Set([...own, ...byDid].map((row) => row.schemaKey));
}

async function priceLines(
  tx: Tx,
  fulfillment: Fulfillment,
  lines: OrderLineInput[],
  credentialSchemas: Set<string> | undefined,
  serviceType: string,
) {
  const merged = new Map<string, { qtyMilli: number; notes: string }>();
  for (const line of lines) {
    if (!line.itemId || !Number.isInteger(line.qtyMilli) || line.qtyMilli <= 0 || line.qtyMilli % 1000 !== 0) {
      throw new AppError("Los productos se piden en piezas enteras");
    }
    const previous = merged.get(line.itemId);
    merged.set(line.itemId, {
      qtyMilli: (previous?.qtyMilli ?? 0) + line.qtyMilli,
      notes: [previous?.notes, line.notes?.trim()].filter(Boolean).join(" · "),
    });
  }
  if (!merged.size) throw new AppError("El carrito está vacío");
  const channel = channelOf(fulfillment);
  const [promos, credentialRows] = await Promise.all([
    activePromotionsByItem(tx),
    tx.orm.public.ItemCredentialPrice.select("itemId", "schemaKey", "priceCents").all(),
  ]);
  const credentialByItem = new Map<string, { schemaKey: string; priceCents: number }[]>();
  for (const row of credentialRows) {
    const current = credentialByItem.get(row.itemId) ?? [];
    current.push(row);
    credentialByItem.set(row.itemId, current);
  }
  const priced: {
    itemId: string;
    name: string;
    qtyMilli: number;
    unitPriceCents: number;
    unitCostCents: number;
    notes: string;
  }[] = [];
  let subtotalCents = 0;
  for (const [itemId, line] of [...merged.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const item = await tx.orm.public.Item.where({ id: itemId }).forUpdate().first();
    if (!item || !item.active || item.kind !== "PRODUCTO" || !item.publicVisible) {
      throw new AppError("Ese producto no está disponible");
    }
    if (item.component) throw new AppError(`${item.name} es un componente y no se vende directo`);
    if (item.eventOnly && serviceType !== "EVENT") {
      throw new AppError(`${item.name} es solo para eventos`);
    }
    let unitPriceCents = channelPriceCents(item, channel);
    if (channel === "RUTA") {
      const promo = promos.get(item.id);
      if (promo) unitPriceCents = effectiveUnitPriceCents(unitPriceCents, promo);
    }
    if (credentialSchemas?.size) {
      const eligible = (credentialByItem.get(item.id) ?? []).filter((rule) =>
        credentialSchemas.has(rule.schemaKey),
      );
      if (eligible.length) {
        unitPriceCents = Math.min(unitPriceCents, ...eligible.map((rule) => rule.priceCents));
      }
    }
    if (unitPriceCents <= 0) throw new AppError(`${item.name} no tiene precio`);
    subtotalCents += lineValue(line.qtyMilli, unitPriceCents);
    priced.push({
      itemId: item.id,
      name: item.name,
      qtyMilli: line.qtyMilli,
      unitPriceCents,
      unitCostCents: item.costCents,
      notes: line.notes,
    });
  }
  return { priced, subtotalCents };
}

export async function createOrderRequest(
  tx: Tx,
  input: {
    customerId: string;
    serviceType?: string;
    fulfillment?: string;
    lines: OrderLineInput[];
    scheduledFor?: string | Date | null;
    deliveryAddress?: string;
    latitude?: number | null;
    longitude?: number | null;
    deviceLatitude?: number | null;
    deviceLongitude?: number | null;
    deviceAccuracyMeters?: number | null;
    notes?: string;
  },
) {
  const customer = await tx.orm.public.Actor.where({ id: input.customerId }).first();
  if (!customer || customer.role !== "CLIENTE" || customer.status !== "ACTIVE") {
    throw new AppError("Necesitas una cuenta de cliente activa", 403);
  }
  if (!customer.phone?.trim()) throw new AppError("Agrega tu WhatsApp antes de pedir", 400);
  if (!customer.email?.trim()) throw new AppError("Agrega tu correo antes de pedir", 400);
  const settings = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
  if (!settings?.orderEnabled) throw new AppError("Los pedidos en línea todavía no están disponibles", 403);
  const pendingCharge = await tx.orm.public.CustomerCharge.where({
    customerId: customer.id,
    status: "PENDING",
  }).first();
  if (pendingCharge) throw new AppError("Tienes un cargo pendiente. Regularízalo para volver a pedir.", 403);
  const active = await tx.orm.public.Order.where({ customerId: customer.id })
    .where((row) => row.status.in(ACTIVE_STATUSES))
    .aggregate((agg) => ({ n: agg.count() }));
  if ((active.n ?? 0) >= (settings.orderMaxActive || 2)) {
    throw new AppError("Ya tienes el máximo de pedidos activos");
  }
  const today = await tx.orm.public.Order.where({ customerId: customer.id })
    .where((row) => row.createdAt.gte(startOfMexicoDay()))
    .aggregate((agg) => ({ n: agg.count() }));
  if ((today.n ?? 0) >= (settings.orderMaxPerDay || 3)) {
    throw new AppError("Ya hiciste el máximo de pedidos por hoy");
  }

  const service = await serviceOf(tx, serviceId(input.serviceType));
  const fulfillment = fulfillmentOf(input.fulfillment);
  if (fulfillment === "PICKUP" && !service.pickupEnabled) throw new AppError("El servicio no tiene pickup");
  if (fulfillment === "DELIVERY" && !service.deliveryEnabled) throw new AppError("El servicio no tiene entrega");

  const credentialSchemas = await credentialSchemasFor(tx, input.customerId);
  const { priced, subtotalCents } = await priceLines(tx, fulfillment, input.lines, credentialSchemas, service.id);
  const min = fulfillment === "PICKUP" ? service.pickupMinOrderCents : service.deliveryMinOrderCents;
  const suggestedMin = fulfillment === "DELIVERY" && service.deliveryMinSuggested;
  if (subtotalCents < min && !suggestedMin) {
    throw new AppError(`El pedido mínimo es de $${(min / 100).toFixed(2)}`);
  }

  let deliveryFeeCents = 0;
  let distanceMeters: number | null = null;
  let latitude: number | null = null;
  let longitude: number | null = null;
  let deviceLatitude: number | null = null;
  let deviceLongitude: number | null = null;
  let deviceAccuracyMeters: number | null = null;
  let gpsMismatchMeters: number | null = null;
  if (fulfillment === "DELIVERY") {
    if (!env.delivery.configured) throw new AppError("La entrega no está configurada");
    if (!input.deliveryAddress?.trim()) {
      throw new AppError("Falta la dirección de entrega");
    }
    if (
      typeof input.latitude !== "number" ||
      typeof input.longitude !== "number" ||
      !Number.isFinite(input.latitude) ||
      !Number.isFinite(input.longitude)
    ) {
      throw new AppError("Falta la ubicación de entrega");
    }
    latitude = input.latitude;
    longitude = input.longitude;
    const center = { lat: env.delivery.lat!, lng: env.delivery.lng! };
    const point = { lat: latitude, lng: longitude };
    if (!withinDeliveryZone(point, center, env.delivery.radiusMeters)) {
      throw new AppError("Tu dirección está fuera del radio de entrega");
    }
    distanceMeters = Math.round(distanceBetween(point, center));
    if (input.deviceLatitude != null || input.deviceLongitude != null) {
      if (
        typeof input.deviceLatitude !== "number" ||
        typeof input.deviceLongitude !== "number" ||
        !Number.isFinite(input.deviceLatitude) ||
        !Number.isFinite(input.deviceLongitude) ||
        input.deviceLatitude < -90 ||
        input.deviceLatitude > 90 ||
        input.deviceLongitude < -180 ||
        input.deviceLongitude > 180
      ) {
        throw new AppError("El GPS del cliente no es válido");
      }
      deviceLatitude = input.deviceLatitude;
      deviceLongitude = input.deviceLongitude;
      deviceAccuracyMeters =
        typeof input.deviceAccuracyMeters === "number" && Number.isFinite(input.deviceAccuracyMeters)
          ? Math.max(0, Math.round(input.deviceAccuracyMeters))
          : null;
      gpsMismatchMeters = Math.round(
        distanceBetween(point, { lat: input.deviceLatitude, lng: input.deviceLongitude }),
      );
    }
    deliveryFeeCents = subtotalCents >= service.freeDeliveryAboveCents ? 0 : service.deliveryFeeCents;
  }

  const now = new Date();
  const scheduled = time(input.scheduledFor, "La hora del pedido") ?? new Date(now.getTime() + service.leadTimeMinutes * 60_000);
  if (scheduled.getTime() < now.getTime() + service.leadTimeMinutes * 60_000) {
    throw new AppError(`El pedido necesita al menos ${service.leadTimeMinutes} minutos`);
  }
  if (scheduled.getTime() > now.getTime() + service.maxDaysAhead * DAY_MS) {
    throw new AppError("Esa fecha está demasiado lejos");
  }
  const shopHours = settings?.orderHoursEnabled ? await tx.orm.public.ShopHour.all() : [];
  if (settings?.orderHoursEnabled && shopHours.length) {
    if (!isOpenAt(now, shopHours)) {
      throw new AppError("La tienda en línea está cerrada en este momento");
    }
    if (!isOpenAt(scheduled, shopHours)) {
      throw new AppError("La hora elegida está fuera del horario de la tienda");
    }
    const slotMinutes = Math.max(
      1,
      fulfillment === "DELIVERY" ? service.deliverySlotMinutes : service.pickupSlotMinutes,
    );
    if (localMinuteOfDay(scheduled) % slotMinutes !== 0) {
      throw new AppError(`La hora debe caer en un lapso de ${slotMinutes} minutos`);
    }
  }

  const number = await nextNumber(tx, "order");
  const totalCents = subtotalCents + deliveryFeeCents;
  const order = await tx.orm.public.Order.create({
    number,
    customerId: customer.id,
    serviceType: service.id,
    fulfillment,
    status: "REQUESTED",
    scheduledFor: scheduled,
    deliveryAddress: input.deliveryAddress?.trim() || null,
    latitude,
    longitude,
    distanceMeters,
    deviceLatitude,
    deviceLongitude,
    deviceAccuracyMeters,
    gpsMismatchMeters,
    subtotalCents,
    deliveryFeeCents,
    totalCents,
    notes: noteOf(input.notes, false) || null,
  });
  for (const line of priced) {
    await tx.orm.public.OrderLine.create({
      orderId: order.id,
      itemId: line.itemId,
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
      notes: line.notes || null,
    });
  }
  await event(tx, order.id, "ORDER_REQUESTED", null, "REQUESTED", customer.id);
  await audit(tx, {
    actorId: customer.id,
    action: "order.request",
    entity: "Order",
    entityId: order.id,
    detail: { number, totalCents, fulfillment, serviceType: service.id },
  });
  return { id: order.id, number, totalCents };
}

export async function quoteOrder(
  tx: Tx,
  input: {
    orderId: string;
    actorId: string;
    lines?: OrderLineInput[];
    scheduledFor?: string | Date | null;
    deliveryFeeCents?: number;
    notes?: string;
  },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (!["REQUESTED", "QUOTED"].includes(order.status)) throw new AppError("Ese pedido ya no se puede cotizar");
  const existingLines = await tx.orm.public.OrderLine.where({ orderId: order.id }).all();
  const lines: OrderLineInput[] = input.lines ?? existingLines.map((line) => ({
    itemId: line.itemId,
    qtyMilli: line.qtyMilli,
    notes: line.notes ?? undefined,
  }));
  const credentialSchemas = await credentialSchemasFor(tx, order.customerId);
  const service = await serviceOf(tx, order.serviceType as ServiceTypeId);
  const { priced, subtotalCents } = await priceLines(
    tx,
    order.fulfillment,
    lines,
    credentialSchemas,
    service.id,
  );
  const deliveryFeeCents =
    order.fulfillment === "DELIVERY"
      ? input.deliveryFeeCents !== undefined
        ? cents(input.deliveryFeeCents)
        : subtotalCents >= service.freeDeliveryAboveCents
          ? 0
          : service.deliveryFeeCents
      : 0;
  const totalCents = subtotalCents + deliveryFeeCents;
  const depositCents = Math.round((totalCents * service.depositPct) / 100);
  const scheduled = input.scheduledFor ? time(input.scheduledFor, "La hora del pedido") : order.scheduledFor;
  const shopSettings = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
  const shopHours = shopSettings?.orderHoursEnabled ? await tx.orm.public.ShopHour.all() : [];
  const effectiveScheduled = scheduled ?? order.scheduledFor;
  if (shopHours.length && effectiveScheduled && !isOpenAt(effectiveScheduled, shopHours)) {
    throw new AppError("La hora prometida está fuera del horario de la tienda");
  }

  await tx.orm.public.OrderLine.where({ orderId: order.id }).deleteAll();
  for (const line of priced) {
    await tx.orm.public.OrderLine.create({
      orderId: order.id,
      itemId: line.itemId,
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
      notes: line.notes || null,
    });
  }
  await tx.orm.public.Order.where({ id: order.id }).update({
    status: "QUOTED",
    quotedAt: new Date(),
    subtotalCents,
    deliveryFeeCents,
    totalCents,
    depositCents,
    balanceCents: totalCents - depositCents,
    scheduledFor: scheduled ?? order.scheduledFor,
    notes: input.notes !== undefined ? noteOf(input.notes, false) || null : order.notes,
  });
  await event(tx, order.id, "ORDER_QUOTED", order.status, "QUOTED", input.actorId);
  await audit(tx, {
    actorId: input.actorId,
    action: "order.quote",
    entity: "Order",
    entityId: order.id,
    detail: { totalCents, depositCents, scheduledFor: scheduled?.toISOString() ?? null },
  });
  return orderView(tx, order.id);
}

export async function acceptOrderQuote(
  tx: Tx,
  input: { orderId: string; customerId: string; actorId?: string; note?: string },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order || order.customerId !== input.customerId) throw new AppError("Pedido no encontrado", 404);
  if (order.status !== "QUOTED") throw new AppError("Ese pedido no está listo para aceptar");
  const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
  const status: "PENDING_DEPOSIT" | "CONFIRMED" =
    order.depositCents > 0 ? "PENDING_DEPOSIT" : "CONFIRMED";
  const required = service ? paymentRequiredCents(order, service) : order.totalCents;
  const holdMinutes = service ? paymentHoldMinutesOf(service) : 5;
  const acceptedAt = new Date();
  const paymentDueAt =
    required > order.paidCents ? new Date(acceptedAt.getTime() + holdMinutes * 60_000) : null;
  await tx.orm.public.Order.where({ id: order.id }).update({
    status,
    acceptedAt,
    paymentDueAt,
    ...(status === "CONFIRMED" ? { confirmedAt: acceptedAt } : {}),
  });
  await event(
    tx,
    order.id,
    "ORDER_ACCEPTED",
    order.status,
    status,
    input.actorId ?? input.customerId,
    input.note ?? (paymentDueAt ? `Pago antes de ${paymentDueAt.toISOString()}` : undefined),
  );
  return orderView(tx, order.id);
}

type PaymentProviderData = {
  url?: string;
  qrString?: string;
  qrImage?: string | null;
  expiresAt?: number;
};

function readProviderData(value: string | null | undefined): PaymentProviderData {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as PaymentProviderData)
      : {};
  } catch {
    return {};
  }
}

export type PendingOrderPayment = {
  id: string;
  kind: "DEPOSIT" | "BALANCE";
  amountCents: number;
  feeCents: number;
  url: string | null;
  qr: string | null;
  expiresAt: number | null;
};

async function pendingOrderPayments(
  payments: {
    id: string;
    kind: string;
    method: string;
    status: string;
    amountCents: number;
    feeCents: number;
    providerData: string | null;
    createdAt: Date;
  }[],
): Promise<PendingOrderPayment[]> {
  const result: PendingOrderPayment[] = [];
  for (const payment of payments) {
    if (payment.status !== "PENDING" || payment.method !== "PEY") continue;
    if (payment.kind !== "DEPOSIT" && payment.kind !== "BALANCE") continue;
    const data = readProviderData(payment.providerData);
    if (data.url) {
      result.push({
        id: payment.id,
        kind: payment.kind,
        amountCents: payment.amountCents,
        feeCents: payment.feeCents,
        url: data.url,
        qr: null,
        expiresAt: null,
      });
      continue;
    }
    if (!data.qrString) continue;
    const expiresAt = data.expiresAt ?? payment.createdAt.getTime() + 14 * 60_000;
    if (expiresAt <= Date.now()) continue;
    const qr = data.qrImage
      ? `data:image/png;base64,${data.qrImage}`
      : await QRCode.toDataURL(data.qrString, { errorCorrectionLevel: "L", margin: 1, width: 360 });
    result.push({
      id: payment.id,
      kind: payment.kind,
      amountCents: payment.amountCents,
      feeCents: payment.feeCents,
      url: null,
      qr,
      expiresAt,
    });
  }
  return result;
}

async function orderPaymentAmount(
  order: { depositCents: number; balanceCents: number },
  kind: "DEPOSIT" | "BALANCE",
  payments: { status: string; kind: string; amountCents: number }[],
) {
  const paid = payments
    .filter((payment) => payment.status === "PAID" && payment.kind === kind)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
  const amount = kind === "DEPOSIT" ? order.depositCents - paid : order.balanceCents - paid;
  if (amount <= 0) throw new AppError("Ese cargo ya está pagado");
  return amount;
}

export async function createOrderPaymentLink(
  tx: Tx,
  input: { orderId: string; kind: "DEPOSIT" | "BALANCE"; actorId: string },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (["CANCELLED", "NO_SHOW", "DELIVERED", "PICKED_UP", "CLOSED"].includes(order.status)) {
    throw new AppError("Ese pedido ya no se puede cobrar");
  }
  const payments = await tx.orm.public.OrderPayment.where({ orderId: order.id }).all();
  const pending = payments.find(
    (payment) => payment.status === "PENDING" && payment.method === "PEY" && payment.kind === input.kind,
  );
  let reusable: typeof pending | null = pending;
  if (pending) {
    const data = readProviderData(pending.providerData);
    if (data.url) {
      return {
        paymentId: pending.id,
        url: data.url,
        amountCents: pending.amountCents,
        feeCents: pending.feeCents,
      };
    }
    if (data.qrString) {
      throw new AppError("Ya hay un QR de pago pendiente para este pedido. Úsalo o espera a que expire.");
    }
    // Cobro viejo sin datos del proveedor: no lo tocamos para no invalidar un link vivo.
    reusable = null;
  }
  const amount = await orderPaymentAmount(order, input.kind, payments);
  const settings = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
  const feeCents = settings?.orderPeyFeeCents ?? 250;
  const link = await import("./pey.ts").then(({ createPaymentLink }) =>
    createPaymentLink({
      // Pey calcula y suma su propia comisión al link. No la duplicamos aquí.
      totalCents: amount,
      ticket: `Pedido #${order.number}`,
      orderId: order.id,
      customerId: order.customerId,
      paymentType: input.kind,
      clientReferenceId: `order-${order.number}-${input.kind}`,
    }),
  );
  if (reusable) {
    await tx.orm.public.OrderPayment.where({ id: reusable.id }).update({
      providerRef: link.id,
      providerData: JSON.stringify({ url: link.url }),
      amountCents: amount,
      feeCents,
      status: "PENDING",
    });
    await event(tx, order.id, "PAYMENT_LINK", null, null, input.actorId, `${input.kind}: ${amount} + comisión Pey`);
    return { paymentId: reusable.id, url: link.url, amountCents: amount, feeCents };
  }
  const payment = await tx.orm.public.OrderPayment.create({
    orderId: order.id,
    kind: input.kind,
    method: "PEY",
    status: "PENDING",
    amountCents: amount,
    feeCents,
    providerRef: link.id,
    providerData: JSON.stringify({ url: link.url }),
    createdById: input.actorId,
  });
  await event(tx, order.id, "PAYMENT_LINK", null, null, input.actorId, `${input.kind}: ${amount} + comisión Pey`);
  return { paymentId: payment.id, url: link.url, amountCents: amount, feeCents };
}

export async function createOrderPaymentQr(
  tx: Tx,
  input: { orderId: string; kind: "DEPOSIT" | "BALANCE"; actorId: string },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (["CANCELLED", "NO_SHOW", "DELIVERED", "PICKED_UP", "CLOSED"].includes(order.status)) {
    throw new AppError("Ese pedido ya no se puede cobrar");
  }
  const payments = await tx.orm.public.OrderPayment.where({ orderId: order.id }).all();
  const pending = payments.find(
    (payment) => payment.status === "PENDING" && payment.method === "PEY" && payment.kind === input.kind,
  );
  let reusable: typeof pending | null = pending;
  if (pending) {
    const data = readProviderData(pending.providerData);
    const expiresAt = data.expiresAt ?? new Date(pending.createdAt).getTime() + 14 * 60_000;
    if (data.qrString && Date.now() < expiresAt) {
      return {
        paymentId: pending.id,
        qrString: data.qrString,
        qrImage: data.qrImage ?? null,
        amountCents: pending.amountCents,
        feeCents: pending.feeCents,
        expiresIn: Math.max(1, Math.round((expiresAt - Date.now()) / 1000)),
      };
    }
    if (data.url) {
      throw new AppError("Ya hay un link de pago pendiente para este pedido. Úsalo o espera a que se complete.");
    }
    if (data.qrString) {
      await tx.orm.public.OrderPayment.where({ id: pending.id }).update({ status: "CANCELLED" });
    } else {
      // Cobro viejo sin datos del proveedor: no lo tocamos para no invalidar un cobro vivo.
      reusable = null;
    }
  }
  const amount = await orderPaymentAmount(order, input.kind, payments);
  const settings = await tx.orm.public.ShopSettings.where({ id: "shop" }).first();
  const feeCents = settings?.orderPeyFeeCents ?? 250;
  const qr = await import("./pey.ts").then(({ createCodiQr }) =>
    createCodiQr({
      totalCents: amount,
      concept: `Pedido #${order.number}`,
      ticket: `Pedido #${order.number}`,
      orderId: order.id,
      customerId: order.customerId,
      paymentType: input.kind,
    }),
  );
  const providerData = JSON.stringify({
    qrString: qr.qrString,
    qrImage: qr.qrImage,
    expiresAt: Date.now() + 900_000,
  });
  let paymentId: string;
  if (reusable) {
    await tx.orm.public.OrderPayment.where({ id: reusable.id }).update({
      providerRef: qr.id,
      providerData,
      amountCents: amount,
      feeCents,
      status: "PENDING",
    });
    paymentId = reusable.id;
  } else {
    const payment = await tx.orm.public.OrderPayment.create({
      orderId: order.id,
      kind: input.kind,
      method: "PEY",
      status: "PENDING",
      amountCents: amount,
      feeCents,
      providerRef: qr.id,
      providerData,
      createdById: input.actorId,
    });
    paymentId = payment.id;
  }
  await event(tx, order.id, "PAYMENT_QR", null, null, input.actorId, `${input.kind}: ${amount} QR CoDi`);
  return {
    paymentId,
    qrString: qr.qrString,
    qrImage: qr.qrImage,
    amountCents: amount,
    feeCents,
    expiresIn: 900,
  };
}

export async function settleOrderPayment(
  tx: Tx,
  input: { paymentId: string; transactionId?: string; feeCents?: number },
) {
  const payment = await tx.orm.public.OrderPayment.where({ id: input.paymentId }).forUpdate().first();
  if (!payment || payment.status !== "PENDING") return null;
  const order = await tx.orm.public.Order.where({ id: payment.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
  const required = service ? paymentRequiredCents(order, service) : order.totalCents;
  const paidCents = order.paidCents + payment.amountCents;
  const dueSatisfied = required <= 0 || paidCents >= required;
  const revived = order.status === "EXPIRED";
  const nextStatus =
    revived || (payment.kind === "DEPOSIT" && order.status === "PENDING_DEPOSIT")
      ? "CONFIRMED"
      : order.status;
  const admin = await tx.orm.public.Actor.where({ role: "ADMIN" }).first();
  const actorId = admin?.id ?? payment.createdById ?? order.customerId;
  await tx.orm.public.OrderPayment.where({ id: payment.id }).update({
    status: "PAID",
    paidAt: new Date(),
    ...(input.feeCents !== undefined ? { feeCents: cents(input.feeCents) } : {}),
  });
  await tx.orm.public.Order.where({ id: order.id }).update({
    paidCents,
    ...(dueSatisfied ? { paymentDueAt: null } : {}),
    ...(nextStatus !== order.status
      ? { status: nextStatus, confirmedAt: order.confirmedAt ?? new Date() }
      : {}),
  });
  await postJournal(tx, {
    description: `Pago ${payment.kind === "DEPOSIT" ? "anticipo" : "saldo"} pedido #${order.number}`,
    sourceType: "FINANCE",
    category: "PEDIDO",
    createdById: actorId,
    lines: [
      { systemKey: "BANCO", debit: payment.amountCents },
      { systemKey: "ANTICIPOS_CLIENTES", credit: payment.amountCents },
    ],
  });
  await event(tx, order.id, "PAYMENT_PAID", null, null, actorId, `${payment.kind}: ${payment.amountCents}`);
  if (revived) {
    await event(tx, order.id, "PAYMENT_REVIVED", "EXPIRED", "CONFIRMED", actorId, "El pago llegó después del límite");
  }
  return payment;
}

export async function collectOrderCash(
  tx: Tx,
  input: { orderId: string; kind: "DEPOSIT" | "BALANCE"; actorId: string },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  const payments = await tx.orm.public.OrderPayment.where({ orderId: order.id }).all();
  const paid = payments
    .filter((payment) => payment.status === "PAID" && payment.kind === input.kind)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
  const amount = input.kind === "DEPOSIT" ? order.depositCents - paid : order.balanceCents - paid;
  if (amount <= 0) throw new AppError("Ese cargo ya está pagado");
  const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
  const required = service ? paymentRequiredCents(order, service) : order.totalCents;
  const paidCents = order.paidCents + amount;
  const revived = order.status === "EXPIRED";
  const coversRequired = required > 0 && paidCents >= required;
  const shouldConfirm =
    input.kind === "DEPOSIT" ||
    revived ||
    (coversRequired && ["QUOTED", "PENDING_DEPOSIT", "CONFIRMED"].includes(order.status));
  const confirmedAt = order.confirmedAt ?? new Date();
  const payment = await tx.orm.public.OrderPayment.create({
    orderId: order.id,
    kind: input.kind,
    method: "CASH",
    status: "PAID",
    amountCents: amount,
    feeCents: 0,
    paidAt: new Date(),
    createdById: input.actorId,
  });
  await tx.orm.public.Order.where({ id: order.id }).update({
    paidCents,
    ...(required <= 0 || paidCents >= required ? { paymentDueAt: null } : {}),
    ...(shouldConfirm
      ? {
          status: "CONFIRMED",
          acceptedAt: order.acceptedAt ?? confirmedAt,
          confirmedAt,
        }
      : {}),
  });
  await postJournal(tx, {
    description: `Cobro en efectivo ${input.kind === "DEPOSIT" ? "anticipo" : "saldo"} pedido #${order.number}`,
    sourceType: "FINANCE",
    category: "PEDIDO",
    createdById: input.actorId,
    shiftId: await openShiftIdFor(tx, input.actorId),
    lines: [
      { systemKey: "CAJA", debit: amount },
      { systemKey: "ANTICIPOS_CLIENTES", credit: amount },
    ],
  });
  await event(tx, order.id, "PAYMENT_CASH", null, null, input.actorId, `${input.kind}: ${amount}`);
  return { paymentId: payment.id, amountCents: amount };
}

export async function advanceOrder(
  tx: Tx,
  input: { orderId: string; status: "IN_KITCHEN" | "READY" | "OUT_FOR_DELIVERY"; actorId: string },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  const allowed: Record<string, string[]> = {
    IN_KITCHEN: ["CONFIRMED"],
    READY: ["IN_KITCHEN"],
    OUT_FOR_DELIVERY: ["READY"],
  };
  if (!allowed[input.status]?.includes(order.status)) {
    throw new AppError("Ese cambio de estado no es válido");
  }
  if (input.status === "OUT_FOR_DELIVERY" && order.fulfillment !== "DELIVERY") {
    throw new AppError("Ese pedido es para recoger");
  }
  if (input.status === "IN_KITCHEN") {
    const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
    const required = service ? paymentRequiredCents(order, service) : order.totalCents;
    if (order.paidCents < required) {
      throw new AppError(
        `Falta el pago para pasar a cocina: ${currency(required - order.paidCents)}`,
      );
    }
  }
  await tx.orm.public.Order.where({ id: order.id }).update({
    status: input.status,
    ...(input.status === "IN_KITCHEN" ? { kitchenAt: new Date() } : {}),
    ...(input.status === "READY" ? { readyAt: new Date() } : {}),
    ...(input.status === "OUT_FOR_DELIVERY" ? { outAt: new Date() } : {}),
  });
  await event(tx, order.id, "ORDER_STATUS", order.status, input.status, input.actorId);
  return orderView(tx, order.id);
}

/** Libera la hora de pedidos que no completaron el pago dentro del tiempo configurado. */
export async function expireUnpaidOrders(client: typeof db = db) {
  const now = new Date();
  const candidates = await client.orm.public.Order.where((row) =>
    row.status.in(PAYMENT_PENDING_STATUSES),
  ).all();
  for (const candidate of candidates) {
    if (!candidate.paymentDueAt || candidate.paymentDueAt.getTime() > now.getTime()) continue;
    try {
      await client.transaction(async (tx) => {
        const order = await tx.orm.public.Order.where({ id: candidate.id }).forUpdate().first();
        if (!order || !order.paymentDueAt || order.paymentDueAt.getTime() > Date.now()) return;
        if (!["PENDING_DEPOSIT", "CONFIRMED"].includes(order.status)) return;
        const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
        if (!service) return;
        const required = paymentRequiredCents(order, service);
        if (required <= 0 || order.paidCents >= required) return;
        const reason = "No se completó el pago en el tiempo de reserva";
        await tx.orm.public.Order.where({ id: order.id }).update({
          status: "EXPIRED",
          cancelReason: reason,
        });
        await event(tx, order.id, "ORDER_EXPIRED", order.status, "EXPIRED", null, reason);
      });
    } catch (error) {
      console.error("expire order:", candidate.id, error);
    }
  }
}

export async function fulfillOrder(tx: Tx, input: { orderId: string; actorId: string }) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (!["READY", "OUT_FOR_DELIVERY"].includes(order.status)) {
    throw new AppError("El pedido todavía no está listo");
  }
  if (order.paidCents < order.totalCents) throw new AppError("Falta cobrar el saldo del pedido");
  const orderLines = await tx.orm.public.OrderLine.where({ orderId: order.id }).all();
  const payments = await tx.orm.public.OrderPayment.where({ orderId: order.id }).all();
  let cogs = 0;
  for (const line of orderLines) {
    const item = await tx.orm.public.Item.where({ id: line.itemId }).forUpdate().first();
    if (!item || !item.active) throw new AppError("Un producto del pedido ya no está disponible");
    if (item.stockMilli < line.qtyMilli) throw new AppError(`No hay existencia suficiente de ${item.name}`);
    await tx.orm.public.Item.where({ id: item.id }).update({ stockMilli: item.stockMilli - line.qtyMilli });
    cogs += lineValue(line.qtyMilli, line.unitCostCents);
  }
  const number = await nextNumber(tx, "sale");
  const hasPey = payments.some((payment) => payment.status === "PAID" && payment.method === "PEY");
  const sale = await tx.orm.public.Sale.create({
    number,
    shiftId: null,
    cashierId: input.actorId,
    customerId: order.customerId,
    status: "PAID",
    payMethod: hasPey ? "TRANSFER" : "CASH",
    channel: order.fulfillment === "DELIVERY" ? "DOMICILIO" : "RUTA",
    totalCents: order.totalCents,
    discountCents: order.discountCents,
    feeCents: 0,
  });
  for (const line of orderLines) {
    await tx.orm.public.SaleLine.create({
      saleId: sale.id,
      itemId: line.itemId,
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
    });
  }
  const journalLines: { systemKey: SystemKey; debit?: number; credit?: number }[] = [
    { systemKey: "ANTICIPOS_CLIENTES", debit: order.totalCents },
    { systemKey: "VENTAS", credit: order.totalCents },
  ];
  if (cogs > 0) journalLines.push({ systemKey: "COGS", debit: cogs }, { systemKey: "INV_PT", credit: cogs });
  await postJournal(tx, {
    description: `Pedido #${order.number} entregado`,
    sourceType: "SALE",
    sourceId: sale.id,
    createdById: input.actorId,
    lines: journalLines,
  });
  const nextStatus = order.fulfillment === "DELIVERY" ? "DELIVERED" : "PICKED_UP";
  await tx.orm.public.Order.where({ id: order.id }).update({
    status: nextStatus,
    deliveredAt: new Date(),
    closedAt: new Date(),
    saleId: sale.id,
  });
  await event(tx, order.id, "ORDER_FULFILLED", order.status, nextStatus, input.actorId, `Venta #${number}`);
  return { saleNumber: number, totalCents: order.totalCents };
}

export async function cancelOrder(
  tx: Tx,
  input: {
    orderId: string;
    actorId: string;
    actor: OrderActor;
    reason: string;
    penaltyPctOverride?: number;
  },
) {
  const order = await tx.orm.public.Order.where({ id: input.orderId }).forUpdate().first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  if (["DELIVERED", "PICKED_UP", "CLOSED", "CANCELLED", "EXPIRED", "NO_SHOW"].includes(order.status)) {
    throw new AppError("Ese pedido ya no se puede cancelar");
  }
  const payments = await tx.orm.public.OrderPayment.where({ orderId: order.id }).all();
  const reason = noteOf(input.reason, input.actor !== "CUSTOMER");
  const now = new Date();
  const minutes = Math.floor((now.getTime() - (order.confirmedAt ?? order.requestedAt).getTime()) / 60_000);
  const kitchenStarted = ["IN_KITCHEN", "READY", "OUT_FOR_DELIVERY"].includes(order.status);
  const daysBefore = order.scheduledFor
    ? Math.ceil((order.scheduledFor.getTime() - now.getTime()) / DAY_MS)
    : null;
  const rules = await tx.orm.public.CancellationRule.where({ active: true })
    .orderBy((row) => row.priority.asc())
    .all();
  const rule = rules.find((row) => {
    if (row.serviceType !== "ALL" && row.serviceType !== order.serviceType) return false;
    if (row.actor !== input.actor) return false;
    if (row.minMinutes !== null && minutes < row.minMinutes) return false;
    if (row.maxMinutes !== null && minutes > row.maxMinutes) return false;
    if (row.kitchenStarted !== null && row.kitchenStarted !== kitchenStarted) return false;
    if (row.minDaysBefore !== null && (daysBefore === null || daysBefore < row.minDaysBefore)) return false;
    if (row.maxDaysBefore !== null && (daysBefore === null || daysBefore > row.maxDaysBefore)) return false;
    return true;
  });
  const service = await tx.orm.public.ServiceType.where({ id: order.serviceType }).first();
  const fallbackPenalty = input.actor === "CUSTOMER" && kitchenStarted ? 50 : 0;
  const penaltyPct =
    input.actor === "CUSTOMER"
      ? rule?.penaltyPct ?? fallbackPenalty
      : Math.min(100, Math.max(0, input.penaltyPctOverride ?? rule?.penaltyPct ?? 0));
  const base = rule?.penaltyBase === "SUBTOTAL" ? order.subtotalCents : order.totalCents;
  const penalty = Math.round((base * penaltyPct) / 100);
  const paid = order.paidCents;
  const retain = Math.min(paid, penalty);
  const refund = Math.max(0, paid - retain);
  const charge = Math.max(0, penalty - retain);

  const admin = await tx.orm.public.Actor.where({ role: "ADMIN" }).first();
  const journalActor = admin?.id ?? input.actorId;
  const hasPey = payments.some((payment) => payment.status === "PAID" && payment.method === "PEY");
  if (retain > 0) {
    await postJournal(tx, {
      description: `Retención por cancelación pedido #${order.number}`,
      sourceType: "FINANCE",
      category: "PEDIDO",
      createdById: journalActor,
      lines: [
        { systemKey: "ANTICIPOS_CLIENTES", debit: retain },
        { systemKey: "INGRESOS_CANCELACION", credit: retain },
      ],
    });
  }
  if (refund > 0) {
    await postJournal(tx, {
      description: `Reembolso por cancelación pedido #${order.number}`,
      sourceType: "FINANCE",
      category: "PEDIDO",
      createdById: journalActor,
      lines: [
        { systemKey: "ANTICIPOS_CLIENTES", debit: refund },
        { systemKey: hasPey ? "BANCO" : "CAJA", credit: refund },
      ],
    });
  }
  if (charge > 0) {
    await tx.orm.public.CustomerCharge.create({
      customerId: order.customerId,
      orderId: order.id,
      amountCents: charge,
      status: "PENDING",
      note: reason,
    });
  }
  await tx.orm.public.Order.where({ id: order.id }).update({
    status: "CANCELLED",
    cancelReason: reason,
    cancelledAt: now,
    cancelledById: input.actorId,
  });
  await tx.orm.public.OrderCancellation.create({
    orderId: order.id,
    actor: input.actor,
    reason,
    ruleId: rule?.id ?? null,
    refundCents: refund,
    creditCents: 0,
    retainCents: retain,
    chargeCents: charge,
    createdById: input.actorId,
  });
  await event(tx, order.id, "ORDER_CANCELLED", order.status, "CANCELLED", input.actorId, reason);
  await audit(tx, {
    actorId: input.actorId,
    action: "order.cancel",
    entity: "Order",
    entityId: order.id,
    detail: { reason, penaltyPct, refund, retain, charge, serviceType: service?.id ?? order.serviceType },
  });
  return { refundCents: refund, retainCents: retain, chargeCents: charge };
}

export async function waiveCustomerCharge(tx: Tx, input: { chargeId: string; actorId: string; note?: string }) {
  const charge = await tx.orm.public.CustomerCharge.where({ id: input.chargeId }).forUpdate().first();
  if (!charge) throw new AppError("Cargo no encontrado", 404);
  await tx.orm.public.CustomerCharge.where({ id: charge.id }).update({ status: "WAIVED" });
  await audit(tx, {
    actorId: input.actorId,
    action: "order.charge.waive",
    entity: "CustomerCharge",
    entityId: charge.id,
    detail: { amountCents: charge.amountCents, note: input.note ?? null },
  });
  return { ok: true };
}

async function orderSummary(order: {
  id: string;
  number: number;
  customerId: string;
  serviceType: string;
  fulfillment: "DELIVERY" | "PICKUP";
  status: string;
  scheduledFor: Date | null;
  deliveryAddress: string | null;
  distanceMeters: number | null;
  latitude: number | null;
  longitude: number | null;
  deviceLatitude: number | null;
  deviceLongitude: number | null;
  deviceAccuracyMeters: number | null;
  gpsMismatchMeters: number | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  depositCents: number;
  balanceCents: number;
  paidCents: number;
  notes: string | null;
  cancelReason: string | null;
  saleId: string | null;
  requestedAt: Date;
  acceptedAt: Date | null;
  paymentDueAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: order.id,
    number: order.number,
    customerId: order.customerId,
    serviceType: order.serviceType,
    fulfillment: order.fulfillment,
    status: order.status,
    scheduledFor: order.scheduledFor?.toISOString() ?? null,
    deliveryAddress: order.deliveryAddress,
    distanceMeters: order.distanceMeters,
    latitude: order.latitude,
    longitude: order.longitude,
    deviceLatitude: order.deviceLatitude,
    deviceLongitude: order.deviceLongitude,
    deviceAccuracyMeters: order.deviceAccuracyMeters,
    gpsMismatchMeters: order.gpsMismatchMeters,
    subtotalCents: order.subtotalCents,
    deliveryFeeCents: order.deliveryFeeCents,
    totalCents: order.totalCents,
    depositCents: order.depositCents,
    balanceCents: order.balanceCents,
    paidCents: order.paidCents,
    pendingCents: Math.max(0, order.totalCents - order.paidCents),
    notes: order.notes,
    cancelReason: order.cancelReason,
    saleId: order.saleId ?? null,
    requestedAt: order.requestedAt.toISOString(),
    acceptedAt: order.acceptedAt?.toISOString() ?? null,
    paymentDueAt: order.paymentDueAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
  };
}

function orderAccess(
  order: {
    status: string;
    paidCents: number;
    depositCents: number;
    totalCents: number;
    paymentDueAt: Date | null;
    fulfillment: "DELIVERY" | "PICKUP";
    subtotalCents: number;
  },
  service: {
    kitchenPayment: string | null;
    depositPct: number;
    deliveryMinOrderCents: number;
    deliveryMinSuggested: boolean;
  } | null,
) {
  const requiredCents = service ? paymentRequiredCents(order, service) : order.totalCents;
  return {
    kitchenPayment: service ? kitchenPaymentOf(service) : "FULL",
    kitchenRequiredCents: requiredCents,
    canSendToKitchen:
      order.status === "CONFIRMED" && (requiredCents <= 0 || order.paidCents >= requiredCents),
    paymentHoldExpired: Boolean(
      order.paymentDueAt &&
        order.paymentDueAt.getTime() <= Date.now() &&
        order.paidCents < requiredCents,
    ),
    belowSuggestedMin: Boolean(
      service &&
        order.fulfillment === "DELIVERY" &&
        service.deliveryMinSuggested &&
        order.subtotalCents < service.deliveryMinOrderCents,
    ),
  };
}

export async function orderView(client: Tx | typeof db, orderId: string) {
  const order = await client.orm.public.Order.where({ id: orderId })
    .include("lines", (line) => line.include("item", (item) => item.select("name", "sku", "unit")))
    .include("payments")
    .include("events")
    .include("cancellations")
    .include("reviews")
    .first();
  if (!order) throw new AppError("Pedido no encontrado", 404);
  const [customer, charges, service, pendingPayments] = await Promise.all([
    client.orm.public.Actor.where({ id: order.customerId }).select("displayName", "email", "phone").first(),
    client.orm.public.CustomerCharge.where({ orderId: order.id }).all(),
    client.orm.public.ServiceType.where({ id: order.serviceType }).first(),
    pendingOrderPayments(order.payments),
  ]);
  return {
    ...(await orderSummary(order)),
    ...orderAccess(order, service),
    customer: {
      id: order.customerId,
      name: customer?.displayName ?? "Cliente",
      email: customer?.email ?? null,
      phone: customer?.phone ?? null,
    },
    lines: order.lines.map((line) => ({
      id: line.id,
      itemId: line.itemId,
      name: line.item?.name ?? "Producto",
      qtyMilli: line.qtyMilli,
      unitPriceCents: line.unitPriceCents,
      totalCents: lineValue(line.qtyMilli, line.unitPriceCents),
      notes: line.notes,
    })),
    payments: order.payments.map((payment) => ({
      id: payment.id,
      orderId: payment.orderId,
      kind: payment.kind,
      method: payment.method,
      status: payment.status,
      amountCents: payment.amountCents,
      feeCents: payment.feeCents,
      providerRef: payment.providerRef,
      paidAt: payment.paidAt,
      createdById: payment.createdById,
      createdAt: payment.createdAt,
    })),
    pendingPayments,
    events: order.events,
    cancellations: order.cancellations,
    reviews: order.reviews.map((review) => ({
      id: review.id,
      itemId: review.itemId,
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      createdAt: review.createdAt.toISOString(),
      updatedAt: review.updatedAt.toISOString(),
    })),
    charges,
  };
}

export async function ordersList(client: Tx | typeof db, status?: string) {
  const all = await client.orm.public.Order.orderBy((row) => row.createdAt.desc()).limit(200).all();
  const orders = status ? all.filter((order) => order.status === status) : all;
  const orderIds = orders.map((order) => order.id);
  const [customers, services, lines, items] = await Promise.all([
    client.orm.public.Actor.where((row) => row.role.eq("CLIENTE")).all(),
    client.orm.public.ServiceType.all(),
    orderIds.length ? client.orm.public.OrderLine.where((row) => row.orderId.in(orderIds)).all() : Promise.resolve([]),
    client.orm.public.Item.select("id", "name", "stockMilli").all(),
  ]);
  const customerById = new Map(customers.map((row) => [row.id, row]));
  const serviceById = new Map(services.map((service) => [service.id, service]));
  const itemById = new Map(items.map((item) => [item.id, item]));
  const linesByOrder = new Map<string, typeof lines>();
  for (const line of lines) {
    const current = linesByOrder.get(line.orderId) ?? [];
    current.push(line);
    linesByOrder.set(line.orderId, current);
  }
  return orders.map((order) => {
    const customer = customerById.get(order.customerId);
    const shortages = (linesByOrder.get(order.id) ?? [])
      .map((line) => {
        const item = itemById.get(line.itemId);
        return {
          itemId: line.itemId,
          name: item?.name ?? "Producto",
          neededMilli: line.qtyMilli,
          stockMilli: item?.stockMilli ?? 0,
        };
      })
      .filter((line) => line.stockMilli < line.neededMilli);
    return {
      ...order,
      ...orderAccess(order, serviceById.get(order.serviceType) ?? null),
      customerName: customer?.displayName ?? "Cliente",
      customerPhone: customer?.phone ?? null,
      shortages,
    };
  });
}

export async function customerOrders(client: Tx | typeof db, customerId: string) {
  const [orders, services] = await Promise.all([
    client.orm.public.Order.where({ customerId }).orderBy((row) => row.createdAt.desc()).limit(50).all(),
    client.orm.public.ServiceType.all(),
  ]);
  const serviceById = new Map(services.map((service) => [service.id, service]));
  return orders.map((order) => ({
    ...order,
    ...orderAccess(order, serviceById.get(order.serviceType) ?? null),
    customerName: "",
  }));
}

export { orderSummary };
