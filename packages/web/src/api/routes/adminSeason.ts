import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
import { adminProc } from "../lib/auth";
import { PLAYOFF_FORMAT_IDS, PLAYOFF_FORMATS } from "../lib/playoffs";
import { deleteSeason } from "../lib/importWriter";
import { listSeasons, loadSeason, playoffLine, seasonHandicaps, seasonStandings, teamBrief, weekSummary } from "../lib/league";
import {
  decideMatchup,
  deletePlayoffRound,
  generatePlayoffs,
  savePlayoffRound,
  schedulePlayoffRound,
  setPlayoffFormat,
  tallyPlayoffRound,
  unschedulePlayoffRound,
  tallySeasonPlayoffs,
} from "../lib/playoffAdmin";
import {
  addSub,
  addTeam,
  copyTeams,
  createRecordYear,
  createSeason,
  deleteOffWeek,
  deleteTeam,
  generateSchedule,
  rainoutPush,
  removeSub,
  setHonours,
  setPlayoffHcpLock,
  setSideBetFlags,
  setTeam,
  setWeek,
  setWeekMatchups,
  skipWeek,
  snapshotSeason,
  updateSeason,
} from "../lib/seasonAdmin";
import { bracket } from "./league";

const int = z.number().int();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const ok = { ok: true } as const;
const pick = z.union([z.object({ teamId: int }), z.object({ playerIds: z.array(int).length(2) })]);

