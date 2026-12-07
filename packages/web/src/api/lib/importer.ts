/**
 * Excel importer for the league workbooks (2020–21 "legacy" layout and 2023+ "modern" layout).
 * Pure: parses a workbook buffer into a preview + report. No DB access (see importWriter.ts).
 */
import * as XLSX from "xlsx";
import { COURSES, YEAR_COURSE } from "./courses";
import { computeStandings, currentHandicap, differential, round2, roundSeed } from "./scoring";

/* ---------------- Names ---------------- */

export const CANONICAL_PLAYERS = [
  "Frank G",
  "Paulie",
  "Joe S.",
  "Dober",
  "Frank S",
  "Pete G",
  "Hal",
  "Stefan",
  "Derek",
  "Rizo",
  "Pywell",
  "Big Pete",
  "Neil",
  "Ross",
  "Joe M.",
  "Otto",
  "Joe Z.",
  "YB",
  "Vito",
  "Anthony",
];

export const nameKey = (s: string) => s.toLowerCase().replace(/[.\s]/g, "");

/** Map a raw sheet name onto a league player name. */
export function canonicalName(raw: string, year: number, extra: string[] = []): { name: string; known: boolean; alias?: string } {
  const k = nameKey(raw);
  if (k === "joe" && year <= 2021) return { name: "Joe S.", known: true, alias: raw.trim() };
  if (k === "petep") return { name: "Big Pete", known: true, alias: raw.trim() };
  const hit = [...CANONICAL_PLAYERS, ...extra].find((n) => nameKey(n) === k);
  if (hit) return { name: hit, known: true };
  return { name: raw.trim().replace(/\s+/g, " "), known: false };
}

/* ---------------- Types ---------------- */

export type Choice = "sheet" | "recalc";

export interface ImportIssue {
  id: string;
  kind: string;
  sheet: string;
  cell: string;
  message: string;
  expected: string | number | null;
  site: string | number | null;
  /** resolved automatically (by a recorded decision or because it is informational) */
  resolved: boolean;
  decision?: string;
  /** the choice applied when resolved */
  applied?: Choice;
  /** whether the admin can pick sheet vs recalc */
  choosable: boolean;
}

export interface WeekCol {
  label: string;
  kind: "warmup" | "regular" | "playoff";
  number: number;
  col: number;
  played: boolean;
}

export interface PreviewRound {
  label: string;
  player: string;
  team: number;
  cell: string;
  sheetGross: number;
  siteGross: number;
  issueId?: string;
}

export interface PreviewDiff {
  label: string;
  player: string;
  cell: string;
  grossCell: string;
  rating: number;
  multiplier: number;
  slope: number;
  extra: string | null;
  sheetValue: number;
  issueId?: string;
}

export interface PreviewPoints {
  label: string;
  team: number;
  sheetW: number;
  sheetL: number;
  siteW: number;
  siteL: number;
  cell: string;
  issueId?: string;
}

export interface PreviewSeed {
  player: string;
  team: number;
  sheetSeed: number;
  expected: number | null;
  cell: string;
  issueId?: string;
}

export interface PreviewPlayer {
  name: string;
  raw: string;
  team: number;
  slot: number;
  known: boolean;
  sheetFinal: number | null;
  finalCell: string;
}

export interface ImportPreview {
  fileName: string;
  year: number;
  layout: "legacy" | "modern";
  title: string;
  course: string | null;
  multiplier: number;
  weeks: WeekCol[];
  teams: { number: number; players: string[] }[];
  players: PreviewPlayer[];
  rounds: PreviewRound[];
  diffs: PreviewDiff[];
  seeds: PreviewSeed[];
  seedYear: number | null;
  points: PreviewPoints[];
  schedule: { label: string; pairs: [number, number][] }[];
  sheetTotals: { team: number; w: number | null; l: number | null }[];
  issues: ImportIssue[];
  checks: { name: string; ok: boolean; detail: string }[];
  /** computed with default choices, for display */
  summary: ResolvedImport;
}

export interface ResolvedImport {
  rounds: { label: string; player: string; team: number; gross: number }[];
  diffs: {
    label: string;
    player: string;
    gross: number;
    value: number;
    rating: number;
    multiplier: number;
    slope: number;
    source: "calculated" | "sheet";
    note: string | null;
  }[];
  seeds: { player: string; team: number; seed: number | null; override: boolean }[];
  finals: { player: string; team: number; final: number; sheet: number | null; source: "calculated" | "sheet" }[];
  matches: { label: string; home: number; away: number; pointsHome: number; pointsAway: number }[];
  standings: { team: number; w: number; l: number; rank: number }[];
  missing: string[];
}

/* ---------------- Known decisions (plan.md "Your decisions on sheet quirks") ---------------- */

