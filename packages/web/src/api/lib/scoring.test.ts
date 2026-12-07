import { describe, expect, test } from "bun:test";
import {
  computeLowTeam,
  computeSkins,
  computeStandings,
  countsForHcp,
  currentHandicap,
  differential,
  matchStrokes,
  playerStrokesOnHole,
  roundRobin,
  roundSeed,
  scoreMatch,
  teamHandicap,
  validateStrokePicks,
} from "./scoring";
import { compareCards } from "./cards";

describe("handicaps", () => {
  test("differential matches sheet formula", () => {
    // =('Master Score Sheet'!I20-34.65)*113/128
    expect(differential(44, 34.65, 113, 128)).toBeCloseTo(8.2543, 3);
    expect(differential(45, 35.35, 110.5, 130)).toBeCloseTo(8.2025, 3);
  });
  test("current handicap averages seed and diffs", () => {
    expect(currentHandicap(5, [3, 4])).toBe(4);
    expect(currentHandicap(null, [3, 5])).toBe(4);
    expect(currentHandicap(null, [])).toBeNull();
  });
  test("playoff rounds stop counting when handicaps are locked", () => {
    const locked = { lockPlayoffHcps: true };
    const open = { lockPlayoffHcps: false };
    expect(countsForHcp({ kind: "playoff" }, locked)).toBe(false);
    expect(countsForHcp({ kind: "regular" }, locked)).toBe(true);
    expect(countsForHcp({ kind: "warmup" }, locked)).toBe(true);
    expect(countsForHcp({ kind: "playoff" }, open)).toBe(true);
  });
  test("seed rounding is half up", () => {
    expect(roundSeed(5.5)).toBe(6);
    expect(roundSeed(5.49)).toBe(5);
    expect(roundSeed(9.61)).toBe(10);
    expect(roundSeed(13.46)).toBe(13);
    expect(roundSeed(-0.5)).toBe(0);
  });
  test("team handicap floors after 0.85", () => {
    expect(teamHandicap(5, 7)).toBe(10); // 10.2
    expect(teamHandicap(10, 10)).toBe(17); // 17.0 exactly
    expect(teamHandicap(3.4, 2.5)).toBe(5); // 5.015
  });
});

describe("strokes", () => {
  test("match strokes go to higher team", () => {
    expect(matchStrokes(12, 8)).toEqual({ strokes: 4, receiving: "home", maxPerHole: 1 });
    expect(matchStrokes(8, 20)).toEqual({ strokes: 12, receiving: "away", maxPerHole: 2 });
    expect(matchStrokes(8, 8).receiving).toBeNull();
  });
  test("stroke pick validation", () => {
    expect(
      validateStrokePicks(
        [
          { hole: 1, strokes: 1 },
          { hole: 4, strokes: 1 },
        ],
        2,
      ),
    ).toBeNull();
    expect(validateStrokePicks([{ hole: 1, strokes: 1 }], 2)).toMatch(/exactly 2/);
    expect(validateStrokePicks([{ hole: 1, strokes: 2 }], 2)).toMatch(/Max 1/);
    expect(validateStrokePicks([{ hole: 10, strokes: 1 }], 1)).toMatch(/not on the nine/);
    const eleven = Array.from({ length: 9 }, (_, i) => ({ hole: i + 1, strokes: i < 2 ? 2 : 1 }));
    expect(validateStrokePicks(eleven, 11)).toBeNull();
    const bad = [
      { hole: 1, strokes: 2 },
      { hole: 2, strokes: 2 },
      ...Array.from({ length: 6 }, (_, i) => ({ hole: i + 3, strokes: 1 })),
      { hole: 9, strokes: 0 },
    ];
    expect(validateStrokePicks(bad, 10)).toMatch(/every hole/);
  });
  test("player strokes by hole index", () => {
    expect(playerStrokesOnHole(3, 1)).toBe(1);
    expect(playerStrokesOnHole(3, 4)).toBe(0);
    expect(playerStrokesOnHole(11, 2)).toBe(2);
    expect(playerStrokesOnHole(11, 3)).toBe(1);
    expect(playerStrokesOnHole(0, 1)).toBe(0);
    expect(playerStrokesOnHole(-1, 9)).toBe(-1);
    expect(playerStrokesOnHole(-1, 8)).toBe(0);
  });
});

