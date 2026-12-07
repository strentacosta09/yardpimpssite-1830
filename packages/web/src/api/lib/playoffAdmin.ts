/**
 * Commissioner: playoff rounds (set up, schedule, tally, decide ties) — also used to enter past seasons' brackets.
 */
import { ORPCError } from "@orpc/server";
import type { BatchItem } from "drizzle-orm/batch";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { runBatch } from "./batch";
import { loadSeason, seasonStandings } from "./league";
import {
  type DecidedMatchup,
  formatRounds,
  type MatchupKind,
  nextPairings,
  PLAYOFF_FORMATS,
  type PlayoffFormat,
  roundScoring,
  seasonFormat,
  seriesFor,
} from "./playoffs";
import { addDays, bad } from "./seasonAdmin";

export interface MatchupInput {
  teamAId: number;
  teamBId: number | null;
  pointsA?: number | null;
  pointsB?: number | null;
  winnerTeamId?: number | null;
  kind?: MatchupKind;
  note?: string | null;
}

export interface RoundInput {
  id?: number;
  order: number;
  label: string;
  weeks: number;
  status?: "pending" | "active" | "complete";
  advancingTeamId?: number | null;
  tieNote?: string | null;
  matchups: MatchupInput[];
}

async function getRound(roundId: number) {
  const r = await db.select().from(s.playoffRounds).where(eq(s.playoffRounds.id, roundId)).get();
  if (!r) throw new ORPCError("NOT_FOUND", { message: "Playoff round not found" });
  return r;
}

async function roundWeeks(roundId: number) {
  return db.select().from(s.weeks).where(eq(s.weeks.playoffRoundId, roundId)).orderBy(asc(s.weeks.seq));
}

async function roundMatches(roundId: number) {
  const wk = (await roundWeeks(roundId)).map((w) => w.id);
  return wk.length ? db.select().from(s.matches).where(inArray(s.matches.weekId, wk)) : [];
}

/** Create or replace a round with its matchups. Matchups are locked once the round's matches have started. */
export async function savePlayoffRound(seasonId: number, input: RoundInput) {
  if (!input.label.trim()) throw bad("Give the round a label");
  if (input.weeks < 0 || input.weeks > 6) throw bad("0–6 weeks");
  const teams = (await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId))).map((t) => t.id);
  const used = input.matchups.flatMap((m) => [m.teamAId, m.teamBId].filter((x): x is number => x !== null));
  if (used.some((t) => !teams.includes(t))) throw bad("Unknown team");
  if (new Set(used).size !== used.length) throw bad("A team is in two matchups");
  for (const m of input.matchups)
    if (m.winnerTeamId && m.winnerTeamId !== m.teamAId && m.winnerTeamId !== m.teamBId) throw bad("The winner must be in the matchup");
  if (input.advancingTeamId && !teams.includes(input.advancingTeamId)) throw bad("Unknown team");

  let roundId = input.id;
  if (roundId) {
    const r = await getRound(roundId);
    if (r.seasonId !== seasonId) throw bad("That round isn't in this season");
    const started = (await roundMatches(roundId)).some((m) => m.status !== "scheduled");
    const old = await db.select().from(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, roundId));
    const samePairs = (a: { teamAId: number; teamBId: number | null }[]) =>
      a
        .map((m) => `${m.teamAId}-${m.teamBId}`)
        .sort()
        .join(",");
    if (started && samePairs(old) !== samePairs(input.matchups)) throw bad("Matches in this round have started — pairings are locked");
  }
  const allDecided = input.matchups.length > 0 && input.matchups.every((m) => m.winnerTeamId || m.teamBId === null);
  const status = input.status ?? (allDecided ? "complete" : "pending");
  const vals = {
    seasonId,
    order: input.order,
    label: input.label.trim(),
    weeks: input.weeks,
    status,
    advancingTeamId: input.advancingTeamId ?? null,
    tieNote: input.tieNote?.trim() || null,
  };
  if (roundId) await db.update(s.playoffRounds).set(vals).where(eq(s.playoffRounds.id, roundId));
  else roundId = (await db.insert(s.playoffRounds).values(vals).returning())[0].id;
  const rid = roundId;
  await db.batch([
    db.delete(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, rid)),
    ...input.matchups.map((m) =>
      db.insert(s.playoffMatchups).values({
        roundId: rid,
        teamAId: m.teamAId,
        teamBId: m.teamBId,
        pointsA: m.pointsA ?? null,
        pointsB: m.pointsB ?? null,
        winnerTeamId: m.teamBId === null ? m.teamAId : (m.winnerTeamId ?? null),
        kind: m.kind ?? "elim",
        tied: m.pointsA != null && m.pointsB != null && m.pointsA === m.pointsB && !m.winnerTeamId,
        note: m.note?.trim() || null,
      }),
    ),
  ]);
  await syncDecidedWeeks(rid, status === "complete");
  return rid;
}

