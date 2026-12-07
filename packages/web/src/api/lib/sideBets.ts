/**
 * Skins and Low Team: official (from signed scores, week by week with carryovers) and the live projection.
 * Prepaid seasons fund both regular-season pots from the roster, not the scorecards.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import { runBatch } from "./batch";
import { computeLowTeam, computeSkins, type LowTeamEntry, type LowTeamResult, playerStrokesOnHole, roundedHcp, round2, type SkinsResult } from "./scoring";

import { closeoutPot, prepaidSideBets, sideBetBuyInPerPlayer, splitPot, type Closeout } from "./sideBetRules";

async function loadBets(seasonId: number) {
  const weekIds = db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId));
  const matchIds = db.select({ id: s.matches.id }).from(s.matches).where(inArray(s.matches.weekId, weekIds));
  const teamIds = db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  const [season, weeks, matches, scores, cards, wps, tps, nineHoles, results] = await db.batch([
    db.select().from(s.seasons).where(eq(s.seasons.id, seasonId)),
    db.select().from(s.weeks).where(eq(s.weeks.seasonId, seasonId)).orderBy(asc(s.weeks.seq)),
    db.select().from(s.matches).where(inArray(s.matches.weekId, weekIds)),
    db.select().from(s.scores).where(inArray(s.scores.matchId, matchIds)),
    db.select().from(s.cardScores).where(inArray(s.cardScores.matchId, matchIds)),
    db.select().from(s.weekParticipants).where(inArray(s.weekParticipants.weekId, weekIds)),
    db
      .select({ teamId: s.seasonTeamPlayers.seasonTeamId, playerId: s.seasonTeamPlayers.playerId, name: s.players.name })
      .from(s.seasonTeamPlayers)
      .innerJoin(s.players, eq(s.players.id, s.seasonTeamPlayers.playerId))
      .where(inArray(s.seasonTeamPlayers.seasonTeamId, teamIds)),
    db
      .select({ nineId: s.holes.nineId, number: s.holes.number, hcp: s.holes.hcp })
      .from(s.holes)
      .innerJoin(s.courseNines, eq(s.courseNines.id, s.holes.nineId)),
    db.select().from(s.sideBetResults).where(inArray(s.sideBetResults.weekId, weekIds)),
  ]);
  return { season: season[0], weeks, matches, scores, cards, wps, tps, nineHoles, results };
}
type Bets = Awaited<ReturnType<typeof loadBets>>;

interface BetPlayer {
  key: string;
  name: string;
  teamId: number;
  hcp: number;
  gross: (number | null)[];
  inSkins: boolean;
  inLowMan: boolean;
}

function betWeek(b: Bets, w: { kind: string }) {
  return prepaidSideBets(b.season) ? w.kind === "regular" : w.kind !== "playoff";
}

function rosterSize(b: Bets) {
  return new Set(b.tps.map((t) => t.playerId)).size;
}

function fundedPlayers(b: Bets) {
  return prepaidSideBets(b.season) ? rosterSize(b) : undefined;
}

function betsOver(b: Bets) {
  const weeks = b.weeks.filter((w) => w.kind === "regular");
  return (
    b.season.status === "playoffs" ||
    b.season.status === "complete" ||
    b.weeks.some((w) => w.kind === "playoff" && w.status !== "scheduled") ||
    (prepaidSideBets(b.season) && weeks.length > 0 && weeks.every((w) => w.status === "final" || w.status === "skipped"))
  );
}

function holeHcps(b: Bets, nineId: number | null) {
  const hs = b.nineHoles.filter((h) => h.nineId === nineId).sort((a, c) => a.number - c.number);
  return hs.length === 9 ? hs.map((h) => h.hcp) : [1, 2, 3, 4, 5, 6, 7, 8, 9];
}

/** Players in one week's live matches, with gross from official scores or (projection) their own team's card. */
function weekPlayers(b: Bets, weekId: number, mode: "official" | "cards"): BetPlayer[] {
  const out: BetPlayer[] = [];
  const prepaid = prepaidSideBets(b.season);
  for (const m of b.matches.filter((x) => x.weekId === weekId && x.source === "live" && x.frozenHcps)) {
    const frozen: Record<string, number> = JSON.parse(m.frozenHcps!);
    for (const [key, hcp] of Object.entries(frozen)) {
      let name = "?";
      let teamId = 0;
      let inSkins = true;
      let inLowMan = true;
      const id = Number(key.slice(1));
      if (key.startsWith("p")) {
        const tp = b.tps.find((t) => t.playerId === id && (t.teamId === m.homeTeamId || t.teamId === m.awayTeamId));
        name = tp?.name ?? "?";
        teamId = tp?.teamId ?? 0;
        const f = b.wps.find((w) => w.weekId === weekId && w.playerId === id && !w.subName);
        if (prepaid) inSkins = inLowMan = !!tp;
        else if (f) ({ inSkins, inLowMan } = f);
      } else {
        const w = b.wps.find((x) => x.id === id);
        name = w?.subName ?? "Sub";
        teamId = w?.teamId ?? 0;
        inSkins = !prepaid && (w?.inSkins ?? false);
        inLowMan = !prepaid && (w?.inLowMan ?? false);
      }
      const gross: (number | null)[] = Array(9).fill(null);
      const rows =
        mode === "official"
          ? b.scores.filter((r) => r.matchId === m.id && r.participant === key)
          : b.cards.filter((r) => r.matchId === m.id && r.cardTeamId === teamId && r.participant === key);
      for (const r of rows) if (r.hole >= 1 && r.hole <= 9) gross[r.hole - 1] = r.gross;
      out.push({ key, name, teamId, hcp: roundedHcp(hcp), gross, inSkins, inLowMan });
    }
  }
  return out;
}

