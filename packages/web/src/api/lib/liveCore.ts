/**
 * Match-night context: one match with its week, season, teams, participants, cards and sign-offs.
 * Loaded in two round trips (head join, then one batch).
 */
import { ORPCError } from "@orpc/server";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { type CardRow, compareCards } from "./cards";
import { currentHandicap, matchStrokes, scoreMatch, teamHandicap } from "./scoring";

export interface Participant {
  key: string;
  name: string;
  teamId: number;
  isSub: boolean;
  /** regular player id (for subs: the player being replaced) */
  playerId: number;
  replaces: string | null;
  seed: number | null;
  subHcp: number | null;
  inSkins: boolean;
  inLowMan: boolean;
}

export async function loadMatchCtx(matchId: number) {
  const head = await db
    .select({ m: s.matches, w: s.weeks, season: s.seasons })
    .from(s.matches)
    .innerJoin(s.weeks, eq(s.weeks.id, s.matches.weekId))
    .innerJoin(s.seasons, eq(s.seasons.id, s.weeks.seasonId))
    .where(eq(s.matches.id, matchId))
    .get();
  if (!head) throw new ORPCError("NOT_FOUND", { message: "Match not found" });
  const { m, w, season } = head;
  const teamIds = [m.homeTeamId, m.awayTeamId];
  const [teams, tps, wps, cards, sh, signoffs, corrections, official, nine, holes] = await db.batch([
    db.select().from(s.seasonTeams).where(inArray(s.seasonTeams.id, teamIds)),
    db
      .select({ tp: s.seasonTeamPlayers, name: s.players.name })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId))
      .where(inArray(s.seasonTeamPlayers.seasonTeamId, teamIds)),
    db.select().from(s.weekParticipants).where(eq(s.weekParticipants.weekId, w.id)),
    db.select().from(s.cardScores).where(eq(s.cardScores.matchId, matchId)),
    db.select().from(s.strokeHoles).where(eq(s.strokeHoles.matchId, matchId)),
    db
      .select({ so: s.matchSignoffs, name: s.players.name })
      .from(s.matchSignoffs)
      .leftJoin(s.players, eq(s.players.id, s.matchSignoffs.playerId))
      .where(eq(s.matchSignoffs.matchId, matchId)),
    db.select().from(s.scoreCorrections).where(eq(s.scoreCorrections.matchId, matchId)).orderBy(asc(s.scoreCorrections.at)),
    db.select().from(s.scores).where(eq(s.scores.matchId, matchId)),
    db
      .select()
      .from(s.courseNines)
      .where(eq(s.courseNines.id, w.nineId ?? -1)),
    db
      .select()
      .from(s.holes)
      .where(eq(s.holes.nineId, w.nineId ?? -1))
      .orderBy(asc(s.holes.number)),
  ]);

  const sideParts = (teamId: number): Participant[] =>
    tps
      .filter((x) => x.tp.seasonTeamId === teamId)
      .sort((a, b) => a.tp.slot - b.tp.slot)
      .map((x) => {
        const sub = wps.find((p) => p.teamId === teamId && p.playerId === x.tp.playerId && p.subName);
        if (sub)
          return {
            key: `s${sub.id}`,
            name: sub.subName!,
            teamId,
            isSub: true,
            playerId: x.tp.playerId,
            replaces: x.name,
            seed: null,
            subHcp: sub.subHcp,
            inSkins: sub.inSkins,
            inLowMan: sub.inLowMan,
          };
        const flags = wps.find((p) => p.teamId === teamId && p.playerId === x.tp.playerId && !p.subName);
        return {
          key: `p${x.tp.playerId}`,
          name: x.name,
          teamId,
          isSub: false,
          playerId: x.tp.playerId,
          replaces: null,
          seed: x.tp.seed,
          subHcp: null,
          inSkins: flags?.inSkins ?? true,
          inLowMan: flags?.inLowMan ?? true,
        };
      });

  const home = sideParts(m.homeTeamId);
  const away = sideParts(m.awayTeamId);
  const teamOf = (id: number) => teams.find((t) => t.id === id);
  const label = (id: number) =>
    tps
      .filter((x) => x.tp.seasonTeamId === id)
      .sort((a, b) => a.tp.slot - b.tp.slot)
      .map((x) => x.name)
      .join(" & ") ||
    teamOf(id)?.name ||
    "Players TBD";
  /** regular roster player ids per team (for sign-off / card permissions) */
  const roster = (teamId: number) => tps.filter((x) => x.tp.seasonTeamId === teamId).map((x) => x.tp.playerId);

  return {
    match: m,
    week: w,
    season,
    nine: nine[0] ?? null,
    holes,
    home: { id: m.homeTeamId, number: teamOf(m.homeTeamId)?.number ?? 0, label: label(m.homeTeamId), parts: home },
    away: { id: m.awayTeamId, number: teamOf(m.awayTeamId)?.number ?? 0, label: label(m.awayTeamId), parts: away },
    roster,
    weekParticipants: wps,
    cards,
    strokeHoles: sh,
    signoffs,
    corrections,
    official,
  };
}
export type MatchCtx = Awaited<ReturnType<typeof loadMatchCtx>>;

