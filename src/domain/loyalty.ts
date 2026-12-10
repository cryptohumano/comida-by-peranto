import { AppError } from "./errors.ts";
import type { Tx } from "./ledger.ts";
import { canonicalDid, parseDid } from "./peranto.ts";

export function monthKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
  })
    .format(date)
    .slice(0, 7);
}

export function discountOf(totalCents: number, bps: number) {
  const rate = Math.min(10_000, Math.max(0, Math.floor(bps)));
  return Math.min(totalCents, Math.round((totalCents * rate) / 10_000));
}

export async function ensureProgram(tx: Tx) {
  const existing = await tx.orm.public.LoyaltyProgram.where({ id: "shop" }).first();
  if (existing) return existing;
  return tx.orm.public.LoyaltyProgram.create({
    id: "shop",
    starsPerPiece: 1,
    monthGoal: 8,
    rewardKind: "DISCOUNT",
    discountBps: 1000,
    giftName: "Una papa de cortesía",
  });
}

export function memberContextFromPresentation(presentation: unknown): { fullName?: string; credHash?: string } {
  if (!presentation || typeof presentation !== "object") return {};
  const body = presentation as Record<string, unknown>;
  const credential = body.credential as Record<string, unknown> | undefined;
  const subject = credential?.credentialSubject as Record<string, unknown> | undefined;
  const fullName = typeof subject?.fullName === "string" ? subject.fullName.trim() : undefined;
  let credHash = String(credential?.credHash || body.credHash || "")
    .trim()
    .toLowerCase();
  if (credHash.startsWith("0x")) credHash = credHash.slice(2);
  return { fullName: fullName || undefined, credHash: /^[0-9a-f]{64}$/.test(credHash) ? `0x${credHash}` : undefined };
}

async function linkPresentationCredential(tx: Tx, actorId: string, presentation: unknown) {
  const { credHash } = memberContextFromPresentation(presentation);
  if (!credHash) return;
  const cred = await tx.orm.public.IssuedCredential.where({ credHash }).first();
  if (!cred || cred.status !== "ACTIVE") return;
  if (cred.actorId !== actorId) {
    await tx.orm.public.IssuedCredential.where({ id: cred.id }).update({ actorId });
  }
}

/** Login con DID o presentación Member: crea cliente si es nuevo; respeta personal ya dado de alta. */
export async function loginActorFromDid(tx: Tx, did: string, presentation?: unknown) {
  const { fullName } = memberContextFromPresentation(presentation);
  const actor = await ensureCustomer(tx, did, fullName);
  if (presentation) await linkPresentationCredential(tx, actor.id, presentation);
  return actor;
}

export async function ensureCustomer(tx: Tx, did: string, displayName?: string) {
  const canonical = canonicalDid(did);
  const name = displayName?.trim();
  const existing = await tx.orm.public.Actor.where({ did: canonical }).first();
  if (existing) {
    if (existing.mergedAt) {
      throw new AppError("Esa cuenta se unificó con otra. Entra con tu cuenta principal.");
    }
    if (existing.status !== "ACTIVE") throw new AppError("Esa cuenta está suspendida");
    if (name && existing.role === "CLIENTE") {
      const autoNamed = /^Cliente 0x/i.test(existing.displayName);
      const nextDisplay = autoNamed ? name : existing.displayName;
      if (name !== existing.didName || nextDisplay !== existing.displayName) {
        const patch: Record<string, string> = { didName: name };
        if (nextDisplay !== existing.displayName) patch.displayName = nextDisplay;
        await tx.orm.public.Actor.where({ id: existing.id }).update(patch);
        return { ...existing, ...patch };
      }
    }
    return existing;
  }
  const parsed = parseDid(canonical);
  const short = `${parsed.address.slice(0, 6)}...${parsed.address.slice(-5)}`;
  return tx.orm.public.Actor.create({
    displayName: name || `Cliente ${short}`,
    did: canonical,
    didName: name || null,
    address: parsed.address,
    role: "CLIENTE",
    status: "ACTIVE",
  });
}

