/**
 * Season loading + derived views (teams, handicaps, standings). Reads are batched — the DB is remote.
 */
import { ORPCError } from "@orpc/server";
import { asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { PLAYOFF_FORMATS, seasonFormat } from "./playoffs";
import { computeStandings, countsForHcp, currentHandicap, round2, teamHandicap } from "./scoring";

export type Season = typeof s.seasons.$inferSelect;
export type Week = typeof s.weeks.$inferSelect;
export type Match = typeof s.matches.$inferSelect;

export async function listSeasons() {
  return db.select().from(s.seasons).orderBy(desc(s.seasons.year));
}

/** The season the site is "about": active/playoffs first, then the newest setup, then the newest full season. */
export async function currentSeason(): Promise<Season | null> {
  const all = await listSeasons();
  return (
    all.find((x) => x.status === "active" || x.status === "playoffs") ?? all.find((x) => x.status === "setup") ?? all.find((x) => x.detail === "full") ?? null
  );
}

export async function seasonOrCurrent(seasonId?: number | null): Promise<Season> {
  const season = seasonId ? await db.select().from(s.seasons).where(eq(s.seasons.id, seasonId)).get() : await currentSeason();
  if (!season) throw new ORPCError("NOT_FOUND", { message: "No season yet" });
  return season;
}

export async function loadSeason(seasonId: number) {
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, seasonId)).get();
  if (!season) throw new ORPCError("NOT_FOUND", { message: "Season not found" });
  const weekIds = db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId));
  const teamIds = db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  const roundIds = db.select({ id: s.playoffRounds.id }).from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId));
  const [teams, tps, wks, ms, diffs, rts, nines, rounds, matchups, standingsRows, finals, parts, course] = await db.batch([
    db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId)).orderBy(asc(s.seasonTeams.number)),
    db
      .select({ tp: s.seasonTeamPlayers, name: s.players.name })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId))
      .where(inArray(s.seasonTeamPlayers.seasonTeamId, teamIds)),
    db.select().from(s.weeks).where(eq(s.weeks.seasonId, seasonId)).orderBy(asc(s.weeks.seq)),
    db.select().from(s.matches).where(inArray(s.matches.weekId, weekIds)),
    db.select().from(s.differentials).where(inArray(s.differentials.weekId, weekIds)),
    db.select().from(s.roundTotals).where(inArray(s.roundTotals.weekId, weekIds)),
    db
      .select()
      .from(s.courseNines)
      .where(eq(s.courseNines.courseId, season.courseId ?? -1))
      .orderBy(asc(s.courseNines.sortOrder)),
    db.select().from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId)).orderBy(asc(s.playoffRounds.order)),
    db.select().from(s.playoffMatchups).where(inArray(s.playoffMatchups.roundId, roundIds)),
    db.select().from(s.seasonStandings).where(eq(s.seasonStandings.seasonId, seasonId)),
    db.select().from(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, seasonId)),
    db.select().from(s.weekParticipants).where(inArray(s.weekParticipants.weekId, weekIds)),
    db
      .select()
      .from(s.courses)
      .where(eq(s.courses.id, season.courseId ?? -1)),
  ]);
  const teamList = teams.map((t) => {
    const ps = tps
      .filter((x) => x.tp.seasonTeamId === t.id)
      .sort((a, b) => a.tp.slot - b.tp.slot)
      .map((x) => ({ playerId: x.tp.playerId, name: x.name, slot: x.tp.slot, seed: x.tp.seed, seedOverride: x.tp.seedOverride }));
    return { id: t.id, number: t.number, name: t.name, label: ps.map((p) => p.name).join(" & ") || t.name || "Players TBD", players: ps };
  });
  return {
    season,
    course: course[0] ?? null,
    nines,
    teams: teamList,
    weeks: wks,
    matches: ms,
    diffs,
    rounds: rts,
    playoffRounds: rounds,
    playoffMatchups: matchups,
    storedStandings: standingsRows,
    finals,
    participants: parts,
  };
}
export type SeasonData = Awaited<ReturnType<typeof loadSeason>>;

/** Per-player handicap view: seed, each differential in week order (`counts` false for playoff rounds when handicaps are locked), current (unrounded). */
export function seasonHandicaps(d: SeasonData) {
  const seqOf = new Map(d.weeks.map((w) => [w.id, w]));
  return d.teams.flatMap((t) =>
    t.players.map((p) => {
      const diffs = d.diffs
        .filter((x) => x.playerId === p.playerId && seqOf.has(x.weekId))
        .sort((a, b) => seqOf.get(a.weekId)!.seq - seqOf.get(b.weekId)!.seq)
        .map((x) => ({
          weekId: x.weekId,
          label: seqOf.get(x.weekId)!.label,
          gross: x.gross,
          value: round2(x.value),
          raw: x.value,
          rating: x.rating,
          slope: x.slope,
          multiplier: x.multiplier,
          source: x.source,
          note: x.note,
          counts: countsForHcp(seqOf.get(x.weekId)!, d.season),
        }));
      const calc = currentHandicap(
        p.seed,
        diffs.filter((x) => x.counts).map((x) => x.raw),
      );
      const stored = d.finals.find((f) => f.playerId === p.playerId);
      const current = d.season.status === "complete" && stored ? stored.finalHcp : calc;
      return {
        playerId: p.playerId,
        name: p.name,
        teamId: t.id,
        teamNumber: t.number,
        teamLabel: t.label,
        seed: p.seed,
        seedOverride: p.seedOverride,
        diffs,
        current,
      };
    }),
  );
}

