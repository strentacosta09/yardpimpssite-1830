/**
 * Playoff formats and series scoring (pure — no database).
 *
 * A 1-week round is a normal 22-point match (12 wins).
 * Any other round of 2+ weeks is that many normal 22-point matches added up — each week gets its own match and medal
 * bonuses — so 2 weeks = 44 points, 23 to advance.
 * The Championship (the season's last round) over 2+ weeks is instead one long match: hole points add up over the weeks,
 * then one match bonus (2/0, 1/1 level) on the total hole points and one medal bonus (2/0, 1/1) on the total combined team
 * gross — so 2 weeks = 36 + 4 = 40 points, 21 to win.
 * Level on points → lower combined net (team gross − team handicap, summed over the weeks) advances; still level (or no
 * gross to compare) → commissioner decides.
 */

export type PlayoffFormat = "top4" | "six_low" | "six_fixed";
export const PLAYOFF_FORMAT_IDS = ["top4", "six_low", "six_fixed"] as const;

export const PLAYOFF_FORMATS: Record<PlayoffFormat, { name: string; teams: number; rules: string[] }> = {
  top4: {
    name: "Top 4",
    teams: 4,
    rules: [
      "Seeds 5 and 6 are out.",
      "Semi Final over 2 weeks: 1 v 4 and 2 v 3 — two 22-point matches, 44 points, 23 to advance.",
      "Semi winners play the Championship.",
    ],
  },
  six_low: {
    name: "All 6 · lowest seed plays the top seed",
    teams: 6,
    rules: [
      "Round 1 is one week (22 points, 12 wins): 1 v 2, 3 v 6, 4 v 5.",
      "1 and 2 both advance — their match decides the top seed.",
      "Semi Final over 2 weeks (two 22-point matches, 44 points, 23 to advance): the 1 v 2 winner plays the lowest seed left; the 1 v 2 loser plays the other.",
      "Semi winners play the Championship.",
    ],
  },
  six_fixed: {
    name: "All 6 · fixed bracket",
    teams: 6,
    rules: [
      "Round 1 is one week (22 points, 12 wins): 1 v 2, 3 v 6, 4 v 5.",
      "1 and 2 both advance — their match decides the top seed.",
      "The 3 v 6 winner is the 3 seed, the 4 v 5 winner the 4 seed.",
      "Semi Final over 2 weeks (two 22-point matches, 44 points, 23 to advance): 1 v 2 winner plays the 4 seed; 1 v 2 loser plays the 3 seed.",
      "Semi winners play the Championship.",
    ],
  },
};

export const isPlayoffFormat = (f: string): f is PlayoffFormat => (PLAYOFF_FORMAT_IDS as readonly string[]).includes(f);
export const seasonFormat = (f: string | null | undefined): PlayoffFormat => (f && isPlayoffFormat(f) ? f : "top4");

/** How a multi-week round adds up: `separate` = each week a full 22-point match, summed; `combined` = one long match. */
export type SeriesScoring = "separate" | "combined";

/** The Championship — the season's last round — is the only one scored as one long match. */
export const roundScoring = (round: { order: number }, rounds: { order: number }[]): SeriesScoring =>
  rounds.some((x) => x.order > round.order) ? "separate" : "combined";

/** Points available over a round of `weeks` weeks, and what wins it outright. */
export function seriesTotal(weeks: number, scoring: SeriesScoring) {
  const total = weeks <= 1 ? 22 : scoring === "combined" ? 18 * weeks + 4 : 22 * weeks;
  return { total, toWin: total / 2 + 1 };
}

/** Recover a team's hole points from its stored match points and its medal bonus (points = hole + match bonus + medal). */
export function holePoints(points: number, medal: number): number | null {
  const x = points - medal;
  const h = x <= 8 ? x : x === 10 ? 9 : x >= 12 ? x - 2 : null;
  return h !== null && Number.isInteger(h) && h >= 0 && h <= 18 ? h : null;
}

const bonus = (a: number, b: number): [number, number] => (a > b ? [2, 0] : a < b ? [0, 2] : [1, 1]);
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

export interface SeriesWeek {
  pointsA: number;
  pointsB: number;
  /** combined team gross for the week (null on imported matches) */
  grossA: number | null;
  grossB: number | null;
  hcpA: number | null;
  hcpB: number | null;
}