/** Remove a round and its (unstarted) scheduled weeks. */
export async function deletePlayoffRound(roundId: number) {
  await getRound(roundId);
  const ms = await roundMatches(roundId);
  if (ms.some((m) => m.status !== "scheduled")) throw bad("Matches in this round have started");
  const wk = (await roundWeeks(roundId)).map((w) => w.id);
  const ops: BatchItem<"sqlite">[] = [];
  if (wk.length) {
    ops.push(db.delete(s.matches).where(inArray(s.matches.weekId, wk)));
    ops.push(db.delete(s.weekParticipants).where(inArray(s.weekParticipants.weekId, wk)));
    ops.push(db.delete(s.weeks).where(inArray(s.weeks.id, wk)));
  }
  ops.push(db.delete(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, roundId)));
  ops.push(db.delete(s.playoffRounds).where(eq(s.playoffRounds.id, roundId)));
  await runBatch(ops);
}

/** Seeds from the final regular-season table (1 = best). */
async function seeding(seasonId: number) {
  const ranked = seasonStandings(await loadSeason(seasonId)).map((r) => r.teamId);
  return { ranked, seedOf: (id: number) => (ranked.includes(id) ? ranked.indexOf(id) + 1 : 99) };
}

async function seasonRounds(seasonId: number) {
  return db.select().from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId)).orderBy(asc(s.playoffRounds.order));
}

/** True once any round has weeks on the calendar (the bracket and format are then locked). */
async function playoffsScheduled(seasonId: number) {
  const w = await db
    .select({ id: s.weeks.id })
    .from(s.weeks)
    .where(and(eq(s.weeks.seasonId, seasonId), eq(s.weeks.kind, "playoff")))
    .get();
  return !!w;
}

/**
 * Build the bracket for the season's playoff format from the current regular-season standings.
 * `replace` throws away an existing bracket first — only while nothing is on the calendar.
 */
export async function generatePlayoffs(seasonId: number, replace = false) {
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, seasonId)).get();
  if (!season) throw new ORPCError("NOT_FOUND", { message: "Season not found" });
  const existing = await seasonRounds(seasonId);
  if (existing.length && !replace) throw bad("This season already has playoff rounds — edit them instead");
  if (existing.length && (await playoffsScheduled(seasonId))) throw bad("Playoff weeks are already on the calendar — the bracket is locked");
  const format = seasonFormat(season.playoffFormat);
  const { ranked } = await seeding(seasonId);
  if (ranked.length < PLAYOFF_FORMATS[format].teams) throw bad(`${PLAYOFF_FORMATS[format].name} needs ${PLAYOFF_FORMATS[format].teams} teams`);
  for (const r of existing) await deletePlayoffRound(r.id);
  const ids: number[] = [];
  for (const [i, r] of formatRounds(format, ranked).entries()) ids.push(await savePlayoffRound(seasonId, { order: i + 1, ...r }));
  return ids;
}