describe("match scoring", () => {
  const flat = (v: number) => Array(9).fill(v);
  test("always 22 points", () => {
    for (let s = 0; s < 50; s++) {
      const rnd = () => Array.from({ length: 9 }, () => 3 + Math.floor(Math.random() * 4));
      const strokes = Array.from({ length: 9 }, () => (Math.random() < 0.4 ? 1 : 0));
      const r = scoreMatch({
        home: [rnd(), rnd()],
        away: [rnd(), rnd()],
        homeTeamHcp: 10,
        awayTeamHcp: 14,
        strokesByHole: strokes,
        receiving: "away",
      });
      expect(r.pointsHome + r.pointsAway).toBe(22);
    }
  });
  test("strokes apply only to receiving team; medal bonus on team gross", () => {
    const r = scoreMatch({
      home: [flat(4), flat(4)],
      away: [flat(4), flat(5)],
      homeTeamHcp: 8,
      awayTeamHcp: 17,
      strokesByHole: flat(1),
      receiving: "away",
    });
    // every hole 8 vs 9-1=8 → halved
    expect(r.homeHolePts).toBe(9);
    expect(r.awayHolePts).toBe(9);
    expect(r.matchBonus).toEqual([1, 1]);
    // medal on gross: 72 vs 81 → home (the nets 64 v 64 would have tied)
    expect(r.medalBonus).toEqual([2, 0]);
    expect(r.homeMedalNet).toBe(64);
    expect(r.awayMedalNet).toBe(64);
    expect(r.pointsHome).toBe(12);
    expect(r.pointsAway).toBe(10);
  });
  test("medal: equal team gross splits 1-1 regardless of handicap", () => {
    const r = scoreMatch({
      home: [flat(4), flat(5)],
      away: [flat(5), flat(4)],
      homeTeamHcp: 3,
      awayTeamHcp: 20,
      strokesByHole: flat(0),
      receiving: null,
    });
    expect(r.medalBonus).toEqual([1, 1]);
  });
  test("sweep is 22-0", () => {
    const r = scoreMatch({
      home: [flat(3), flat(3)],
      away: [flat(5), flat(5)],
      homeTeamHcp: 0,
      awayTeamHcp: 0,
      strokesByHole: flat(0),
      receiving: null,
    });
    expect([r.pointsHome, r.pointsAway]).toEqual([22, 0]);
  });
});

