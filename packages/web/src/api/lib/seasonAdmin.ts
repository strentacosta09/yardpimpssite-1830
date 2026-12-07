/**
 * Commissioner: seasons, teams & seeds, schedule, week controls (date, nine, rainout, skip), subs and side-bet flags.
 */
import { ORPCError } from "@orpc/server";
import type { BatchItem } from "drizzle-orm/batch";
import { and, asc, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { runBatch } from "./batch";
import { loadSeason, seasonHandicaps, seasonStandings, type SeasonData } from "./league";
import { roundRobin, roundSeed } from "./scoring";
import { recomputeSideBets } from "./sideBets";
import { prepaidSideBets } from "./sideBetRules";

export const bad = (message: string) => new ORPCError("BAD_REQUEST", { message });

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function getSeason(id: number) {
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, id)).get();
  if (!season) throw new ORPCError("NOT_FOUND", { message: "Season not found" });
  return season;
}

/** Matches of a season that have been started (or imported) — these lock the schedule. */
async function startedMatches(seasonId: number) {
  const wk = db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId));
  return db
    .select({ id: s.matches.id, weekId: s.matches.weekId })
    .from(s.matches)
    .where(and(inArray(s.matches.weekId, wk), ne(s.matches.status, "scheduled")));
}

/* ---------------- Seasons ---------------- */

export interface SeasonInput {
  year: number;
  courseId: number | null;
  warmupWeeks: number;
  regularWeeks: number;
  multiplier?: number;
  skinsPerHole?: number;
  lowManBuyIn?: number;
  notes?: string | null;
}

export async function createSeason(input: SeasonInput) {
  const ex = await db.select().from(s.seasons).where(eq(s.seasons.year, input.year)).get();
  if (ex) throw bad(`There's already a ${input.year} season`);
  // carry the playoff-handicap setting forward from the latest full season
  const prev = await db.select().from(s.seasons).where(eq(s.seasons.detail, "full")).orderBy(desc(s.seasons.year)).limit(1).get();
  const [row] = await db
    .insert(s.seasons)
    .values({
      year: input.year,
      name: `${input.year} season`,
      courseId: input.courseId,
      warmupWeeks: input.warmupWeeks,
      regularWeeks: input.regularWeeks,
      multiplier: input.multiplier ?? 113,
      skinsPerHole: input.skinsPerHole ?? 1,
      lowManBuyIn: input.lowManBuyIn ?? 10,
      lockPlayoffHcps: prev?.lockPlayoffHcps ?? false,
      notes: input.notes ?? null,
      status: "setup",
      detail: "full",
    })
    .returning();
  return row;
}

export interface SeasonPatch {
  name?: string;
  courseId?: number | null;
  warmupWeeks?: number;
  regularWeeks?: number;
  multiplier?: number;
  status?: "setup" | "active" | "playoffs" | "complete";
  skinsPerHole?: number;
  lowManBuyIn?: number;
  notes?: string | null;
  championTeamId?: number | null;
  runnerUpTeamId?: number | null;
}

export async function updateSeason(id: number, patch: SeasonPatch) {
  const season = await getSeason(id);
  for (const t of [patch.championTeamId, patch.runnerUpTeamId]) {
    if (!t) continue;
    const team = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.id, t)).get();
    if (!team || team.seasonId !== id) throw bad("That team isn't in this season");
  }
  if (patch.status === "active" || patch.status === "playoffs") {
    const other = await db
      .select()
      .from(s.seasons)
      .where(and(inArray(s.seasons.status, ["active", "playoffs"]), ne(s.seasons.id, id)))
      .get();
    if (other) throw bad(`${other.year} is still running — complete it first`);
  }
  // completing a live season snapshots final handicaps and standings for history
  if (patch.status === "complete" && season.status !== "complete" && season.detail === "full") await snapshotSeason(id);
  await db.update(s.seasons).set(patch).where(eq(s.seasons.id, id));
  return getSeason(id);
}

/** Replace a season's stored final handicaps with freshly calculated ones (ignores any stored finals). */
function handicapSnapshotOps(seasonId: number, d: SeasonData): BatchItem<"sqlite">[] {
  const hc = seasonHandicaps({ ...d, finals: [] });
  const ops: BatchItem<"sqlite">[] = [db.delete(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, seasonId))];
  for (const h of hc)
    if (h.current !== null) ops.push(db.insert(s.playerSeasonHandicaps).values({ seasonId, playerId: h.playerId, finalHcp: h.current, source: "calculated" }));
  return ops;
}

