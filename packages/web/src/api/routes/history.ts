import { ORPCError } from "@orpc/server";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { base } from "../__core/app";
import { db } from "../database";
import * as s from "../database/schema";
import { currentSeason, loadSeason, seasonHandicaps, seasonStandings, teamBrief, weekSummary } from "../lib/league";
import { round2 } from "../lib/scoring";
import { bracket } from "./league";

/** Every season's teams with player names, in one round trip. */
async function allTeams() {
  const [seasons, teams, tps, courses] = await db.batch([
    db.select().from(s.seasons).orderBy(asc(s.seasons.year)),
    db.select().from(s.seasonTeams),
    db
      .select({ teamId: s.seasonTeamPlayers.seasonTeamId, playerId: s.seasonTeamPlayers.playerId, slot: s.seasonTeamPlayers.slot, name: s.players.name })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId)),
    db.select().from(s.courses),
  ]);
  const teamLabel = new Map(
    teams.map((t) => {
      const names = tps
        .filter((x) => x.teamId === t.id)
        .sort((a, b) => a.slot - b.slot)
        .map((x) => x.name);
      return [t.id, { id: t.id, seasonId: t.seasonId, number: t.number, label: names.join(" & ") || t.name || "Players TBD", players: names }];
    }),
  );
  return { seasons, teams, tps, courses, teamLabel };
}