export interface SeriesResult {
  /** separate: weekly 22-point scores add up; combined: one long match (only a multi-week Championship) */
  scoring: SeriesScoring;
  played: number;
  pointsA: number;
  pointsB: number;
  /** per week: that week's hole points (null if unknown) and its own 22-point result */
  byWeek: { holeA: number | null; holeB: number | null; pointsA: number; pointsB: number; grossA: number | null; grossB: number | null }[];
  /** combined scoring (multi-week Championship) — null otherwise or when it couldn't be worked out */
  holeA: number | null;
  holeB: number | null;
  matchBonus: [number, number] | null;
  medalBonus: [number, number] | null;
  grossA: number | null;
  grossB: number | null;
  netA: number | null;
  netB: number | null;
  winner: "A" | "B" | null;
  decidedBy: "points" | "net" | null;
  /** level on points and on combined net (or no net to compare) */
  tied: boolean;
  /** false when a multi-week series had to fall back to adding the weekly points (gross missing) */
  exact: boolean;
}

export function playoffSeries(weeks: SeriesWeek[], scoring: SeriesScoring): SeriesResult {
  const byWeek = weeks.map((w) => {
    const known = w.grossA !== null && w.grossB !== null;
    const medal = known ? bonus(w.grossB!, w.grossA!) : null;
    return {
      holeA: medal ? holePoints(w.pointsA, medal[0]) : null,
      holeB: medal ? holePoints(w.pointsB, medal[1]) : null,
      pointsA: w.pointsA,
      pointsB: w.pointsB,
      grossA: w.grossA,
      grossB: w.grossB,
    };
  });
  const allGross = weeks.length > 0 && byWeek.every((w) => w.grossA !== null && w.grossB !== null);
  const allHoles = allGross && byWeek.every((w) => w.holeA !== null && w.holeB !== null);
  const grossA = allGross ? sum(byWeek.map((w) => w.grossA!)) : null;
  const grossB = allGross ? sum(byWeek.map((w) => w.grossB!)) : null;
  const allNet = weeks.length > 0 && weeks.every((w) => w.grossA !== null && w.grossB !== null && w.hcpA !== null && w.hcpB !== null);
  const netA = allNet ? sum(weeks.map((w) => w.grossA! - w.hcpA!)) : null;
  const netB = allNet ? sum(weeks.map((w) => w.grossB! - w.hcpB!)) : null;

  let pointsA = sum(weeks.map((w) => w.pointsA));
  let pointsB = sum(weeks.map((w) => w.pointsB));
  let holeA: number | null = null;
  let holeB: number | null = null;
  let matchBonus: [number, number] | null = null;
  let medalBonus: [number, number] | null = null;
  let exact = true;
  if (weeks.length > 1 && scoring === "combined") {
    if (allHoles) {
      holeA = sum(byWeek.map((w) => w.holeA!));
      holeB = sum(byWeek.map((w) => w.holeB!));
      matchBonus = bonus(holeA, holeB);
      medalBonus = bonus(grossB!, grossA!);
      pointsA = holeA + matchBonus[0] + medalBonus[0];
      pointsB = holeB + matchBonus[1] + medalBonus[1];
    } else exact = false;
  }

  let winner: "A" | "B" | null = null;
  let decidedBy: SeriesResult["decidedBy"] = null;
  if (weeks.length && pointsA !== pointsB) {
    winner = pointsA > pointsB ? "A" : "B";
    decidedBy = "points";
  } else if (weeks.length && netA !== null && netB !== null && netA !== netB) {
    winner = netA < netB ? "A" : "B";
    decidedBy = "net";
  }
  return {
    scoring,
    played: weeks.length,
    pointsA,
    pointsB,
    byWeek,
    holeA,
    holeB,
    matchBonus,
    medalBonus,
    grossA,
    grossB,
    netA,
    netB,
    winner,
    decidedBy,
    tied: weeks.length > 0 && winner === null,
    exact,
  };
}

/* ---------------- Brackets ---------------- */

export type MatchupKind = "elim" | "seed";

export interface PlannedRound {
  label: string;
  weeks: number;
  matchups: { teamAId: number; teamBId: number; kind: MatchupKind }[];
}

