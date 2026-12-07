/**
 * Solo practice round: a member keeps their own team's card against two practice bots whose card
 * echoes theirs, except for two deliberate mismatches to settle before signing.
 *
 * Everything lives in one JSON row per player (practice_rounds). Nothing touches matches, cards,
 * scores, round totals, differentials or side bets, so a practice round never counts anywhere.
 * The view is built by feeding a synthetic MatchCtx to the real matchView, so the play screens render it unchanged.
 */
import { ORPCError } from "@orpc/server";
import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import type { Viewer } from "./auth";
import { requirePlayerPin } from "./auth";
import { compare, derivedStatus, grid, type MatchCtx, type Participant, playerTeamInSeason, scoreFromGrid } from "./liveCore";
import { matchView } from "./liveView";
import { currentSeason } from "./league";
import { currentHandicap, matchStrokes, teamHandicap, validateStrokePicks } from "./scoring";

export const PRACTICE_PIN = "0000";
const HOME = 1;
const AWAY = 2;
const DEFAULT_HCP = 10;

export type Scenario = "us" | "them" | "even";

interface Trap {
  key: string;
  /** 1–9 */
  hole: number;
  delta: 1 | -1;
  /** the bots' (wrong) number, fixed the first time the hole is complete on the user's card */
  value: number | null;
  /** "they fix theirs" — the bots now copy the user's card on this cell */
  fixed: boolean;
}

interface PracticeState {
  v: 1;
  seasonId: number;
  nineId: number;
  scenario: Scenario;
  startedAt: number;
  home: Participant[];
  away: Participant[];
  hcps: Record<string, number>;
  homeTeamHcp: number;
  awayTeamHcp: number;
  strokes: number;
  receiving: "home" | "away" | null;
  strokesPicked: boolean;
  /** strokes per hole (index 0 = hole 1) for the receiving team */
  strokeHoles: number[];
  /** the user's card */
  card: Record<string, (number | null)[]>;
  traps: Trap[];
  signoffs: { teamId: number; playerId: number; name: string; at: number }[];
  signedAt: number | null;
}

const bad = (message: string) => new ORPCError("BAD_REQUEST", { message });
const forbidden = (message: string) => new ORPCError("FORBIDDEN", { message });

/* ---------------- Storage (one row per player, serialised per player) ---------------- */