export function teamHandicaps(d: SeasonData, hc: ReturnType<typeof seasonHandicaps>) {
  return d.teams.map((t) => {
    const hs = t.players.map((p) => hc.find((h) => h.playerId === p.playerId)?.current ?? null);
    const ok = hs.length === 2 && hs.every((h) => h !== null);
    return { teamId: t.id, number: t.number, label: t.label, hcp: ok ? teamHandicap(hs[0]!, hs[1]!) : null };
  });
}

/** Regular-season standings from signed matches (warm-ups and playoffs excluded). */
export function seasonStandings(d: SeasonData) {
  const regular = new Set(d.weeks.filter((w) => w.kind === "regular").map((w) => w.id));
  const signed = d.matches.filter((m) => regular.has(m.weekId) && m.status === "signed" && m.pointsHome !== null && m.pointsAway !== null);
  const rows = computeStandings(
    d.teams.map((t) => t.id),
    signed.map((m) => ({
      homeTeamId: m.homeTeamId,
      awayTeamId: m.awayTeamId,
      pointsHome: m.pointsHome!,
      pointsAway: m.pointsAway!,
      homeNet: m.homeGross !== null && m.homeTeamHcp !== null ? m.homeGross - m.homeTeamHcp : null,
      awayNet: m.awayGross !== null && m.awayTeamHcp !== null ? m.awayGross - m.awayTeamHcp : null,
    })),
  );
  const weeks = d.weeks.filter((w) => w.kind === "regular" && w.status !== "skipped");
  return rows.map((r) => {
    const t = d.teams.find((x) => x.id === r.teamId)!;
    const byWeek = weeks.map((w) => {
      const m = signed.find((x) => x.weekId === w.id && (x.homeTeamId === r.teamId || x.awayTeamId === r.teamId));
      if (!m) return { weekId: w.id, label: w.label, points: null as number | null, opp: null as string | null };
      const home = m.homeTeamId === r.teamId;
      const opp = d.teams.find((x) => x.id === (home ? m.awayTeamId : m.homeTeamId));
      return { weekId: w.id, label: w.label, points: home ? m.pointsHome : m.pointsAway, opp: opp?.label ?? null };
    });
    return { ...r, number: t.number, label: t.label, players: t.players.map((p) => p.name), byWeek };
  });
}

/** How many teams make the playoffs under the season's format */
export const playoffLine = (season: { playoffFormat: string }) => PLAYOFF_FORMATS[seasonFormat(season.playoffFormat)].teams;

export function weekSummary(d: SeasonData, w: Week) {
  const nine = d.nines.find((n) => n.id === w.nineId) ?? null;
  return {
    id: w.id,
    seq: w.seq,
    number: w.number,
    label: w.label,
    kind: w.kind,
    date: w.date,
    status: w.status,
    nine: nine?.name ?? null,
    nineId: w.nineId,
    playoffRoundId: w.playoffRoundId,
  };
}

export function teamBrief(d: SeasonData, teamId: number) {
  const t = d.teams.find((x) => x.id === teamId);
  return t ? { id: t.id, number: t.number, label: t.label, players: t.players.map((p) => p.name) } : { id: teamId, number: 0, label: "?", players: [] };
}

/** Week to feature on the home page / play screen: the live one, else the next scheduled, else the last (a decided week counts as played). */
export function featuredWeek(d: SeasonData) {
  const open = d.weeks.filter((w) => w.status !== "rainout" && w.status !== "skipped");
  return open.find((w) => w.status === "live") ?? open.find((w) => w.status === "scheduled") ?? open[open.length - 1] ?? null;
}

/** Player ids on the current season's teams — the only players who may sign in. Cached briefly; the DB is remote. */
let rosterCache: { at: number; ids: Set<number> } | null = null;
export async function currentRosterIds(): Promise<Set<number>> {
  if (rosterCache && Date.now() - rosterCache.at < 30_000) return rosterCache.ids;
  const cur = await currentSeason();
  const rows = cur
    ? await db
        .select({ id: s.seasonTeamPlayers.playerId })
        .from(s.seasonTeamPlayers)
        .innerJoin(s.seasonTeams, eq(s.seasonTeams.id, s.seasonTeamPlayers.seasonTeamId))
        .where(eq(s.seasonTeams.seasonId, cur.id))
    : [];
  rosterCache = { at: Date.now(), ids: new Set(rows.map((r) => r.id)) };
  return rosterCache.ids;
}
export function clearRosterCache() {
  rosterCache = null;
}

export async function allPlayers(activeOnly = false) {
  const q = db
    .select({ id: s.players.id, name: s.players.name, active: s.players.active, aliases: s.players.aliases, hasPin: s.players.pinHash })
    .from(s.players);
  const rows = await (activeOnly ? q.where(eq(s.players.active, true)) : q).orderBy(asc(s.players.name));
  return rows.map((r) => ({ ...r, hasPin: !!r.hasPin, aliases: JSON.parse(r.aliases) as string[] }));
}

export async function seasonsWithDetail() {
  return db.select().from(s.seasons).where(ne(s.seasons.detail, "summary")).orderBy(desc(s.seasons.year));
}
