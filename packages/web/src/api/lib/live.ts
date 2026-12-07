/**
 * Match-night mutations: start, stroke picks, card entry, sign-off, finalize, commissioner corrections.
 */
import { ORPCError } from "@orpc/server";
import type { BatchItem } from "drizzle-orm/batch";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../database";
import * as s from "../database/schema";
import type { Viewer } from "./auth";
import { requirePlayerPin } from "./auth";
import { runBatch } from "./batch";
import {
  allParts,
  compare,
  derivedStatus,
  grid,
  loadMatchCtx,
  type MatchCtx,
  onTeam,
  partKeys,
  playerTeamInMatch,
  projectHandicaps,
  scoreFromGrid,
  strokesByHole,
} from "./liveCore";
import { differential, matchStrokes, validateStrokePicks } from "./scoring";
import { tallySeasonPlayoffs } from "./playoffAdmin";
import { recomputeSideBets } from "./sideBets";

const bad = (message: string) => new ORPCError("BAD_REQUEST", { message });
const forbidden = (message: string) => new ORPCError("FORBIDDEN", { message });

/** Which team card(s) may this viewer write? */
function writableTeam(c: MatchCtx, viewer: Viewer, cardTeamId: number) {
  if (viewer.kind === "admin") return;
  if (viewer.kind !== "player") throw new ORPCError("UNAUTHORIZED", { message: "Sign in with your player PIN" });
  const mine = playerTeamInMatch(c, viewer.playerId);
  if (mine === null) throw forbidden("You're not playing in this match");
  if (mine !== cardTeamId) throw forbidden("You can only keep your own team's card");
}

function requireInMatch(c: MatchCtx, viewer: Viewer) {
  if (viewer.kind === "admin") return;
  if (viewer.kind !== "player" || playerTeamInMatch(c, viewer.playerId) === null) throw forbidden("Only the players in this match can do that");
}

/* ---------------- Start ---------------- */

export async function startMatch(matchId: number, viewer: Viewer) {
  const c = await loadMatchCtx(matchId);
  requireInMatch(c, viewer);
  if (c.match.status !== "scheduled") return c.match.status;
  // a week the commissioner settled without a card can still get one later — the commissioner starts it and types it in
  // (even after the season is marked complete); once it's signed the card's result decides the round
  const lateCard = c.week.status === "decided" && viewer.kind === "admin";
  if (c.week.status === "decided" && !lateCard) throw bad("The commissioner picked the winner — no card was entered");
  if (c.season.status !== "active" && c.season.status !== "playoffs" && !(lateCard && c.season.status === "complete"))
    throw bad("The season hasn't been started by the commissioner yet");
  if (c.week.status === "rainout" || c.week.status === "skipped") throw bad("This week was rained out");
  if (!c.week.nineId || !c.nine) throw bad("Commissioner hasn't picked the nine for this week yet");
  const pr = await projectHandicaps(c);
  if (pr.missing.length) throw bad(`${pr.missing[0]} has no handicap — the commissioner needs to set a seed`);
  if (c.home.parts.length !== 2 || c.away.parts.length !== 2 || pr.homeTeamHcp === null || pr.awayTeamHcp === null) throw bad("Each team needs two players");
  const frozen = pr.hcps;
  const hh = pr.homeTeamHcp;
  const ah = pr.awayTeamHcp;
  const st = matchStrokes(hh, ah);
  const res = await db
    .update(s.matches)
    .set({
      frozenHcps: JSON.stringify(frozen),
      homeTeamHcp: hh,
      awayTeamHcp: ah,
      strokes: st.strokes,
      receivingTeamId: st.receiving === "home" ? c.home.id : st.receiving === "away" ? c.away.id : null,
      strokesPicked: st.strokes === 0,
      status: "in_progress",
      startedAt: new Date(),
    })
    .where(and(eq(s.matches.id, matchId), eq(s.matches.status, "scheduled")))
    .returning({ id: s.matches.id });
  if (res.length && (c.week.status === "scheduled" || c.week.status === "decided"))
    await db.update(s.weeks).set({ status: "live" }).where(eq(s.weeks.id, c.week.id));
  return "in_progress";
}

/* ---------------- Reset (before any scores) ---------------- */