const DECISIONS = {
  extra: (year: number, player: string, label: string, extra: string) =>
    [2019, 2020, 2021, 2023].includes(year) && player === "Stefan" && label === "Week 1" && extra.replace(/\s/g, "") === "-0.2"
      ? "Stefan's Week 1 differential had −0.2 tacked on — dropped and recalculated"
      : null,
  typed: (year: number, player: string, label: string) =>
    year === 2019 && player === "Stefan" && label === "Week 6"
      ? "Stefan's Week 6 differential was typed as 20 (his 45 works out to 9.83) — kept the commissioner's 20, as the sheet's handicap used it"
      : null,
  grossFormula: (year: number, player: string) => (year === 2025 && player === "Big Pete" ? "Big Pete's gross typed as =47-5 — recalculated with 47" : null),
  points: (year: number, label: string, team: number) =>
    year === 2020 && label === "Week 7" && team === 5 ? { w: 8, l: 14, note: "2020 Week 7: Team 2 14, Team 5 8 (sheet had 7–15)" } : null,
  seedOverride: (year: number, player: string) =>
    (year === 2024 || year === 2025) && player === "Big Pete"
      ? `Big Pete's ${year} seed doesn't follow the rounding rule — sheet seed kept as an override`
      : null,
};

/* ---------------- Cell helpers ---------------- */

type WS = XLSX.WorkSheet;
const addr = (r: number, c: number) => XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
const colIdx = (letters: string) => XLSX.utils.decode_col(letters) + 1;
const getCell = (ws: WS, r: number, c: number): XLSX.CellObject | undefined => ws[addr(r, c)];
const getV = (ws: WS, r: number, c: number) => getCell(ws, r, c)?.v;
const getS = (ws: WS, r: number, c: number) => {
  const v = getV(ws, r, c);
  return v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim();
};
const getN = (ws: WS, r: number, c: number): number | null => {
  const v = getV(ws, r, c);
  return typeof v === "number" ? v : null;
};
const maxCol = (ws: WS) => (ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).e.c + 1 : 60);
const maxRow = (ws: WS) => (ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).e.r + 1 : 60);