/** El alta de CiGo deja la identidad como cliente. Si estaba ligada a un puesto, el puesto conserva su correo. */
export async function assignCustomer(tx: Tx, did: string, displayName?: string) {
  const canonical = canonicalDid(did);
  const existing = await tx.orm.public.Actor.where({ did: canonical }).forUpdate().first();
  let releasedName: string | null = null;
  if (existing && existing.role !== "CLIENTE") {
    if (existing.status !== "ACTIVE") throw new AppError("Esa cuenta está suspendida");
    releasedName = existing.displayName;
    await tx.orm.public.Actor.where({ id: existing.id }).update({ did: null, address: null });
  }
  return { customer: await ensureCustomer(tx, canonical, displayName), releasedName };
}

export async function loyaltyCard(tx: Tx, actorId: string) {
  const program = await ensureProgram(tx);
  const key = monthKey();
  const stamps = await tx.orm.public.LoyaltyStamp.where({ actorId, monthKey: key }).all();
  const redeemed = await tx.orm.public.LoyaltyRedemption.where({ actorId, monthKey: key }).first();
  return {
    stars: stamps.reduce((sum, row) => sum + row.stars, 0),
    goal: program.monthGoal,
    starsPerPiece: program.starsPerPiece,
    rewardKind: program.rewardKind,
    discountBps: program.discountBps,
    giftName: program.giftName,
    redeemed: Boolean(redeemed),
    monthKey: key,
  };
}

export type LoyaltyPlan = {
  customerId: string;
  stars: number;
  monthKey: string;
  discountCents: number;
  gift: string | null;
  crosses: boolean;
  rewardKind: "DISCOUNT" | "GIFT";
  starsMonth: number;
  goal: number;
};

/** Reserva la fila del cliente y decide el premio de este ticket, sin anotarlo todavía. */
export async function planLoyalty(
  tx: Tx,
  input: { customerId: string; pieces: number; grossCents: number },
): Promise<LoyaltyPlan | null> {
  const customer = await tx.orm.public.Actor.where({ id: input.customerId }).forUpdate().first();
  if (!customer || customer.status !== "ACTIVE" || customer.role !== "CLIENTE") {
    throw new AppError("El cliente no tiene una cuenta activa");
  }
  const program = await ensureProgram(tx);
  const stars = input.pieces * program.starsPerPiece;
  if (stars <= 0) return null;
  const key = monthKey();
  const prior = await tx.orm.public.LoyaltyStamp.where({ actorId: customer.id, monthKey: key }).all();
  const soFar = prior.reduce((sum, row) => sum + row.stars, 0);
  const redeemed = await tx.orm.public.LoyaltyRedemption.where({ actorId: customer.id, monthKey: key }).first();
  const crosses = !redeemed && soFar + stars >= program.monthGoal && program.monthGoal > 0;
  const discountCents =
    crosses && program.rewardKind === "DISCOUNT" ? discountOf(input.grossCents, program.discountBps) : 0;
  return {
    customerId: customer.id,
    stars,
    monthKey: key,
    discountCents,
    gift: crosses && program.rewardKind === "GIFT" ? program.giftName : null,
    crosses,
    rewardKind: program.rewardKind,
    starsMonth: soFar + stars,
    goal: program.monthGoal,
  };
}

export async function commitLoyalty(tx: Tx, saleId: string, plan: LoyaltyPlan) {
  await tx.orm.public.LoyaltyStamp.create({
    actorId: plan.customerId,
    saleId,
    stars: plan.stars,
    monthKey: plan.monthKey,
  });
  if (!plan.crosses) return;
  await tx.orm.public.LoyaltyRedemption.create({
    actorId: plan.customerId,
    saleId,
    monthKey: plan.monthKey,
    kind: plan.rewardKind,
    note: plan.gift,
  });
}

export async function releaseLoyalty(tx: Tx, saleId: string) {
  await tx.orm.public.LoyaltyRedemption.where({ saleId }).deleteAll();
  await tx.orm.public.LoyaltyStamp.where({ saleId }).deleteAll();
}