export const partKeys = (c: MatchCtx) => [...c.home.parts, ...c.away.parts].map((p) => p.key);
export const allParts = (c: MatchCtx) => [...c.home.parts, ...c.away.parts];

export const frozenOf = (c: MatchCtx): Record<string, number> => (c.match.frozenHcps ? JSON.parse(c.match.frozenHcps) : {});

export function cardRows(c: MatchCtx, cardTeamId: number): CardRow[] {
  return c.cards.filter((r) => r.cardTeamId === cardTeamId).map((r) => ({ participant: r.participant, hole: r.hole, gross: r.gross }));
}

export function compare(c: MatchCtx) {
  return compareCards(partKeys(c), cardRows(c, c.home.id), cardRows(c, c.away.id));
}

/** grid: key → gross per hole (null blanks) */
export function grid(keys: string[], rows: CardRow[]): Record<string, (number | null)[]> {
  const out: Record<string, (number | null)[]> = {};
  for (const k of keys) out[k] = Array(9).fill(null);
  for (const r of rows) if (out[r.participant] && r.hole >= 1 && r.hole <= 9) out[r.participant][r.hole - 1] = r.gross;
  return out;
}

export function strokesByHole(c: MatchCtx): number[] {
  const arr = Array(9).fill(0);
  for (const r of c.strokeHoles) if (r.hole >= 1 && r.hole <= 9) arr[r.hole - 1] = r.strokes;
  return arr;
}

export function receivingSide(c: MatchCtx): "home" | "away" | null {
  const r = c.match.receivingTeamId;
  return r === c.home.id ? "home" : r === c.away.id ? "away" : null;
}

/** Score a match from a complete grid of gross scores. */
export function scoreFromGrid(c: MatchCtx, g: Record<string, (number | null)[]>) {
  const side = (ps: Participant[]) => ps.map((p) => (g[p.key] ?? []).map((x) => x ?? 0));
  return scoreMatch({
    home: side(c.home.parts),
    away: side(c.away.parts),
    homeTeamHcp: c.match.homeTeamHcp ?? 0,
    awayTeamHcp: c.match.awayTeamHcp ?? 0,
    strokesByHole: strokesByHole(c),
    receiving: receivingSide(c),
  });
}

/** Hole-by-hole provisional points from agreed cells only (a hole counts when all four agree). */
export function provisional(c: MatchCtx, agreed: Record<string, (number | null)[]>) {
  const st = strokesByHole(c);
  const rec = receivingSide(c);
  const holes: { hole: number; homePts: number; awayPts: number; homeNet: number; awayNet: number }[] = [];
  let hp = 0;
  let ap = 0;
  for (let i = 0; i < 9; i++) {
    const hs = c.home.parts.map((p) => agreed[p.key]?.[i] ?? null);
    const as = c.away.parts.map((p) => agreed[p.key]?.[i] ?? null);
    if ([...hs, ...as].some((x) => x === null)) continue;
    const homeNet = hs.reduce((a, b) => a! + b!, 0)! - (rec === "home" ? st[i] : 0);
    const awayNet = as.reduce((a, b) => a! + b!, 0)! - (rec === "away" ? st[i] : 0);
    const [homePts, awayPts] = homeNet < awayNet ? [2, 0] : homeNet > awayNet ? [0, 2] : [1, 1];
    hp += homePts;
    ap += awayPts;
    holes.push({ hole: i + 1, homePts, awayPts, homeNet, awayNet });
  }
  return { holes, homeHolePts: hp, awayHolePts: ap };
}

