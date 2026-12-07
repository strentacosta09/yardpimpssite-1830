/**
 * Commissioner: players (create, rename, aliases, PINs, merge) and course ratings / holes.
 */
import { ORPCError } from "@orpc/server";
import type { BatchItem } from "drizzle-orm/batch";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { setPlayerPin } from "./auth";
import { runBatch } from "./batch";
import { bad } from "./seasonAdmin";
import { recomputeSideBets } from "./sideBets";

async function getPlayer(id: number) {
  const p = await db.select().from(s.players).where(eq(s.players.id, id)).get();
  if (!p) throw new ORPCError("NOT_FOUND", { message: "Player not found" });
  return p;
}

const cleanName = (n: string) => n.trim().replace(/\s+/g, " ");

async function assertNameFree(name: string, exceptId?: number) {
  const clash = await db
    .select()
    .from(s.players)
    .where(
      exceptId ? and(sql`lower(${s.players.name}) = ${name.toLowerCase()}`, ne(s.players.id, exceptId)) : sql`lower(${s.players.name}) = ${name.toLowerCase()}`,
    )
    .get();
  if (clash) throw bad(`There's already a player called ${clash.name}`);
}

export async function createPlayer(input: { name: string; pin?: string | null }) {
  const name = cleanName(input.name);
  if (!name) throw bad("Name is required");
  await assertNameFree(name);
  const [row] = await db.insert(s.players).values({ name }).returning();
  if (input.pin) await setPlayerPin(row.id, input.pin);
  return row.id;
}

export async function updatePlayer(id: number, patch: { name?: string; active?: boolean; aliases?: string[] }) {
  await getPlayer(id);
  const set: Partial<typeof s.players.$inferInsert> = {};
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    if (!name) throw bad("Name is required");
    await assertNameFree(name, id);
    set.name = name;
  }
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.aliases !== undefined) set.aliases = JSON.stringify([...new Set(patch.aliases.map(cleanName).filter(Boolean))]);
  if (Object.keys(set).length) await db.update(s.players).set(set).where(eq(s.players.id, id));
}

/** Set a new PIN (or clear it with null). Clearing also signs the player out everywhere. */
export async function adminSetPin(id: number, pin: string | null) {
  await getPlayer(id);
  if (pin === null) {
    await db.batch([
      db.update(s.players).set({ pinHash: null, failedAttempts: 0, lockedUntil: null }).where(eq(s.players.id, id)),
      db.delete(s.sessions).where(and(eq(s.sessions.kind, "player"), eq(s.sessions.playerId, id))),
    ]);
    return;
  }
  await setPlayerPin(id, pin);
}

export async function unlockPlayer(id: number) {
  await db.update(s.players).set({ failedAttempts: 0, lockedUntil: null }).where(eq(s.players.id, id));
}

/** Seasons a player appears in (rosters or rounds). */
async function seasonsOf(playerId: number) {
  const [roster, rounds] = await db.batch([
    db
      .select({ seasonId: s.seasonTeams.seasonId })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.seasonTeams, eq(s.seasonTeams.id, s.seasonTeamPlayers.seasonTeamId))
      .where(eq(s.seasonTeamPlayers.playerId, playerId)),
    db
      .select({ seasonId: s.weeks.seasonId })
      .from(s.roundTotals)
      .innerJoin(s.weeks, eq(s.weeks.id, s.roundTotals.weekId))
      .where(eq(s.roundTotals.playerId, playerId)),
  ]);
  const fin = await db
    .select({ seasonId: s.playerSeasonHandicaps.seasonId })
    .from(s.playerSeasonHandicaps)
    .where(eq(s.playerSeasonHandicaps.playerId, playerId));
  return new Set([...roster, ...rounds, ...fin].map((r) => r.seasonId));
}

/**
 * Merge a duplicate player into another: every row and participant key moves over, aliases combine,
 * side bets are recomputed,
 * and the duplicate is deleted. Refused when both played in the same season.
 */
