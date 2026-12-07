import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
import { isMember, withViewer } from "../lib/auth";
import { base } from "../__core/app";
import {
  featuredWeek,
  listSeasons,
  loadSeason,
  playoffLine,
  type SeasonData,
  seasonHandicaps,
  seasonOrCurrent,
  seasonStandings,
  teamBrief,
  teamHandicaps,
  type Week,
  weekSummary,
} from "../lib/league";
import { loadMatchCtx } from "../lib/liveCore";
import { matchView } from "../lib/liveView";
import { type MatchupSeries, roundScoring, seriesFor, seriesTotal } from "../lib/playoffs";
import { sideBetsView } from "../lib/sideBets";

const seasonInput = z.object({ seasonId: z.number().int().nullish() }).optional();

async function load(seasonId?: number | null) {
  const season = await seasonOrCurrent(seasonId);
  return loadSeason(season.id);
}

function weekMatches(d: SeasonData, w: Week) {
  return d.matches
    .filter((m) => m.weekId === w.id)
    .map((m) => {
      const signed = m.status === "signed";
      // a playoff week settled without being played: its unstarted matches show as decided, with the round's winner
      const decided = w.status === "decided" && m.status === "scheduled";
      const mu = decided
        ? d.playoffMatchups.find(
            (x) => x.roundId === w.playoffRoundId && [x.teamAId, x.teamBId].includes(m.homeTeamId) && [x.teamAId, x.teamBId].includes(m.awayTeamId),
          )
        : null;
      return {
        id: m.id,
        status: decided ? "decided" : m.status,
        source: m.source,
        home: teamBrief(d, m.homeTeamId),
        away: teamBrief(d, m.awayTeamId),
        pointsHome: signed ? m.pointsHome : null,
        pointsAway: signed ? m.pointsAway : null,
        winnerTeamId: mu?.winnerTeamId ?? null,
      };
    })
    .sort((a, b) => a.home.number - b.home.number);
}

function seasonHead(d: SeasonData) {
  return {
    id: d.season.id,
    year: d.season.year,
    name: d.season.name,
    status: d.season.status,
    detail: d.season.detail,
    course: d.course?.name ?? null,
    warmupWeeks: d.season.warmupWeeks,
    regularWeeks: d.season.regularWeeks,
    lockPlayoffHcps: d.season.lockPlayoffHcps,
  };
}

function standingsOf(d: SeasonData) {
  const rows = seasonStandings(d);
  return rows.map((r) => ({ ...r, sheetPlace: d.storedStandings.find((x) => x.teamId === r.teamId)?.finalPlace ?? null }));
}

function soFarOf(series: MatchupSeries) {
  if (series.scoring === "separate") return { played: series.played, holes: false, a: series.pointsA, b: series.pointsB };
  if (!series.byWeek.every((w) => w.holeA !== null && w.holeB !== null)) return null;
  return { played: series.played, holes: true, a: series.byWeek.reduce((t, w) => t + w.holeA!, 0), b: series.byWeek.reduce((t, w) => t + w.holeB!, 0) };
}

export function bracket(d: SeasonData) {
  return d.playoffRounds.map((r) => {
    const wks = d.weeks.filter((w) => w.playoffRoundId === r.id).sort((a, b) => a.seq - b.seq);
    const weekIds = wks.map((w) => w.id);
    const scoring = roundScoring(r, d.playoffRounds);
    return {
      id: r.id,
      order: r.order,
      label: r.label,
      weeks: r.weeks,
      /** false when only the results were entered (no weeks on the calendar) */
      scheduled: wks.length > 0,
      dates: wks.map((w) => w.date),
      status: r.status,
      tieNote: r.tieNote,
      /** separate: each week a 22-point match, summed; combined: a multi-week Championship scored as one long match */
      scoring,
      ...seriesTotal(wks.length || r.weeks, scoring),
      matchups: d.playoffMatchups
        .filter((m) => m.roundId === r.id)
        .sort((a, b) => a.id - b.id)
        .map((m) => {
          const series = m.teamBId && wks.length ? seriesFor(weekIds, d.matches, m.teamAId, m.teamBId, scoring) : null;
          const games = m.teamBId
            ? wks.flatMap((w) => {
                const g = d.matches.find(
                  (x) => x.weekId === w.id && [x.homeTeamId, x.awayTeamId].includes(m.teamAId) && [x.homeTeamId, x.awayTeamId].includes(m.teamBId!),
                );
                return g ? [{ id: g.id, status: w.status === "decided" && g.status === "scheduled" ? "decided" : g.status }] : [];
              })
            : [];
          return {
            id: m.id,
            kind: m.kind === "seed" ? ("seed" as const) : ("elim" as const),
            a: teamBrief(d, m.teamAId),
            b: m.teamBId ? teamBrief(d, m.teamBId) : null,
            pointsA: m.pointsA,
            pointsB: m.pointsB,
            winnerTeamId: m.winnerTeamId,
            tied: m.tied,
            note: m.note,
            /** how it was won: on points, on combined net, or a commissioner call */
            decidedBy: m.winnerTeamId ? (series?.complete && series.winner ? series.decidedBy : m.tied || wks.length ? ("commissioner" as const) : null) : null,
            games,
            /**
             * a multi-week round part-way through: points so far from the signed weeks — or, for a combined Championship,
             * hole points so far (its bonuses settle when every week is signed)
             */
            soFar: !series || series.complete || series.played === 0 ? null : soFarOf(series),
          };
        }),
    };
  });
}