const locks = new Map<number, Promise<unknown>>();
/** Run read-modify-write on a player's practice row one at a time (card taps can overlap). */
function serial<T>(playerId: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(playerId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(playerId, tail);
  tail.then(() => {
    if (locks.get(playerId) === tail) locks.delete(playerId);
  });
  return run;
}

async function load(playerId: number): Promise<PracticeState | null> {
  const row = await db.select().from(s.practiceRounds).where(eq(s.practiceRounds.playerId, playerId)).get();
  if (!row) return null;
  try {
    const st = JSON.parse(row.state) as PracticeState;
    return st.v === 1 ? st : null;
  } catch {
    return null;
  }
}

async function save(playerId: number, st: PracticeState) {
  const state = JSON.stringify(st);
  await db
    .insert(s.practiceRounds)
    .values({ playerId, state, updatedAt: new Date() })
    .onConflictDoUpdate({ target: s.practiceRounds.playerId, set: { state, updatedAt: new Date() } });
}

async function mustLoad(playerId: number) {
  const st = await load(playerId);
  if (!st) throw bad("No practice round going — start one first");
  return st;
}

/* ---------------- Start ---------------- */

const bot = (key: string, name: string, teamId: number, playerId: number): Participant => ({
  key,
  name,
  teamId,
  isSub: false,
  playerId,
  replaces: null,
  seed: null,
  subHcp: null,
  inSkins: true,
  inLowMan: true,
});

/** Smallest individual-handicap pair whose team handicap is exactly `target`. */
function pairFor(target: number): [number, number] {
  for (let sum = 0; sum < target * 2 + 20; sum++) {
    const a = Math.ceil(sum / 2);
    const b = Math.floor(sum / 2);
    if (teamHandicap(a, b) === target) return [a, b];
  }
  return [target, target];
}

/** Hardest holes first (hole hcp 1), wrapping when over 9 — same as the stroke picker's suggestion. */
function hardestHoles(holes: { number: number; hcp: number }[], total: number) {
  const order = [...holes].sort((a, b) => a.hcp - b.hcp).map((h) => h.number);
  const picks = Array(9).fill(0) as number[];
  for (let i = 0; i < total && order.length; i++) picks[order[i % order.length] - 1]++;
  return picks;
}

async function pickNine(seasonId: number, courseId: number | null) {
  const wk = await db
    .select()
    .from(s.weeks)
    .where(and(eq(s.weeks.seasonId, seasonId), isNotNull(s.weeks.nineId)))
    .orderBy(asc(s.weeks.seq));
  const upcoming = wk.find((w) => w.status === "scheduled" || w.status === "live");
  const latest = [...wk].sort((a, b) => b.seq - a.seq)[0];
  const fromWeek = upcoming?.nineId ?? latest?.nineId ?? null;
  if (fromWeek) return fromWeek;
  const nine =
    (courseId ? await db.select().from(s.courseNines).where(eq(s.courseNines.courseId, courseId)).orderBy(asc(s.courseNines.sortOrder)).get() : undefined) ??
    (await db.select().from(s.courseNines).orderBy(asc(s.courseNines.id)).get());
  if (!nine) throw bad("No course is set up yet — ask the commissioner");
  return nine.id;
}

const rand = (n: number) => Math.floor(Math.random() * n);

export async function startPractice(playerId: number, scenario: Scenario) {
  const season = await currentSeason();
  if (!season) throw bad("No season yet");
  const teamId = await playerTeamInSeason(season.id, playerId);
  if (!teamId) throw bad(`You're not on a team in ${season.year} — the commissioner needs to add you first`);

  const roster = await db
    .select({ tp: s.seasonTeamPlayers, name: s.players.name })
    .from(s.seasonTeamPlayers)
    .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId))
    .where(eq(s.seasonTeamPlayers.seasonTeamId, teamId))
    .orderBy(asc(s.seasonTeamPlayers.slot));
  const ids = roster.map((r) => r.tp.playerId);
  // Locked seasons: playoff rounds don't move handicaps.
  const seasonWeekIds = db
    .select({ id: s.weeks.id })
    .from(s.weeks)
    .where(and(eq(s.weeks.seasonId, season.id), season.lockPlayoffHcps ? ne(s.weeks.kind, "playoff") : undefined));
  const diffs = ids.length
    ? await db
        .select({ playerId: s.differentials.playerId, value: s.differentials.value })
        .from(s.differentials)
        .where(and(inArray(s.differentials.playerId, ids), inArray(s.differentials.weekId, seasonWeekIds)))
    : [];

  const hcps: Record<string, number> = {};
  const home: Participant[] = roster.slice(0, 2).map((r) => {
    const key = `p${r.tp.playerId}`;
    const h = currentHandicap(
      r.tp.seed,
      diffs.filter((d) => d.playerId === r.tp.playerId).map((d) => d.value),
    );
    hcps[key] = Math.round((h ?? DEFAULT_HCP) * 10000) / 10000;
    return { ...bot(key, r.name, HOME, r.tp.playerId), seed: r.tp.seed };
  });
  // Keep the user first on their own card.
  home.sort((a, b) => (a.playerId === playerId ? -1 : b.playerId === playerId ? 1 : 0));
  if (home.length < 2) {
    const partner = bot("b3", "Phil Inn", HOME, -3);
    hcps.b3 = hcps[`p${playerId}`] ?? DEFAULT_HCP;
    home.push(partner);
  }
  const T = teamHandicap(hcps[home[0].key], hcps[home[1].key]);
  if (scenario === "us" && T === 0) throw bad("Your team's handicap is 0 — nobody can give you strokes. Try “They get strokes” or “Even”.");
  const target = scenario === "us" ? T - Math.min(3, T) : scenario === "them" ? T + 3 : T;
  const [h1, h2] = pairFor(target);
  const away = [bot("b1", "Sandy Trapp", AWAY, -1), bot("b2", "Chip Dunn", AWAY, -2)];
  hcps.b1 = h1;
  hcps.b2 = h2;
  const awayTeamHcp = teamHandicap(h1, h2);
  const st = matchStrokes(T, awayTeamHcp);

  const nineId = await pickNine(season.id, season.courseId);
  const holes = await db.select().from(s.holes).where(eq(s.holes.nineId, nineId)).orderBy(asc(s.holes.number));
  const botsPick = st.receiving === "away" && st.strokes > 0;

  const keys = [...home, ...away].map((p) => p.key);
  const card: Record<string, (number | null)[]> = {};
  for (const k of keys) card[k] = Array(9).fill(null);

  // Two mismatches on two different holes: one on your side, one on theirs.
  const h1Hole = 1 + rand(9);
  let h2Hole = 1 + rand(8);
  if (h2Hole >= h1Hole) h2Hole++;
  const delta = () => (Math.random() < 0.5 ? 1 : -1) as 1 | -1;
  const traps: Trap[] = [
    { key: home[rand(home.length)].key, hole: h1Hole, delta: delta(), value: null, fixed: false },
    { key: away[rand(away.length)].key, hole: h2Hole, delta: delta(), value: null, fixed: false },
  ];

  const state: PracticeState = {
    v: 1,
    seasonId: season.id,
    nineId,
    scenario,
    startedAt: Date.now(),
    home,
    away,
    hcps,
    homeTeamHcp: T,
    awayTeamHcp,
    strokes: st.strokes,
    receiving: st.receiving,
    strokesPicked: st.strokes === 0 || botsPick,
    strokeHoles: botsPick ? hardestHoles(holes, st.strokes) : Array(9).fill(0),
    card,
    traps,
    signoffs: [],
    signedAt: null,
  };
  await serial(playerId, () => save(playerId, state));
  return state;
}