/** Change the season's format. An untouched bracket (nothing scheduled, nothing decided) is rebuilt to match. */
export async function setPlayoffFormat(seasonId: number, format: PlayoffFormat) {
  if (await playoffsScheduled(seasonId)) throw bad("Playoff weeks are already on the calendar — the format is locked");
  await db.update(s.seasons).set({ playoffFormat: format }).where(eq(s.seasons.id, seasonId));
  const rounds = await seasonRounds(seasonId);
  const untouched = rounds.length > 0 && rounds.every((r) => r.status === "pending");
  if (untouched) await generatePlayoffs(seasonId, true);
  return { rebuilt: untouched };
}

/** Take a round back off the calendar (only before any of its matches has started). */
export async function unschedulePlayoffRound(roundId: number) {
  await getRound(roundId);
  const ms = await roundMatches(roundId);
  if (ms.some((m) => m.status !== "scheduled")) throw bad("Matches in this round have started");
  const wk = (await roundWeeks(roundId)).map((w) => w.id);
  if (!wk.length) throw bad("This round isn't scheduled");
  await runBatch([
    db.delete(s.matches).where(inArray(s.matches.weekId, wk)),
    db.delete(s.weekParticipants).where(inArray(s.weekParticipants.weekId, wk)),
    db.delete(s.weeks).where(inArray(s.weeks.id, wk)),
    db.update(s.playoffRounds).set({ status: "pending" }).where(eq(s.playoffRounds.id, roundId)),
  ]);
}

/** Put a round on the calendar: its weeks go after the last week, one match per matchup each week. */
export async function schedulePlayoffRound(roundId: number, startDate?: string | null, weeks?: number | null) {
  let r = await getRound(roundId);
  if ((await roundWeeks(roundId)).length) throw bad("This round is already scheduled");
  if (weeks != null && weeks !== r.weeks) {
    if (weeks < 1 || weeks > 4) throw bad("1–4 weeks");
    await db.update(s.playoffRounds).set({ weeks }).where(eq(s.playoffRounds.id, roundId));
    r = { ...r, weeks };
  }
  if (r.weeks < 1) throw bad("This round has no weeks — enter the winner instead");
  const mus = (await db.select().from(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, roundId))).filter((m) => m.teamBId !== null);
  if (!mus.length) throw bad("Set the matchups first");
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, r.seasonId)).get();
  const all = await db.select().from(s.weeks).where(eq(s.weeks.seasonId, r.seasonId)).orderBy(asc(s.weeks.seq));
  const last = all[all.length - 1];
  const lastDate = [...all].reverse().find((w) => w.date)?.date ?? null;
  const first = startDate ?? (lastDate ? addDays(lastDate, 7) : null);
  const nines = season?.courseId
    ? await db.select().from(s.courseNines).where(eq(s.courseNines.courseId, season.courseId)).orderBy(asc(s.courseNines.sortOrder))
    : [];
  const lastNineIdx = last?.nineId ? nines.findIndex((n) => n.id === last.nineId) : -1;
  const created = await db
    .insert(s.weeks)
    .values(
      Array.from({ length: r.weeks }, (_, i) => ({
        seasonId: r.seasonId,
        seq: (last?.seq ?? 0) + i + 1,
        number: i + 1,
        label: r.weeks > 1 ? `${r.label} · Wk ${i + 1}` : r.label,
        kind: "playoff",
        playoffRoundId: roundId,
        date: first ? addDays(first, i * 7) : null,
        nineId: nines.length ? nines[(lastNineIdx + 1 + i) % nines.length].id : null,
        status: "scheduled",
      })),
    )
    .returning();
  await runBatch(
    created.flatMap((w, i) =>
      mus.map((m) => db.insert(s.matches).values({ weekId: w.id, homeTeamId: i % 2 ? m.teamBId! : m.teamAId, awayTeamId: i % 2 ? m.teamAId : m.teamBId! })),
    ),
  );
  const ops: BatchItem<"sqlite">[] = [db.update(s.playoffRounds).set({ status: "active" }).where(eq(s.playoffRounds.id, roundId))];
  if (season && season.status === "active") ops.push(db.update(s.seasons).set({ status: "playoffs" }).where(eq(s.seasons.id, season.id)));
  await db.batch(ops as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  return created.length;
}

