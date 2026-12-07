/**
 * What a viewer is allowed to see of a match. Public viewers never get card scores of an unsigned match.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import type { Viewer } from "./auth";
import {
  allParts,
  cardRows,
  compare,
  derivedStatus,
  frozenOf,
  grid,
  type MatchCtx,
  partKeys,
  playerTeamInMatch,
  projectHandicaps,
  provisional,
  scoreFromGrid,
  strokesByHole,
} from "./liveCore";
import { roundScoring, seriesFor } from "./playoffs";

/** A playoff week's place in its round: the round, which week this is, and the series so far (oriented home = A). */
async function playoffOf(c: MatchCtx) {
  if (c.week.kind !== "playoff" || !c.week.playoffRoundId) return null;
  const [round] = await db.select().from(s.playoffRounds).where(eq(s.playoffRounds.id, c.week.playoffRoundId));
  if (!round) return null;
  const wks = (await db.select().from(s.weeks).where(eq(s.weeks.playoffRoundId, round.id))).sort((a, b) => a.seq - b.seq);
  const weekIds = wks.map((w) => w.id);
  const games = weekIds.length ? await db.select().from(s.matches).where(inArray(s.matches.weekId, weekIds)) : [];
  const [mu] = await db
    .select()
    .from(s.playoffMatchups)
    .where(eq(s.playoffMatchups.roundId, round.id))
    .then((rows) => rows.filter((m) => [m.teamAId, m.teamBId].includes(c.home.id) && [m.teamAId, m.teamBId].includes(c.away.id)));
  const rounds = await db.select({ order: s.playoffRounds.order }).from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, round.seasonId));
  const series = seriesFor(weekIds, games, c.home.id, c.away.id, roundScoring(round, rounds));
  return {
    roundId: round.id,
    label: round.label,
    kind: mu?.kind === "seed" ? ("seed" as const) : ("elim" as const),
    weekIndex: weekIds.indexOf(c.week.id) + 1,
    weeks: weekIds.length,
    winnerTeamId: mu?.winnerTeamId ?? null,
    tied: mu?.tied ?? false,
    games: wks.map((w) => {
      const g = games.find((x) => x.weekId === w.id && [x.homeTeamId, x.awayTeamId].includes(c.home.id) && [x.homeTeamId, x.awayTeamId].includes(c.away.id));
      return { weekId: w.id, label: w.label, date: w.date, matchId: g?.id ?? null, status: g?.status ?? null };
    }),
    series,
  };
}

export async function matchView(c: MatchCtx, viewer: Viewer) {
  const member = viewer.kind !== "public";
  const frozen = frozenOf(c);
  const keys = partKeys(c);
  const nameOf = new Map(allParts(c).map((p) => [p.key, p.name]));
  const signed = c.match.status === "signed";
  const started = c.match.status !== "scheduled";
  // Before tee-off, show the handicaps and strokes as they'd lock right now so teams can plan their stroke holes.
  const projected =
    !started && c.week.status !== "rainout" && c.week.status !== "skipped" && c.week.status !== "decided" && c.season.status !== "complete"
      ? await projectHandicaps(c)
      : null;
  const hcpOf = (key: string) => (started ? (frozen[key] ?? null) : (projected?.hcps[key] ?? null));
  const side = (t: MatchCtx["home"], hcp: number | null) => ({
    id: t.id,
    number: t.number,
    label: t.label,
    teamHcp: started ? hcp : t.id === c.home.id ? (projected?.homeTeamHcp ?? null) : (projected?.awayTeamHcp ?? null),
    players: t.parts.map((p) => ({
      key: p.key,
      name: p.name,
      playerId: p.isSub ? null : p.playerId,
      isSub: p.isSub,
      replaces: p.replaces,
      hcp: hcpOf(p.key),
    })),
  });

  let official = null;
  let importedTotals: { playerId: number; name: string; gross: number }[] = [];
  if (signed && c.match.source === "live" && c.official.length) {
    const g = grid(keys, c.official);
    official = { grid: g, result: scoreFromGrid(c, g) };
  } else if (signed && c.match.source === "import") {
    const ids = allParts(c).map((p) => p.playerId);
    const rows = await db
      .select()
      .from(s.roundTotals)
      .where(and(eq(s.roundTotals.weekId, c.week.id), inArray(s.roundTotals.playerId, ids)));
    importedTotals = allParts(c).map((p) => ({ playerId: p.playerId, name: p.name, gross: rows.find((r) => r.playerId === p.playerId)?.gross ?? 0 }));
  }

  let live = null;
  if (member && started && !signed) {
    const cmp = compare(c);
    live = {
      homeCard: grid(keys, cardRows(c, c.home.id)),
      awayCard: grid(keys, cardRows(c, c.away.id)),
      expected: cmp.expected,
      homeFilled: cmp.homeFilled,
      awayFilled: cmp.awayFilled,
      bothComplete: cmp.bothComplete,
      ready: cmp.ready,
      differences: cmp.differences.map((d) => ({ ...d, name: nameOf.get(d.participant) ?? d.participant })),
      provisional: provisional(c, cmp.agreed),
      result: cmp.ready ? scoreFromGrid(c, cmp.agreed) : null,
    };
  }

  return {
    id: c.match.id,
    // a playoff round settled by the commissioner leaves its unplayed matches "decided" — no card, nothing to start
    status: c.week.status === "decided" && c.match.status === "scheduled" ? "decided" : derivedStatus(c),
    source: c.match.source,
    season: { id: c.season.id, year: c.season.year, status: c.season.status },
    week: { id: c.week.id, label: c.week.label, date: c.week.date, status: c.week.status, kind: c.week.kind },
    nine: c.nine ? { name: c.nine.name, par: c.nine.par } : null,
    holes: c.holes.map((h) => ({ number: h.number, par: h.par, hcp: h.hcp })),
    home: side(c.home, c.match.homeTeamHcp),
    away: side(c.away, c.match.awayTeamHcp),
    strokes: started ? c.match.strokes : (projected?.strokes ?? null),
    receivingTeamId: started ? c.match.receivingTeamId : (projected?.receivingTeamId ?? null),
    /** true while scheduled: handicaps/strokes are today's numbers and lock when the match starts */
    hcpProjected: !started && projected?.strokes !== null && projected?.strokes !== undefined,
    strokesPicked: c.match.strokesPicked,
    strokeHoles: strokesByHole(c),
    pointsHome: signed ? c.match.pointsHome : null,
    pointsAway: signed ? c.match.pointsAway : null,
    signedAt: c.match.signedAt,
    signoffs: c.signoffs.map((x) => ({ teamId: x.so.teamId, name: x.name, byCommissioner: x.so.byCommissioner, signedAt: x.so.signedAt })),
    corrections: c.corrections.map((x) => ({
      ...x,
      name:
        x.kind === "strokes"
          ? `${c.match.receivingTeamId === c.away.id ? c.away.label : c.home.label} · strokes`
          : (nameOf.get(x.participant) ?? x.participant),
    })),
    official,
    importedTotals,
    live,
    viewerTeamId: viewer.kind === "player" ? playerTeamInMatch(c, viewer.playerId) : null,
    viewerIsAdmin: viewer.kind === "admin",
    playoff: await playoffOf(c),
  };
}
export type MatchView = Awaited<ReturnType<typeof matchView>>;