/** Store final handicaps + regular-season standings (used by history pages and next year's seeds). */
export async function snapshotSeason(seasonId: number) {
  const d = await loadSeason(seasonId);
  const st = seasonStandings(d);
  const ops: BatchItem<"sqlite">[] = [...handicapSnapshotOps(seasonId, d), db.delete(s.seasonStandings).where(eq(s.seasonStandings.seasonId, seasonId))];
  for (const r of st)
    ops.push(db.insert(s.seasonStandings).values({ seasonId, teamId: r.teamId, pointsFor: r.pointsFor, pointsAgainst: r.pointsAgainst, finalPlace: r.rank }));
  await runBatch(ops);
}

/**
 * Lock handicaps at the end of the regular season: playoff differentials stay on record but stop moving handicaps.
 * Matches already started keep their frozen numbers. If the season already has calculated finals they're
 * re-snapshotted so history and next season's seeds follow the setting.
 */
export async function setPlayoffHcpLock(seasonId: number, locked: boolean) {
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, seasonId)).get();
  if (!season) throw bad("Season not found");
  if (season.detail !== "full") throw bad("Summary seasons have no differentials to lock");
  await db.update(s.seasons).set({ lockPlayoffHcps: locked }).where(eq(s.seasons.id, seasonId));
  const stored = await db.select().from(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, seasonId));
  const resnapshot = stored.length > 0 && stored.every((f) => f.source === "calculated");
  if (resnapshot) await runBatch(handicapSnapshotOps(seasonId, await loadSeason(seasonId)));
  return { locked, resnapshot };
}

/* ---------------- Teams & seeds ---------------- */

/** Seeds for a player list from a previous season: stored final (rounded), else the live current handicap. */
async function seedsFrom(fromSeasonId: number) {
  const finals = await db.select().from(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, fromSeasonId));
  const map = new Map(finals.map((f) => [f.playerId, roundSeed(f.finalHcp)]));
  if (!finals.length) {
    const d = await loadSeason(fromSeasonId);
    for (const h of seasonHandicaps(d)) if (h.current !== null) map.set(h.playerId, roundSeed(h.current));
  }
  return map;
}

async function assertNoSchedule(seasonId: number) {
  const wk = await db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId)).limit(1);
  if (wk.length) throw bad("Clear the schedule before changing the teams");
}

export async function copyTeams(seasonId: number, fromSeasonId: number) {
  await getSeason(seasonId);
  await assertNoSchedule(seasonId);
  const from = await loadSeason(fromSeasonId);
  const seeds = await seedsFrom(fromSeasonId);
  const old = await db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  if (old.length)
    await db.batch([
      db.delete(s.seasonTeamPlayers).where(
        inArray(
          s.seasonTeamPlayers.seasonTeamId,
          old.map((t) => t.id),
        ),
      ),
      db.delete(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId)),
    ]);
  const created = await db
    .insert(s.seasonTeams)
    .values(from.teams.map((t) => ({ seasonId, number: t.number, name: t.name })))
    .returning();
  const rows = from.teams.flatMap((t) => {
    const id = created.find((c) => c.number === t.number)!.id;
    return t.players.map((p) => ({ seasonTeamId: id, playerId: p.playerId, slot: p.slot, seed: seeds.get(p.playerId) ?? null, seedOverride: false }));
  });
  if (rows.length) await db.insert(s.seasonTeamPlayers).values(rows);
  return created.length;
}

export async function addTeam(seasonId: number) {
  await assertNoSchedule(seasonId);
  const teams = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  const number = Math.max(0, ...teams.map((t) => t.number)) + 1;
  const [row] = await db.insert(s.seasonTeams).values({ seasonId, number }).returning();
  return row;
}

export async function deleteTeam(teamId: number) {
  const team = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.id, teamId)).get();
  if (!team) throw new ORPCError("NOT_FOUND", { message: "Team not found" });
  await assertNoSchedule(team.seasonId);
  await db.batch([
    db
      .update(s.seasons)
      .set({ championTeamId: null })
      .where(and(eq(s.seasons.id, team.seasonId), eq(s.seasons.championTeamId, teamId))),
    db
      .update(s.seasons)
      .set({ runnerUpTeamId: null })
      .where(and(eq(s.seasons.id, team.seasonId), eq(s.seasons.runnerUpTeamId, teamId))),
    db.delete(s.seasonTeamPlayers).where(eq(s.seasonTeamPlayers.seasonTeamId, teamId)),
    db.delete(s.seasonTeams).where(eq(s.seasonTeams.id, teamId)),
  ]);
}