export interface WeekBets {
  weekId: number;
  skins: SkinsResult;
  lowman: LowTeamResult;
  players: { key: string; name: string; hcp: number; thru: number; inSkins: boolean; inLowMan: boolean }[];
}

function weekSkins(b: Bets, nineId: number | null, ps: BetPlayer[], carryIn: number) {
  return computeSkins(
    ps.filter((p) => p.inSkins).map((p) => ({ key: p.key, name: p.name, hcp: p.hcp, gross: p.gross.map((g) => g ?? 0) })),
    holeHcps(b, nineId),
    b.season.skinsPerHole,
    carryIn,
    fundedPlayers(b),
  );
}

/** Hole-by-hole skins working (gross, strokes, net per player per hole) so members can check the result. */
export interface SkinsBreakdown {
  holeHcps: number[];
  perHole: number;
  entrants: number;
  fundedPlayers: number | null;
  paid: number;
  closeoutIn: number;
  closeoutOut: number;
  carryIn: number;
  pot: number;
  skinsWon: number;
  perSkin: number;
  carryover: number;
  holes: SkinsResult["holes"];
  players: { key: string; name: string; hcp: number; inSkins: boolean; gross: (number | null)[]; strokes: number[]; net: (number | null)[] }[];
  /** recomputed winners match the settled result (always true for the projection) */
  matches: boolean;
}