/** Put a started match back to "Not started" so handicaps re-lock and strokes get re-picked. Only while both cards are empty. */
export async function resetMatch(matchId: number, viewer: Viewer) {
  const c = await loadMatchCtx(matchId);
  requireInMatch(c, viewer);
  if (c.match.status === "scheduled") return "scheduled";
  if (c.match.status === "signed") throw bad("This match is signed");
  if (c.cards.length) throw bad("Scores have already been entered — ask the commissioner");
  const res = await db
    .update(s.matches)
    .set({
      frozenHcps: null,
      homeTeamHcp: null,
      awayTeamHcp: null,
      strokes: null,
      receivingTeamId: null,
      strokesPicked: false,
      pointsHome: null,
      pointsAway: null,
      homeGross: null,
      awayGross: null,
      status: "scheduled",
      startedAt: null,
    })
    .where(
      and(
        eq(s.matches.id, matchId),
        sql`${s.matches.status} not in ('scheduled', 'signed')`,
        sql`not exists (select 1 from ${s.cardScores} where ${s.cardScores.matchId} = ${matchId})`,
      ),
    )
    .returning({ id: s.matches.id });
  if (!res.length) throw bad("Scores have already been entered — ask the commissioner");
  await db.batch([db.delete(s.strokeHoles).where(eq(s.strokeHoles.matchId, matchId)), db.delete(s.matchSignoffs).where(eq(s.matchSignoffs.matchId, matchId))]);
  if (c.week.status === "live") {
    const others = await db
      .select({ id: s.matches.id })
      .from(s.matches)
      .where(and(eq(s.matches.weekId, c.week.id), sql`${s.matches.status} <> 'scheduled'`))
      .limit(1);
    if (!others.length)
      await db
        .update(s.weeks)
        .set({ status: "scheduled" })
        .where(and(eq(s.weeks.id, c.week.id), eq(s.weeks.status, "live")));
  }
  // a late card abandoned before any scores: the round is still settled, so the week goes back to "decided"
  if (c.week.kind === "playoff") await tallySeasonPlayoffs(c.season.id);
  return "scheduled";
}

/* ---------------- Stroke holes ---------------- */

export async function pickStrokes(matchId: number, viewer: Viewer, picks: { hole: number; strokes: number }[]) {
  const c = await loadMatchCtx(matchId);
  if (c.match.status === "scheduled") throw bad("Start the match first");
  if (c.match.status === "signed") throw bad("This match is signed");
  if (!c.match.receivingTeamId || !c.match.strokes) throw bad("No strokes in this match");
  if (viewer.kind !== "admin") {
    if (viewer.kind !== "player") throw new ORPCError("UNAUTHORIZED", { message: "Sign in with your player PIN" });
    if (!onTeam(c, c.match.receivingTeamId, viewer.playerId)) throw forbidden("Only the team receiving strokes picks the holes");
  }
  if (viewer.kind !== "admin" && c.match.strokesPicked && c.cards.length) throw bad("Strokes are locked once scoring has started — ask the commissioner");
  const clean = picks.filter((p) => p.strokes > 0);
  const err = validateStrokePicks(clean, c.match.strokes);
  if (err) throw bad(err);
  await db.batch([
    db.delete(s.strokeHoles).where(eq(s.strokeHoles.matchId, matchId)),
    db.insert(s.strokeHoles).values(clean.map((p) => ({ matchId, hole: p.hole, strokes: p.strokes }))),
    db.update(s.matches).set({ strokesPicked: true }).where(eq(s.matches.id, matchId)),
  ]);
}

/* ---------------- Card entry ---------------- */

export interface CardEntry {
  participant: string;
  hole: number;
  gross: number | null;
}