export const history = {
  /** Champions wall: every season, champion + runner-up (TBD until entered), reigning champ flagged. */
  champions: base.handler(async () => {
    const { seasons, courses, teamLabel } = await allTeams();
    const reigning = [...seasons].reverse().find((x) => x.championTeamId)?.id ?? null;
    return seasons
      .map((x) => ({
        id: x.id,
        year: x.year,
        status: x.status,
        detail: x.detail,
        course: courses.find((c) => c.id === x.courseId)?.name ?? null,
        champion: x.championTeamId ? (teamLabel.get(x.championTeamId) ?? null) : null,
        runnerUp: x.runnerUpTeamId ? (teamLabel.get(x.runnerUpTeamId) ?? null) : null,
        reigning: x.id === reigning,
        notes: x.notes,
      }))
      .reverse();
  }),

  /** A past (or current) season in full; summary years carry final standings + handicaps only. */
  season: base.input(z.object({ seasonId: z.number().int() })).handler(async ({ input }) => {
    const d = await loadSeason(input.seasonId);
    const head = {
      id: d.season.id,
      year: d.season.year,
      status: d.season.status,
      detail: d.season.detail,
      course: d.course?.name ?? null,
      notes: d.season.notes,
      champion: d.season.championTeamId ? teamBrief(d, d.season.championTeamId) : null,
      runnerUp: d.season.runnerUpTeamId ? teamBrief(d, d.season.runnerUpTeamId) : null,
    };
    const onTeams = d.teams.flatMap((t) =>
      t.players.map((p) => {
        const f = d.finals.find((x) => x.playerId === p.playerId);
        return {
          playerId: p.playerId,
          name: p.name,
          teamId: t.id as number | null,
          teamLabel: t.label as string | null,
          teamNumber: t.number as number | null,
          seed: p.seed as number | null,
          finalHcp: f ? round2(f.finalHcp) : null,
        };
      }),
    );
    // Summary years may have finals with no teams on record.
    const extra = d.finals.filter((f) => !onTeams.some((x) => x.playerId === f.playerId));
    const extraNames = extra.length
      ? await db
          .select({ id: s.players.id, name: s.players.name })
          .from(s.players)
          .where(
            inArray(
              s.players.id,
              extra.map((f) => f.playerId),
            ),
          )
      : [];
    const finals = [
      ...onTeams,
      ...extra.map((f) => ({
        playerId: f.playerId,
        name: extraNames.find((n) => n.id === f.playerId)?.name ?? "?",
        teamId: null,
        teamLabel: null,
        teamNumber: null,
        seed: null,
        finalHcp: round2(f.finalHcp),
      })),
    ].sort((a, b) => (a.finalHcp ?? 99) - (b.finalHcp ?? 99) || a.name.localeCompare(b.name));
    const stored = d.storedStandings
      .map((r) => ({ ...teamBrief(d, r.teamId), pointsFor: r.pointsFor, pointsAgainst: r.pointsAgainst, finalPlace: r.finalPlace }))
      .sort((a, b) => (a.finalPlace ?? 99) - (b.finalPlace ?? 99));
    if (d.season.detail === "summary") return { season: head, finals, storedStandings: stored, standings: null, weeks: [], handicaps: [], bracket: bracket(d) };

    const hc = seasonHandicaps(d);
    const weeks = d.weeks.map((w) => ({
      ...weekSummary(d, w),
      matches: d.matches
        .filter((m) => m.weekId === w.id)
        .map((m) => ({
          id: m.id,
          status: m.status,
          home: teamBrief(d, m.homeTeamId),
          away: teamBrief(d, m.awayTeamId),
          pointsHome: m.status === "signed" ? m.pointsHome : null,
          pointsAway: m.status === "signed" ? m.pointsAway : null,
        }))
        .sort((a, b) => a.home.number - b.home.number),
    }));
    return {
      season: head,
      finals,
      storedStandings: stored,
      standings: seasonStandings(d).map((r) => ({ ...r, sheetPlace: d.storedStandings.find((x) => x.teamId === r.teamId)?.finalPlace ?? null })),
      weeks,
      handicaps: hc.map((h) => ({
        playerId: h.playerId,
        name: h.name,
        teamId: h.teamId,
        teamLabel: h.teamLabel,
        teamNumber: h.teamNumber,
        seed: h.seed,
        current: h.current,
        diffs: h.diffs.filter((x) => x.counts).map((x) => x.value),
      })),
      bracket: bracket(d),
    };
  }),

  players: base.handler(async () => {
    const rows = await db
      .select({ id: s.players.id, name: s.players.name, active: s.players.active, seasonId: s.seasonTeams.seasonId })
      .from(s.players)
      .leftJoin(s.seasonTeamPlayers, eq(s.seasonTeamPlayers.playerId, s.players.id))
      .leftJoin(s.seasonTeams, eq(s.seasonTeams.id, s.seasonTeamPlayers.seasonTeamId))
      .orderBy(asc(s.players.name));
    const out = new Map<number, { id: number; name: string; active: boolean; seasons: number }>();
    for (const r of rows) {
      const p = out.get(r.id) ?? { id: r.id, name: r.name, active: r.active, seasons: 0 };
      if (r.seasonId) p.seasons++;
      out.set(r.id, p);
    }
    return [...out.values()];
  }),

  /** Player career page. */
  player: base.input(z.object({ id: z.number().int() })).handler(async ({ input }) => {
    const pid = input.id;
    const [[player], finals, rounds, nines] = await db.batch([
      db.select({ id: s.players.id, name: s.players.name, active: s.players.active, aliases: s.players.aliases }).from(s.players).where(eq(s.players.id, pid)),
      db.select().from(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.playerId, pid)),
      db
        .select({
          gross: s.roundTotals.gross,
          weekId: s.roundTotals.weekId,
          label: s.weeks.label,
          kind: s.weeks.kind,
          date: s.weeks.date,
          nineId: s.weeks.nineId,
          seasonId: s.weeks.seasonId,
        })
        .from(s.roundTotals)
        .innerJoin(s.weeks, eq(s.weeks.id, s.roundTotals.weekId))
        .where(eq(s.roundTotals.playerId, pid)),
      db.select({ id: s.courseNines.id, name: s.courseNines.name, courseId: s.courseNines.courseId }).from(s.courseNines),
    ]);
    if (!player) throw new ORPCError("NOT_FOUND", { message: "Player not found" });
    const { seasons, teams, tps, courses, teamLabel } = await allTeams();
    const seasonOf = new Map(seasons.map((x) => [x.id, x]));
    const courseName = (id: number | null | undefined) => courses.find((c) => c.id === id)?.name ?? null;

    const myTeams = tps
      .filter((x) => x.playerId === pid)
      .map((x) => teams.find((t) => t.id === x.teamId)!)
      .filter(Boolean);
    const cur = await currentSeason();
    let liveHcp: { seasonId: number; value: number | null } | null = null;
    if (
      cur &&
      (cur.status === "active" || cur.status === "playoffs") &&
      !finals.some((f) => f.seasonId === cur.id) &&
      myTeams.some((t) => t.seasonId === cur.id)
    ) {
      const d = await loadSeason(cur.id);
      liveHcp = { seasonId: cur.id, value: seasonHandicaps(d).find((h) => h.playerId === pid)?.current ?? null };
    }

    const seasonRows = myTeams
      .map((t) => {
        const se = seasonOf.get(t.seasonId)!;
        const tl = teamLabel.get(t.id)!;
        const f = finals.find((x) => x.seasonId === se.id);
        const mine = tps.find((x) => x.teamId === t.id && x.playerId === pid);
        const partner = tps.find((x) => x.teamId === t.id && x.playerId !== pid);
        const rs = rounds.filter((r) => r.seasonId === se.id);
        return {
          seasonId: se.id,
          year: se.year,
          detail: se.detail,
          course: courseName(se.courseId),
          teamId: t.id,
          teamNumber: t.number,
          teamLabel: tl.label,
          partner: partner ? { id: partner.playerId, name: partner.name } : null,
          slot: mine?.slot ?? 0,
          hcp: f ? round2(f.finalHcp) : liveHcp?.seasonId === se.id && liveHcp.value !== null ? round2(liveHcp.value) : null,
          hcpLive: !f && liveHcp?.seasonId === se.id,
          champion: se.championTeamId === t.id,
          runnerUp: se.runnerUpTeamId === t.id,
          rounds: rs.length,
          avg: rs.length ? round2(rs.reduce((a, r) => a + r.gross, 0) / rs.length) : null,
        };
      })
      .sort((a, b) => a.year - b.year);

    // "This season" block: the current season if they've played in it, else their latest season with rounds.
    const isCur = (id: number) => cur?.id === id;
    const withRounds = seasonRows.filter((r) => r.rounds > 0);
    const focus =
      seasonRows.find((r) => isCur(r.seasonId) && r.rounds > 0) ?? withRounds[withRounds.length - 1] ?? seasonRows.find((r) => isCur(r.seasonId)) ?? null;
    let thisSeason = null;
    if (focus) {
      const d = await loadSeason(focus.seasonId);
      const h = seasonHandicaps(d).find((x) => x.playerId === pid);
      const seq = new Map(d.weeks.map((w) => [w.id, w]));
      const mine = d.rounds
        .filter((r) => r.playerId === pid && seq.has(r.weekId))
        .sort((a, b) => seq.get(a.weekId)!.seq - seq.get(b.weekId)!.seq)
        .map((r) => {
          const w = seq.get(r.weekId)!;
          const diff = d.diffs.find((x) => x.weekId === r.weekId && x.playerId === pid);
          return {
            weekId: w.id,
            label: w.label,
            kind: w.kind,
            date: w.date,
            nine: d.nines.find((n) => n.id === w.nineId)?.name ?? null,
            gross: r.gross,
            diff: diff ? round2(diff.value) : null,
          };
        });
      thisSeason = {
        seasonId: focus.seasonId,
        year: focus.year,
        current: isCur(focus.seasonId),
        status: d.season.status,
        course: focus.course,
        partner: focus.partner,
        teamId: focus.teamId,
        prevHcp: d.teams.flatMap((t) => t.players).find((p) => p.playerId === pid)?.seed ?? null,
        hcp: h?.current !== null && h?.current !== undefined ? round2(h.current) : null,
        avg: mine.length ? round2(mine.reduce((a, r) => a + r.gross, 0) / mine.length) : null,
        best: mine.length ? Math.min(...mine.map((r) => r.gross)) : null,
        rounds: mine,
      };
    }

    const best = [...rounds].sort((a, b) => a.gross - b.gross || (seasonOf.get(a.seasonId)?.year ?? 0) - (seasonOf.get(b.seasonId)?.year ?? 0))[0];
    const bestSeason = best ? seasonOf.get(best.seasonId) : null;
    const bestNine = best ? nines.find((n) => n.id === best.nineId) : null;
    return {
      player: { id: player.id, name: player.name, active: player.active, aliases: JSON.parse(player.aliases) as string[] },
      thisSeason,
      seasons: seasonRows,
      hcpByYear: [
        ...seasonRows.filter((r) => r.hcp !== null).map((r) => ({ year: r.year, hcp: r.hcp!, live: r.hcpLive, summary: false })),
        // Summary years (no teams on record) still carry a final handicap.
        ...finals
          .filter((f) => !seasonRows.some((r) => r.seasonId === f.seasonId) && seasonOf.has(f.seasonId))
          .map((f) => ({ year: seasonOf.get(f.seasonId)!.year, hcp: round2(f.finalHcp), live: false, summary: true })),
      ].sort((a, b) => a.year - b.year),
      titles: seasonRows.filter((r) => r.champion).map((r) => ({ year: r.year, partner: r.partner?.name ?? null })),
      runnerUps: seasonRows.filter((r) => r.runnerUp).map((r) => r.year),
      partners: [...new Map(seasonRows.filter((r) => r.partner).map((r) => [r.partner!.id, r.partner!])).values()],
      rounds: rounds.length,
      avg: rounds.length ? round2(rounds.reduce((a, r) => a + r.gross, 0) / rounds.length) : null,
      best:
        best && bestSeason
          ? {
              gross: best.gross,
              year: bestSeason.year,
              course: courseName(bestSeason.courseId),
              nine: bestNine?.name ?? null,
              week: best.label,
              date: best.date,
            }
          : null,
    };
  }),
};