function skinsBreakdown(
  b: Bets,
  nineId: number | null,
  ps: BetPlayer[],
  skins: SkinsResult,
  settled?: { winners: SkinsResult["winners"]; pot: number; closeoutIn: number; closeoutOut: number },
) {
  const hh = holeHcps(b, nineId);
  const sig = (ws: { key: string; hole: number }[]) =>
    ws
      .map((w) => `${w.key}@${w.hole}`)
      .sort()
      .join(",");
  const out: SkinsBreakdown = {
    holeHcps: hh,
    perHole: b.season.skinsPerHole,
    entrants: ps.filter((p) => p.inSkins).length,
    fundedPlayers: fundedPlayers(b) ?? null,
    paid: round2(skins.winners.reduce((sum, w) => sum + w.amount, 0)),
    closeoutIn: settled?.closeoutIn ?? 0,
    closeoutOut: settled?.closeoutOut ?? 0,
    carryIn: round2(skins.carryIn - (settled?.closeoutIn ?? 0)),
    pot: skins.pot,
    skinsWon: skins.winners.length,
    perSkin: skins.perSkin,
    carryover: round2(skins.carryover - (settled?.closeoutOut ?? 0)),
    holes: skins.holes,
    players: ps.map((p) => {
      const strokes = hh.map((h) => playerStrokesOnHole(p.hcp, h));
      return {
        key: p.key,
        name: p.name,
        hcp: p.hcp,
        inSkins: p.inSkins,
        gross: p.gross,
        strokes,
        net: p.gross.map((g, i) => (g !== null && g > 0 ? g - strokes[i] : null)),
      };
    }),
    matches: !settled || (sig(settled.winners) === sig(skins.winners) && Math.abs(settled.pot - skins.pot) < 0.005),
  };
  return out;
}

function computeWeek(b: Bets, weekId: number, nineId: number | null, ps: BetPlayer[], carry: { skins: number; lowman: number }): WeekBets {
  const skins = weekSkins(b, nineId, ps, carry.skins);
  const teams: LowTeamEntry[] = [];
  for (const m of b.matches.filter((x) => x.weekId === weekId && x.source === "live" && x.frozenHcps)) {
    for (const [teamId, hcp] of [
      [m.homeTeamId, m.homeTeamHcp],
      [m.awayTeamId, m.awayTeamHcp],
    ] as const) {
      const tp = ps.filter((p) => p.teamId === teamId);
      if (!tp.length) continue;
      const complete = tp.every((p) => p.gross.every((g) => g !== null && g > 0));
      const gross = complete ? tp.reduce((a, p) => a + p.gross.reduce<number>((x, g) => x + (g ?? 0), 0), 0) : null;
      teams.push({
        teamId,
        name: tp.map((p) => p.name).join(" & "),
        players: tp.map((p) => ({ key: p.key, name: p.name, in: p.inLowMan })),
        gross,
        hcp: hcp ?? 0,
        net: gross === null ? null : gross - (hcp ?? 0),
        complete,
      });
    }
  }
  const lowman = computeLowTeam(teams, b.season.lowManBuyIn, carry.lowman, fundedPlayers(b));
  return {
    weekId,
    skins,
    lowman,
    players: ps.map((p) => ({
      key: p.key,
      name: p.name,
      hcp: p.hcp,
      thru: p.gross.filter((g) => g !== null).length,
      inSkins: p.inSkins,
      inLowMan: p.inLowMan,
    })),
  };
}

/** Official side bets for every final week with live scores, chaining carryovers in week order. */
function officialChain(b: Bets) {
  const out: WeekBets[] = [];
  const carry = { skins: 0, lowman: 0 };
  for (const w of b.weeks) {
    if (!betWeek(b, w)) continue;
    if (prepaidSideBets(b.season) && w.status === "skipped") {
      const res = computeWeek(b, w.id, w.nineId, [], carry);
      carry.skins = res.skins.carryover;
      carry.lowman = res.lowman.carryover;
      out.push(res);
      continue;
    }
    if (w.status !== "final") continue;
    const ms = b.matches.filter((m) => m.weekId === w.id && m.source === "live");
    if (!ms.length || ms.some((m) => m.status !== "signed")) continue;
    const res = computeWeek(b, w.id, w.nineId, weekPlayers(b, w.id, "official"), carry);
    carry.skins = res.skins.carryover;
    carry.lowman = res.lowman.carryover;
    out.push(res);
  }
  const closeout: Record<"skins" | "lowman", Closeout | null> = { skins: null, lowman: null };
  if (prepaidSideBets(b.season) && betsOver(b)) {
    closeout.skins = closeoutPot(
      out,
      (w) => w.weekId,
      (w) => w.skins,
      ({ skins }, amount) => {
        skins.pot = round2(skins.pot + amount);
        skins.perSkin = round2(skins.pot / skins.winners.length);
        const shares = splitPot(skins.pot, skins.winners.length);
        skins.winners.forEach((w, i) => {
          w.amount = shares[i];
        });
      },
    );
    closeout.lowman = closeoutPot(
      out,
      (w) => w.weekId,
      (w) => w.lowman,
      ({ lowman }, amount) => {
        const winner = lowman.winner!;
        lowman.pot = winner.amount = round2(lowman.pot + amount);
        const shares = splitPot(lowman.pot, winner.players.length);
        winner.players.forEach((w, i) => {
          w.amount = shares[i];
        });
      },
    );
  }
  return { weeks: out, closeout };
}