export async function setCardScores(matchId: number, viewer: Viewer, cardTeamId: number, entries: CardEntry[]) {
  const c = await loadMatchCtx(matchId);
  if (cardTeamId !== c.home.id && cardTeamId !== c.away.id) throw bad("That card isn't part of this match");
  writableTeam(c, viewer, cardTeamId);
  if (c.match.status === "scheduled") throw bad("Start the match first");
  if (c.match.status === "signed") throw forbidden("This match is signed — only the commissioner can correct it, with a reason");
  if (!c.match.strokesPicked) throw bad("Waiting for the stroke holes to be picked");
  const keys = new Set(partKeys(c));
  const by = viewer.kind === "player" ? viewer.playerId : null;
  const ops = [];
  for (const e of entries) {
    if (!keys.has(e.participant)) throw bad("Unknown player on this card");
    if (e.hole < 1 || e.hole > 9) throw bad("Hole must be 1–9");
    if (e.gross === null) {
      ops.push(
        db
          .delete(s.cardScores)
          .where(
            and(
              eq(s.cardScores.matchId, matchId),
              eq(s.cardScores.cardTeamId, cardTeamId),
              eq(s.cardScores.participant, e.participant),
              eq(s.cardScores.hole, e.hole),
            ),
          ),
      );
      c.cards = c.cards.filter((r) => !(r.cardTeamId === cardTeamId && r.participant === e.participant && r.hole === e.hole));
      continue;
    }
    if (!Number.isInteger(e.gross) || e.gross < 1 || e.gross > 15) throw bad("Score must be 1–15");
    ops.push(
      db
        .insert(s.cardScores)
        .values({ matchId, cardTeamId, participant: e.participant, hole: e.hole, gross: e.gross, updatedBy: by, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [s.cardScores.matchId, s.cardScores.cardTeamId, s.cardScores.participant, s.cardScores.hole],
          set: { gross: e.gross, updatedBy: by, updatedAt: new Date() },
        }),
    );
    const ex = c.cards.find((r) => r.cardTeamId === cardTeamId && r.participant === e.participant && r.hole === e.hole);
    if (ex) ex.gross = e.gross;
    else c.cards.push({ id: 0, matchId, cardTeamId, participant: e.participant, hole: e.hole, gross: e.gross, updatedBy: by, updatedAt: new Date() });
  }
  // any edit voids existing signatures
  if (c.signoffs.length) ops.push(db.delete(s.matchSignoffs).where(eq(s.matchSignoffs.matchId, matchId)));
  const status = derivedStatus(c);
  ops.push(
    db
      .update(s.matches)
      .set({ status })
      .where(and(eq(s.matches.id, matchId), sql`${s.matches.status} <> 'signed'`)),
  );
  await runBatch(ops);
  return status;
}

/** Commissioner: settle one difference by writing the same value to both cards. */
export async function resolveDifference(matchId: number, participant: string, hole: number, gross: number) {
  const c = await loadMatchCtx(matchId);
  const entry = [{ participant, hole, gross }];
  const admin: Viewer = { kind: "admin", sessionId: 0 };
  if (c.match.status === "signed") throw bad("Match is signed — use a correction");
  await setCardScores(matchId, admin, c.home.id, entry);
  return setCardScores(matchId, admin, c.away.id, entry);
}

/**
 * Commissioner: write scores straight to both cards (a paper card handed in, or an override on a live
 * match). Optionally signs for both teams afterwards, which makes the match official.
 */
export async function commissionerScores(matchId: number, entries: CardEntry[], signBoth: boolean) {
  const c = await loadMatchCtx(matchId);
  if (c.match.status === "signed") throw bad("Match is signed — use a correction");
  const admin: Viewer = { kind: "admin", sessionId: 0 };
  let status = c.match.status;
  if (entries.length) {
    await setCardScores(matchId, admin, c.home.id, entries);
    status = await setCardScores(matchId, admin, c.away.id, entries);
  }
  if (!signBoth) return { status, official: false };
  const after = await loadMatchCtx(matchId);
  const cmp = compare(after);
  if (!cmp.bothComplete) throw bad(`Scores saved, but ${cmp.expected - Math.min(cmp.homeFilled, cmp.awayFilled)} still missing — fill every hole to sign off`);
  const signed = new Set(after.signoffs.map((x) => x.so.teamId));
  let official = false;
  for (const teamId of [after.home.id, after.away.id]) {
    if (signed.has(teamId)) continue;
    official = (await signMatch(matchId, teamId, "commissioner")).official;
  }
  return { status: official ? "signed" : "awaiting_signoff", official };
}

/* ---------------- Sign-off ---------------- */