/**
 * Set a team's name and two players with seeds. A seed that differs from last year's rounded final is flagged
 * as an override. Players can be swapped until the team has started a match.
 */
export async function setTeam(teamId: number, input: { name: string | null; players: { playerId: number; seed: number | null }[] }) {
  const team = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.id, teamId)).get();
  if (!team) throw new ORPCError("NOT_FOUND", { message: "Team not found" });
  if (input.players.length > 2) throw bad("Two players per team");
  const ids = input.players.map((p) => p.playerId);
  if (new Set(ids).size !== ids.length) throw bad("Same player twice");
  const current = await db.select().from(s.seasonTeamPlayers).where(eq(s.seasonTeamPlayers.seasonTeamId, teamId));
  const changedRoster =
    ids.join(",") !==
    current
      .sort((a, b) => a.slot - b.slot)
      .map((p) => p.playerId)
      .join(",");
  if (changedRoster) {
    const started = await startedMatches(team.seasonId);
    const ms = started.length
      ? await db
          .select()
          .from(s.matches)
          .where(
            inArray(
              s.matches.id,
              started.map((m) => m.id),
            ),
          )
      : [];
    if (ms.some((m) => m.homeTeamId === teamId || m.awayTeamId === teamId)) throw bad("This team has played — use a sub for one-off changes");
  }
  // a player can only be on one team per season
  const seasonTeamIds = db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, team.seasonId));
  if (ids.length) {
    const clash = await db
      .select()
      .from(s.seasonTeamPlayers)
      .where(
        and(inArray(s.seasonTeamPlayers.seasonTeamId, seasonTeamIds), inArray(s.seasonTeamPlayers.playerId, ids), ne(s.seasonTeamPlayers.seasonTeamId, teamId)),
      );
    if (clash.length) throw bad("A player is already on another team this season");
  }
  const prev = await db
    .select()
    .from(s.seasons)
    .where(eq(s.seasons.year, (await getSeason(team.seasonId)).year - 1))
    .get();
  const rounded = prev ? await seedsFrom(prev.id) : new Map<number, number>();
  await db.batch([
    db
      .update(s.seasonTeams)
      .set({ name: input.name?.trim() || null })
      .where(eq(s.seasonTeams.id, teamId)),
    db.delete(s.seasonTeamPlayers).where(eq(s.seasonTeamPlayers.seasonTeamId, teamId)),
    ...input.players.map((p, i) =>
      db.insert(s.seasonTeamPlayers).values({
        seasonTeamId: teamId,
        playerId: p.playerId,
        slot: i,
        seed: p.seed,
        seedOverride: p.seed !== null && rounded.has(p.playerId) && rounded.get(p.playerId) !== p.seed,
      }),
    ),
  ]);
}

/* ---------------- Schedule ---------------- */

/** Rebuild the schedule: warm-ups then regular weeks, round-robin, nines rotating, dates weekly from startDate. */
export async function generateSchedule(seasonId: number, startDate: string | null) {
  const season = await getSeason(seasonId);
  if ((await startedMatches(seasonId)).length) throw bad("Matches have started — edit single weeks instead");
  const teams = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId)).orderBy(asc(s.seasonTeams.number));
  if (teams.length < 2) throw bad("Add the teams first");
  const nines = season.courseId
    ? await db.select().from(s.courseNines).where(eq(s.courseNines.courseId, season.courseId)).orderBy(asc(s.courseNines.sortOrder))
    : [];
  await clearSchedule(seasonId);
  const ids = teams.map((t) => t.id);
  // warm-ups and the regular season are separate round-robins: the regular weeks stay balanced on their own
  const warmups = roundRobin(ids, season.warmupWeeks);
  const regular = roundRobin(ids, season.regularWeeks, { after: warmups[warmups.length - 1] });
  const plan = [
    ...warmups.map((pairs, i) => ({ kind: "warmup", number: i + 1, label: `Warm-up ${i + 1}`, pairs })),
    ...regular.map((pairs, i) => ({ kind: "regular", number: i + 1, label: `Week ${i + 1}`, pairs })),
  ];
  const created = await db
    .insert(s.weeks)
    .values(
      plan.map((w, i) => ({
        seasonId,
        seq: i + 1,
        number: w.number,
        label: w.label,
        kind: w.kind,
        date: startDate ? addDays(startDate, i * 7) : null,
        nineId: nines.length ? nines[i % nines.length].id : null,
        status: "scheduled",
      })),
    )
    .returning();
  const ms = plan.flatMap((w, i) => w.pairs.map(([h, a]) => ({ weekId: created[i].id, homeTeamId: h, awayTeamId: a })));
  await runBatch(ms.map((m) => db.insert(s.matches).values(m)));
  return created.length;
}