/**
 * Score each matchup as a series (see playoffs.ts). A decided matchup gets its winner — on points, then lower combined net;
 * a dead heat is flagged for the commissioner, whose call sticks. When every matchup is decided the round completes and
 * the next round's pairings follow the season's format (refreshed while that round is still off the calendar).
 */
export async function tallyPlayoffRound(roundId: number) {
  const r = await getRound(roundId);
  const wks = (await roundWeeks(roundId)).map((w) => w.id);
  const ms = await roundMatches(roundId);
  const mus = await db.select().from(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, roundId));
  const siblings = await db.select({ order: s.playoffRounds.order }).from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, r.seasonId));
  const scoring = roundScoring(r, siblings);
  const ops: BatchItem<"sqlite">[] = [];
  const done: DecidedMatchup[] = [];
  let allDone = mus.length > 0;
  for (const mu of mus) {
    const kind: MatchupKind = mu.kind === "seed" ? "seed" : "elim";
    if (mu.teamBId === null) {
      done.push({ teamAId: mu.teamAId, teamBId: null, kind, winnerTeamId: mu.teamAId });
      continue;
    }
    const sr = seriesFor(wks, ms, mu.teamAId, mu.teamBId, scoring);
    let winner = mu.winnerTeamId;
    let tied = false;
    if (sr.complete && sr.winner) winner = sr.winner === "A" ? mu.teamAId : mu.teamBId;
    else if (sr.complete && sr.tied) {
      tied = true;
      // a winner on an already-flagged tie is the commissioner's call; a fresh tie (e.g. after a correction) is reopened
      if (!mu.tied) winner = null;
    }
    // stored points are the round's final score; a half-played series has none yet (the bracket shows the points so far)
    const keep = sr.played === 0 && !wks.length;
    ops.push(
      db
        .update(s.playoffMatchups)
        .set({
          pointsA: keep ? mu.pointsA : sr.complete ? sr.pointsA : null,
          pointsB: keep ? mu.pointsB : sr.complete ? sr.pointsB : null,
          tied,
          winnerTeamId: winner,
        })
        .where(eq(s.playoffMatchups.id, mu.id)),
    );
    if (winner) done.push({ teamAId: mu.teamAId, teamBId: mu.teamBId, kind, winnerTeamId: winner });
    else allDone = false;
  }
  const single = done.length === 1 && done[0].kind === "elim" ? done[0] : null;
  ops.push(
    db
      .update(s.playoffRounds)
      .set({
        status: allDone ? "complete" : wks.length ? "active" : r.status === "complete" ? "pending" : r.status,
        advancingTeamId: allDone && single ? single.winnerTeamId : r.advancingTeamId,
      })
      .where(eq(s.playoffRounds.id, roundId)),
  );
  await runBatch(ops);
  await syncDecidedWeeks(roundId, allDone);
  if (!allDone) return { complete: false };

  const later = await db
    .select()
    .from(s.playoffRounds)
    .where(and(eq(s.playoffRounds.seasonId, r.seasonId), ne(s.playoffRounds.id, roundId)))
    .orderBy(asc(s.playoffRounds.order));
  const next = later.find((x) => x.order > r.order);
  const season = await db.select().from(s.seasons).where(eq(s.seasons.id, r.seasonId)).get();
  if (next) {
    const onCalendar = (await roundWeeks(next.id)).length > 0;
    if (!onCalendar && next.status !== "complete") {
      const { seedOf } = await seeding(r.seasonId);
      const pairs = nextPairings(seasonFormat(season?.playoffFormat), done, seedOf);
      const cur = await db.select().from(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, next.id));
      const key = (xs: [number, number | null][]) => xs.map(([a, b]) => `${a}-${b}`).join(",");
      if (pairs.length && key(pairs) !== key(cur.map((m) => [m.teamAId, m.teamBId]))) {
        await db.batch([
          db.delete(s.playoffMatchups).where(eq(s.playoffMatchups.roundId, next.id)),
          db.insert(s.playoffMatchups).values(pairs.map(([a, b]) => ({ roundId: next.id, teamAId: a, teamBId: b }))),
        ]);
      }
    }
  } else if (single && single.teamBId !== null && season) {
    // last round decided: fill the champion unless one was entered by hand (a champion from this final follows changes)
    const finalists = [single.teamAId, single.teamBId];
    const loser = single.winnerTeamId === single.teamAId ? single.teamBId : single.teamAId;
    if (!season.championTeamId || finalists.includes(season.championTeamId))
      await db.update(s.seasons).set({ championTeamId: single.winnerTeamId, runnerUpTeamId: loser }).where(eq(s.seasons.id, season.id));
  }
  return { complete: true };
}