export async function mergePlayers(fromId: number, intoId: number) {
  if (fromId === intoId) throw bad("Pick two different players");
  const from = await getPlayer(fromId);
  const into = await getPlayer(intoId);
  const a = await seasonsOf(fromId);
  const b = await seasonsOf(intoId);
  const both = [...a].filter((x) => b.has(x));
  if (both.length) throw bad(`${from.name} and ${into.name} both played in the same season — they can't be the same person`);

  const fromKey = `p${fromId}`;
  const intoKey = `p${intoId}`;
  const ops: BatchItem<"sqlite">[] = [
    db.insert(s.skinsPayments).select(
      db.select({ seasonYear: s.skinsPayments.seasonYear, playerId: sql<number>`${intoId}`.as("player_id"), paidAt: s.skinsPayments.paidAt })
        .from(s.skinsPayments).where(eq(s.skinsPayments.playerId, fromId)),
    ).onConflictDoNothing(),
    db.delete(s.skinsPayments).where(eq(s.skinsPayments.playerId, fromId)),
    db.update(s.seasonTeamPlayers).set({ playerId: intoId }).where(eq(s.seasonTeamPlayers.playerId, fromId)),
    db.update(s.weekParticipants).set({ playerId: intoId }).where(eq(s.weekParticipants.playerId, fromId)),
    db.update(s.roundTotals).set({ playerId: intoId }).where(eq(s.roundTotals.playerId, fromId)),
    db.update(s.differentials).set({ playerId: intoId }).where(eq(s.differentials.playerId, fromId)),
    db.update(s.playerSeasonHandicaps).set({ playerId: intoId }).where(eq(s.playerSeasonHandicaps.playerId, fromId)),
    db.update(s.matchSignoffs).set({ playerId: intoId }).where(eq(s.matchSignoffs.playerId, fromId)),
    db.update(s.cardScores).set({ participant: intoKey }).where(eq(s.cardScores.participant, fromKey)),
    db.update(s.cardScores).set({ updatedBy: intoId }).where(eq(s.cardScores.updatedBy, fromId)),
    db.update(s.scores).set({ participant: intoKey }).where(eq(s.scores.participant, fromKey)),
    db.update(s.scoreCorrections).set({ participant: intoKey }).where(eq(s.scoreCorrections.participant, fromKey)),
    db.delete(s.sessions).where(and(eq(s.sessions.kind, "player"), eq(s.sessions.playerId, fromId))),
  ];

  // JSON-keyed data: frozen handicaps and side-bet winners
  const frozen = await db
    .select({ id: s.matches.id, f: s.matches.frozenHcps })
    .from(s.matches)
    .where(sql`${s.matches.frozenHcps} like ${`%"${fromKey}"%`}`);
  for (const m of frozen) {
    const obj = JSON.parse(m.f!) as Record<string, number>;
    if (!(fromKey in obj)) continue;
    obj[intoKey] = obj[fromKey];
    delete obj[fromKey];
    ops.push(
      db
        .update(s.matches)
        .set({ frozenHcps: JSON.stringify(obj) })
        .where(eq(s.matches.id, m.id)),
    );
  }
  const aliases = [...new Set([...(JSON.parse(into.aliases) as string[]), ...(JSON.parse(from.aliases) as string[]), from.name])].filter(
    (x) => x !== into.name,
  );
  ops.push(
    db
      .update(s.players)
      .set({ aliases: JSON.stringify(aliases), pinHash: into.pinHash ?? from.pinHash, active: into.active || from.active })
      .where(eq(s.players.id, intoId)),
  );
  ops.push(db.delete(s.players).where(eq(s.players.id, fromId)));
  await runBatch(ops);
  // side-bet winners carry participant keys and names: rebuild them for the seasons the duplicate played
  for (const seasonId of a) await recomputeSideBets(seasonId);
}

/* ---------------- Courses ---------------- */

export async function listCourses() {
  const [cs, ns, hs] = await db.batch([db.select().from(s.courses), db.select().from(s.courseNines), db.select().from(s.holes)]);
  return cs.map((c) => ({
    ...c,
    nines: ns
      .filter((n) => n.courseId === c.id)
      .sort((x, y) => x.sortOrder - y.sortOrder)
      .map((n) => ({ ...n, holes: hs.filter((h) => h.nineId === n.id).sort((x, y) => x.number - y.number) })),
  }));
}

/** Ratings/slope only affect differentials calculated from now on — each stored differential keeps its own constants. */
export async function updateNine(nineId: number, patch: { rating?: number; slope?: number; name?: string }) {
  const nine = await db.select().from(s.courseNines).where(eq(s.courseNines.id, nineId)).get();
  if (!nine) throw new ORPCError("NOT_FOUND", { message: "Nine not found" });
  if (patch.rating !== undefined && (patch.rating < 25 || patch.rating > 45)) throw bad("A 9-hole rating is usually 30–40");
  if (patch.slope !== undefined && (patch.slope < 55 || patch.slope > 155)) throw bad("Slope must be 55–155");
  const set = { ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() || nine.name } : {}) };
  await db.update(s.courseNines).set(set).where(eq(s.courseNines.id, nineId));
}

export async function updateHole(holeId: number, patch: { par?: number; hcp?: number }) {
  const hole = await db.select().from(s.holes).where(eq(s.holes.id, holeId)).get();
  if (!hole) throw new ORPCError("NOT_FOUND", { message: "Hole not found" });
  if (patch.par !== undefined && (patch.par < 3 || patch.par > 6)) throw bad("Par must be 3–6");
  if (patch.hcp !== undefined && (patch.hcp < 1 || patch.hcp > 18)) throw bad("Hole handicap must be 1–18");
  await db.update(s.holes).set(patch).where(eq(s.holes.id, holeId));
  const all = await db.select().from(s.holes).where(eq(s.holes.nineId, hole.nineId));
  const par = all.reduce((a, h) => a + h.par, 0);
  await db.update(s.courseNines).set({ par }).where(eq(s.courseNines.id, hole.nineId));
}

/** Seasons using a course (to warn before editing holes on a course with live history). */
export async function courseUsage(courseId: number) {
  const rows = await db.select({ year: s.seasons.year }).from(s.seasons).where(eq(s.seasons.courseId, courseId));
  return rows.map((r) => r.year);
}
