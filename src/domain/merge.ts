import { AppError } from "./errors.ts";
import type { Tx } from "./ledger.ts";
import { audit } from "./ops.ts";
import { monthKey } from "./loyalty.ts";
import { mergedMarketingStatus, starsKeptForMonth } from "./merge-policy.ts";

export type MergeMode = "SELF" | "ADMIN";
export type MergeProofMethod = "GOOGLE" | "DID" | "PASSWORD" | "ADMIN";

export type MergePerson = {
  id: string;
  displayName: string;
  email: string | null;
  did: string | null;
  didName: string | null;
  googleLinked: boolean;
  googleName: string | null;
  hasPassword: boolean;
  createdAt: string;
};

export type MergePreview = {
  monthKey: string;
  target: MergePerson;
  source: MergePerson;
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
  marketing: {
    target: boolean;
    source: boolean;
    statusAfter: string | null;
  };
  access: {
    google: boolean;
    did: boolean;
    password: boolean;
    moved: string[];
    retired: string[];
  };
};

export type MergeResult = MergePreview & {
  moved: {
    orders: number;
    sales: number;
    reviews: number;
    addresses: number;
    charges: number;
    stampsMoved: number;
    stampsRemoved: number;
    redemptionsMoved: number;
    redemptionsRemoved: number;
    credentialsMoved: number;
    credentialsRetired: number;
    sessionsRevoked: number;
  };
};

type ActorRow = {
  id: string;
  displayName: string;
  email: string | null;
  passwordHash: string | null;
  mustChangePassword: boolean;
  passwordChangedAt: Date | null;
  did: string | null;
  didName: string | null;
  nickname: string | null;
  googleSub: string | null;
  googleName: string | null;
  address: string | null;
  phone: string | null;
  role: string;
  status: string;
  mergedAt: Date | null;
  createdAt: Date;
};

const ACTIVE_ORDER_BLOCKLIST = [
  "DELIVERED",
  "PICKED_UP",
  "CLOSED",
  "CANCELLED",
  "EXPIRED",
  "NO_SHOW",
];

function person(actor: ActorRow): MergePerson {
  return {
    id: actor.id,
    displayName: actor.displayName,
    email: actor.email,
    did: actor.did,
    didName: actor.didName,
    googleLinked: Boolean(actor.googleSub),
    googleName: actor.googleName,
    hasPassword: Boolean(actor.passwordHash),
    createdAt: actor.createdAt.toISOString(),
  };
}

function starsOf(rows: { stars: number; monthKey: string }[], key: string) {
  return rows.filter((row) => row.monthKey === key).reduce((sum, row) => sum + row.stars, 0);
}

async function sourceCredentials(tx: Tx, source: ActorRow) {
  const own = await tx.orm.public.IssuedCredential.where({ actorId: source.id }).all();
  if (!source.did) return own;
  const byDid = await tx.orm.public.IssuedCredential.where({ subjectDid: source.did }).all();
  const unique = new Map([...own, ...byDid].map((row) => [row.id, row]));
  return [...unique.values()];
}

function validatePair(target: ActorRow, source: ActorRow) {
  if (target.id === source.id) throw new AppError("Elige dos cuentas distintas para unificar", 409);
  if (target.role !== "CLIENTE" || source.role !== "CLIENTE") {
    throw new AppError("Solo se pueden unificar cuentas de cliente", 403);
  }
  if (target.status !== "ACTIVE") {
    throw new AppError("La cuenta que se conserva debe estar activa", 409);
  }
  if (source.status !== "ACTIVE") {
    throw new AppError("La cuenta que se integra debe estar activa", 409);
  }
  if (target.mergedAt) throw new AppError("La cuenta que se conserva ya fue unificada", 409);
  if (source.mergedAt) throw new AppError("La cuenta que se integra ya fue unificada", 409);
}