export function weekKind(label: string): { kind: WeekCol["kind"]; number: number } | null {
  const l = label.replace(/\s+/g, " ").trim();
  let m = l.match(/^warm\s*-?\s*up\s*#?\s*(\d+)$/i);
  if (m) return { kind: "warmup", number: Number(m[1]) };
  m = l.match(/^week\s*#?\s*(\d+)$/i);
  if (m) return { kind: "regular", number: Number(m[1]) };
  if (/play|semi|final|champ/i.test(l)) return { kind: "playoff", number: 0 };
  return null;
}

const normLabel = (s: string) => {
  const k = weekKind(s);
  if (k?.kind === "warmup") return `Warmup ${k.number}`;
  if (k?.kind === "regular") return `Week ${k.number}`;
  return s.replace(/\s+/g, " ").trim();
};

// formula text with "$" and all whitespace removed
const DIFF_RX = /^\('?MasterScoreSheet'?!([A-Z]+)(\d+)-([\d.]+)\)\*([\d.]+)\/(\d+)(.*)$/i;
const AVG_RX = /^AVERAGE\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/i;
const TEAM_RX = /^Team\s*#?\s*(\d+)/i;

/* ---------------- Parser ---------------- */

export interface ParseOptions {
  /** previous year's final handicaps by canonical name (site values) */
  prevFinals?: Record<string, number>;
  /** previous year's final handicaps as the sheet had them (before any site decisions) */
  prevSheetFinals?: Record<string, number>;
  /** extra known player names (from the DB) */
  knownPlayers?: string[];
}

export function parseWorkbook(buf: ArrayBuffer | Uint8Array, fileName: string, opts: ParseOptions = {}): ImportPreview {
  const wb = XLSX.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { cellFormula: true, type: "array" });
  const issues: ImportIssue[] = [];
  const checks: ImportPreview["checks"] = [];
  let seq = 0;
  const issue = (i: Omit<ImportIssue, "id">) => {
    const id = `${i.kind}-${++seq}`;
    issues.push({ ...i, id });
    return id;
  };

  const ym = fileName.match(/(\d{4})/);
  const sheetName = (want: string) => wb.SheetNames.find((n) => n.trim().toLowerCase() === want.toLowerCase());
  const M = wb.Sheets[sheetName("Master Score Sheet") ?? ""];
  const H = wb.Sheets[sheetName("Handicaps") ?? ""];
  if (!M || !H) throw new Error("Workbook needs 'Master Score Sheet' and 'Handicaps' sheets");
  const title = getS(M, 3, 2);
  const year = ym ? Number(ym[1]) : Number(title.match(/(\d{4})/)?.[1] ?? 0);
  if (!year) throw new Error("Couldn't find the year in the file name");
  const titleYear = Number(title.match(/(\d{4})/)?.[1] ?? year);
  if (titleYear !== year)
    issue({
      kind: "title",
      sheet: "Master Score Sheet",
      cell: "B3",
      message: `Title cell says "${title}"`,
      expected: titleYear,
      site: year,
      resolved: true,
      decision: "Year taken from the file name",
      choosable: false,
    });

  const layout: ImportPreview["layout"] = sheetName("Standings") ? "modern" : "legacy";
  const course = YEAR_COURSE[year] ?? null;
  const known = opts.knownPlayers ?? [];

  /* ----- Master: weeks + teams + gross ----- */
  const weeks: WeekCol[] = [];
  let poNum = 0;
  for (let c = 5; c <= maxCol(M); c++) {
    const lab = getS(M, 5, c);
    if (!lab) continue;
    const k = weekKind(lab);
    if (!k) continue;
    weeks.push({ label: normLabel(lab), kind: k.kind, number: k.kind === "playoff" ? ++poNum : k.number, col: c, played: false });
  }
  const weekByCol = new Map(weeks.map((w) => [w.col, w]));

  const teamRows: { number: number; row: number }[] = [];
  for (let r = 6; r <= Math.min(maxRow(M), 40); r++) {
    const b = getS(M, r, 2);
    if (/^scores?$/i.test(b)) break;
    const m = b.match(TEAM_RX);
    if (m) teamRows.push({ number: Number(m[1]), row: r });
  }
  const players: PreviewPlayer[] = [];
  const masterRowPlayer = new Map<number, PreviewPlayer>();
  for (const t of teamRows) {
    for (const slot of [0, 1]) {
      const raw = getS(M, t.row + slot, 3);
      if (!raw) {
        issue({
          kind: "roster",
          sheet: "Master Score Sheet",
          cell: addr(t.row + slot, 3),
          message: `Team ${t.number} is missing a player`,
          expected: null,
          site: null,
          resolved: false,
          choosable: false,
        });
        continue;
      }
      const cn = canonicalName(raw, year, known);
      const p: PreviewPlayer = { name: cn.name, raw, team: t.number, slot, known: cn.known, sheetFinal: null, finalCell: "" };
      if (!cn.known)
        issue({
          kind: "new-player",
          sheet: "Master Score Sheet",
          cell: addr(t.row + slot, 3),
          message: `"${raw}" isn't a known player — a new player will be created`,
          expected: raw,
          site: cn.name,
          resolved: true,
          decision: "New player",
          choosable: false,
        });
      players.push(p);
      masterRowPlayer.set(t.row + slot, p);
    }
  }
  const teams = teamRows.map((t) => ({ number: t.number, players: players.filter((p) => p.team === t.number).map((p) => p.name) }));

  const rounds: PreviewRound[] = [];
  const roundByCell = new Map<string, PreviewRound>();
  let totalsBad = 0;
  let halfBad = 0;
  for (const w of weeks) {
    for (const t of teamRows) {
      const g = [0, 1].map((s) => getCell(M, t.row + s, w.col));
      const nums = g.map((x) => (typeof x?.v === "number" ? x.v : null));
      if (nums.every((n) => n === null)) continue;
      w.played = true;
      if (nums.some((n) => n === null)) {
        halfBad++;
        issue({
          kind: "half-entered",
          sheet: "Master Score Sheet",
          cell: addr(t.row, w.col),
          message: `${w.label}: only one of Team ${t.number}'s scores is entered`,
          expected: null,
          site: null,
          resolved: false,
          choosable: false,
        });
      }
      [0, 1].forEach((s) => {
        const p = masterRowPlayer.get(t.row + s);
        const v = nums[s];
        if (!p || v === null) return;
        const cellRef = addr(t.row + s, w.col);
        const r: PreviewRound = { label: w.label, player: p.name, team: t.number, cell: cellRef, sheetGross: v, siteGross: v };
        const f = g[s]?.f;
        if (f) {
          const fm = f.match(/^\s*(\d+)\s*[-+*/]/);
          const first = fm ? Number(fm[1]) : null;
          const dec = DECISIONS.grossFormula(year, p.name);
          r.siteGross = first ?? v;
          r.issueId = issue({
            kind: "gross-formula",
            sheet: "Master Score Sheet",
            cell: cellRef,
            message: `${p.name} ${w.label}: gross typed as =${f}`,
            expected: v,
            site: r.siteGross,
            resolved: !!dec,
            decision: dec ?? undefined,
            applied: dec ? "recalc" : undefined,
            choosable: true,
          });
        }
        rounds.push(r);
        roundByCell.set(cellRef, r);
      });
      const tot = getN(M, t.row, w.col + 1);
      const sum = (nums[0] ?? 0) + (nums[1] ?? 0);
      if (tot !== null && tot !== sum) {
        totalsBad++;
        issue({
          kind: "team-total",
          sheet: "Master Score Sheet",
          cell: addr(t.row, w.col + 1),
          message: `${w.label} Team ${t.number} total ${tot} ≠ ${nums[0]} + ${nums[1]}`,
          expected: tot,
          site: sum,
          resolved: true,
          decision: "Player scores used",
          choosable: false,
        });
      }
    }
  }
  checks.push({
    name: "Team weekly totals",
    ok: totalsBad === 0 && halfBad === 0,
    detail: totalsBad || halfBad ? `${totalsBad} total mismatches, ${halfBad} half-entered` : "Player A + B = Total every week",
  });

  /* ----- Handicaps ----- */
  let curCol = 0;
  for (let c = 1; c <= maxCol(H); c++) if (/current\s*handicap/i.test(getS(H, 4, c))) curCol = c;
  if (!curCol) throw new Error("Handicaps sheet: no 'Current Handicap' column in row 4");
  const nameCol = curCol - 1;
  const seedHdr = getV(H, 4, curCol + 1);
  const seedCol = typeof seedHdr === "number" || /^\d{4}$/.test(String(seedHdr ?? "").trim()) ? curCol + 1 : 0;
  const seedYear = seedCol ? Number(seedHdr) : null;

  const diffs: PreviewDiff[] = [];
  const seeds: PreviewSeed[] = [];
  const multCount = new Map<number, number>();
  let diffBad = 0;
  for (let r = 5; r <= Math.min(maxRow(H), 45); r++) {
    const raw = getS(H, r, nameCol);
    if (!raw || /team/i.test(raw)) continue;
    const cur = getCell(H, r, curCol);
    const am = cur?.f?.replace(/\$/g, "").match(AVG_RX);
    if (!am) continue;
    const cn = canonicalName(raw, year, known);
    const p = players.find((x) => x.name === cn.name);
    if (!p) {
      issue({
        kind: "roster",
        sheet: "Handicaps",
        cell: addr(r, nameCol),
        message: `"${raw}" is on the Handicaps sheet but not the Master Score Sheet`,
        expected: raw,
        site: null,
        resolved: false,
        choosable: false,
      });
      continue;
    }
    p.sheetFinal = typeof cur?.v === "number" ? cur.v : null;
    p.finalCell = addr(r, curCol);
    const c0 = colIdx(am[1]);
    const c1 = colIdx(am[3]);
    for (let c = c0; c <= c1; c++) {
      const x = getCell(H, r, c);
      if (!x || x.v === undefined || x.v === null || x.v === "") continue;
      const ref = addr(r, c);
      if (c === seedCol) {
        if (typeof x.v === "number") seeds.push({ player: p.name, team: p.team, sheetSeed: x.v, expected: null, cell: ref });
        continue;
      }
      const f = x.f?.replace(/\$/g, "").replace(/\s+/g, "");
      const dm = f?.match(DIFF_RX);
      if (!dm && !f && typeof x.v === "number") {
        // Hand-typed number: work out the week from the header and the rating from a formula in the same column.
        const w = weeks.find((wk) => wk.played && wk.label === normLabel(getS(H, 4, c)));
        const round = w && rounds.find((rd) => rd.label === w.label && rd.player === p.name);
        let tpl: RegExpMatchArray | null | undefined = null;
        for (let rr = 5; rr <= Math.min(maxRow(H), 45) && !tpl; rr++) tpl = getCell(H, rr, c)?.f?.replace(/\$/g, "").replace(/\s+/g, "").match(DIFF_RX);
        if (w && round && tpl) {
          const [rating, multiplier, slope] = [Number(tpl[3]), Number(tpl[4]), Number(tpl[5])];
          multCount.set(multiplier, (multCount.get(multiplier) ?? 0) + 1);
          const dec = DECISIONS.typed(year, p.name, w.label);
          const d: PreviewDiff = { label: w.label, player: p.name, cell: ref, grossCell: round.cell, rating, multiplier, slope, extra: null, sheetValue: x.v };
          d.issueId = issue({
            kind: "diff-typed",
            sheet: "Handicaps",
            cell: ref,
            message: `${p.name} ${w.label}: differential typed as ${x.v} instead of a formula (gross ${round.siteGross} works out to ${round2(differential(round.siteGross, rating, multiplier, slope))})`,
            expected: x.v,
            site: round2(differential(round.siteGross, rating, multiplier, slope)),
            resolved: !!dec,
            decision: dec ?? undefined,
            applied: dec ? "sheet" : undefined,
            choosable: true,
          });
          diffs.push(d);
          continue;
        }
      }
      if (!dm) {
        diffBad++;
        issue({
          kind: "diff-unreadable",
          sheet: "Handicaps",
          cell: ref,
          message: `${p.name}: can't read differential ${f ? `=${f}` : `typed value ${x.v}`}`,
          expected: typeof x.v === "number" ? x.v : String(x.v),
          site: null,
          resolved: false,
          choosable: false,
        });
        continue;
      }
      const [, gcol, grow, rt, mul, sl, extraRaw] = dm;
      const gref = `${gcol}${grow}`;
      const w = weekByCol.get(colIdx(gcol));
      const rp = masterRowPlayer.get(Number(grow));
      const round = roundByCell.get(gref);
      if (!w || !round) {
        diffBad++;
        issue({
          kind: "diff-ref",
          sheet: "Handicaps",
          cell: ref,
          message: `${p.name}: differential points at ${gref}, which has no score`,
          expected: typeof x.v === "number" ? x.v : null,
          site: null,
          resolved: false,
          choosable: false,
        });
        continue;
      }
      if (rp?.name !== p.name)
        issue({
          kind: "diff-ref",
          sheet: "Handicaps",
          cell: ref,
          message: `${p.name}'s differential uses ${rp?.name ?? "?"}'s score (${gref})`,
          expected: null,
          site: null,
          resolved: false,
          choosable: false,
        });
      const rating = Number(rt);
      const multiplier = Number(mul);
      const slope = Number(sl);
      multCount.set(multiplier, (multCount.get(multiplier) ?? 0) + 1);
      const extra = extraRaw ? extraRaw : null;
      const sheetValue = typeof x.v === "number" ? x.v : Number.NaN;
      const d: PreviewDiff = { label: w.label, player: p.name, cell: ref, grossCell: gref, rating, multiplier, slope, extra, sheetValue };
      // cached value should equal the formula on the sheet's own gross
      let formulaVal = differential(round.sheetGross, rating, multiplier, slope);
      if (extra) {
        const em = extra.match(/^([+-])([\d.]+)$/);
        if (em) formulaVal += (em[1] === "-" ? -1 : 1) * Number(em[2]);
        const dec = DECISIONS.extra(year, p.name, w.label, extra);
        d.issueId = issue({
          kind: "diff-extra",
          sheet: "Handicaps",
          cell: ref,
          message: `${p.name} ${w.label}: differential has "${extra}" added to the formula`,
          expected: round2(sheetValue),
          site: round2(differential(round.siteGross, rating, multiplier, slope)),
          resolved: !!dec,
          decision: dec ?? undefined,
          applied: dec ? "recalc" : undefined,
          choosable: true,
        });
      } else if (Math.abs(formulaVal - sheetValue) > 1e-6) {
        diffBad++;
        d.issueId = issue({
          kind: "diff-value",
          sheet: "Handicaps",
          cell: ref,
          message: `${p.name} ${w.label}: cached differential doesn't match its formula`,
          expected: round2(sheetValue),
          site: round2(formulaVal),
          resolved: false,
          choosable: true,
        });
      }
      diffs.push(d);
    }
  }
  checks.push({
    name: "Weekly differentials",
    ok: diffBad === 0,
    detail: diffBad ? `${diffBad} unreadable or mismatched` : `${diffs.length} differentials match their formulas`,
  });
  const multiplier = [...multCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (year <= 2021 ? 110.5 : 113);

  // rounds that count toward handicaps but have no differential (outside AVERAGE range) are kept as rounds only.

  /* ----- Seeds ----- */
  for (const s of seeds) {
    const prev = opts.prevFinals?.[s.player];
    if (prev === undefined) {
      issue({
        kind: "seed-typed",
        sheet: "Handicaps",
        cell: s.cell,
        message: `${s.player}: seed ${s.sheetSeed} typed by hand (no ${year - 1} final on file)`,
        expected: s.sheetSeed,
        site: null,
        resolved: true,
        decision: "Kept as typed",
        applied: "sheet",
        choosable: false,
      });
      continue;
    }
    s.expected = roundSeed(prev);
    if (s.expected !== s.sheetSeed) {
      const prevSheet = opts.prevSheetFinals?.[s.player];
      const dec =
        DECISIONS.seedOverride(year, s.player) ??
        (prevSheet !== undefined && roundSeed(prevSheet) === s.sheetSeed && round2(prevSheet) !== round2(prev)
          ? `Sheet seed follows the ${year - 1} sheet final (${round2(prevSheet)}); the site's ${year - 1} final differs only because of a recorded decision — sheet seed kept`
          : null);
      s.issueId = issue({
        kind: "seed",
        sheet: "Handicaps",
        cell: s.cell,
        message: `${s.player}: seed ${s.sheetSeed}, but ${year - 1} final ${round2(prev)} rounds to ${s.expected}`,
        expected: s.sheetSeed,
        site: s.expected,
        resolved: !!dec,
        decision: dec ?? undefined,
        applied: dec ? "sheet" : undefined,
        choosable: true,
      });
    }
  }
  if (seedCol)
    for (const p of players)
      if (!seeds.some((s) => s.player === p.name))
        issue({
          kind: "no-seed",
          sheet: "Handicaps",
          cell: p.finalCell,
          message: `${p.name} has no seed — average is weeks only`,
          expected: null,
          site: null,
          resolved: true,
          decision: "Seed left blank",
          choosable: false,
        });

  /* ----- Points ----- */
  const PS = wb.Sheets[sheetName("Standings") ?? sheetName("Leaderboard") ?? ""];
  const psName = sheetName("Standings") ?? sheetName("Leaderboard") ?? "Standings";
  const points: PreviewPoints[] = [];
  const sheetTotals: ImportPreview["sheetTotals"] = [];
  if (!PS) {
    issue({
      kind: "points",
      sheet: psName,
      cell: "",
      message: "No Standings / Leaderboard sheet",
      expected: null,
      site: null,
      resolved: false,
      choosable: false,
    });
  } else {
    let hdr = 0;
    for (let r = 1; r <= 8 && !hdr; r++)
      for (let c = 1; c <= maxCol(PS); c++)
        if (/^week\s*\d+$/i.test(getS(PS, r, c))) {
          hdr = r;
          break;
        }
    const wkCols: { label: string; col: number }[] = [];
    let totCol = 0;
    for (let c = 1; c <= maxCol(PS); c++) {
      const l = getS(PS, hdr, c);
      if (/^week\s*\d+$/i.test(l)) wkCols.push({ label: normLabel(l), col: c });
      if (/^standings$/i.test(l)) totCol = c;
    }
    const tRows: { team: number; row: number }[] = [];
    for (let r = hdr + 1; r <= hdr + 12; r++) {
      const m = getS(PS, r, 2).match(TEAM_RX);
      if (m) tRows.push({ team: Number(m[1]), row: r });
    }
    for (const t of tRows) {
      if (totCol) sheetTotals.push({ team: t.team, w: getN(PS, t.row, totCol), l: getN(PS, t.row, totCol + 1) });
      for (const wc of wkCols) {
        const w = getN(PS, t.row, wc.col);
        const l = getN(PS, t.row, wc.col + 1);
        if (w === null && l === null) continue;
        const pt: PreviewPoints = { label: wc.label, team: t.team, sheetW: w ?? 0, sheetL: l ?? 0, siteW: w ?? 0, siteL: l ?? 0, cell: addr(t.row, wc.col) };
        const dec = DECISIONS.points(year, wc.label, t.team);
        if (dec) {
          pt.siteW = dec.w;
          pt.siteL = dec.l;
          pt.issueId = issue({
            kind: "points",
            sheet: psName,
            cell: pt.cell,
            message: `${wc.label} Team ${t.team}: ${pt.sheetW}–${pt.sheetL} on the sheet`,
            expected: `${pt.sheetW}–${pt.sheetL}`,
            site: `${dec.w}–${dec.l}`,
            resolved: true,
            decision: dec.note,
            applied: "recalc",
            choosable: true,
          });
        }
        points.push(pt);
      }
    }
  }

  /* ----- Schedule ----- */
  const MU = wb.Sheets[sheetName("Weekly Match-Ups") ?? ""];
  const schedule: ImportPreview["schedule"] = [];
  if (MU) {
    let hdr = 0;
    for (let r = 1; r <= 14 && !hdr; r++)
      for (let c = 1; c <= maxCol(MU); c++)
        if (/^week\s*\d+$/i.test(getS(MU, r, c))) {
          hdr = r;
          break;
        }
    for (let c = 1; c <= maxCol(MU); c++) {
      const l = getS(MU, hdr, c);
      if (!/^week\s*\d+$/i.test(l)) continue;
      const pairs: [number, number][] = [];
      for (let r = hdr + 1; r <= hdr + 3; r++) {
        const s = getS(MU, r, c);
        const nums = (s.match(/\d+/g) ?? []).map(Number);
        if (nums.length === 2) pairs.push([nums[0], nums[1]]);
        else if (s)
          issue({
            kind: "schedule",
            sheet: "Weekly Match-Ups",
            cell: addr(r, c),
            message: `Can't read matchup "${s}"`,
            expected: s,
            site: null,
            resolved: false,
            choosable: false,
          });
      }
      schedule.push({ label: normLabel(l), pairs });
    }
  } else
    issue({
      kind: "schedule",
      sheet: "Weekly Match-Ups",
      cell: "",
      message: "No Weekly Match-Ups sheet",
      expected: null,
      site: null,
      resolved: false,
      choosable: false,
    });

  /* ----- Legacy scorecards: report against the course table ----- */
  const SC = wb.Sheets[sheetName("Scorecards") ?? ""];
  const courseDef = COURSES.find((c) => c.name === course);
  if (layout === "legacy" && SC && courseDef) {
    for (const r0 of [2, 21, 40]) {
      const nineName = getS(SC, r0, 25);
      const nine = courseDef.nines.find((n) => n.name.toLowerCase() === nineName.toLowerCase());
      if (!nine) continue;
      for (let h = 0; h < 9; h++) {
        const c = 6 + h * 2;
        const par = getN(SC, r0 + 1, c);
        const hc = getN(SC, r0 + 2, c);
        if (par !== null && par !== nine.pars[h])
          issue({
            kind: "course",
            sheet: "Scorecards",
            cell: addr(r0 + 1, c),
            message: `${nineName} hole ${h + 1} par shows ${par}`,
            expected: par,
            site: nine.pars[h],
            resolved: true,
            decision: `Course table used (par ${nine.pars[h]})`,
            choosable: false,
          });
        if (hc !== null && hc !== nine.hcps[h])
          issue({
            kind: "course",
            sheet: "Scorecards",
            cell: addr(r0 + 2, c),
            message: `${nineName} hole ${h + 1} handicap shows ${hc}`,
            expected: hc,
            site: nine.hcps[h],
            resolved: true,
            decision: `Course table used (${nine.hcps[h]})`,
            choosable: false,
          });
      }
    }
  }

  /* ----- Points / schedule checks ----- */
  const regPlayed = weeks.filter((w) => w.kind === "regular" && w.played);
  const ptLabels = [...new Set(points.map((p) => p.label))];
  let wl22 = 0;
  let pair22 = 0;
  let schedBad = 0;
  const teamNums = teams.map((t) => t.number);
  for (const label of ptLabels) {
    for (const p of points.filter((x) => x.label === label)) {
      if (p.siteW + p.siteL !== 22) {
        wl22++;
        if (!p.issueId)
          p.issueId = issue({
            kind: "points",
            sheet: psName,
            cell: p.cell,
            message: `${label} Team ${p.team}: ${p.sheetW}–${p.sheetL} doesn't add to 22`,
            expected: `${p.sheetW}–${p.sheetL}`,
            site: null,
            resolved: false,
            decision: undefined,
            choosable: false,
          });
      }
    }
    const sch = schedule.find((s) => s.label === label);
    if (!sch) {
      schedBad++;
      issue({
        kind: "schedule",
        sheet: "Weekly Match-Ups",
        cell: "",
        message: `${label} has points but no matchups`,
        expected: null,
        site: null,
        resolved: false,
        choosable: false,
      });
      continue;
    }
    for (const [a, b] of sch.pairs) {
      const pa = points.find((x) => x.label === label && x.team === a);
      const pb = points.find((x) => x.label === label && x.team === b);
      if (!pa || !pb) continue;
      if (pa.siteW + pb.siteW !== 22 || pa.siteW !== pb.siteL) {
        pair22++;
        if (!pa.issueId && !pb.issueId)
          issue({
            kind: "points",
            sheet: psName,
            cell: pa.cell,
            message: `${label}: Team ${a} ${pa.sheetW} + Team ${b} ${pb.sheetW} ≠ 22`,
            expected: pa.sheetW + pb.sheetW,
            site: 22,
            resolved: false,
            choosable: false,
          });
      }
    }
  }
  for (const s of schedule) {
    if (!ptLabels.includes(s.label)) continue;
    const seen = s.pairs.flat();
    if (s.pairs.length !== teamNums.length / 2 || new Set(seen).size !== seen.length || !teamNums.every((t) => seen.includes(t))) {
      schedBad++;
      issue({
        kind: "schedule",
        sheet: "Weekly Match-Ups",
        cell: "",
        message: `${s.label}: matchups don't cover every team once`,
        expected: JSON.stringify(s.pairs),
        site: null,
        resolved: false,
        choosable: false,
      });
    }
  }
  for (const w of regPlayed)
    if (!ptLabels.includes(w.label))
      issue({
        kind: "points",
        sheet: psName,
        cell: "",
        message: `${w.label} has scores but no points`,
        expected: null,
        site: null,
        resolved: true,
        decision: "Scores kept for handicaps; no match result",
        choosable: false,
      });
  checks.push({ name: "Weekly points (W+L = 22)", ok: wl22 === 0, detail: wl22 ? `${wl22} team-weeks off` : `${ptLabels.length} weeks` });
  checks.push({ name: "Scheduled pairs add to 22", ok: pair22 === 0, detail: pair22 ? `${pair22} pairs off` : "every pair adds to 22" });
  checks.push({ name: "Schedule: 3 matchups, every team once", ok: schedBad === 0, detail: schedBad ? `${schedBad} weeks off` : `${schedule.length} weeks` });

  const preview: ImportPreview = {
    fileName,
    year,
    layout,
    title,
    course,
    multiplier,
    weeks,
    teams,
    players,
    rounds,
    diffs,
    seeds,
    seedYear,
    points,
    schedule,
    sheetTotals,
    issues,
    checks,
    summary: undefined as unknown as ResolvedImport,
  };

  /* ----- Finals: compare site vs sheet using default choices ----- */
  const prelim = resolveImport(preview, {}, { allowMissing: true });
  let finalBad = 0;
  for (const f of prelim.finals) {
    if (f.sheet === null) continue;
    if (round2(f.final) === round2(f.sheet)) continue;
    const p = players.find((x) => x.name === f.player)!;
    const causes = issues.filter(
      (i) => i.choosable && (i.message.startsWith(`${f.player} `) || i.message.startsWith(`${f.player}:`) || i.message.startsWith(`${f.player}'s`)),
    );
    const open = causes.filter((c) => !c.resolved);
    if (open.length)
      issue({
        kind: "final",
        sheet: "Handicaps",
        cell: p.finalCell,
        message: `${f.player} final handicap — follows your choice on ${open.map((c) => c.id).join(", ")}`,
        expected: round2(f.sheet),
        site: round2(f.final),
        resolved: true,
        decision: `Keep sheet on ${open.map((c) => c.id).join(", ")} to match the sheet`,
        choosable: false,
      });
    else if (causes.length)
      issue({
        kind: "final",
        sheet: "Handicaps",
        cell: p.finalCell,
        message: `${f.player} final handicap`,
        expected: round2(f.sheet),
        site: round2(f.final),
        resolved: true,
        decision: `Recalculated by decision (${causes.map((c) => c.id).join(", ")})`,
        applied: "recalc",
        choosable: false,
      });
    else {
      finalBad++;
      issue({
        kind: "final",
        sheet: "Handicaps",
        cell: p.finalCell,
        message: `${f.player} final handicap doesn't match`,
        expected: round2(f.sheet),
        site: round2(f.final),
        resolved: false,
        choosable: true,
      });
    }
  }
  checks.push({
    name: "Player handicaps match the sheet",
    ok: finalBad === 0,
    detail: finalBad ? `${finalBad} unexplained` : "all match (or differ by decision)",
  });

  const totBad = sheetTotals.filter((t) => {
    const s = prelim.standings.find((x) => x.team === t.team);
    const sheetW = points.filter((p) => p.team === t.team).reduce((a, p) => a + p.sheetW, 0);
    return !s || t.w !== sheetW;
  }).length;
  checks.push({ name: "Standings totals = sum of weeks", ok: totBad === 0, detail: totBad ? `${totBad} teams off` : "match" });

  preview.summary = resolveImport(preview, {}, { allowMissing: true });
  return preview;
}

/* ---------------- Resolve (apply choices) ---------------- */

export function resolveImport(p: ImportPreview, choices: Record<string, Choice>, opts: { allowMissing?: boolean } = {}): ResolvedImport {
  const missing: string[] = [];
  const pick = (id: string | undefined): Choice => {
    if (!id) return "recalc";
    const iss = p.issues.find((i) => i.id === id);
    const c = choices[id] ?? iss?.applied;
    if (c) return c;
    if (iss && !iss.resolved && iss.choosable && !missing.includes(id)) missing.push(id);
    return "recalc";
  };
  for (const i of p.issues) if (!i.resolved && i.choosable && !choices[i.id] && !missing.includes(i.id)) missing.push(i.id);

  const rounds = p.rounds.map((r) => ({ label: r.label, player: r.player, team: r.team, gross: pick(r.issueId) === "sheet" ? r.sheetGross : r.siteGross }));
  const grossOf = (label: string, player: string) => rounds.find((r) => r.label === label && r.player === player)?.gross;

  const diffs: ResolvedImport["diffs"] = p.diffs.map((d) => {
    const gross = grossOf(d.label, d.player) ?? 0;
    const useSheet = pick(d.issueId) === "sheet";
    const value = useSheet ? d.sheetValue : differential(gross, d.rating, d.multiplier, d.slope);
    const iss = p.issues.find((i) => i.id === d.issueId);
    const grossIss = p.rounds.find((r) => r.label === d.label && r.player === d.player)?.issueId;
    const gi = p.issues.find((i) => i.id === grossIss);
    const note = [iss && (useSheet ? `Sheet value kept: ${iss.message}` : (iss.decision ?? `Recalculated: ${iss.message}`)), gi && (gi.decision ?? gi.message)]
      .filter(Boolean)
      .join(" · ");
    return {
      label: d.label,
      player: d.player,
      gross,
      value,
      rating: d.rating,
      multiplier: d.multiplier,
      slope: d.slope,
      source: useSheet ? "sheet" : "calculated",
      note: note || null,
    };
  });

  const seeds: ResolvedImport["seeds"] = p.players.map((pl) => {
    const s = p.seeds.find((x) => x.player === pl.name);
    if (!s) return { player: pl.name, team: pl.team, seed: null, override: false };
    if (!s.issueId) return { player: pl.name, team: pl.team, seed: s.sheetSeed, override: false };
    return pick(s.issueId) === "sheet"
      ? { player: pl.name, team: pl.team, seed: s.sheetSeed, override: true }
      : { player: pl.name, team: pl.team, seed: s.expected, override: false };
  });

  const finals: ResolvedImport["finals"] = p.players.map((pl) => {
    const seed = seeds.find((s) => s.player === pl.name)?.seed ?? null;
    const calc =
      currentHandicap(
        seed,
        diffs.filter((d) => d.player === pl.name).map((d) => d.value),
      ) ??
      pl.sheetFinal ??
      0;
    const fi = p.issues.find((i) => i.kind === "final" && i.cell === pl.finalCell && !i.resolved);
    if (fi && pick(fi.id) === "sheet" && pl.sheetFinal !== null)
      return { player: pl.name, team: pl.team, final: pl.sheetFinal, sheet: pl.sheetFinal, source: "sheet" };
    return { player: pl.name, team: pl.team, final: calc, sheet: pl.sheetFinal, source: "calculated" };
  });

  const matches: ResolvedImport["matches"] = [];
  for (const s of p.schedule) {
    for (const [home, away] of s.pairs) {
      const ph = p.points.find((x) => x.label === s.label && x.team === home);
      const pa = p.points.find((x) => x.label === s.label && x.team === away);
      if (!ph || !pa) continue;
      const v = (x: PreviewPoints) => (pick(x.issueId) === "sheet" ? x.sheetW : x.siteW);
      matches.push({ label: s.label, home, away, pointsHome: v(ph), pointsAway: v(pa) });
    }
  }
  const teamNums = p.teams.map((t) => t.number);
  const st = computeStandings(
    teamNums,
    matches.map((m) => ({ homeTeamId: m.home, awayTeamId: m.away, pointsHome: m.pointsHome, pointsAway: m.pointsAway })),
  );
  const standings = st.map((s) => ({ team: s.teamId, w: s.pointsFor, l: s.pointsAgainst, rank: s.rank }));

  if (missing.length && !opts.allowMissing) throw new Error(`Choose keep sheet or recalculate for: ${missing.join(", ")}`);
  return { rounds, diffs, seeds, finals, matches, standings, missing };
}

/** 2022-style summary: final handicaps for the previous year read from a modern sheet's seed column. */
export function summaryFromSeeds(p: ImportPreview): { year: number; finals: { player: string; final: number }[] } | null {
  if (!p.seedYear) return null;
  return { year: p.seedYear, finals: p.seeds.map((s) => ({ player: s.player, final: s.sheetSeed })) };
}
