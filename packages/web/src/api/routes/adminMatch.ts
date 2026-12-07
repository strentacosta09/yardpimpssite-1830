import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
import { adminProc } from "../lib/auth";
import { commissionerScores, correctCard, correctScore, resolveDifference, signMatch } from "../lib/live";
import { compare, loadMatchCtx } from "../lib/liveCore";

const int = z.number().int();
const part = z.string().regex(/^[ps]\d+$/);

async function teamLabels(teamIds: number[]) {
  if (!teamIds.length) return new Map<number, string>();
  const [teams, tps] = await db.batch([
    db.select().from(s.seasonTeams).where(inArray(s.seasonTeams.id, teamIds)),
    db
      .select({ teamId: s.seasonTeamPlayers.seasonTeamId, slot: s.seasonTeamPlayers.slot, name: s.players.name })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId))
      .where(inArray(s.seasonTeamPlayers.seasonTeamId, teamIds)),
  ]);
  return new Map(
    teams.map((t) => [
      t.id,
      tps
        .filter((x) => x.teamId === t.id)
        .sort((a, b) => a.slot - b.slot)
        .map((x) => x.name)
        .join(" & ") ||
        t.name ||
        "Players TBD",
    ]),
  );
}

export const adminMatch = {
  /** Matches started but not signed, with how far along each card is. */
  queue: adminProc.handler(async () => {
    const rows = await db
      .select({ m: s.matches, week: s.weeks, year: s.seasons.year })
      .from(s.matches)
      .innerJoin(s.weeks, eq(s.weeks.id, s.matches.weekId))
      .innerJoin(s.seasons, eq(s.seasons.id, s.weeks.seasonId))
      .where(inArray(s.matches.status, ["in_progress", "reviewing", "awaiting_signoff"]));
    const labels = await teamLabels(rows.flatMap((r) => [r.m.homeTeamId, r.m.awayTeamId]));
    const out = await Promise.all(
      rows.map(async (r) => {
        const c = await loadMatchCtx(r.m.id);
        const cmp = compare(c);
        return {
          id: r.m.id,
          status: r.m.status,
          year: r.year,
          week: r.week.label,
          date: r.week.date,
          home: { id: r.m.homeTeamId, label: labels.get(r.m.homeTeamId) ?? "?" },
          away: { id: r.m.awayTeamId, label: labels.get(r.m.awayTeamId) ?? "?" },
          expected: cmp.expected,
          homeFilled: cmp.homeFilled,
          awayFilled: cmp.awayFilled,
          differences: cmp.differences.length,
          ready: cmp.ready,
          signedTeams: c.signoffs.map((x) => x.so.teamId),
        };
      }),
    );
    return out.sort((a, b) => b.year - a.year || (a.date ?? "").localeCompare(b.date ?? ""));
  }),

  /** Not-yet-started matches in the next open week of each running season (to score from a paper card). */
  upcoming: adminProc.handler(async () => {
    const rows = await db
      .select({ m: s.matches, week: s.weeks, year: s.seasons.year })
      .from(s.matches)
      .innerJoin(s.weeks, eq(s.weeks.id, s.matches.weekId))
      .innerJoin(s.seasons, eq(s.seasons.id, s.weeks.seasonId))
      .where(
        and(
          eq(s.matches.status, "scheduled"),
          inArray(s.seasons.status, ["active", "playoffs"]),
          notInArray(s.weeks.status, ["rainout", "skipped", "decided"]),
        ),
      );
    // earliest week per season
    const first = new Map<number, { sort: number; weekId: number }>();
    for (const r of rows) {
      const cur = first.get(r.week.seasonId);
      if (!cur || r.week.seq < cur.sort) first.set(r.week.seasonId, { sort: r.week.seq, weekId: r.week.id });
    }
    const keep = rows.filter((r) => first.get(r.week.seasonId)?.weekId === r.week.id);
    const labels = await teamLabels(keep.flatMap((r) => [r.m.homeTeamId, r.m.awayTeamId]));
    return keep
      .map((r) => ({
        id: r.m.id,
        year: r.year,
        week: r.week.label,
        date: r.week.date,
        hasNine: !!r.week.nineId,
        home: labels.get(r.m.homeTeamId) ?? "?",
        away: labels.get(r.m.awayTeamId) ?? "?",
      }))
      .sort((a, b) => b.year - a.year || a.id - b.id);
  }),

  resolve: adminProc
    .input(z.object({ id: int, participant: part, hole: int.min(1).max(9), gross: int.min(1).max(15) }))
    .handler(async ({ input }) => ({ status: await resolveDifference(input.id, input.participant, input.hole, input.gross) })),

  /** Write scores to both cards at once (paper card or override), optionally signing for both teams. */
  setScores: adminProc
    .input(
      z.object({
        id: int,
        entries: z.array(z.object({ participant: part, hole: int.min(1).max(9), gross: int.min(1).max(15).nullable() })).max(60),
        signBoth: z.boolean().default(false),
      }),
    )
    .handler(async ({ input }) => commissionerScores(input.id, input.entries, input.signBoth)),

  /** Commissioner signs for one team (no PIN). */
  sign: adminProc.input(z.object({ id: int, teamId: int })).handler(async ({ input }) => signMatch(input.id, input.teamId, "commissioner")),

  correct: adminProc
    .input(
      z.object({ id: int, participant: part, hole: int.min(1).max(9), gross: int.min(1).max(15), reason: z.string().trim().min(3, "Give a reason").max(500) }),
    )
    .handler(async ({ input }) => {
      await correctScore(input.id, input.participant, input.hole, input.gross, input.reason);
      return { ok: true };
    }),

  /** Correct many official scores at once (whole card) with one reason. */
  correctCard: adminProc
    .input(
      z.object({
        id: int,
        entries: z.array(z.object({ participant: part, hole: int.min(1).max(9), gross: int.min(1).max(15) })).max(60),
        /** stroke count per hole 1–9 for the receiving team; omit to leave stroke holes alone */
        strokes: z.array(z.number().int().min(0).max(9)).length(9).optional(),
        reason: z.string().trim().min(3, "Give a reason").max(500),
      }),
    )
    .handler(async ({ input }) => correctCard(input.id, input.entries, input.reason, input.strokes)),

  /** Change log of every post-sign-off correction. */
  corrections: adminProc.handler(async () => {
    const rows = await db
      .select({ c: s.scoreCorrections, m: s.matches, week: s.weeks.label, year: s.seasons.year })
      .from(s.scoreCorrections)
      .innerJoin(s.matches, eq(s.matches.id, s.scoreCorrections.matchId))
      .innerJoin(s.weeks, eq(s.weeks.id, s.matches.weekId))
      .innerJoin(s.seasons, eq(s.seasons.id, s.weeks.seasonId))
      .orderBy(desc(s.scoreCorrections.id))
      .limit(200);
    const pids = rows.filter((r) => r.c.participant.startsWith("p")).map((r) => Number(r.c.participant.slice(1)));
    const sids = rows.filter((r) => r.c.participant.startsWith("s")).map((r) => Number(r.c.participant.slice(1)));
    const [ps, subs] = await db.batch([
      db
        .select({ id: s.players.id, name: s.players.name })
        .from(s.players)
        .where(inArray(s.players.id, pids.length ? pids : [-1])),
      db
        .select()
        .from(s.weekParticipants)
        .where(inArray(s.weekParticipants.id, sids.length ? sids : [-1])),
    ]);
    const labels = await teamLabels(rows.flatMap((r) => [r.m.homeTeamId, r.m.awayTeamId]));
    return rows.map((r) => {
      const n = Number(r.c.participant.slice(1));
      const recv = r.m.receivingTeamId ? labels.get(r.m.receivingTeamId) : null;
      const name =
        r.c.kind === "strokes"
          ? `${recv ?? "Team"} · strokes`
          : r.c.participant.startsWith("p")
            ? ps.find((p) => p.id === n)?.name
            : `${subs.find((x) => x.id === n)?.subName ?? "Sub"} (sub)`;
      return {
        id: r.c.id,
        matchId: r.c.matchId,
        year: r.year,
        week: r.week,
        match: `${labels.get(r.m.homeTeamId) ?? "?"} vs ${labels.get(r.m.awayTeamId) ?? "?"}`,
        player: name ?? "?",
        hole: r.c.hole,
        kind: r.c.kind,
        oldGross: r.c.oldGross,
        newGross: r.c.newGross,
        reason: r.c.reason,
        at: r.c.at,
      };
    });
  }),
};
