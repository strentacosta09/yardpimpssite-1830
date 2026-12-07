import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { canonicalName, type ImportPreview, parseWorkbook, resolveImport, summaryFromSeeds, weekKind } from "./importer";

const DIR = "/home/user/Attachments/";
const haveFiles = existsSync(DIR);
const file = (prefix: string, contains = "") =>
  readdirSync(DIR).find((f) => f.startsWith(prefix) && f.endsWith(".xlsx") && f.includes(contains) && (contains || !f.includes("week8")))!;

/** Choices the history import makes (see scripts/import-history.ts). */
const CHOICES: Record<number, (p: ImportPreview) => Record<string, "sheet" | "recalc">> = {
  2024: (p) => Object.fromEntries(p.issues.filter((i) => i.kind === "seed" && !i.resolved && i.message.startsWith("Ross")).map((i) => [i.id, "sheet"])),
};

function chain() {
  const out: Record<number, { preview: ImportPreview; resolved: ReturnType<typeof resolveImport> }> = {};
  let prev: Record<string, number> | undefined;
  let prevS: Record<string, number> | undefined;
  for (const year of [2020, 2021, 2023, 2024, 2025, 2026]) {
    if (year === 2023) {
      const f23 = file("2023");
      const s = summaryFromSeeds(parseWorkbook(readFileSync(DIR + f23), f23))!;
      expect(s.year).toBe(2022);
      prev = Object.fromEntries(s.finals.map((x) => [x.player, x.final]));
      prevS = prev;
    }
    const f = file(String(year));
    const preview = parseWorkbook(readFileSync(DIR + f), f, { prevFinals: prev, prevSheetFinals: prevS });
    const resolved = resolveImport(preview, CHOICES[year]?.(preview) ?? {});
    out[year] = { preview, resolved };
    prev = Object.fromEntries(resolved.finals.map((x) => [x.player, x.final]));
    prevS = Object.fromEntries(preview.players.filter((x) => x.sheetFinal !== null).map((x) => [x.name, x.sheetFinal!]));
  }
  return out;
}

describe("names + labels", () => {
  test("aliases", () => {
    expect(canonicalName("Joe", 2020).name).toBe("Joe S.");
    expect(canonicalName("Pete P", 2023).name).toBe("Big Pete");
    expect(canonicalName("Derek ", 2023).name).toBe("Derek");
    expect(canonicalName("Frank S.", 2024).name).toBe("Frank S");
    expect(canonicalName("Newbie", 2027).known).toBe(false);
  });
  test("week labels", () => {
    expect(weekKind("Week 5 ")).toEqual({ kind: "regular", number: 5 });
    expect(weekKind("Warmup 2")).toEqual({ kind: "warmup", number: 2 });
    expect(weekKind("Play In #1")?.kind).toBe("playoff");
  });
});