describe("side bets", () => {
  const hh = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const P = (key: string, hcp: number, gross: number[]) => ({ key, name: key, hcp, gross });
  test("skins: lowest unique net, ties not won, pot split", () => {
    const players = [P("a", 0, [3, 4, 4, 4, 4, 4, 4, 4, 4]), P("b", 0, [4, 4, 4, 4, 4, 4, 4, 4, 3]), P("c", 0, [4, 4, 4, 4, 4, 4, 4, 4, 4])];
    const r = computeSkins(players, hh, 1, 0);
    expect(r.pot).toBe(27);
    expect(r.winners.map((w) => [w.key, w.hole])).toEqual([
      ["a", 1],
      ["b", 9],
    ]);
    expect(r.perSkin).toBe(13.5);
    expect(r.carryover).toBe(0);
    expect(r.holes[1].tiedWith.length).toBe(3);
  });
  test("skins: strokes by rounded hcp change the winner", () => {
    // c gets a stroke on hcp-1 hole (hole 1): 4-1=3 ties a's 3 → no skin
    const players = [P("a", 0, [3, 5, 5, 5, 5, 5, 5, 5, 5]), P("c", 1, [4, 6, 6, 6, 6, 6, 6, 6, 6])];
    const r = computeSkins(players, hh, 1, 0);
    expect(r.holes[0].winner).toBeNull();
    expect(r.winners.length).toBe(8); // a wins holes 2-9
  });
  test("skins: nothing won → whole pot rolls over incl. carry", () => {
    const players = [P("a", 0, Array(9).fill(4)), P("b", 0, Array(9).fill(4))];
    const r = computeSkins(players, hh, 1, 30);
    expect(r.pot).toBe(48);
    expect(r.carryover).toBe(48);
    expect(r.winners).toEqual([]);
    const next = computeSkins([P("a", 0, [3, 4, 4, 4, 4, 4, 4, 4, 4]), P("b", 0, Array(9).fill(4))], hh, 1, r.carryover);
    expect(next.winners[0].amount).toBe(66);
  });
  test("prepaid skins: all roster spots fund the pot and the full pot is paid to eligible skins", () => {
    const players = [P("a", 0, [3, 3, 3, 3, 3, 4, 4, 4, 4]), P("b", 0, Array(9).fill(4))];
    const r = computeSkins(players, hh, 1, 0, 12);
    expect(r.pot).toBe(108);
    expect(r.winners.map((w) => w.amount)).toEqual([21.6, 21.6, 21.6, 21.6, 21.6]);
    expect(computeSkins([], hh, 1, r.carryover, 12).carryover).toBe(108);
  });
  const T = (teamId: number, gross: number | null, hcp: number, inFlags = [true, true]) => ({
    teamId,
    name: `T${teamId}`,
    players: inFlags.map((f, i) => ({ key: `p${teamId}${i}`, name: `P${teamId}${i}`, in: f })),
    gross,
    hcp,
    net: gross === null ? null : gross - hcp,
    complete: gross !== null,
  });
  test("low team: lowest team net takes the pot, split between its players", () => {
    const r = computeLowTeam([T(1, 80, 10), T(2, 78, 4), T(3, 90, 25)], 10, 0);
    // nets 70, 74, 65 → team 3
    expect(r.pot).toBe(60);
    expect(r.winner?.teamId).toBe(3);
    expect(r.winner?.net).toBe(65);
    expect(r.winner?.players.map((p) => p.amount)).toEqual([30, 30]);
    expect(r.carryover).toBe(0);
  });
  test("low team: a tie carries the whole pot", () => {
    const r = computeLowTeam([T(1, 80, 10), T(2, 74, 4)], 10, 20);
    expect(r.winner).toBeNull();
    expect(r.pot).toBe(60);
    expect(r.carryover).toBe(60);
    expect(r.tied.sort()).toEqual(["T1", "T2"]);
  });
  test("low team: incomplete cards and teams not in can't win; pot counts players in", () => {
    const r = computeLowTeam([T(1, null, 10), T(2, 60, 0, [false, false]), T(3, 80, 5, [true, false])], 10, 0);
    expect(r.pot).toBe(30);
    expect(r.winner?.teamId).toBe(3);
    expect(r.winner?.players).toEqual([{ key: "p30", name: "P30", amount: 30 }]);
  });
  test("prepaid Low Team: a sub's score counts but only their rostered partner collects", () => {
    const r = computeLowTeam([T(1, 80, 10, [true, false]), T(2, 78, 4)], 10, 0, 12);
    expect(r.pot).toBe(120);
    expect(r.winner?.net).toBe(70);
    expect(r.winner?.players).toEqual([{ key: "p10", name: "P10", amount: 120 }]);
    expect(computeLowTeam([], 10, 120, 12).carryover).toBe(240);
  });
});