/** Recompute and store side-bet results for the whole season (called on week finalize and corrections). */
export async function recomputeSideBets(seasonId: number) {
  const b = await loadBets(seasonId);
  const { weeks, closeout } = officialChain(b);
  const ops = [];
  const allWeekIds = b.weeks.map((w) => w.id);
  if (allWeekIds.length) ops.push(db.delete(s.sideBetResults).where(inArray(s.sideBetResults.weekId, allWeekIds)));
  for (const r of weeks) {
    const transfer = (x: Closeout | null) => ({
      closeoutIn: x?.winnerWeekId === r.weekId ? x.amount : 0,
      closeoutOut: x?.finalWeekId === r.weekId ? x.amount : 0,
    });
    ops.push(
      db.insert(s.sideBetResults).values([
        {
          weekId: r.weekId,
          type: "skins",
          winners: JSON.stringify(r.skins.winners),
          pot: r.skins.pot,
          carryIn: r.skins.carryIn,
          carryover: r.skins.carryover,
          detail: JSON.stringify({ perSkin: r.skins.perSkin, holes: r.skins.holes, players: r.players, ...transfer(closeout.skins) }),
        },
        {
          weekId: r.weekId,
          type: "lowman",
          // one entry per paid-in player on the winning team so the money board credits each
          winners: JSON.stringify(r.lowman.winner ? r.lowman.winner.players : []),
          pot: r.lowman.pot,
          carryIn: r.lowman.carryIn,
          carryover: r.lowman.carryover,
          detail: JSON.stringify({
            low: r.lowman.low,
            tied: r.lowman.tied,
            team: r.lowman.winner ? { name: r.lowman.winner.name, net: r.lowman.winner.net } : null,
            teams: r.lowman.teams,
            ...transfer(closeout.lowman),
          }),
        },
      ]),
    );
  }
  await runBatch(ops);
  return weeks;
}

/**
 * True when the stored results are exactly what the signed scores produce (same weeks, pots, carries, winners).
 * Catches a finalize whose recompute never landed (e.g. the server stopped mid-request), which would
 * otherwise leave that week unpaid forever.
 */
function storedUpToDate(b: Bets) {
  const { weeks } = officialChain(b);
  const seasonWeeks = new Set(b.weeks.map((w) => w.id));
  const stored = b.results.filter((r) => seasonWeeks.has(r.weekId));
  if (stored.length !== weeks.length * 2) return false;
  return weeks.every((w) => {
    const sk = stored.find((r) => r.weekId === w.weekId && r.type === "skins");
    const lm = stored.find((r) => r.weekId === w.weekId && r.type === "lowman");
    if (!sk || !lm) return false;
    const same = (r: typeof sk, pot: number, carryIn: number, carryover: number, winners: unknown) =>
      r.pot === pot && r.carryIn === carryIn && r.carryover === carryover && r.winners === JSON.stringify(winners);
    return (
      same(sk, w.skins.pot, w.skins.carryIn, w.skins.carryover, w.skins.winners) &&
      same(lm, w.lowman.pot, w.lowman.carryIn, w.lowman.carryover, w.lowman.winner ? w.lowman.winner.players : [])
    );
  });
}