/* ---------------- The bots' card (derived, never stored) ---------------- */

const keysOf = (st: PracticeState) => [...st.home, ...st.away].map((p) => p.key);

function botCard(st: PracticeState) {
  const keys = keysOf(st);
  const out: Record<string, (number | null)[]> = {};
  for (const k of keys) out[k] = Array(9).fill(null);
  for (let i = 0; i < 9; i++) {
    // The bots only write a hole down once you have all four scores on it.
    if (!keys.every((k) => (st.card[k]?.[i] ?? null) !== null)) continue;
    for (const k of keys) {
      const t = st.traps.find((x) => x.key === k && x.hole === i + 1);
      out[k][i] = t && !t.fixed && t.value !== null ? t.value : st.card[k][i];
    }
  }
  return out;
}

/** Lock in each mismatch's wrong number the first time its hole is complete on the user's card. */
function armTraps(st: PracticeState) {
  const keys = keysOf(st);
  for (const t of st.traps) {
    if (t.value !== null) continue;
    const i = t.hole - 1;
    if (!keys.every((k) => (st.card[k]?.[i] ?? null) !== null)) continue;
    const gross = st.card[t.key][i]!;
    t.value = gross + t.delta < 1 ? gross + 1 : gross + t.delta;
  }
}

/* ---------------- Synthetic match context ---------------- */