describe("standings", () => {
  test("ranks by points, tiebreak head-to-head then net", () => {
    const rows = computeStandings(
      [1, 2, 3],
      [
        { homeTeamId: 1, awayTeamId: 2, pointsHome: 10, pointsAway: 12, homeNet: 60, awayNet: 61 },
        { homeTeamId: 1, awayTeamId: 3, pointsHome: 14, pointsAway: 8, homeNet: 60, awayNet: 61 },
        { homeTeamId: 2, awayTeamId: 3, pointsHome: 12, pointsAway: 10, homeNet: 60, awayNet: 61 },
      ],
    );
    // 1: 24, 2: 24, 3: 18 — 2 beat 1 head to head
    expect(rows.map((r) => r.teamId)).toEqual([2, 1, 3]);
    expect(rows[1].tiebreak).toBe("head-to-head");
  });
  test("round robin: every team once a week, everyone meets", () => {
    const ids = [1, 2, 3, 4, 5, 6];
    const s = roundRobin(ids, 12);
    expect(s.length).toBe(12);
    const met = new Set<string>();
    for (const w of s) {
      expect(w.length).toBe(3);
      expect(new Set(w.flat()).size).toBe(6);
      for (const [a, b] of w) met.add([a, b].sort().join("-"));
    }
    expect(met.size).toBe(15);
  });
  const seeded = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const counts = (s: [number, number][][]) => {
    const c = new Map<string, number>();
    for (const w of s) for (const [a, b] of w) c.set([a, b].sort().join("-"), (c.get([a, b].sort().join("-")) ?? 0) + 1);
    return c;
  };
  test("round robin: balanced meetings whenever the length allows", () => {
    const ids = [1, 2, 3, 4, 5, 6];
    for (let seed = 1; seed < 40; seed++) {
      const ten = counts(roundRobin(ids, 10, { rand: seeded(seed) }));
      expect(ten.size).toBe(15);
      expect([...ten.values()].every((v) => v === 2)).toBe(true);
      const twelve = [...counts(roundRobin(ids, 12, { rand: seeded(seed) })).values()];
      expect(Math.max(...twelve) - Math.min(...twelve)).toBeLessThanOrEqual(1);
      const odd = counts(roundRobin([1, 2, 3, 4, 5], 10, { rand: seeded(seed) }));
      expect([...odd.values()].every((v) => v === 2)).toBe(true);
    }
  });
  test("round robin: shuffled each time, no back-to-back repeats", () => {
    const ids = [1, 2, 3, 4, 5, 6];
    const a = JSON.stringify(roundRobin(ids, 12, { rand: seeded(1) }));
    const b = JSON.stringify(roundRobin(ids, 12, { rand: seeded(2) }));
    expect(a).not.toBe(b);
    for (let seed = 1; seed < 40; seed++) {
      const warm = roundRobin(ids, 2, { rand: seeded(seed + 100) });
      const s = [...warm, ...roundRobin(ids, 12, { rand: seeded(seed), after: warm[warm.length - 1] })];
      for (let w = 1; w < s.length; w++) {
        const prev = new Set(s[w - 1].map((p) => [...p].sort().join("-")));
        expect(s[w].some((p) => prev.has([...p].sort().join("-")))).toBe(false);
      }
    }
  });
});

describe("cards", () => {
  const parts = ["p1", "p2"];
  const full = (v: number) => parts.flatMap((p) => Array.from({ length: 9 }, (_, i) => ({ participant: p, hole: i + 1, gross: v })));
  test("identical complete cards are ready", () => {
    const c = compareCards(parts, full(4), full(4));
    expect(c.bothComplete).toBe(true);
    expect(c.differences).toEqual([]);
    expect(c.ready).toBe(true);
  });
  test("lists exactly the differing cells", () => {
    const b = full(4).map((r) => (r.participant === "p2" && (r.hole === 6 || r.hole === 2) ? { ...r, gross: 5 } : r));
    const c = compareCards(parts, full(4), b);
    expect(c.differences).toEqual([
      { participant: "p2", hole: 2, home: 4, away: 5 },
      { participant: "p2", hole: 6, home: 4, away: 5 },
    ]);
    expect(c.ready).toBe(false);
    expect(c.agreed.p2[1]).toBeNull();
  });
  test("incomplete card is not ready", () => {
    const c = compareCards(parts, full(4).slice(1), full(4));
    expect(c.homeComplete).toBe(false);
    expect(c.homeFilled).toBe(17);
    expect(c.ready).toBe(false);
  });
});