async function clearSchedule(seasonId: number) {
  const wk = (await db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId))).map((w) => w.id);
  if (!wk.length) return;
  await db.batch([
    db.delete(s.matches).where(inArray(s.matches.weekId, wk)),
    db.delete(s.weekParticipants).where(inArray(s.weekParticipants.weekId, wk)),
    db.delete(s.weeks).where(inArray(s.weeks.id, wk)),
  ]);
}

/** Replace one week's matchups (only weeks where nothing has started). */
export async function setWeekMatchups(weekId: number, pairs: { homeTeamId: number; awayTeamId: number }[]) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  const ms = await db.select().from(s.matches).where(eq(s.matches.weekId, weekId));
  if (ms.some((m) => m.status !== "scheduled")) throw bad("A match this week has started");
  const teams = (await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, week.seasonId))).map((t) => t.id);
  const used = pairs.flatMap((p) => [p.homeTeamId, p.awayTeamId]);
  if (used.some((t) => !teams.includes(t))) throw bad("Unknown team");
  if (new Set(used).size !== used.length) throw bad("A team is booked twice this week");
  await db.batch([
    db.delete(s.matches).where(eq(s.matches.weekId, weekId)),
    ...pairs.map((p) => db.insert(s.matches).values({ weekId, homeTeamId: p.homeTeamId, awayTeamId: p.awayTeamId })),
  ]);
}

export async function setWeek(weekId: number, patch: { date?: string | null; nineId?: number | null; label?: string }) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  if (patch.nineId !== undefined && patch.nineId !== week.nineId) {
    const ms = await db.select().from(s.matches).where(eq(s.matches.weekId, weekId));
    if (ms.some((m) => m.status === "signed" && m.source === "live")) throw bad("A match on this nine is already signed");
    if (patch.nineId !== null) {
      const season = await getSeason(week.seasonId);
      const nine = await db.select().from(s.courseNines).where(eq(s.courseNines.id, patch.nineId)).get();
      if (!nine || nine.courseId !== season.courseId) throw bad("That nine isn't on this season's course");
    }
  }
  await db.update(s.weeks).set(patch).where(eq(s.weeks.id, weekId));
}

/**
 * Rainout, push: the week's matchups move to the next date and every later week slides one date back.
 * An "off" week stays on the original date, tagged rainout.
 */
export async function rainoutPush(weekId: number) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  if (week.kind === "off") throw bad("That's already a rainout marker");
  if (week.status === "decided") throw bad("This week's round was decided by the commissioner — nothing to move");
  const ms = await db.select().from(s.matches).where(eq(s.matches.weekId, weekId));
  if (ms.some((m) => m.status !== "scheduled")) throw bad("A match has started — finish it or skip the week");
  const later = await db
    .select()
    .from(s.weeks)
    .where(and(eq(s.weeks.seasonId, week.seasonId), gte(s.weeks.seq, week.seq)))
    .orderBy(asc(s.weeks.seq));
  const moving = later.filter((w) => w.kind !== "off");
  const ops: BatchItem<"sqlite">[] = [];
  moving.forEach((w, i) => {
    const next = moving[i + 1];
    const date = next ? next.date : w.date ? addDays(w.date, 7) : null;
    ops.push(db.update(s.weeks).set({ date }).where(eq(s.weeks.id, w.id)));
  });
  for (const w of later)
    ops.push(
      db
        .update(s.weeks)
        .set({ seq: w.seq + 1 })
        .where(eq(s.weeks.id, w.id)),
    );
  ops.push(
    db
      .insert(s.weeks)
      .values({ seasonId: week.seasonId, seq: week.seq, number: 0, label: "Rainout", kind: "off", date: week.date, nineId: week.nineId, status: "rainout" }),
  );
  await runBatch(ops);
}