export async function signMatch(matchId: number, teamId: number, signer: { playerId: number; pin: string } | "commissioner") {
  const c = await loadMatchCtx(matchId);
  if (teamId !== c.home.id && teamId !== c.away.id) throw bad("That team isn't in this match");
  if (c.match.status === "signed") throw bad("Already signed");
  const cmp = compare(c);
  if (!cmp.bothComplete) throw bad("Both cards need every score first");
  if (cmp.differences.length) throw bad(`${cmp.differences.length} difference(s) left — fix the cards first`);
  if (c.signoffs.some((x) => x.so.teamId === teamId)) throw bad("This team already signed");
  if (signer !== "commissioner") {
    if (!onTeam(c, teamId, signer.playerId)) throw forbidden("That player isn't on this team");
    await requirePlayerPin(signer.playerId, signer.pin);
  }
  await db.insert(s.matchSignoffs).values({
    matchId,
    teamId,
    playerId: signer === "commissioner" ? null : signer.playerId,
    byCommissioner: signer === "commissioner",
    signedAt: new Date(),
  });
  const other = teamId === c.home.id ? c.away.id : c.home.id;
  if (!c.signoffs.some((x) => x.so.teamId === other)) {
    if (c.match.status !== "awaiting_signoff") await db.update(s.matches).set({ status: "awaiting_signoff" }).where(eq(s.matches.id, matchId));
    return { official: false };
  }
  await makeOfficial(c, cmp.agreed);
  return { official: true };
}

/** Write official scores, points, round totals and differentials; finalize the week when it's complete. */
async function makeOfficial(c: MatchCtx, g: Record<string, (number | null)[]>, extra: BatchItem<"sqlite">[] = []) {
  const r = scoreFromGrid(c, g);
  const matchId = c.match.id;
  const ops: BatchItem<"sqlite">[] = [...extra];
  ops.push(db.delete(s.scores).where(eq(s.scores.matchId, matchId)));
  const rows = partKeys(c).flatMap((k) => (g[k] ?? []).map((gross, i) => ({ matchId, participant: k, hole: i + 1, gross: gross ?? 0 })));
  ops.push(db.insert(s.scores).values(rows));
  ops.push(
    db
      .update(s.matches)
      .set({
        status: "signed",
        pointsHome: r.pointsHome,
        pointsAway: r.pointsAway,
        homeGross: r.homeGross,
        awayGross: r.awayGross,
        signedAt: c.match.signedAt ?? new Date(),
      })
      .where(eq(s.matches.id, matchId)),
  );
  const nine = c.nine;
  for (const p of allParts(c)) {
    if (p.isSub) continue;
    const gross = (g[p.key] ?? []).reduce<number>((a, x) => a + (x ?? 0), 0);
    ops.push(
      db
        .insert(s.roundTotals)
        .values({ weekId: c.week.id, playerId: p.playerId, teamId: p.teamId, gross, source: "live" })
        .onConflictDoUpdate({ target: [s.roundTotals.weekId, s.roundTotals.playerId], set: { gross, teamId: p.teamId, source: "live" } }),
    );
    if (nine) {
      const value = differential(gross, nine.rating, c.season.multiplier, nine.slope);
      const vals = { gross, value, rating: nine.rating, multiplier: c.season.multiplier, slope: nine.slope, source: "calculated", note: null };
      ops.push(
        db
          .insert(s.differentials)
          .values({ weekId: c.week.id, playerId: p.playerId, ...vals })
          .onConflictDoUpdate({ target: [s.differentials.weekId, s.differentials.playerId], set: vals }),
      );
    }
  }
  await runBatch(ops);
  await maybeFinalizeWeek(c.week.id, c.season.id);
  if (c.week.kind === "playoff") await tallySeasonPlayoffs(c.season.id);
}

export async function maybeFinalizeWeek(weekId: number, seasonId: number) {
  const ms = await db.select({ status: s.matches.status }).from(s.matches).where(eq(s.matches.weekId, weekId));
  const done = ms.length > 0 && ms.every((m) => m.status === "signed");
  if (!done) return false;
  await db.update(s.weeks).set({ status: "final" }).where(eq(s.weeks.id, weekId));
  await recomputeSideBets(seasonId);
  return true;
}