export const adminSeason = {
  list: adminProc.handler(async () => {
    const [all, courses] = await db.batch([db.select().from(s.seasons), db.select().from(s.courses)]);
    return (await listSeasons()).map((x) => ({
      id: x.id,
      year: x.year,
      status: x.status,
      detail: x.detail,
      course: courses.find((c) => c.id === x.courseId)?.name ?? null,
      hasChampion: !!all.find((y) => y.id === x.id)?.championTeamId,
    }));
  }),

  /** Everything the season-setup / week-control screens need in one call. */
  detail: adminProc.input(z.object({ seasonId: int })).handler(async ({ input }) => {
    const d = await loadSeason(input.seasonId);
    const hc = seasonHandicaps(d);
    return {
      season: d.season,
      course: d.course ? { id: d.course.id, name: d.course.name } : null,
      nines: d.nines.map((n) => ({ id: n.id, name: n.name, rating: n.rating, slope: n.slope, par: n.par })),
      teams: d.teams.map((t) => ({
        ...t,
        players: t.players.map((p) => ({ ...p, current: hc.find((h) => h.playerId === p.playerId)?.current ?? null })),
      })),
      weeks: d.weeks.map((w) => ({
        ...weekSummary(d, w),
        matches: d.matches
          .filter((m) => m.weekId === w.id)
          .map((m) => ({
            id: m.id,
            status: m.status,
            source: m.source,
            home: teamBrief(d, m.homeTeamId),
            away: teamBrief(d, m.awayTeamId),
            pointsHome: m.pointsHome,
            pointsAway: m.pointsAway,
          }))
          .sort((a, b) => a.home.number - b.home.number),
        participants: d.participants
          .filter((p) => p.weekId === w.id)
          .map((p) => ({
            id: p.id,
            teamId: p.teamId,
            playerId: p.playerId,
            replaces: d.teams.flatMap((t) => t.players).find((x) => x.playerId === p.playerId)?.name ?? "?",
            subName: p.subName,
            subHcp: p.subHcp,
            inSkins: p.inSkins,
            inLowMan: p.inLowMan,
          })),
      })),
      standings: seasonStandings(d),
      playoffLine: playoffLine(d.season),
      playoffFormats: PLAYOFF_FORMATS,
      /** Champions-only past year (no weeks or stored handicaps) — deletable even though complete. */
      recordOnly: d.season.detail === "summary" && d.finals.length === 0,
      bracket: bracket(d),
      rounds: d.playoffRounds,
    };
  }),

  create: adminProc
    .input(
      z.object({
        year: int.min(2000).max(2100),
        courseId: int.nullable(),
        warmupWeeks: int.min(0).max(6),
        regularWeeks: int.min(1).max(30),
        multiplier: z.number().min(50).max(200).optional(),
        skinsPerHole: z.number().min(0).max(100).optional(),
        lowManBuyIn: z.number().min(0).max(500).optional(),
        notes: z.string().max(2000).nullish(),
      }),
    )
    .handler(async ({ input }) => {
      const row = await createSeason(input);
      return { id: row.id };
    }),

  update: adminProc
    .input(
      z.object({
        id: int,
        patch: z.object({
          name: z.string().min(1).max(80).optional(),
          courseId: int.nullable().optional(),
          warmupWeeks: int.min(0).max(6).optional(),
          regularWeeks: int.min(1).max(30).optional(),
          multiplier: z.number().min(50).max(200).optional(),
          status: z.enum(["setup", "active", "playoffs", "complete"]).optional(),
          skinsPerHole: z.number().min(0).max(100).optional(),
          lowManBuyIn: z.number().min(0).max(500).optional(),
          notes: z.string().max(2000).nullable().optional(),
          championTeamId: int.nullable().optional(),
          runnerUpTeamId: int.nullable().optional(),
        }),
      }),
    )
    .handler(async ({ input }) => {
      await updateSeason(input.id, input.patch);
      return ok;
    }),

  setHonours: adminProc
    .input(z.object({ seasonId: int, champion: pick.nullable().optional(), runnerUp: pick.nullable().optional() }))
    .handler(async ({ input }) => {
      await setHonours(input.seasonId, { champion: input.champion, runnerUp: input.runnerUp });
      return ok;
    }),
  createRecordYear: adminProc.input(z.object({ year: int.min(2000).max(2100), notes: z.string().max(2000).nullish() })).handler(async ({ input }) => {
    const row = await createRecordYear(input.year, input.notes?.trim() || null);
    return { seasonId: row.id };
  }),
  snapshot: adminProc.input(z.object({ seasonId: int })).handler(async ({ input }) => {
    await snapshotSeason(input.seasonId);
    return ok;
  }),

  /** Only seasons still in setup can be deleted from the admin screen. */
  remove: adminProc.input(z.object({ seasonId: int })).handler(async ({ input }) => {
    const row = await db.select().from(s.seasons).where(eq(s.seasons.id, input.seasonId)).get();
    if (!row) throw new ORPCError("NOT_FOUND", { message: "Season not found" });
    const recordOnly =
      row.detail === "summary" &&
      !(await db.select({ id: s.playerSeasonHandicaps.id }).from(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, row.id)).get());
    if (row.status !== "setup" && !recordOnly)
      throw new ORPCError("BAD_REQUEST", { message: "Only a season still in setup (or a champions-only record year) can be deleted" });
    await deleteSeason(row.id);
    return ok;
  }),

  copyTeams: adminProc.input(z.object({ seasonId: int, fromSeasonId: int })).handler(async ({ input }) => {
    await copyTeams(input.seasonId, input.fromSeasonId);
    return ok;
  }),
  addTeam: adminProc.input(z.object({ seasonId: int })).handler(async ({ input }) => {
    await addTeam(input.seasonId);
    return ok;
  }),
  deleteTeam: adminProc.input(z.object({ teamId: int })).handler(async ({ input }) => {
    await deleteTeam(input.teamId);
    return ok;
  }),
  setTeam: adminProc
    .input(
      z.object({
        teamId: int,
        name: z.string().max(60).nullable(),
        players: z.array(z.object({ playerId: int, seed: z.number().min(-10).max(40).nullable() })).max(2),
      }),
    )
    .handler(async ({ input }) => {
      await setTeam(input.teamId, { name: input.name?.trim() || null, players: input.players });
      return ok;
    }),

  generateSchedule: adminProc.input(z.object({ seasonId: int, startDate: date.nullable() })).handler(async ({ input }) => {
    await generateSchedule(input.seasonId, input.startDate);
    return ok;
  }),
  setMatchups: adminProc.input(z.object({ weekId: int, pairs: z.array(z.object({ homeTeamId: int, awayTeamId: int })).max(10) })).handler(async ({ input }) => {
    await setWeekMatchups(input.weekId, input.pairs);
    return ok;
  }),
  setWeek: adminProc
    .input(z.object({ weekId: int, date: date.nullable().optional(), nineId: int.nullable().optional(), label: z.string().min(1).max(40).optional() }))
    .handler(async ({ input }) => {
      const { weekId, ...patch } = input;
      await setWeek(weekId, patch);
      return ok;
    }),
  rainout: adminProc.input(z.object({ weekId: int })).handler(async ({ input }) => {
    await rainoutPush(input.weekId);
    return ok;
  }),
  skipWeek: adminProc.input(z.object({ weekId: int })).handler(async ({ input }) => {
    await skipWeek(input.weekId);
    return ok;
  }),
  deleteOffWeek: adminProc.input(z.object({ weekId: int })).handler(async ({ input }) => {
    await deleteOffWeek(input.weekId);
    return ok;
  }),

  addSub: adminProc
    .input(
      z.object({
        weekId: int,
        teamId: int,
        playerId: int,
        subName: z.string().min(1).max(60),
        subHcp: z.number().min(-10).max(40),
        inSkins: z.boolean(),
        inLowMan: z.boolean(),
      }),
    )
    .handler(async ({ input }) => {
      await addSub(input);
      return ok;
    }),
  removeSub: adminProc.input(z.object({ participantId: int })).handler(async ({ input }) => {
    await removeSub(input.participantId);
    return ok;
  }),
  sideBetFlags: adminProc
    .input(z.object({ weekId: int, teamId: int, playerId: int, inSkins: z.boolean(), inLowMan: z.boolean() }))
    .handler(async ({ input }) => {
      await setSideBetFlags(input);
      return ok;
    }),

  /* ---- playoffs ---- */
  saveRound: adminProc
    .input(
      z.object({
        seasonId: int,
        round: z.object({
          id: int.optional(),
          order: int.min(1).max(10),
          label: z.string().min(1).max(40),
          weeks: int.min(0).max(4),
          status: z.enum(["pending", "active", "complete"]).optional(),
          advancingTeamId: int.nullable().optional(),
          tieNote: z.string().max(500).nullable().optional(),
          matchups: z
            .array(
              z.object({
                teamAId: int,
                teamBId: int.nullable(),
                pointsA: z.number().nullable().optional(),
                pointsB: z.number().nullable().optional(),
                winnerTeamId: int.nullable().optional(),
                kind: z.enum(["elim", "seed"]).optional(),
                note: z.string().max(500).nullable().optional(),
              }),
            )
            .max(6),
        }),
      }),
    )
    .handler(async ({ input }) => ({ id: await savePlayoffRound(input.seasonId, input.round) })),
  deleteRound: adminProc.input(z.object({ roundId: int })).handler(async ({ input }) => {
    await deletePlayoffRound(input.roundId);
    return ok;
  }),
  /** Build the bracket from the season's format and the current standings (`replace` rebuilds one not yet scheduled). */
  generatePlayoffs: adminProc.input(z.object({ seasonId: int, replace: z.boolean().optional() })).handler(async ({ input }) => {
    await generatePlayoffs(input.seasonId, input.replace ?? false);
    return ok;
  }),
  setPlayoffFormat: adminProc.input(z.object({ seasonId: int, format: z.enum(PLAYOFF_FORMAT_IDS) })).handler(async ({ input }) => {
    return setPlayoffFormat(input.seasonId, input.format);
  }),
  setPlayoffHcpLock: adminProc.input(z.object({ seasonId: int, locked: z.boolean() })).handler(async ({ input }) => {
    return setPlayoffHcpLock(input.seasonId, input.locked);
  }),
  scheduleRound: adminProc.input(z.object({ roundId: int, startDate: date.nullish(), weeks: int.min(1).max(4).nullish() })).handler(async ({ input }) => {
    await schedulePlayoffRound(input.roundId, input.startDate, input.weeks);
    return ok;
  }),
  unscheduleRound: adminProc.input(z.object({ roundId: int })).handler(async ({ input }) => {
    await unschedulePlayoffRound(input.roundId);
    return ok;
  }),
  tallyRound: adminProc.input(z.object({ roundId: int })).handler(async ({ input }) => {
    await tallyPlayoffRound(input.roundId);
    return ok;
  }),
  decideMatchup: adminProc
    .input(z.object({ matchupId: int, winnerTeamId: int.nullable(), note: z.string().max(500).nullable() }))
    .handler(async ({ input }) => {
      await decideMatchup(input.matchupId, input.winnerTeamId, input.note);
      return ok;
    }),
  tallyPlayoffs: adminProc.input(z.object({ seasonId: int })).handler(async ({ input }) => {
    await tallySeasonPlayoffs(input.seasonId);
    return ok;
  }),
};