/** Rainout, skip: the week is tagged skipped and its unplayed matches are dropped. */
export async function skipWeek(weekId: number) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  const ms = await db.select().from(s.matches).where(eq(s.matches.weekId, weekId));
  if (ms.some((m) => m.status === "signed")) throw bad("A match this week is signed");
  if (week.status === "decided") throw bad("This week's round was decided by the commissioner — reopen the matchup first");
  const ids = ms.map((m) => m.id);
  await db.batch([
    db.update(s.weeks).set({ status: "skipped" }).where(eq(s.weeks.id, weekId)),
    db.delete(s.cardScores).where(inArray(s.cardScores.matchId, ids.length ? ids : [-1])),
    db.delete(s.strokeHoles).where(inArray(s.strokeHoles.matchId, ids.length ? ids : [-1])),
    db.delete(s.matchSignoffs).where(inArray(s.matchSignoffs.matchId, ids.length ? ids : [-1])),
    db.delete(s.matches).where(eq(s.matches.weekId, weekId)),
  ]);
}

/** Remove a rainout marker week (undo of the "off" row only — dates stay as they are). */
export async function deleteOffWeek(weekId: number) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, weekId)).get();
  if (!week || week.kind !== "off") throw bad("Only rainout markers can be removed");
  await db.delete(s.weeks).where(eq(s.weeks.id, weekId));
}

/* ---------------- Subs & side-bet flags ---------------- */

async function teamMatchStarted(weekId: number, teamId: number) {
  const ms = await db.select().from(s.matches).where(eq(s.matches.weekId, weekId));
  const m = ms.find((x) => x.homeTeamId === teamId || x.awayTeamId === teamId);
  return !!m && m.status !== "scheduled";
}

async function weekUsesPrepaidBets(seasonId: number) {
  const season = await db.select({ year: s.seasons.year }).from(s.seasons).where(eq(s.seasons.id, seasonId)).get();
  return season ? prepaidSideBets(season) : false;
}

export async function addSub(input: {
  weekId: number;
  teamId: number;
  playerId: number;
  subName: string;
  subHcp: number;
  inSkins: boolean;
  inLowMan: boolean;
}) {
  if (!input.subName.trim()) throw bad("Sub needs a name");
  if (await teamMatchStarted(input.weekId, input.teamId)) throw bad("That match has started — subs are set before tee-off");
  const onTeam = await db
    .select()
    .from(s.seasonTeamPlayers)
    .where(and(eq(s.seasonTeamPlayers.seasonTeamId, input.teamId), eq(s.seasonTeamPlayers.playerId, input.playerId)))
    .get();
  if (!onTeam) throw bad("That player isn't on this team");
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, input.weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  const excluded = week.kind === "playoff" || (await weekUsesPrepaidBets(week.seasonId));
  await db.batch([
    db
      .delete(s.weekParticipants)
      .where(and(eq(s.weekParticipants.weekId, input.weekId), eq(s.weekParticipants.teamId, input.teamId), eq(s.weekParticipants.playerId, input.playerId))),
    db
      .insert(s.weekParticipants)
      .values({ ...input, subName: input.subName.trim(), inSkins: !excluded && input.inSkins, inLowMan: !excluded && input.inLowMan }),
  ]);
}

export async function removeSub(participantId: number) {
  const row = await db.select().from(s.weekParticipants).where(eq(s.weekParticipants.id, participantId)).get();
  if (!row) return;
  if (await teamMatchStarted(row.weekId, row.teamId)) throw bad("That match has started");
  await db.delete(s.weekParticipants).where(eq(s.weekParticipants.id, participantId));
}

/** Mark a regular player (or a sub) in/out of skins and Low Team for a week. Recomputes pots if the week is final. */
export async function setSideBetFlags(input: { weekId: number; teamId: number; playerId: number; inSkins: boolean; inLowMan: boolean }) {
  const week = await db.select().from(s.weeks).where(eq(s.weeks.id, input.weekId)).get();
  if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
  if (week.kind === "playoff" || (await weekUsesPrepaidBets(week.seasonId))) throw bad("Weekly side-bet opt-ins are not available for this week");
  const rows = await db
    .select()
    .from(s.weekParticipants)
    .where(and(eq(s.weekParticipants.weekId, input.weekId), eq(s.weekParticipants.teamId, input.teamId), eq(s.weekParticipants.playerId, input.playerId)));
  const ex = rows[0];
  if (ex) await db.update(s.weekParticipants).set({ inSkins: input.inSkins, inLowMan: input.inLowMan }).where(eq(s.weekParticipants.id, ex.id));
  else await db.insert(s.weekParticipants).values(input);
  if (week.status === "final") await recomputeSideBets(week.seasonId);
}