/** Status a match should have given its cards (never downgrades a signed match). */
export function derivedStatus(c: MatchCtx, cmp = compare(c)): string {
  const st = c.match.status;
  if (st === "signed" || st === "scheduled") return st;
  if (cmp.ready) return "awaiting_signoff";
  if (cmp.bothComplete) return "reviewing";
  return "in_progress";
}

/** Is the given player on the regular roster of this team in this match? */
export function onTeam(c: MatchCtx, teamId: number, playerId: number) {
  return (teamId === c.home.id || teamId === c.away.id) && c.roster(teamId).includes(playerId);
}

export function playerTeamInMatch(c: MatchCtx, playerId: number): number | null {
  if (c.roster(c.home.id).includes(playerId)) return c.home.id;
  if (c.roster(c.away.id).includes(playerId)) return c.away.id;
  return null;
}

/** Find a player's team in a season (null if not rostered). */
export async function playerTeamInSeason(seasonId: number, playerId: number) {
  const row = await db
    .select({ teamId: s.seasonTeams.id })
    .from(s.seasonTeamPlayers)
    .innerJoin(s.seasonTeams, eq(s.seasonTeams.id, s.seasonTeamPlayers.seasonTeamId))
    .where(and(eq(s.seasonTeams.seasonId, seasonId), eq(s.seasonTeamPlayers.playerId, playerId)))
    .get();
  return row?.teamId ?? null;
}

/**
 * Handicaps as they'd lock if the match started right now: each player's current season handicap
 * (seed + this season's differentials; subs use their set handicap), team handicaps and strokes.
 * `missing` names anyone without a handicap; team numbers are null until both teams have two players with one.
 */
export async function projectHandicaps(c: MatchCtx) {
  const regularIds = allParts(c)
    .filter((p) => !p.isSub)
    .map((p) => p.playerId);
  // Locked seasons: playoff rounds don't move handicaps.
  const seasonWeekIds = db
    .select({ id: s.weeks.id })
    .from(s.weeks)
    .where(and(eq(s.weeks.seasonId, c.season.id), c.season.lockPlayoffHcps ? ne(s.weeks.kind, "playoff") : undefined));
  const diffs = regularIds.length
    ? await db
        .select({ playerId: s.differentials.playerId, value: s.differentials.value })
        .from(s.differentials)
        .where(and(inArray(s.differentials.playerId, regularIds), inArray(s.differentials.weekId, seasonWeekIds)))
    : [];
  const hcps: Record<string, number> = {};
  const missing: string[] = [];
  for (const p of allParts(c)) {
    const h = p.isSub
      ? p.subHcp
      : currentHandicap(
          p.seed,
          diffs.filter((d) => d.playerId === p.playerId).map((d) => d.value),
        );
    if (h === null || h === undefined) missing.push(p.name);
    else hcps[p.key] = Math.round(h * 10000) / 10000;
  }
  const team = (t: MatchCtx["home"]) =>
    t.parts.length === 2 && t.parts.every((p) => hcps[p.key] !== undefined) ? teamHandicap(hcps[t.parts[0].key], hcps[t.parts[1].key]) : null;
  const homeTeamHcp = team(c.home);
  const awayTeamHcp = team(c.away);
  const st = homeTeamHcp !== null && awayTeamHcp !== null ? matchStrokes(homeTeamHcp, awayTeamHcp) : null;
  return {
    hcps,
    missing,
    homeTeamHcp,
    awayTeamHcp,
    strokes: st ? st.strokes : null,
    receivingTeamId: st ? (st.receiving === "home" ? c.home.id : st.receiving === "away" ? c.away.id : null) : null,
  };
}
