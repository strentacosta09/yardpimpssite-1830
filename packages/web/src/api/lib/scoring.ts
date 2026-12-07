/**
 * Pure scoring logic for the Yard Pimps league. No DB access here.
 */

import { splitPot } from "./sideBetRules";

export const round2 = (n: number) => Math.round(n * 100) / 100;

/* ---------------- Handicaps ---------------- */

/** Differential for one 9-hole round: (gross − rating) × multiplier / slope */
export function differential(gross: number, rating: number, multiplier: number, slope: number) {
  return ((gross - rating) * multiplier) / slope;
}

/** Current handicap = average of the seed (if any) and every differential (warm-ups included). */
export function currentHandicap(seed: number | null | undefined, diffs: number[]): number | null {
  const vals = [...(seed === null || seed === undefined ? [] : [seed]), ...diffs];
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/** Whether a week's differential counts toward handicaps (playoff weeks don't when the season locks them). */
export function countsForHcp(week: { kind: string }, season: { lockPlayoffHcps: boolean }) {
  return !(season.lockPlayoffHcps && week.kind === "playoff");
}

/** Seed for next season: final handicap rounded to a whole number (half up). */
export function roundSeed(finalHcp: number): number {
  return Math.floor(finalHcp + 0.5);
}

/** Rounded handicap used for side bets (skins, low man). */
export const roundedHcp = roundSeed;

/** Team handicap = floor((A + B) × 0.85) */
export function teamHandicap(a: number, b: number): number {
  return Math.floor((a + b) * 0.85 + 1e-9);
}

export interface StrokeSetup {
  strokes: number;
  /** "home" | "away" | null when equal */
  receiving: "home" | "away" | null;
  maxPerHole: number;
}

export function matchStrokes(homeTeamHcp: number, awayTeamHcp: number): StrokeSetup {
  const diff = Math.abs(homeTeamHcp - awayTeamHcp);
  const receiving = diff === 0 ? null : homeTeamHcp > awayTeamHcp ? "home" : "away";
  return { strokes: diff, receiving, maxPerHole: Math.max(1, Math.ceil(diff / 9)) };
}

/** Validate stroke-hole picks. Returns an error string or null. */
export function validateStrokePicks(picks: { hole: number; strokes: number }[], totalStrokes: number): string | null {
  const max = Math.max(1, Math.ceil(totalStrokes / 9));
  const seen = new Set<number>();
  let sum = 0;
  for (const p of picks) {
    if (p.hole < 1 || p.hole > 9) return `Hole ${p.hole} is not on the nine`;
    if (seen.has(p.hole)) return `Hole ${p.hole} picked twice`;
    seen.add(p.hole);
    if (p.strokes < 0 || p.strokes > max) return `Max ${max} stroke(s) per hole`;
    sum += p.strokes;
  }
  if (sum !== totalStrokes) return `Pick exactly ${totalStrokes} stroke(s) — ${sum} picked`;
  if (totalStrokes > 9) {
    for (let h = 1; h <= 9; h++) {
      const p = picks.find((x) => x.hole === h);
      if (!p || p.strokes < 1) return `With more than 9 strokes every hole gets at least one`;
    }
  }
  return null;
}

/** Strokes a player receives on a hole from their (rounded) handicap, by hole handicap index 1–9. */
export function playerStrokesOnHole(hcp: number, holeHcp: number): number {
  if (hcp >= 0) {
    const base = Math.floor(hcp / 9);
    const rem = hcp % 9;
    return base + (holeHcp <= rem ? 1 : 0);
  }
  // plus handicap: give strokes back on the easiest holes
  const plus = -hcp;
  const base = Math.floor(plus / 9);
  const rem = plus % 9;
  return 0 - (base + (holeHcp > 9 - rem ? 1 : 0)) || 0;
}

/* ---------------- Match scoring (22 points) ---------------- */

export interface MatchInput {
  /** gross per hole for each home player: [playerIdx][holeIdx 0..8] */
  home: number[][];
  away: number[][];
  homeTeamHcp: number;
  awayTeamHcp: number;
  /** strokes per hole (index 0..8) for the receiving team */
  strokesByHole: number[];
  receiving: "home" | "away" | null;
}

export interface MatchResult {
  holes: {
    hole: number;
    homeGross: number;
    awayGross: number;
    homeNet: number;
    awayNet: number;
    homePts: number;
    awayPts: number;
  }[];
  homeHolePts: number;
  awayHolePts: number;
  matchBonus: [number, number];
  homeGross: number;
  awayGross: number;
  homeMedalNet: number;
  awayMedalNet: number;
  medalBonus: [number, number];
  pointsHome: number;
  pointsAway: number;
}

export function scoreMatch(m: MatchInput): MatchResult {
  const holes = [];
  let hh = 0;
  let ah = 0;
  let hg = 0;
  let ag = 0;
  for (let i = 0; i < 9; i++) {
    const homeGross = m.home.reduce((s, p) => s + (p[i] ?? 0), 0);
    const awayGross = m.away.reduce((s, p) => s + (p[i] ?? 0), 0);
    const st = m.strokesByHole[i] ?? 0;
    const homeNet = homeGross - (m.receiving === "home" ? st : 0);
    const awayNet = awayGross - (m.receiving === "away" ? st : 0);
    const [homePts, awayPts] = homeNet < awayNet ? [2, 0] : homeNet > awayNet ? [0, 2] : [1, 1];
    hh += homePts;
    ah += awayPts;
    hg += homeGross;
    ag += awayGross;
    holes.push({ hole: i + 1, homeGross, awayGross, homeNet, awayNet, homePts, awayPts });
  }
  const matchBonus: [number, number] = hh > ah ? [2, 0] : hh < ah ? [0, 2] : [1, 1];
  const homeMedalNet = hg - m.homeTeamHcp;
  const awayMedalNet = ag - m.awayTeamHcp;
  // medal is won on combined team gross (no handicap); the net is kept for the standings tiebreaker
  const medalBonus: [number, number] = hg < ag ? [2, 0] : hg > ag ? [0, 2] : [1, 1];
  return {
    holes,
    homeHolePts: hh,
    awayHolePts: ah,
    matchBonus,
    homeGross: hg,
    awayGross: ag,
    homeMedalNet,
    awayMedalNet,
    medalBonus,
    pointsHome: hh + matchBonus[0] + medalBonus[0],
    pointsAway: ah + matchBonus[1] + medalBonus[1],
  };
}

/* ---------------- Side bets ---------------- */

export interface SideBetPlayer {
  key: string;
  name: string;
  /** rounded handicap */
  hcp: number;
  /** gross per hole, index 0..8 */
  gross: number[];
}

export interface SkinsResult {
  pot: number;
  carryIn: number;
  carryover: number;
  perSkin: number;
  holes: { hole: number; winner: string | null; net: number | null; tiedWith: string[] }[];
  winners: { key: string; name: string; hole: number; amount: number }[];
}

/**
 * Net skins: lowest unique net wins a hole. Tied holes are not won (their money stays in the pot).
 * The week's pot (perHole × players × 9 + carryIn) is split evenly over skins won.
 * If no skins are won, the whole pot rolls over.
 */
export function computeSkins(players: SideBetPlayer[], holeHcps: number[], perHole: number, carryIn: number, fundedPlayers?: number): SkinsResult {
  const pot = round2(perHole * (fundedPlayers ?? players.length) * 9 + carryIn);
  const holes: SkinsResult["holes"] = [];
  const won: { key: string; name: string; hole: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const nets = players
      .filter((p) => typeof p.gross[i] === "number" && p.gross[i] > 0)
      .map((p) => ({ p, net: p.gross[i] - playerStrokesOnHole(p.hcp, holeHcps[i] ?? i + 1) }));
    if (!nets.length) {
      holes.push({ hole: i + 1, winner: null, net: null, tiedWith: [] });
      continue;
    }
    const low = Math.min(...nets.map((n) => n.net));
    const at = nets.filter((n) => n.net === low);
    if (at.length === 1) {
      holes.push({ hole: i + 1, winner: at[0].p.key, net: low, tiedWith: [] });
      won.push({ key: at[0].p.key, name: at[0].p.name, hole: i + 1 });
    } else {
      holes.push({ hole: i + 1, winner: null, net: low, tiedWith: at.map((n) => n.p.key) });
    }
  }
  if (!won.length) return { pot, carryIn, carryover: pot, perSkin: 0, holes, winners: [] };
  const perSkin = round2(pot / won.length);
  const shares = fundedPlayers === undefined ? null : splitPot(pot, won.length);
  return {
    pot,
    carryIn,
    carryover: 0,
    perSkin,
    holes,
    winners: won.map((w, i) => ({ ...w, amount: shares?.[i] ?? perSkin })),
  };
}

export interface LowTeamEntry {
  teamId: number;
  name: string;
  /** players on the card (with whether each paid into the pot) */
  players: { key: string; name: string; in: boolean }[];
  gross: number | null;
  hcp: number;
  net: number | null;
  /** both players have all 9 holes */
  complete: boolean;
}

export interface LowTeamResult {
  pot: number;
  carryIn: number;
  carryover: number;
  low: number | null;
  winner: { teamId: number; name: string; net: number; amount: number; players: { key: string; name: string; amount: number }[] } | null;
  /** names of teams tied for low */
  tied: string[];
  teams: LowTeamEntry[];
}

/**
 * Low Team: buyIn per player who's in; the team with the lowest team net (combined gross − team hcp) takes the pot,
 * split evenly between its players who are in. A tie for low carries the whole pot to next week.
 * Only complete cards from teams with at least one player in can win.
 */
export function computeLowTeam(teams: LowTeamEntry[], buyIn: number, carryIn: number, fundedPlayers?: number): LowTeamResult {
  const playersIn = teams.reduce((a, t) => a + t.players.filter((p) => p.in).length, 0);
  const pot = round2(buyIn * (fundedPlayers ?? playersIn) + carryIn);
  const sorted = [...teams].sort((a, b) => (a.net ?? 999) - (b.net ?? 999));
  const eligible = sorted.filter((t) => t.complete && t.net !== null && t.players.some((p) => p.in));
  if (!eligible.length) return { pot, carryIn, carryover: pot, low: null, winner: null, tied: [], teams: sorted };
  const low = eligible[0].net!;
  const at = eligible.filter((t) => t.net === low);
  if (at.length > 1) return { pot, carryIn, carryover: pot, low, winner: null, tied: at.map((t) => t.name), teams: sorted };
  const w = at[0];
  const paid = w.players.filter((p) => p.in);
  const each = round2(pot / paid.length);
  const shares = fundedPlayers === undefined ? null : splitPot(pot, paid.length);
  return {
    pot,
    carryIn,
    carryover: 0,
    low,
    winner: { teamId: w.teamId, name: w.name, net: low, amount: pot, players: paid.map((p, i) => ({ key: p.key, name: p.name, amount: shares?.[i] ?? each })) },
    tied: [],
    teams: sorted,
  };
}

/* ---------------- Standings ---------------- */

export interface StandingMatch {
  homeTeamId: number;
  awayTeamId: number;
  pointsHome: number;
  pointsAway: number;
  /** team medal nets if known (combined gross − team hcp) */
  homeNet?: number | null;
  awayNet?: number | null;
}

export interface StandingRow {
  teamId: number;
  pointsFor: number;
  pointsAgainst: number;
  played: number;
  combinedNet: number | null;
  rank: number;
  tiebreak: string | null;
}

export function computeStandings(teamIds: number[], ms: StandingMatch[]): StandingRow[] {
  const rows = new Map<number, StandingRow>();
  for (const id of teamIds)
    rows.set(id, {
      teamId: id,
      pointsFor: 0,
      pointsAgainst: 0,
      played: 0,
      combinedNet: null,
      rank: 0,
      tiebreak: null,
    });
  const h2h = new Map<string, number>();
  const addNet = (r: StandingRow, n: number | null | undefined) => {
    if (typeof n === "number") r.combinedNet = (r.combinedNet ?? 0) + n;
  };
  for (const m of ms) {
    const h = rows.get(m.homeTeamId);
    const a = rows.get(m.awayTeamId);
    if (!h || !a) continue;
    h.pointsFor += m.pointsHome;
    h.pointsAgainst += m.pointsAway;
    a.pointsFor += m.pointsAway;
    a.pointsAgainst += m.pointsHome;
    h.played++;
    a.played++;
    addNet(h, m.homeNet);
    addNet(a, m.awayNet);
    const k1 = `${m.homeTeamId}-${m.awayTeamId}`;
    const k2 = `${m.awayTeamId}-${m.homeTeamId}`;
    h2h.set(k1, (h2h.get(k1) ?? 0) + m.pointsHome);
    h2h.set(k2, (h2h.get(k2) ?? 0) + m.pointsAway);
  }
  const list = [...rows.values()];
  list.sort((x, y) => {
    if (y.pointsFor !== x.pointsFor) return y.pointsFor - x.pointsFor;
    const hx = h2h.get(`${x.teamId}-${y.teamId}`) ?? 0;
    const hy = h2h.get(`${y.teamId}-${x.teamId}`) ?? 0;
    if (hx !== hy) return hy - hx;
    const nx = x.combinedNet ?? Infinity;
    const ny = y.combinedNet ?? Infinity;
    if (nx !== ny) return nx - ny;
    return x.teamId - y.teamId;
  });
  list.forEach((r, i) => {
    r.rank = i + 1;
    const prev = list[i - 1];
    if (prev && prev.pointsFor === r.pointsFor) {
      const hp = h2h.get(`${prev.teamId}-${r.teamId}`) ?? 0;
      const hr = h2h.get(`${r.teamId}-${prev.teamId}`) ?? 0;
      r.tiebreak = hp !== hr ? "head-to-head" : "combined net";
    }
  });
  return list;
}

/* ---------------- Schedule ---------------- */

type Pair = [number, number];

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pairKey = ([a, b]: Pair) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * Randomised round-robin, repeated to fill `weeks`. Teams are shuffled before the circle method, so every call gives
 * different matchups, and each pass through the rounds is played in a fresh random order (home/away flipping every pass).
 * Every full pass has each pair meet exactly once, so pairs meet an equal number of times whenever `weeks` is a multiple
 * of (teams − 1, or teams when odd); otherwise they differ by at most one. No pair meets in back-to-back weeks when it can
 * be avoided — including against `after`, the week played just before this block (e.g. the last warm-up).
 */
export function roundRobin(teamIds: number[], weeks: number, opts: { rand?: () => number; after?: Pair[] } = {}): Pair[][] {
  const rand = opts.rand ?? Math.random;
  const t = [...teamIds];
  if (t.length % 2) t.push(-1);
  const n = t.length;
  const arr = shuffle(t, rand);
  const rounds: Pair[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: Pair[] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      if (a !== -1 && b !== -1) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(shuffle(pairs, rand));
    arr.splice(1, 0, arr.pop()!);
  }
  const out: Pair[][] = [];
  let prev = new Set((opts.after ?? []).map(pairKey));
  for (let cycle = 0; out.length < weeks; cycle++) {
    let order = shuffle(rounds, rand);
    // a fresh pass shouldn't open with a matchup from the week before
    for (let tries = 0; tries < 30 && rounds.length > 1 && order[0].some((p) => prev.has(pairKey(p))); tries++) order = shuffle(rounds, rand);
    for (const pr of order) {
      if (out.length >= weeks) break;
      const week = cycle % 2 ? pr.map(([a, b]) => [b, a] as Pair) : pr;
      out.push(week);
      prev = new Set(week.map(pairKey));
    }
  }
  return out;
}