async function ctxOf(st: PracticeState): Promise<MatchCtx> {
  const [seasonRows, nineRows, holes] = await db.batch([
    db.select().from(s.seasons).where(eq(s.seasons.id, st.seasonId)),
    db.select().from(s.courseNines).where(eq(s.courseNines.id, st.nineId)),
    db.select().from(s.holes).where(eq(s.holes.nineId, st.nineId)).orderBy(asc(s.holes.number)),
  ]);
  const season = seasonRows[0];
  if (!season) throw bad("That season is gone — start over");
  const signed = st.signedAt !== null;
  const keys = keysOf(st);
  const rowsOf = (cardTeamId: number, g: Record<string, (number | null)[]>) =>
    keys.flatMap((k) =>
      (g[k] ?? []).flatMap((gross, i) =>
        gross === null ? [] : [{ id: 0, matchId: 0, cardTeamId, participant: k, hole: i + 1, gross, updatedBy: null, updatedAt: null }],
      ),
    );
  const bots = botCard(st);
  const label = (ps: Participant[]) => ps.map((p) => p.name).join(" & ");

  const c: MatchCtx = {
    match: {
      id: 0,
      weekId: 0,
      homeTeamId: HOME,
      awayTeamId: AWAY,
      frozenHcps: JSON.stringify(st.hcps),
      homeTeamHcp: st.homeTeamHcp,
      awayTeamHcp: st.awayTeamHcp,
      strokes: st.strokes,
      receivingTeamId: st.receiving === "home" ? HOME : st.receiving === "away" ? AWAY : null,
      pointsHome: null,
      pointsAway: null,
      homeGross: null,
      awayGross: null,
      status: signed ? "signed" : "in_progress",
      source: "live",
      strokesPicked: st.strokesPicked,
      startedAt: new Date(st.startedAt),
      signedAt: signed ? new Date(st.signedAt!) : null,
    },
    week: {
      id: 0,
      seasonId: season.id,
      seq: 0,
      number: 0,
      label: "Practice round",
      kind: "regular",
      playoffRoundId: null,
      date: new Date(st.startedAt).toISOString().slice(0, 10),
      nineId: st.nineId,
      status: "live",
    },
    season,
    nine: nineRows[0] ?? null,
    holes,
    home: { id: HOME, number: 0, label: label(st.home), parts: st.home },
    away: { id: AWAY, number: 0, label: label(st.away), parts: st.away },
    roster: (teamId: number) => (teamId === HOME ? st.home : teamId === AWAY ? st.away : []).filter((p) => !p.isSub && p.playerId > 0).map((p) => p.playerId),
    weekParticipants: [],
    cards: [...rowsOf(HOME, st.card), ...rowsOf(AWAY, bots)],
    strokeHoles: st.strokeHoles.flatMap((n, i) => (n > 0 ? [{ id: 0, matchId: 0, hole: i + 1, strokes: n }] : [])),
    signoffs: st.signoffs.map((x) => ({
      so: { id: 0, matchId: 0, teamId: x.teamId, playerId: x.playerId, byCommissioner: false, signedAt: new Date(x.at) },
      name: x.name,
    })),
    corrections: [],
    official: signed ? keys.flatMap((k) => (st.card[k] ?? []).map((gross, i) => ({ id: 0, matchId: 0, participant: k, hole: i + 1, gross: gross ?? 0 }))) : [],
  };
  if (signed) {
    const r = scoreFromGrid(c, grid(keys, c.official));
    c.match.pointsHome = r.pointsHome;
    c.match.pointsAway = r.pointsAway;
    c.match.homeGross = r.homeGross;
    c.match.awayGross = r.awayGross;
  }
  return c;
}

/* ---------------- Reads and actions ---------------- */

export async function practiceView(playerId: number, viewer: Viewer) {
  const st = await load(playerId);
  if (!st) return { round: null, botPin: PRACTICE_PIN, scenario: null };
  return { round: await matchView(await ctxOf(st), viewer), botPin: PRACTICE_PIN, scenario: st.scenario };
}

export function resetPractice(playerId: number) {
  return serial(playerId, async () => {
    await db.delete(s.practiceRounds).where(eq(s.practiceRounds.playerId, playerId));
  });
}