describe.skipIf(!haveFiles)("importer on the league files", () => {
  test("2024 week 8 partial file", () => {
    const f = file("2024", "week8");
    const p = parseWorkbook(readFileSync(DIR + f), f);
    expect(p.year).toBe(2024);
    expect(p.layout).toBe("modern");
    expect(p.checks.every((c) => c.ok)).toBe(true);
    expect(p.weeks.filter((w) => w.played).length).toBe(11);
    expect(p.diffs.length).toBe(120);
    const t6 = p.summary.standings.find((s) => s.team === 6)!;
    expect([t6.w, t6.l, t6.rank]).toEqual([126, 72, 1]);
    for (const f2 of p.summary.finals) expect(f2.final).toBeCloseTo(f2.sheet!, 6);
  });

  const all = haveFiles ? chain() : {};
  const W_L: Record<number, Record<number, [number, number]>> = {
    2020: { 1: [86, 134], 2: [139, 81], 3: [107, 113], 4: [125, 95], 5: [87, 133], 6: [116, 104] },
    2021: { 1: [108, 112], 2: [103, 117], 3: [115, 105], 4: [124, 96], 5: [100, 120], 6: [110, 110] },
    2023: { 1: [130, 156], 2: [103, 183], 3: [150, 136], 4: [172, 114], 5: [140, 146], 6: [163, 123] },
    2024: { 1: [119, 101], 2: [79, 141], 3: [117, 103], 4: [119, 101], 5: [94, 126], 6: [132, 88] },
    2025: { 1: [123, 97], 2: [113, 107], 3: [104, 116], 4: [101, 119], 5: [107, 113], 6: [112, 108] },
    2026: { 1: [140, 124], 2: [114, 150], 3: [127, 137], 4: [155, 109], 5: [121, 143], 6: [135, 129] },
  };
  const TOP: Record<number, number> = { 2020: 2, 2021: 4, 2023: 4, 2024: 6, 2025: 1, 2026: 4 };

  for (const year of [2020, 2021, 2023, 2024, 2025, 2026]) {
    test(`${year}: points, top of table, checks, nothing unresolved`, () => {
      const { preview, resolved } = all[year];
      for (const [team, [w, l]] of Object.entries(W_L[year])) {
        const s = resolved.standings.find((x) => x.team === Number(team))!;
        expect([s.w, s.l]).toEqual([w, l]);
      }
      expect(resolved.standings.find((s) => s.rank === 1)!.team).toBe(TOP[year]);
      expect(resolved.missing).toEqual([]);
      const failed = preview.checks.filter((c) => !c.ok);
      // 2024's Ross seed is an open choice in the preview; the chosen "sheet" makes the final match.
      expect(failed.map((c) => c.name)).toEqual([]);
      expect(preview.issues.filter((i) => !i.resolved && !i.choosable)).toEqual([]);
      // every final matches the sheet except decision-driven ones
      const allowed = new Set(preview.issues.filter((i) => i.kind === "final" && i.resolved).map((i) => i.cell));
      for (const f of resolved.finals) {
        const p = preview.players.find((x) => x.name === f.player)!;
        const dependsOnChoice = year === 2024 && f.player === "Ross"; // keep-sheet chosen → must match
        if (allowed.has(p.finalCell) && !dependsOnChoice) continue;
        expect(Math.abs(f.final - f.sheet!)).toBeLessThan(0.005);
      }
    });
  }

  test("sample finals", () => {
    const fin = (y: number, n: string) => all[y].resolved.finals.find((f) => f.player === n)!.final;
    const want: [number, string, number][] = [
      [2020, "Frank G", 7.99],
      [2020, "Hal", 2.54],
      [2020, "Derek", 12.38],
      [2021, "Hal", 1.05],
      [2021, "Derek", 13.59],
      [2021, "Big Pete", 7.49],
      [2026, "Frank G", 5.03],
      [2026, "YB", 13.46],
      [2026, "Big Pete", 9.61],
    ];
    for (const [y, n, v] of want) expect(Math.abs(fin(y, n) - v)).toBeLessThan(0.006);
  });

  test("decisions show up in the report", () => {
    for (const y of [2020, 2021, 2023]) {
      const i = all[y].preview.issues.find((x) => x.kind === "diff-extra")!;
      expect(i.message.startsWith("Stefan Week 1")).toBe(true);
      expect(i.applied).toBe("recalc");
      expect(all[y].preview.issues.some((x) => x.kind === "final" && x.message.startsWith("Stefan") && x.resolved)).toBe(true);
    }
    const bp = all[2025].preview.issues.find((x) => x.kind === "gross-formula")!;
    expect(bp.applied).toBe("recalc");
    expect(all[2025].resolved.rounds.find((r) => r.player === "Big Pete" && r.label === "Week 1")!.gross).toBe(47);
    for (const y of [2024, 2025]) {
      const s = all[y].resolved.seeds.find((x) => x.player === "Big Pete")!;
      expect(s.override).toBe(true);
      expect(s.seed).toBe(y === 2024 ? 9 : 10);
    }
    const t5w7 = all[2020].resolved.matches.find((m) => m.label === "Week 7" && (m.home === 5 || m.away === 5))!;
    expect(t5w7.home === 5 ? t5w7.pointsHome : t5w7.pointsAway).toBe(8);
  });

  test("2019: typed differential + Week 1 extra resolve by decision", () => {
    const f = file("2019");
    const p = parseWorkbook(readFileSync(DIR + f), f);
    expect(p.course).toBe("Black Heath");
    const typed = p.issues.find((x) => x.kind === "diff-typed")!;
    expect(typed.message.startsWith("Stefan Week 6")).toBe(true);
    expect(typed.applied).toBe("sheet");
    expect(p.issues.find((x) => x.kind === "diff-extra")!.applied).toBe("recalc");
    const r = resolveImport(p, {});
    expect(r.missing.length).toBe(0);
    expect(r.diffs.find((d) => d.player === "Stefan" && d.label === "Week 6")!.value).toBe(20);
    expect(Math.abs(r.finals.find((x) => x.player === "Stefan")!.final - 19.64)).toBeLessThan(0.006);
    expect(r.standings.find((x) => x.rank === 1)!.team).toBe(6);
    // recalculating the typed cell uses his 45 on the Front nine
    const re = resolveImport(p, { [typed.id]: "recalc" });
    expect(Math.abs(re.diffs.find((d) => d.player === "Stefan" && d.label === "Week 6")!.value - 9.83)).toBeLessThan(0.006);
  });

  test("unresolved choice blocks resolve", () => {
    const p = all[2024].preview;
    expect(() => resolveImport(p, {})).toThrow();
    expect(resolveImport(p, {}, { allowMissing: true }).missing.length).toBe(1);
  });
});