/* ---------------- Honours (champion / runner-up) ---------------- */

export type HonourPick = { teamId: number } | { playerIds: number[] } | null;

const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** The team in a season made of exactly these players — created (next number, no seeds) when `create` and missing. */
export async function teamForPair(seasonId: number, playerIds: number[], create: boolean): Promise<number | null> {
  const ids = [...new Set(playerIds)];
  if (ids.length !== 2) throw bad("Pick two different players");
  const teams = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  const tps = teams.length
    ? await db
        .select()
        .from(s.seasonTeamPlayers)
        .where(
          inArray(
            s.seasonTeamPlayers.seasonTeamId,
            teams.map((t) => t.id),
          ),
        )
    : [];
  const hit = teams.find((t) =>
    sameSet(
      tps.filter((p) => p.seasonTeamId === t.id).map((p) => p.playerId),
      ids,
    ),
  );
  if (hit) return hit.id;
  if (!create) return null;
  if (tps.some((p) => ids.includes(p.playerId))) throw bad("One of those players is already on another team that season");
  const players = await db.select({ id: s.players.id }).from(s.players).where(inArray(s.players.id, ids));
  if (players.length !== 2) throw bad("Player not found");
  const number = Math.max(0, ...teams.map((t) => t.number)) + 1;
  const [row] = await db.insert(s.seasonTeams).values({ seasonId, number }).returning();
  await db.insert(s.seasonTeamPlayers).values(ids.map((playerId, slot) => ({ seasonTeamId: row.id, playerId, slot })));
  return row.id;
}

/**
 * Summary / record-only years with no roster keep teams only for their honours: drop any team nothing points at any more.
 * A year that had a roster entered (more teams than its two honours) keeps every team.
 */
async function pruneRecordTeams(seasonId: number, teamsBefore: number) {
  const season = await getSeason(seasonId);
  if (season.detail !== "summary" || teamsBefore > 2) return;
  const keep = new Set([season.championTeamId, season.runnerUpTeamId].filter((x): x is number => !!x));
  const standing = await db.select({ teamId: s.seasonStandings.teamId }).from(s.seasonStandings).where(eq(s.seasonStandings.seasonId, seasonId));
  for (const r of standing) keep.add(r.teamId);
  const teams = await db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  const drop = teams.map((t) => t.id).filter((id) => !keep.has(id));
  if (!drop.length) return;
  await db.batch([
    db.delete(s.seasonTeamPlayers).where(inArray(s.seasonTeamPlayers.seasonTeamId, drop)),
    db.delete(s.seasonTeams).where(inArray(s.seasonTeams.id, drop)),
  ]);
}

/** Set a season's champion and/or runner-up, by team or by pairing (undefined = leave as is, null = clear). */
export async function setHonours(seasonId: number, input: { champion?: HonourPick; runnerUp?: HonourPick }) {
  await getSeason(seasonId);
  const teamsBefore = (await db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId))).length;
  const resolve = async (p: HonourPick | undefined) => {
    if (p === undefined) return undefined;
    if (p === null) return null;
    if ("teamId" in p) {
      const team = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.id, p.teamId)).get();
      if (!team || team.seasonId !== seasonId) throw bad("That team isn't in this season");
      return team.id;
    }
    return teamForPair(seasonId, p.playerIds, true);
  };
  const championTeamId = await resolve(input.champion);
  const runnerUpTeamId = await resolve(input.runnerUp);
  const after = await getSeason(seasonId);
  const c = championTeamId === undefined ? after.championTeamId : championTeamId;
  const r = runnerUpTeamId === undefined ? after.runnerUpTeamId : runnerUpTeamId;
  if (c && r && c === r) throw bad("Champion and runner-up can't be the same team");
  await db.update(s.seasons).set({ championTeamId: c, runnerUpTeamId: r }).where(eq(s.seasons.id, seasonId));
  await pruneRecordTeams(seasonId, teamsBefore);
}

/** A past year kept for the record only (champions, notes) — no weeks, no scores. Import a sheet later to fill it in. */
export async function createRecordYear(year: number, notes: string | null) {
  const ex = await db.select().from(s.seasons).where(eq(s.seasons.year, year)).get();
  if (ex) throw bad(`There's already a ${year} season`);
  const [row] = await db
    .insert(s.seasons)
    .values({ year, name: `${year} season`, courseId: null, warmupWeeks: 0, regularWeeks: 0, status: "complete", detail: "summary", notes })
    .returning();
  return row;
}
