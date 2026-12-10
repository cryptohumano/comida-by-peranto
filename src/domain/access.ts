import { db } from "../prisma/db.ts";
import type { Tx } from "./ledger.ts";

type Client = typeof db | Tx;

/** Eventos de acceso que alimentan el dashboard y tienen retención corta. */
export const ACCESS_ACTIONS = [
  "auth.login",
  "auth.logout",
  "auth.login.failed",
  "auth.session.expired",
  "auth.sessions.revoked",
  "access.ip.view",
] as const;

export type AccessAction = (typeof ACCESS_ACTIONS)[number];

export const ACCESS_RETENTION_DAYS = 90;
export const LOGIN_ATTEMPT_RETENTION_HOURS = 24;

export function maskIp(ip: string | null): string | null {
  const value = ip?.trim();
  if (!value) return null;
  if (value.includes(":")) {
    const parts = value.split(":");
    return `${parts.slice(0, 2).join(":")}:…`;
  }
  const parts = value.split(".");
  if (parts.length !== 4) return value;
  return `${parts[0]}.${parts[1]}.x.x`;
}

type Detail = Record<string, unknown>;

function parseDetail(value: string | null): Detail {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Detail) : {};
  } catch {
    return {};
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function accessOverview(client: Client) {
  const now = new Date();
  const [sessions, logs, actors] = await Promise.all([
    client.orm.public.Session.where((session) => session.expiresAt.gt(now))
      .include("actor", (actor) => actor.select("displayName", "role", "email", "status"))
      .orderBy((session) => session.createdAt.desc())
      .limit(100)
      .all(),
    client.orm.public.AuditLog.where((event) => event.action.in([...ACCESS_ACTIONS]))
      .orderBy((event) => event.createdAt.desc())
      .limit(100)
      .all(),
    client.orm.public.Actor.select("id", "displayName", "role").all(),
  ]);
  const names = new Map(actors.map((actor) => [actor.id, actor.displayName]));
  const roles = new Map(actors.map((actor) => [actor.id, actor.role]));

  return {
    sessions: sessions.map((session) => ({
      id: session.id,
      actorId: session.actorId,
      actorName: session.actor?.displayName ?? names.get(session.actorId) ?? "—",
      role: session.actor?.role ?? roles.get(session.actorId) ?? null,
      authMethod: session.authMethod,
      ip: maskIp(session.ip),
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
    })),
    events: logs.map((event) => {
      const detail = parseDetail(event.detail);
      const actorName =
        (event.actorId ? names.get(event.actorId) : null) ??
        text(detail.email) ??
        (event.actorId ? "—" : "Sistema");
      return {
        id: event.id,
        action: event.action,
        actorId: event.actorId,
        actorName,
        role: event.actorId ? roles.get(event.actorId) ?? null : null,
        method: text(detail.method),
        ip: maskIp(text(detail.ip)),
        userAgent: text(detail.userAgent),
        createdAt: event.createdAt,
      };
    }),
  };
}

export async function sessionFullIp(client: Client, sessionId: string): Promise<string | null> {
  const session = await client.orm.public.Session.where({ id: sessionId }).first();
  return session?.ip ?? null;
}

export async function eventFullIp(client: Client, eventId: string): Promise<string | null> {
  const event = await client.orm.public.AuditLog.where({ id: eventId }).first();
  return text(parseDetail(event?.detail ?? null).ip);
}

export async function cleanupAccessData(client: Client, now = new Date()) {
  const failedBefore = new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_HOURS * 60 * 60 * 1000);
  const accessBefore = new Date(now.getTime() - ACCESS_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  const expiredSessions = await client.orm.public.Session.where((session) => session.expiresAt.lt(now)).all();
  for (const session of expiredSessions) {
    await client.orm.public.AuditLog.create({
      actorId: session.actorId,
      action: "auth.session.expired",
      entity: "Session",
      entityId: session.id,
      detail: JSON.stringify({
        ip: session.ip,
        userAgent: session.userAgent,
        method: session.authMethod,
        expiredAt: session.expiresAt.toISOString(),
      }),
    });
  }
  const oldAttempts = await client.orm.public.LoginAttempt.where((row) => row.failedAt.lt(failedBefore)).all();
  const expiredChallenges = await client.orm.public.DidChallenge.where((row) => row.expiresAt.lt(now)).all();
  const oldAccessEvents = await client.orm.public.AuditLog.where((row) => row.action.in([...ACCESS_ACTIONS]))
    .where((row) => row.createdAt.lt(accessBefore))
    .all();

  await client.orm.public.Session.where((session) => session.expiresAt.lt(now)).deleteAll();
  await client.orm.public.LoginAttempt.where((row) => row.failedAt.lt(failedBefore)).deleteAll();
  await client.orm.public.DidChallenge.where((row) => row.expiresAt.lt(now)).deleteAll();
  await client.orm.public.AuditLog.where((row) => row.action.in([...ACCESS_ACTIONS]))
    .where((row) => row.createdAt.lt(accessBefore))
    .deleteAll();

  return {
    expiredSessions: expiredSessions.length,
    oldLoginAttempts: oldAttempts.length,
    expiredChallenges: expiredChallenges.length,
    oldAccessEvents: oldAccessEvents.length,
  };
}