async function buildPreview(tx: Tx, target: ActorRow, source: ActorRow): Promise<MergePreview> {
  validatePair(target, source);
  const key = monthKey();
  const [orders, sales, reviews, addresses, charges, sessions, credentials, targetStamps, sourceStamps, targetRedemption, sourceRedemption, targetMarketing, sourceMarketing] =
    await Promise.all([
      tx.orm.public.Order.where({ customerId: source.id }).all(),
      tx.orm.public.Sale.where({ customerId: source.id }).all(),
      tx.orm.public.ItemReview.where({ customerId: source.id }).all(),
      tx.orm.public.CustomerAddress.where({ actorId: source.id }).all(),
      tx.orm.public.CustomerCharge.where({ customerId: source.id }).all(),
      tx.orm.public.Session.where({ actorId: source.id }).all(),
      sourceCredentials(tx, source),
      tx.orm.public.LoyaltyStamp.where({ actorId: target.id }).all(),
      tx.orm.public.LoyaltyStamp.where({ actorId: source.id }).all(),
      tx.orm.public.LoyaltyRedemption.where({ actorId: target.id, monthKey: key }).first(),
      tx.orm.public.LoyaltyRedemption.where({ actorId: source.id, monthKey: key }).first(),
      tx.orm.public.BetaInterest.where({ actorId: target.id }).first(),
      tx.orm.public.BetaInterest.where({ actorId: source.id }).first(),
    ]);

  const targetStars = starsOf(targetStamps, key);
  const sourceStars = starsOf(sourceStamps, key);
  const moved: string[] = [];
  const retired: string[] = [];
  if (!target.googleSub && source.googleSub) moved.push("Google");
  if (source.googleSub && target.googleSub) retired.push("Google");
  if (!target.did && source.did) moved.push("DID");
  if (source.did && target.did) retired.push("DID");
  if (!target.passwordHash && source.passwordHash) moved.push("Contraseña");
  if (source.passwordHash && target.passwordHash) retired.push("Contraseña");

  const statusAfter = mergedMarketingStatus(targetMarketing?.status, sourceMarketing?.status);

  return {
    monthKey: key,
    target: person(target),
    source: person(source),
    counts: {
      orders: orders.length,
      activeOrders: orders.filter((order) => !ACTIVE_ORDER_BLOCKLIST.includes(order.status)).length,
      sales: sales.length,
      reviews: reviews.length,
      addresses: addresses.length,
      charges: charges.length,
      credentials: credentials.length,
      sessions: sessions.length,
    },
    loyalty: {
      targetStars,
      sourceStars,
      starsKept: starsKeptForMonth(targetStars, sourceStars),
      targetRedeemed: Boolean(targetRedemption),
      sourceRedeemed: Boolean(sourceRedemption),
      redeemedAfter: Boolean(targetRedemption || sourceRedemption),
    },
    marketing: {
      target: Boolean(targetMarketing),
      source: Boolean(sourceMarketing),
      statusAfter,
    },
    access: {
      google: Boolean(target.googleSub || source.googleSub),
      did: Boolean(target.did || source.did),
      password: Boolean(target.passwordHash || source.passwordHash),
      moved,
      retired,
    },
  };
}

export async function mergePreview(
  tx: Tx,
  input: { targetId: string; sourceId: string },
): Promise<MergePreview> {
  const [target, source] = await Promise.all([
    tx.orm.public.Actor.where({ id: input.targetId }).first(),
    tx.orm.public.Actor.where({ id: input.sourceId }).first(),
  ]);
  if (!target) throw new AppError("La cuenta que se conserva no existe", 404);
  if (!source) throw new AppError("La cuenta que se integra no existe", 404);
  return buildPreview(tx, target as ActorRow, source as ActorRow);
}