export const league = {
  seasons: base.handler(async () => {
    const [all, withFinals] = await Promise.all([listSeasons(), db.selectDistinct({ id: s.playerSeasonHandicaps.seasonId }).from(s.playerSeasonHandicaps)]);
    return all.map((x) => ({ id: x.id, year: x.year, status: x.status, detail: x.detail, hasFinals: withFinals.some((f) => f.id === x.id) }));
  }),

  /** Home page: featured week's matchups, standings snapshot; pots for everyone; members also get live provisional scores. */
  overview: withViewer.input(seasonInput).handler(async ({ input, context }) => {
    const d = await load(input?.seasonId);
    const member = isMember(context.viewer);
    const fw = featuredWeek(d);
    let matches: (ReturnType<typeof weekMatches>[number] & { live: { home: number; away: number; thru: number } | null })[] = [];
    if (fw) {
      const list = weekMatches(d, fw);
      matches = await Promise.all(
        list.map(async (m) => {
          if (!member || m.status === "scheduled" || m.status === "signed" || m.status === "decided") return { ...m, live: null };
          const v = await matchView(await loadMatchCtx(m.id), context.viewer);
          const p = v.live?.provisional;
          return { ...m, live: p ? { home: p.homeHolePts, away: p.awayHolePts, thru: p.holes.length } : null };
        }),
      );
    }
    const sb = await sideBetsView(d.season.id);
    const pots = {
      over: sb.over,
      carry: sb.carry,
      projection: sb.projection
        ? {
            label: sb.projection.label,
            skinsPot: sb.projection.skins.pot,
            skinsLeaders: sb.projection.skins.winners.slice(0, 5),
            lowmanPot: sb.projection.lowman.pot,
            lowmanLeader: sb.projection.lowman.winner ?? null,
          }
        : null,
      lastWeek: sb.weeks[0] ?? null,
    };
    const champion = d.season.championTeamId ? teamBrief(d, d.season.championTeamId) : null;
    return {
      season: seasonHead(d),
      week: fw ? weekSummary(d, fw) : null,
      matches,
      standings: standingsOf(d).slice(0, 6),
      playoffLine: playoffLine(d.season),
      weeksPlayed: d.weeks.filter((w) => w.kind === "regular" && w.status === "final").length,
      champion,
      pots,
    };
  }),

  schedule: base.input(seasonInput).handler(async ({ input }) => {
    const d = await load(input?.seasonId);
    return {
      season: seasonHead(d),
      weeks: d.weeks.map((w) => ({ ...weekSummary(d, w), matches: weekMatches(d, w) })),
      bracket: bracket(d),
      championTeamId: d.season.championTeamId,
      nines: d.nines.map((n) => ({ id: n.id, name: n.name })),
    };
  }),

  standings: base.input(seasonInput).handler(async ({ input }) => {
    const d = await load(input?.seasonId);
    return {
      season: seasonHead(d),
      playoffLine: playoffLine(d.season),
      rows: standingsOf(d),
      weeks: d.weeks
        .filter((w) => w.kind === "regular" && w.status !== "skipped")
        .map((w) => ({ id: w.id, label: w.label, number: w.number, status: w.status })),
      bracket: bracket(d),
      championTeamId: d.season.championTeamId,
    };
  }),

  handicaps: base.input(seasonInput).handler(async ({ input }) => {
    const d = await load(input?.seasonId);
    const hc = seasonHandicaps(d);
    const weekCols = d.weeks.filter((w) => w.kind !== "off" && d.diffs.some((x) => x.weekId === w.id)).map((w) => ({ id: w.id, label: w.label, kind: w.kind }));
    return { season: seasonHead(d), players: hc, teams: teamHandicaps(d, hc), weeks: weekCols };
  }),

  teams: base.input(seasonInput).handler(async ({ input }) => {
    const d = await load(input?.seasonId);
    const hc = seasonHandicaps(d);
    const st = standingsOf(d);
    const th = teamHandicaps(d, hc);
    return {
      season: seasonHead(d),
      teams: d.teams.map((t) => {
        const row = st.find((r) => r.teamId === t.id);
        return {
          id: t.id,
          number: t.number,
          label: t.label,
          hcp: th.find((x) => x.teamId === t.id)?.hcp ?? null,
          rank: row?.rank ?? null,
          pointsFor: row?.pointsFor ?? 0,
          pointsAgainst: row?.pointsAgainst ?? 0,
          players: t.players.map((p) => {
            const rounds = d.rounds.filter((r) => r.playerId === p.playerId).map((r) => r.gross);
            const h = hc.find((x) => x.playerId === p.playerId);
            return {
              playerId: p.playerId,
              name: p.name,
              seed: p.seed,
              current: h?.current ?? null,
              rounds: rounds.length,
              avg: rounds.length ? Math.round((rounds.reduce((a, b) => a + b, 0) / rounds.length) * 10) / 10 : null,
              best: rounds.length ? Math.min(...rounds) : null,
            };
          }),
        };
      }),
    };
  }),

  /** One team's season: players, record, and every matchup with points and scores. */
  team: base.input(z.object({ teamId: z.number().int() })).handler(async ({ input }) => {
    const row0 = await db.select({ seasonId: s.seasonTeams.seasonId }).from(s.seasonTeams).where(eq(s.seasonTeams.id, input.teamId)).get();
    if (!row0) throw new ORPCError("NOT_FOUND", { message: "Team not found" });
    const d = await loadSeason(row0.seasonId);
    const t = d.teams.find((x) => x.id === input.teamId)!;
    const hc = seasonHandicaps(d);
    const st = standingsOf(d).find((r) => r.teamId === t.id) ?? null;
    const hcp = teamHandicaps(d, hc).find((x) => x.teamId === t.id)?.hcp ?? null;
    const weekOf = new Map(d.weeks.map((w) => [w.id, w]));

    /** Combined gross for a team in a week: both players' rounds, else the match's stored total. */
    const teamGross = (teamId: number, weekId: number, stored: number | null) => {
      const rs = d.rounds.filter((r) => r.weekId === weekId && r.teamId === teamId);
      return rs.length >= 2 ? rs.reduce((a, r) => a + r.gross, 0) : stored;
    };

    const matches = d.matches
      .filter((m) => m.homeTeamId === t.id || m.awayTeamId === t.id)
      .filter((m) => weekOf.has(m.weekId))
      .sort((a, b) => weekOf.get(a.weekId)!.seq - weekOf.get(b.weekId)!.seq)
      .map((m) => {
        const w = weekOf.get(m.weekId)!;
        const home = m.homeTeamId === t.id;
        const oppId = home ? m.awayTeamId : m.homeTeamId;
        const signed = m.status === "signed";
        const pf = signed ? (home ? m.pointsHome : m.pointsAway) : null;
        const pa = signed ? (home ? m.pointsAway : m.pointsHome) : null;
        const gross = signed ? teamGross(t.id, w.id, home ? m.homeGross : m.awayGross) : null;
        const oppGross = signed ? teamGross(oppId, w.id, home ? m.awayGross : m.homeGross) : null;
        const myHcp = home ? m.homeTeamHcp : m.awayTeamHcp;
        const oppHcp = home ? m.awayTeamHcp : m.homeTeamHcp;
        return {
          id: m.id,
          week: weekSummary(d, w),
          status: w.status === "decided" && m.status === "scheduled" ? "decided" : m.status,
          side: (home ? "home" : "away") as "home" | "away",
          opponent: teamBrief(d, oppId),
          pointsFor: pf,
          pointsAgainst: pa,
          result: pf === null || pa === null ? null : pf > pa ? "W" : pf < pa ? "L" : "T",
          gross,
          net: gross !== null && myHcp !== null ? gross - myHcp : null,
          oppGross,
          oppNet: oppGross !== null && oppHcp !== null ? oppGross - oppHcp : null,
          scores: signed
            ? t.players.map((p) => ({
                playerId: p.playerId,
                name: p.name,
                gross: d.rounds.find((r) => r.weekId === w.id && r.playerId === p.playerId)?.gross ?? null,
              }))
            : [],
        };
      });

    const reg = matches.filter((m) => m.week.kind === "regular" && m.result);
    return {
      season: seasonHead(d),
      team: { id: t.id, label: t.label, hcp },
      rank: st?.rank ?? null,
      pointsFor: st?.pointsFor ?? 0,
      pointsAgainst: st?.pointsAgainst ?? 0,
      record: { w: reg.filter((m) => m.result === "W").length, l: reg.filter((m) => m.result === "L").length, t: reg.filter((m) => m.result === "T").length },
      champion: d.season.championTeamId === t.id,
      runnerUp: d.season.runnerUpTeamId === t.id,
      players: t.players.map((p) => {
        const h = hc.find((x) => x.playerId === p.playerId);
        const rs = d.rounds.filter((r) => r.playerId === p.playerId).map((r) => r.gross);
        return {
          playerId: p.playerId,
          name: p.name,
          seed: p.seed,
          current: h?.current ?? null,
          rounds: rs.length,
          avg: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 10) / 10 : null,
          best: rs.length ? Math.min(...rs) : null,
        };
      }),
      matches,
    };
  }),
};