export function practiceStrokes(playerId: number, picks: { hole: number; strokes: number }[]) {
  return serial(playerId, async () => {
    const st = await mustLoad(playerId);
    if (st.signedAt) throw bad("This practice card is signed — start another");
    if (st.receiving !== "home" || !st.strokes) throw bad("Your team isn't getting strokes this round");
    if (st.strokesPicked && keysOf(st).some((k) => st.card[k]?.some((x) => x !== null))) throw bad("Strokes are locked once scoring has started");
    const clean = picks.filter((p) => p.strokes > 0);
    const err = validateStrokePicks(clean, st.strokes);
    if (err) throw bad(err);
    st.strokeHoles = Array(9).fill(0);
    for (const p of clean) st.strokeHoles[p.hole - 1] = p.strokes;
    st.strokesPicked = true;
    await save(playerId, st);
  });
}

export function practiceScore(playerId: number, cardTeamId: number, entries: { participant: string; hole: number; gross: number | null }[]) {
  return serial(playerId, async () => {
    const st = await mustLoad(playerId);
    if (cardTeamId !== HOME) throw forbidden("You can only keep your own team's card");
    if (st.signedAt) throw forbidden("This practice card is signed — start another");
    if (!st.strokesPicked) throw bad("Pick your stroke holes first");
    const keys = new Set(keysOf(st));
    for (const e of entries) {
      if (!keys.has(e.participant)) throw bad("Unknown player on this card");
      if (e.hole < 1 || e.hole > 9) throw bad("Hole must be 1–9");
      if (e.gross !== null && (e.gross < 1 || e.gross > 15)) throw bad("Scores must be 1–15");
      st.card[e.participant][e.hole - 1] = e.gross;
    }
    if (entries.length) st.signoffs = [];
    armTraps(st);
    await save(playerId, st);
    return derivedStatus(await ctxOf(st));
  });
}

/** The opponents admit their card is wrong on a cell and copy yours. */
export function practiceTheyFix(playerId: number, participant: string, hole: number) {
  return serial(playerId, async () => {
    const st = await mustLoad(playerId);
    if (st.signedAt) throw bad("This practice card is signed — start another");
    const t = st.traps.find((x) => x.key === participant && x.hole === hole && !x.fixed);
    if (!t) throw bad("Their card already matches yours there");
    t.fixed = true;
    await save(playerId, st);
  });
}

export function practiceSign(playerId: number, teamId: number, signerId: number, pin: string) {
  return serial(playerId, async () => {
    const st = await mustLoad(playerId);
    if (st.signedAt) throw bad("Already signed");
    if (teamId !== HOME && teamId !== AWAY) throw bad("That team isn't in this round");
    const c = await ctxOf(st);
    const cmp = compare(c);
    if (!cmp.bothComplete) throw bad("Both cards need every score first");
    if (cmp.differences.length) throw bad(`${cmp.differences.length} difference(s) left — fix the cards first`);
    if (st.signoffs.some((x) => x.teamId === teamId)) throw bad("This team already signed");
    const side = teamId === HOME ? st.home : st.away;
    const signer = side.find((p) => p.playerId === signerId);
    if (!signer) throw forbidden("That player isn't on this team");
    if (teamId === HOME) {
      if (signerId < 0) throw forbidden(`${signer.name} is a practice bot — sign with your own PIN`);
      if (signerId !== playerId) throw forbidden("Sign with your own PIN — this practice round is yours");
      await requirePlayerPin(signerId, pin);
    } else if (pin !== PRACTICE_PIN) {
      throw new ORPCError("UNAUTHORIZED", { message: `Wrong PIN — the practice opponents' PIN is ${PRACTICE_PIN}` });
    }
    st.signoffs.push({ teamId, playerId: signerId, name: signer.name, at: Date.now() });
    const official = st.signoffs.some((x) => x.teamId === HOME) && st.signoffs.some((x) => x.teamId === AWAY);
    if (official) st.signedAt = Date.now();
    await save(playerId, st);
    return { official };
  });
}