/** Mueve el historial de una cuenta a otra y deja la de origen como lápida sin acceso. */
export async function mergeAccounts(
  tx: Tx,
  input: {
    targetId: string;
    sourceId: string;
    actorId: string;
    mode: MergeMode;
    proofMethod: MergeProofMethod;
  },
): Promise<MergeResult> {
  const [target, source] = await Promise.all([
    tx.orm.public.Actor.where({ id: input.targetId }).forUpdate().first(),
    tx.orm.public.Actor.where({ id: input.sourceId }).forUpdate().first(),
  ]);
  if (!target) throw new AppError("La cuenta que se conserva no existe", 404);
  if (!source) throw new AppError("La cuenta que se integra no existe", 404);
  validatePair(target as ActorRow, source as ActorRow);
  const targetActor = target as ActorRow;
  const sourceActor = source as ActorRow;
  const preview = await buildPreview(tx, targetActor, sourceActor);
  const key = preview.monthKey;

  const orders = await tx.orm.public.Order.where({ customerId: sourceActor.id }).all();
  await tx.orm.public.Order.where({ customerId: sourceActor.id }).updateAll({ customerId: targetActor.id });
  const sales = await tx.orm.public.Sale.where({ customerId: sourceActor.id }).all();
  await tx.orm.public.Sale.where({ customerId: sourceActor.id }).updateAll({ customerId: targetActor.id });
  const reviews = await tx.orm.public.ItemReview.where({ customerId: sourceActor.id }).all();
  await tx.orm.public.ItemReview.where({ customerId: sourceActor.id }).updateAll({ customerId: targetActor.id });
  const charges = await tx.orm.public.CustomerCharge.where({ customerId: sourceActor.id }).all();
  await tx.orm.public.CustomerCharge.where({ customerId: sourceActor.id }).updateAll({ customerId: targetActor.id });
  const addresses = await tx.orm.public.CustomerAddress.where({ actorId: sourceActor.id }).all();
  if (addresses.length) {
    const targetAddresses = await tx.orm.public.CustomerAddress.where({ actorId: targetActor.id }).all();
    const targetHasDefault = targetAddresses.some((row) => row.isDefault);
    await tx.orm.public.CustomerAddress.where({ actorId: sourceActor.id }).updateAll({
      actorId: targetActor.id,
      isDefault: false,
    });
    if (!targetHasDefault) {
      const preferred = addresses.find((row) => row.isDefault) ?? addresses[0];
      await tx.orm.public.CustomerAddress.where({ id: preferred.id }).update({ isDefault: true });
    }
  }
  const sessions = await tx.orm.public.Session.where({ actorId: sourceActor.id }).all();
  await tx.orm.public.Session.where({ actorId: sourceActor.id }).deleteAll();

  // Lealtad: el mes en curso conserva el mayor saldo, nunca la suma.
  const targetStamps = await tx.orm.public.LoyaltyStamp.where({ actorId: targetActor.id }).all();
  const sourceStamps = await tx.orm.public.LoyaltyStamp.where({ actorId: sourceActor.id }).all();
  const targetStars = starsOf(targetStamps, key);
  const sourceStars = starsOf(sourceStamps, key);
  let stampsMoved = 0;
  let stampsRemoved = 0;
  if (sourceStars > targetStars) {
    const targetCurrent = targetStamps.filter((row) => row.monthKey === key);
    stampsRemoved += targetCurrent.length;
    await tx.orm.public.LoyaltyStamp.where({ actorId: targetActor.id, monthKey: key }).deleteAll();
    stampsMoved += sourceStamps.length;
    await tx.orm.public.LoyaltyStamp.where({ actorId: sourceActor.id }).updateAll({ actorId: targetActor.id });
  } else {
    const sourceCurrent = sourceStamps.filter((row) => row.monthKey === key);
    stampsRemoved += sourceCurrent.length;
    await tx.orm.public.LoyaltyStamp.where({ actorId: sourceActor.id, monthKey: key }).deleteAll();
    stampsMoved += sourceStamps.length - sourceCurrent.length;
    await tx.orm.public.LoyaltyStamp.where({ actorId: sourceActor.id }).updateAll({ actorId: targetActor.id });
  }
  const sourceRedemptions = await tx.orm.public.LoyaltyRedemption.where({ actorId: sourceActor.id }).all();
  let redemptionsMoved = 0;
  let redemptionsRemoved = 0;
  for (const redemption of sourceRedemptions) {
    const taken = await tx.orm.public.LoyaltyRedemption.where({
      actorId: targetActor.id,
      monthKey: redemption.monthKey,
    }).first();
    if (taken) {
      await tx.orm.public.LoyaltyRedemption.where({ id: redemption.id }).delete();
      redemptionsRemoved += 1;
    } else {
      await tx.orm.public.LoyaltyRedemption.where({ id: redemption.id }).update({ actorId: targetActor.id });
      redemptionsMoved += 1;
    }
  }

  // Marketing: si cualquiera de las dos cuentas se dio de baja, la unión respeta la baja.
  const targetMarketing = await tx.orm.public.BetaInterest.where({ actorId: targetActor.id }).first();
  const sourceMarketing = await tx.orm.public.BetaInterest.where({ actorId: sourceActor.id }).first();
  if (targetMarketing && sourceMarketing) {
    const optedOut = targetMarketing.status === "OPTED_OUT" || sourceMarketing.status === "OPTED_OUT";
    const statusAfter = mergedMarketingStatus(targetMarketing.status, sourceMarketing.status);
    await tx.orm.public.BetaInterest.where({ id: targetMarketing.id }).update({
      displayName: optedOut ? null : (targetMarketing.displayName ?? sourceMarketing.displayName),
      email: optedOut ? null : (targetMarketing.email ?? sourceMarketing.email),
      phone: optedOut ? null : (targetMarketing.phone ?? sourceMarketing.phone),
      consentEmail: optedOut ? false : targetMarketing.consentEmail || sourceMarketing.consentEmail,
      consentWhatsapp: optedOut ? false : targetMarketing.consentWhatsapp || sourceMarketing.consentWhatsapp,
      consentVersion: targetMarketing.consentVersion ?? sourceMarketing.consentVersion,
      status: statusAfter ?? targetMarketing.status,
      notes: optedOut
        ? "Unificación de cuentas: se respetó la baja de marketing"
        : targetMarketing.notes,
    });
    await tx.orm.public.BetaInterest.where({ id: sourceMarketing.id }).delete();
  } else if (sourceMarketing) {
    await tx.orm.public.BetaInterest.where({ id: sourceMarketing.id }).update({ actorId: targetActor.id });
  }

  // Accesos: se mueve lo que la cuenta destino todavía no tiene. Lo demás queda retirado.
  const targetPatch: Record<string, unknown> = {};
  const sourcePatch: Record<string, unknown> = {
    displayName: "Cuenta unificada",
    passwordHash: null,
    mustChangePassword: false,
    passwordChangedAt: null,
    nickname: null,
    googleName: null,
    didName: null,
    phone: null,
    status: "SUSPENDED",
    mergedIntoId: targetActor.id,
    mergedAt: new Date(),
  };
  let didMoved = false;
  if (!targetActor.googleSub && sourceActor.googleSub) {
    targetPatch.googleSub = sourceActor.googleSub;
    sourcePatch.googleSub = null;
    const movedName =
      sourceActor.googleName ??
      (sourceActor.displayName !== "Cuenta unificada" ? sourceActor.displayName : null);
    if (movedName) targetPatch.googleName = movedName;
  }
  if (!targetActor.email && sourceActor.email) {
    targetPatch.email = sourceActor.email;
    sourcePatch.email = null;
  }
  if (!targetActor.did && sourceActor.did) {
    targetPatch.did = sourceActor.did;
    targetPatch.address = sourceActor.address;
    const movedName =
      sourceActor.didName ??
      (sourceActor.displayName !== "Cuenta unificada" ? sourceActor.displayName : null);
    if (movedName) targetPatch.didName = movedName;
    sourcePatch.did = null;
    sourcePatch.address = null;
    didMoved = true;
  }
  // Si el nombre del proveedor nunca se guardó, el nombre visible sirve de respaldo.
  if (targetActor.googleSub && !targetActor.googleName && !targetPatch.googleName) {
    targetPatch.googleName = targetActor.displayName;
  }
  if (targetActor.did && !targetActor.didName && !targetPatch.didName) {
    targetPatch.didName = targetActor.displayName;
  }
  if (!targetActor.passwordHash && sourceActor.passwordHash) {
    targetPatch.passwordHash = sourceActor.passwordHash;
    targetPatch.passwordChangedAt = sourceActor.passwordChangedAt;
    targetPatch.mustChangePassword = sourceActor.mustChangePassword;
  }
  if (!targetActor.nickname && sourceActor.nickname) {
    targetPatch.nickname = sourceActor.nickname;
  }
  sourcePatch.nickname = null;
  if (!targetActor.phone && sourceActor.phone) targetPatch.phone = sourceActor.phone;
  if (!sourceActor.did || didMoved) sourcePatch.address = null;
  if (targetActor.createdAt.getTime() > sourceActor.createdAt.getTime()) {
    targetPatch.createdAt = sourceActor.createdAt;
  }

  const credentials = await sourceCredentials(tx, sourceActor);
  let credentialsMoved = 0;
  let credentialsRetired = 0;
  if (sourceActor.did && didMoved) {
    for (const credential of credentials) {
      await tx.orm.public.IssuedCredential.where({ id: credential.id }).update({ actorId: targetActor.id });
      credentialsMoved += 1;
    }
  } else if (sourceActor.did) {
    const revokedAt = new Date();
    const revoke = {
      status: "REVOKED",
      revokedAt,
      revokeReason: "La cuenta se unificó con otra",
    } as const;
    await tx.orm.public.IssuedCredential.where({ subjectDid: sourceActor.did, status: "ACTIVE" }).updateAll(revoke);
    await tx.orm.public.IssuedCredential.where({ actorId: sourceActor.id, status: "ACTIVE" }).updateAll(revoke);
    for (const credential of credentials) {
      if (credential.status === "ACTIVE") credentialsRetired += 1;
      await tx.orm.public.IssuedCredential.where({ id: credential.id }).update({
        actorId: null,
        subjectDid: "",
        fullName: "",
        phone: null,
        jwt: "",
        note: null,
      });
    }
  } else {
    for (const credential of credentials) {
      await tx.orm.public.IssuedCredential.where({ id: credential.id }).update({ actorId: targetActor.id });
      credentialsMoved += 1;
    }
  }

  await tx.orm.public.Actor.where({ id: sourceActor.id }).update(sourcePatch);
  if (Object.keys(targetPatch).length) {
    await tx.orm.public.Actor.where({ id: targetActor.id }).update(targetPatch);
  }
  if (sourceActor.email && !targetActor.email) {
    await tx.orm.public.LoginAttempt.where({ key: sourceActor.email }).deleteAll();
  }

  const result: MergeResult = {
    ...preview,
    moved: {
      orders: orders.length,
      sales: sales.length,
      reviews: reviews.length,
      addresses: addresses.length,
      charges: charges.length,
      stampsMoved,
      stampsRemoved,
      redemptionsMoved,
      redemptionsRemoved,
      credentialsMoved,
      credentialsRetired,
      sessionsRevoked: sessions.length,
    },
  };

  await audit(tx, {
    actorId: input.actorId,
    action: input.mode === "ADMIN" ? "account.merge.admin" : "account.merge",
    entity: "Actor",
    entityId: targetActor.id,
    detail: {
      sourceId: sourceActor.id,
      mode: input.mode,
      proofMethod: input.proofMethod,
      ...result.moved,
      starsKept: result.loyalty.starsKept,
    },
  });
  return result;
}