/**
 * A round settled without playing all of it (the commissioner's call, or a series clinched early) leaves weeks whose
 * matches were never started. Those weeks become "decided": nothing left to play, no card — their unstarted matches
 * stay as they are so the call can be undone. Reopening the round puts them back on the calendar.
 */
async function syncDecidedWeeks(roundId: number, complete: boolean) {
  const wks = await roundWeeks(roundId);
  if (!wks.length) return;
  const ms = await db
    .select({ weekId: s.matches.weekId, status: s.matches.status })
    .from(s.matches)
    .where(
      inArray(
        s.matches.weekId,
        wks.map((w) => w.id),
      ),
    );
  const ops: BatchItem<"sqlite">[] = [];
  for (const w of wks) {
    const mine = ms.filter((m) => m.weekId === w.id);
    if (complete) {
      const settled = mine.some((m) => m.status === "scheduled") && mine.every((m) => m.status === "scheduled" || m.status === "signed");
      if (settled && (w.status === "scheduled" || w.status === "live")) ops.push(db.update(s.weeks).set({ status: "decided" }).where(eq(s.weeks.id, w.id)));
    } else if (w.status === "decided") {
      const started = mine.some((m) => m.status !== "scheduled");
      ops.push(
        db
          .update(s.weeks)
          .set({ status: started ? "live" : "scheduled" })
          .where(eq(s.weeks.id, w.id)),
      );
    }
  }
  await runBatch(ops);
}

/** Commissioner picks who advances (ties, walkovers, or a championship entered as just the winner). */
export async function decideMatchup(matchupId: number, winnerTeamId: number | null, note: string | null) {
  const mu = await db.select().from(s.playoffMatchups).where(eq(s.playoffMatchups.id, matchupId)).get();
  if (!mu) throw new ORPCError("NOT_FOUND", { message: "Matchup not found" });
  if (winnerTeamId !== null && winnerTeamId !== mu.teamAId && winnerTeamId !== mu.teamBId) throw bad("The winner must be in the matchup");
  await db
    .update(s.playoffMatchups)
    .set({ winnerTeamId, note: note?.trim() || null, tied: mu.tied || (winnerTeamId !== null && mu.pointsA !== null && mu.pointsA === mu.pointsB) })
    .where(eq(s.playoffMatchups.id, matchupId));
  const round = await getRound(mu.roundId);
  if (winnerTeamId === null) {
    await db
      .update(s.playoffRounds)
      .set({ status: round.status === "complete" ? "active" : round.status })
      .where(eq(s.playoffRounds.id, round.id));
    await syncDecidedWeeks(round.id, false);
    return;
  }
  if (note?.trim()) await db.update(s.playoffRounds).set({ tieNote: note.trim() }).where(eq(s.playoffRounds.id, round.id));
  await tallyPlayoffRound(mu.roundId);
}

/**
 * Tally every round of a season that's on the calendar, in order — called after a playoff match is signed or corrected
 * (a correction can flip a completed round). Rounds entered by hand (no weeks) are left exactly as entered.
 */
export async function tallySeasonPlayoffs(seasonId: number) {
  const rounds = await db.select().from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId)).orderBy(asc(s.playoffRounds.order));
  for (const r of rounds) if ((await roundWeeks(r.id)).length) await tallyPlayoffRound(r.id);
}
