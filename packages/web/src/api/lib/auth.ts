/**
 * Sessions (bearer token, hashed in the DB), viewer middleware, PIN checks with lockout.
 */
import { ORPCError } from "@orpc/server";
import { and, eq, gt, lt } from "drizzle-orm";
import { base } from "../__core/app";
import { db } from "../database";
import { players, sessions } from "../database/schema";
import { clearRosterCache, currentRosterIds } from "./league";
import { getSetting } from "./seed";
import { hashSecret, newToken, sha256, verifySecret } from "./crypto";

export type Viewer = { kind: "public" } | { kind: "player"; playerId: number; name: string; sessionId: number } | { kind: "admin"; sessionId: number };

export const isMember = (v: Viewer) => v.kind !== "public";
export const isAdmin = (v: Viewer) => v.kind === "admin";

const DAY = 86_400_000;
export const MAX_PIN_ATTEMPTS = 5;
export const LOCK_MINUTES = 5;

export async function getViewer(headers: Headers): Promise<Viewer> {
  const auth = headers.get("authorization") ?? "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return { kind: "public" };
  const row = await db
    .select({ id: sessions.id, kind: sessions.kind, playerId: sessions.playerId, name: players.name })
    .from(sessions)
    .leftJoin(players, eq(players.id, sessions.playerId))
    .where(and(eq(sessions.tokenHash, sha256(m[1].trim())), gt(sessions.expiresAt, new Date())))
    .get();
  if (!row) return { kind: "public" };
  if (row.kind === "admin") return { kind: "admin", sessionId: row.id };
  // A player dropped from the current season loses member access, even with an old session.
  if (row.playerId && row.name && (await currentRosterIds()).has(row.playerId))
    return { kind: "player", playerId: row.playerId, name: row.name, sessionId: row.id };
  return { kind: "public" };
}

/** Every procedure that cares about who is asking builds on this. */
export const withViewer = base.use(async ({ context, next }) => next({ context: { viewer: await getViewer(context.headers) } }));

export const memberProc = withViewer.use(async ({ context, next }) => {
  if (!isMember(context.viewer)) throw new ORPCError("UNAUTHORIZED", { message: "Sign in with your player PIN" });
  return next();
});

export const playerProc = withViewer.use(async ({ context, next }) => {
  const v = context.viewer;
  if (v.kind !== "player") throw new ORPCError("UNAUTHORIZED", { message: "Sign in with your player PIN" });
  return next({ context: { player: v } });
});

export const adminProc = withViewer.use(async ({ context, next }) => {
  if (!isAdmin(context.viewer)) throw new ORPCError("FORBIDDEN", { message: "Commissioner only" });
  // Rosters only change through admin calls, so any admin call refreshes who may sign in.
  clearRosterCache();
  const out = await next();
  clearRosterCache();
  return out;
});

export async function createSession(kind: "player" | "admin", playerId: number | null) {
  const token = newToken();
  const ttl = kind === "admin" ? 30 * DAY : 240 * DAY;
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ kind, playerId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttl) });
  return token;
}

export async function endSession(sessionId: number) {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export const validPin = (pin: string) => /^\d{4}$/.test(pin);

/**
 * Check a player's PIN with lockout. Throws on locked / no PIN set; returns false on a wrong PIN.
 */
export async function checkPlayerPin(playerId: number, pin: string): Promise<boolean> {
  const p = await db.select().from(players).where(eq(players.id, playerId)).get();
  if (!p) throw new ORPCError("NOT_FOUND", { message: "Unknown player" });
  if (p.lockedUntil && p.lockedUntil > new Date()) {
    const mins = Math.ceil((p.lockedUntil.getTime() - Date.now()) / 60_000);
    throw new ORPCError("TOO_MANY_REQUESTS", { message: `Too many wrong PINs for ${p.name}. Try again in ${mins} min.` });
  }
  if (!p.pinHash) throw new ORPCError("BAD_REQUEST", { message: `${p.name} has no PIN yet — ask the commissioner` });
  if (verifySecret(pin, p.pinHash)) {
    if (p.failedAttempts || p.lockedUntil) await db.update(players).set({ failedAttempts: 0, lockedUntil: null }).where(eq(players.id, p.id));
    return true;
  }
  const fails = p.failedAttempts + 1;
  const lock = fails >= MAX_PIN_ATTEMPTS;
  await db
    .update(players)
    .set({ failedAttempts: lock ? 0 : fails, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null })
    .where(eq(players.id, p.id));
  if (lock) throw new ORPCError("TOO_MANY_REQUESTS", { message: `Too many wrong PINs for ${p.name}. Locked for ${LOCK_MINUTES} minutes.` });
  return false;
}

export async function requirePlayerPin(playerId: number, pin: string) {
  if (!(await checkPlayerPin(playerId, pin))) throw new ORPCError("UNAUTHORIZED", { message: "Wrong PIN" });
}

export async function setPlayerPin(playerId: number, pin: string) {
  if (!validPin(pin)) throw new ORPCError("BAD_REQUEST", { message: "PIN must be 4 digits" });
  await db
    .update(players)
    .set({ pinHash: hashSecret(pin), failedAttempts: 0, lockedUntil: null })
    .where(eq(players.id, playerId));
}

export async function checkAdminPassword(password: string) {
  const stored = await getSetting("adminPasswordHash");
  return verifySecret(password, stored);
}