/* ---------------- Commissioner corrections (after sign-off) ---------------- */

export async function correctScore(matchId: number, participant: string, hole: number, newGross: number, reason: string) {
  const r = await correctCard(matchId, [{ participant, hole, gross: newGross }], reason);
  if (!r.changed) throw bad("That's already the score");
  return r;
}

/**
 * Correct any number of official scores on a signed match in one go (a single hole or the whole card),
 * optionally re-placing the receiving team's stroke holes (same total, same rules as picking them).
 * Cells that already match are ignored; each changed cell / stroke hole is logged with the shared reason.
 * Points, round totals, differentials and side bets are recomputed once.
 */
export async function correctCard(matchId: number, entries: { participant: string; hole: number; gross: number }[], reason: string, strokes?: number[]) {
  if (!reason.trim()) throw bad("A reason is required for a correction");
  const c = await loadMatchCtx(matchId);
  if (c.match.status !== "signed") throw bad("Only signed matches are corrected — edit the cards instead");
  const keys = partKeys(c);
  const g = grid(keys, c.official);
  const at = new Date();
  const why = reason.trim();
  const extra: BatchItem<"sqlite">[] = [];
  const seen = new Set<string>();
  let changed = 0;
  for (const { participant, hole, gross } of entries) {
    if (!keys.includes(participant)) throw bad("Unknown player");
    if (!Number.isInteger(hole) || hole < 1 || hole > 9) throw bad("Hole must be 1–9");
    if (!Number.isInteger(gross) || gross < 1 || gross > 15) throw bad("Scores must be 1–15");
    const k = `${participant}#${hole}`;
    if (seen.has(k)) throw bad("A hole is listed twice");
    seen.add(k);
    const old = g[participant][hole - 1];
    if (old === gross) continue;
    g[participant][hole - 1] = gross;
    changed++;
    extra.push(db.insert(s.scoreCorrections).values({ matchId, participant, hole, oldGross: old, newGross: gross, kind: "score", reason: why, at }));
    for (const teamId of [c.home.id, c.away.id])
      extra.push(
        db
          .insert(s.cardScores)
          .values({ matchId, cardTeamId: teamId, participant, hole, gross, updatedBy: null, updatedAt: at })
          .onConflictDoUpdate({
            target: [s.cardScores.matchId, s.cardScores.cardTeamId, s.cardScores.participant, s.cardScores.hole],
            set: { gross, updatedBy: null, updatedAt: at },
          }),
      );
  }

  let strokesChanged = 0;
  if (strokes) {
    if (strokes.length !== 9 || strokes.some((n) => !Number.isInteger(n) || n < 0)) throw bad("Give a stroke count for each of the 9 holes");
    const before = strokesByHole(c);
    const diff = strokes.map((n, i) => ({ hole: i + 1, old: before[i], n })).filter((x) => x.old !== x.n);
    if (diff.length) {
      if (!c.match.receivingTeamId || !c.match.strokes) throw bad("No strokes in this match");
      const picks = strokes.map((n, i) => ({ hole: i + 1, strokes: n })).filter((p) => p.strokes > 0);
      const err = validateStrokePicks(picks, c.match.strokes);
      if (err) throw bad(err);
      extra.push(
        db.delete(s.strokeHoles).where(eq(s.strokeHoles.matchId, matchId)),
        db.insert(s.strokeHoles).values(picks.map((p) => ({ matchId, hole: p.hole, strokes: p.strokes }))),
      );
      for (const d of diff)
        extra.push(
          db.insert(s.scoreCorrections).values({ matchId, participant: "", hole: d.hole, oldGross: d.old, newGross: d.n, kind: "strokes", reason: why, at }),
        );
      // score off the new placement
      c.strokeHoles = picks.map((p) => ({ id: 0, matchId, hole: p.hole, strokes: p.strokes }));
      strokesChanged = diff.length;
    }
  }

  if (!changed && !strokesChanged) return { changed: 0, strokesChanged: 0 };
  await makeOfficial(c, g, extra);
  // the week was already final: maybeFinalizeWeek (inside makeOfficial) recomputes side bets
  return { changed, strokesChanged };
}