/** Everything the members-only side-bets page needs: stored weekly results, money board, live projection. */
export async function sideBetsView(seasonId: number) {
  let b = await loadBets(seasonId);
  if (!storedUpToDate(b)) {
    console.warn(`[sideBets] season ${seasonId}: stored results out of date, recomputing`);
    await recomputeSideBets(seasonId);
    b = await loadBets(seasonId);
  }
  const weekOf = new Map(b.weeks.map((w) => [w.id, w]));
  const stored = b.results.filter((r) => weekOf.has(r.weekId)).sort((x, y) => weekOf.get(x.weekId)!.seq - weekOf.get(y.weekId)!.seq);
  const weeks = [...new Set(stored.map((r) => r.weekId))].map((weekId) => {
    const w = weekOf.get(weekId)!;
    const sk = stored.find((r) => r.weekId === weekId && r.type === "skins");
    const lm = stored.find((r) => r.weekId === weekId && r.type === "lowman");
    const parse = (r: typeof sk) =>
      r ? { winners: JSON.parse(r.winners), pot: r.pot, carryIn: r.carryIn, carryover: r.carryover, detail: r.detail ? JSON.parse(r.detail) : null } : null;
    const skins = parse(sk);
    const ps = weekPlayers(b, weekId, "official");
    const closeoutIn = Number(skins?.detail?.closeoutIn ?? 0);
    const closeoutOut = Number(skins?.detail?.closeoutOut ?? 0);
    const breakdown =
      skins && (ps.length || prepaidSideBets(b.season))
        ? skinsBreakdown(b, w.nineId, ps, weekSkins(b, w.nineId, ps, round2(skins.carryIn + closeoutIn)), { ...skins, closeoutIn, closeoutOut })
        : null;
    return { weekId, label: w.label, date: w.date, skipped: w.status === "skipped", skins, lowman: parse(lm), breakdown };
  });
  const money = new Map<string, { key: string; name: string; skins: number; lowman: number; skinsWon: number; total: number }>();
  for (const w of weeks) {
    for (const [type, r] of [
      ["skins", w.skins],
      ["lowman", w.lowman],
    ] as const) {
      for (const win of (r?.winners ?? []) as { key: string; name: string; amount: number }[]) {
        const row = money.get(win.key) ?? { key: win.key, name: win.name, skins: 0, lowman: 0, skinsWon: 0, total: 0 };
        if (type === "skins") {
          row.skins += win.amount;
          row.skinsWon++;
        } else row.lowman += win.amount;
        row.total = Math.round((row.skins + row.lowman) * 100) / 100;
        money.set(win.key, row);
      }
    }
  }
  const last = weeks[weeks.length - 1];
  const carry = { skins: last?.skins?.carryover ?? 0, lowman: last?.lowman?.carryover ?? 0 };
  const over = betsOver(b);
  const live = !over && b.weeks.find((w) => w.status === "live" && betWeek(b, w));
  let projection: (WeekBets & { label: string; breakdown: SkinsBreakdown }) | null = null;
  if (live) {
    const ps = weekPlayers(b, live.id, "cards");
    if (ps.length) {
      const wk = computeWeek(b, live.id, live.nineId, ps, carry);
      projection = { ...wk, label: live.label, breakdown: skinsBreakdown(b, live.nineId, ps, wk.skins) };
    }
  }
  const prepaid = prepaidSideBets(b.season);
  const buyInPerPlayer = sideBetBuyInPerPlayer(b.season);
  return {
    over,
    prepay: prepaid ? { perPlayer: buyInPerPlayer, total: round2(buyInPerPlayer * rosterSize(b)) } : null,
    perHole: b.season.skinsPerHole,
    buyIn: b.season.lowManBuyIn,
    weeks: weeks.reverse(),
    carry,
    money: [...money.values()].sort((a, c) => c.total - a.total),
    projection,
  };
}