/** The rounds a format starts with, from the final regular-season order (best first). Later rounds start empty. */
export function formatRounds(format: PlayoffFormat, ranked: number[]): PlannedRound[] {
  const need = PLAYOFF_FORMATS[format].teams;
  if (ranked.length < need) throw new Error(`This format needs ${need} teams`);
  const [t1, t2, t3, t4, t5, t6] = ranked;
  const final: PlannedRound = { label: "Championship", weeks: 1, matchups: [] };
  if (format === "top4")
    return [
      {
        label: "Semi Final",
        weeks: 2,
        matchups: [
          { teamAId: t1, teamBId: t4, kind: "elim" },
          { teamAId: t2, teamBId: t3, kind: "elim" },
        ],
      },
      final,
    ];
  return [
    {
      label: "Round 1",
      weeks: 1,
      matchups: [
        { teamAId: t1, teamBId: t2, kind: "seed" },
        { teamAId: t3, teamBId: t6, kind: "elim" },
        { teamAId: t4, teamBId: t5, kind: "elim" },
      ],
    },
    { label: "Semi Final", weeks: 2, matchups: [] },
    final,
  ];
}

export interface DecidedMatchup {
  teamAId: number;
  teamBId: number | null;
  kind: MatchupKind;
  winnerTeamId: number;
}

/**
 * Pairings for the next round once every matchup in a round is decided (better seed listed first).
 * Six-team formats after Round 1: the 1 v 2 winner and loser both go through, against the two elimination winners —
 * six_low gives the winner whichever survivor has the worse original seed; six_fixed gives the winner the 4 v 5 winner.
 * Anything else: everyone who advanced, re-seeded best v worst.
 */
export function nextPairings(format: PlayoffFormat, done: DecidedMatchup[], seedOf: (teamId: number) => number): [number, number][] {
  const seedMatch = done.find((m) => m.kind === "seed" && m.teamBId !== null);
  const elims = done.filter((m) => m.kind !== "seed");
  if (format !== "top4" && seedMatch && elims.length === 2) {
    const top = seedMatch.winnerTeamId;
    const second = top === seedMatch.teamAId ? seedMatch.teamBId! : seedMatch.teamAId;
    const best = (m: DecidedMatchup) => Math.min(seedOf(m.teamAId), m.teamBId === null ? Infinity : seedOf(m.teamBId));
    const [x, y] =
      format === "six_low"
        ? elims.map((m) => m.winnerTeamId).sort((a, b) => seedOf(b) - seedOf(a))
        : [...elims].sort((a, b) => best(b) - best(a)).map((m) => m.winnerTeamId);
    return [
      [top, x],
      [second, y],
    ];
  }
  const through = done
    .flatMap((m) => (m.kind === "seed" && m.teamBId !== null ? [m.teamAId, m.teamBId] : [m.winnerTeamId]))
    .sort((a, b) => seedOf(a) - seedOf(b));
  const pairs: [number, number][] = [];
  for (let i = 0; i < Math.floor(through.length / 2); i++) pairs.push([through[i], through[through.length - 1 - i]]);
  return pairs;
}

/* ---------------- From stored matches ---------------- */

interface StoredMatch {
  weekId: number;
  homeTeamId: number;
  awayTeamId: number;
  status: string;
  pointsHome: number | null;
  pointsAway: number | null;
  homeGross: number | null;
  awayGross: number | null;
  homeTeamHcp: number | null;
  awayTeamHcp: number | null;
}

/** A matchup's series from the round's weeks (in order) and the season's matches — signed matches only, oriented A/B. */
export function seriesFor(weekIds: number[], matches: StoredMatch[], teamAId: number, teamBId: number, scoring: SeriesScoring) {
  const games = weekIds.flatMap((wid) => {
    const m = matches.find(
      (x) => x.weekId === wid && ((x.homeTeamId === teamAId && x.awayTeamId === teamBId) || (x.homeTeamId === teamBId && x.awayTeamId === teamAId)),
    );
    return m ? [m] : [];
  });
  const signed = games.filter((m) => m.status === "signed" && m.pointsHome !== null && m.pointsAway !== null);
  const weeks: SeriesWeek[] = signed.map((m) =>
    m.homeTeamId === teamAId
      ? { pointsA: m.pointsHome!, pointsB: m.pointsAway!, grossA: m.homeGross, grossB: m.awayGross, hcpA: m.homeTeamHcp, hcpB: m.awayTeamHcp }
      : { pointsA: m.pointsAway!, pointsB: m.pointsHome!, grossA: m.awayGross, grossB: m.homeGross, hcpA: m.awayTeamHcp, hcpB: m.homeTeamHcp },
  );
  const result = playoffSeries(weeks, scoring);
  return { ...result, planned: weekIds.length, complete: weekIds.length > 0 && signed.length === weekIds.length, ...seriesTotal(weekIds.length, scoring) };
}
export type MatchupSeries = ReturnType<typeof seriesFor>;
