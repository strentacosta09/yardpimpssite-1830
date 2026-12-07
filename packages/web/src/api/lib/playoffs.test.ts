import { describe, expect, test } from "bun:test";
import { formatRounds, holePoints, nextPairings, playoffSeries, roundScoring, seriesTotal, type SeriesWeek } from "./playoffs";
import { scoreMatch } from "./scoring";

/** One week from real cards via scoreMatch, as team A = home. */
function week(home: number[][], away: number[][], hcps: [number, number] = [10, 10]): SeriesWeek {
  const r = scoreMatch({ home, away, strokesByHole: Array(9).fill(0), receiving: null, homeTeamHcp: hcps[0], awayTeamHcp: hcps[1] });
  return { pointsA: r.pointsHome, pointsB: r.pointsAway, grossA: r.homeGross, grossB: r.awayGross, hcpA: hcps[0], hcpB: hcps[1] };
}
const row = (...xs: number[]) => xs;

describe("playoff series", () => {
  test("totals", () => {
    expect(seriesTotal(1, "separate")).toEqual({ total: 22, toWin: 12 });
    expect(seriesTotal(1, "combined")).toEqual({ total: 22, toWin: 12 });
    expect(seriesTotal(2, "separate")).toEqual({ total: 44, toWin: 23 });
    expect(seriesTotal(2, "combined")).toEqual({ total: 40, toWin: 21 });
  });

  test("only the last round (the Championship) is one long match", () => {
    const rounds = [{ order: 1 }, { order: 2 }, { order: 3 }];
    expect(rounds.map((r) => roundScoring(r, rounds))).toEqual(["separate", "separate", "combined"]);
  });

  test("2-week Semi Final: two 22-point matches added up (44, 23 to advance)", () => {
    const w1 = week([row(4, 4, 4, 4, 4, 4, 5, 5, 5), row(4, 4, 4, 4, 4, 4, 5, 5, 5)], [row(5, 5, 5, 5, 5, 5, 4, 4, 4), row(4, 4, 4, 4, 4, 4, 5, 5, 5)]);
    const w2 = week([row(5, 5, 5, 5, 5, 4, 4, 4, 4), row(4, 4, 4, 4, 4, 4, 4, 4, 4)], [row(4, 4, 4, 4, 4, 5, 5, 5, 5), row(4, 4, 4, 4, 4, 4, 4, 4, 4)]);
    const r = playoffSeries([w1, w2], "separate");
    expect([r.pointsA, r.pointsB]).toEqual([24, 20]);
    expect(r.pointsA + r.pointsB).toBe(44);
    expect([r.matchBonus, r.medalBonus, r.winner, r.decidedBy, r.exact]).toEqual([null, null, "A", "points", true]);
    // 22–22 → lower combined net over both weeks
    const lvl = (a: number, ga: number, gb: number): SeriesWeek => ({ pointsA: a, pointsB: 22 - a, grossA: ga, grossB: gb, hcpA: 10, hcpB: 10 });
    const t = playoffSeries([lvl(14, 80, 82), lvl(8, 84, 81)], "separate");
    expect([t.pointsA, t.pointsB, t.netA, t.netB, t.winner, t.decidedBy]).toEqual([22, 22, 144, 143, "B", "net"]);
  });

  test("hole points come back out of the stored points", () => {
    for (let h = 0; h <= 18; h++)
      for (const medal of [0, 1, 2]) {
        const mb = h > 9 ? 2 : h === 9 ? 1 : 0;
        expect(holePoints(h + mb + medal, medal)).toBe(h);
      }
    expect(holePoints(11, 2)).toBeNull(); // 9 isn't a possible hole+match total
  });

  test("1 week is a normal 22-point match", () => {
    const w: SeriesWeek = { pointsA: 12, pointsB: 10, grossA: 80, grossB: 82, hcpA: 10, hcpB: 12 };
    const r = playoffSeries([w], "separate");
    expect([r.pointsA, r.pointsB, r.winner, r.decidedBy]).toEqual([12, 10, "A", "points"]);
    expect(r.matchBonus).toBeNull();
  });

  test("2-week Championship scores as one 18-hole match: bonuses once, on totals", () => {
    // week 1: A wins 6 holes of 9 (12 hole pts), gross 4 better → 12+2+2 = 16 – 6
    const w1 = week([row(4, 4, 4, 4, 4, 4, 5, 5, 5), row(4, 4, 4, 4, 4, 4, 5, 5, 5)], [row(5, 5, 5, 5, 5, 5, 4, 4, 4), row(4, 4, 4, 4, 4, 4, 5, 5, 5)]);
    expect([w1.pointsA, w1.pointsB]).toEqual([16, 6]);
    // week 2: B wins 5 holes (10 hole pts v 8), B 2 better on gross → A 8, B 10+2+2 = 14
    const w2 = week([row(5, 5, 5, 5, 5, 4, 4, 4, 4), row(4, 4, 4, 4, 4, 4, 4, 4, 4)], [row(4, 4, 4, 4, 4, 5, 5, 5, 5), row(4, 4, 4, 4, 4, 4, 4, 4, 4)]);
    expect([w2.pointsA, w2.pointsB]).toEqual([8, 14]);
    const r = playoffSeries([w1, w2], "combined");
    expect(r.byWeek.map((w) => [w.holeA, w.holeB])).toEqual([
      [12, 6],
      [8, 10],
    ]);
    // holes 20–16, match bonus A; gross A 155+... compare totals
    expect([r.holeA, r.holeB]).toEqual([20, 16]);
    expect(r.matchBonus).toEqual([2, 0]);
    expect(r.grossA! < r.grossB!).toBe(true);
    expect(r.medalBonus).toEqual([2, 0]);
    expect([r.pointsA, r.pointsB]).toEqual([24, 16]);
    expect(r.pointsA + r.pointsB).toBe(40);
    expect(r.winner).toBe("A");
    // adding the weekly 22s would have said 24–20 — same winner here, but the scale is 40, not 44
    expect(w1.pointsA + w2.pointsA + w1.pointsB + w2.pointsB).toBe(44);
  });

  test("level on points → lower combined net advances, else flagged", () => {
    const a: SeriesWeek = { pointsA: 11, pointsB: 11, grossA: 80, grossB: 80, hcpA: 14, hcpB: 12 };
    const r = playoffSeries([a], "separate");
    expect([r.winner, r.decidedBy, r.tied, r.netA, r.netB]).toEqual(["A", "net", false, 66, 68]);
    const even = playoffSeries([{ ...a, hcpA: 12 }], "separate");
    expect([even.winner, even.tied]).toEqual([null, true]);
    const noGross = playoffSeries([{ pointsA: 11, pointsB: 11, grossA: null, grossB: null, hcpA: null, hcpB: null }], "separate");
    expect([noGross.winner, noGross.tied]).toEqual([null, true]);
  });

  test("2-week Championship without gross falls back to adding the weeks", () => {
    const w = (a: number, b: number): SeriesWeek => ({ pointsA: a, pointsB: b, grossA: null, grossB: null, hcpA: null, hcpB: null });
    const r = playoffSeries([w(12, 10), w(9, 13)], "combined");
    expect([r.pointsA, r.pointsB, r.exact, r.winner]).toEqual([21, 23, false, "B"]);
  });
});

describe("playoff brackets", () => {
  const ranked = [11, 12, 13, 14, 15, 16];
  const seedOf = (t: number) => ranked.indexOf(t) + 1;

  test("top 4: 2-week semis 1v4, 2v3, then an empty final", () => {
    const rs = formatRounds("top4", ranked);
    expect(rs.map((r) => [r.label, r.weeks])).toEqual([
      ["Semi Final", 2],
      ["Championship", 1],
    ]);
    expect(rs[0].matchups.map((m) => [m.teamAId, m.teamBId])).toEqual([
      [11, 14],
      [12, 13],
    ]);
    expect(
      nextPairings(
        "top4",
        rs[0].matchups.map((m) => ({ ...m, winnerTeamId: m.teamBId })),
        seedOf,
      ),
    ).toEqual([[13, 14]]);
  });

  test("six: round 1 is 1v2 for the top seed, 3v6, 4v5", () => {
    const rs = formatRounds("six_low", ranked);
    expect(rs.map((r) => [r.label, r.weeks, r.matchups.length])).toEqual([
      ["Round 1", 1, 3],
      ["Semi Final", 2, 0],
      ["Championship", 1, 0],
    ]);
    expect(rs[0].matchups.map((m) => [m.teamAId, m.teamBId, m.kind])).toEqual([
      [11, 12, "seed"],
      [13, 16, "elim"],
      [14, 15, "elim"],
    ]);
    expect(() => formatRounds("six_fixed", ranked.slice(0, 5))).toThrow();
  });

  const r1 = (w12: number, w36: number, w45: number) => [
    { teamAId: 11, teamBId: 12, kind: "seed" as const, winnerTeamId: w12 },
    { teamAId: 13, teamBId: 16, kind: "elim" as const, winnerTeamId: w36 },
    { teamAId: 14, teamBId: 15, kind: "elim" as const, winnerTeamId: w45 },
  ];

  test("six_low: 1v2 winner gets the lowest seed left", () => {
    // 2 beats 1; 6 and 4 survive → 2 v 6, 1 v 4
    expect(nextPairings("six_low", r1(12, 16, 14), seedOf)).toEqual([
      [12, 16],
      [11, 14],
    ]);
    // chalk: 3 and 4 survive → 1 v 4, 2 v 3
    expect(nextPairings("six_low", r1(11, 13, 14), seedOf)).toEqual([
      [11, 14],
      [12, 13],
    ]);
    // 3 and 5 survive → 1 v 5, 2 v 3
    expect(nextPairings("six_low", r1(11, 13, 15), seedOf)).toEqual([
      [11, 15],
      [12, 13],
    ]);
  });

  test("six_fixed: 1v2 winner always gets the 4v5 winner", () => {
    // 6 and 4 survive: 4v5 winner (4) plays the top seed even though 6 is lower
    expect(nextPairings("six_fixed", r1(12, 16, 14), seedOf)).toEqual([
      [12, 14],
      [11, 16],
    ]);
    expect(nextPairings("six_fixed", r1(11, 13, 15), seedOf)).toEqual([
      [11, 15],
      [12, 13],
    ]);
  });

  test("after the semis everyone left is paired", () => {
    const semis = [
      { teamAId: 12, teamBId: 16, kind: "elim" as const, winnerTeamId: 16 },
      { teamAId: 11, teamBId: 14, kind: "elim" as const, winnerTeamId: 11 },
    ];
    expect(nextPairings("six_low", semis, seedOf)).toEqual([[11, 16]]);
  });
});
