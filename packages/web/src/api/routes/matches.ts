import { z } from "zod";
import { memberProc, playerProc, withViewer } from "../lib/auth";
import { currentSeason, loadSeason } from "../lib/league";
import { pickStrokes, resetMatch, setCardScores, signMatch, startMatch } from "../lib/live";
import { loadMatchCtx, playerTeamInSeason } from "../lib/liveCore";
import { matchView } from "../lib/liveView";

const id = z.object({ id: z.number().int() });

export const matches = {
  get: withViewer.input(id).handler(async ({ input, context }) => matchView(await loadMatchCtx(input.id), context.viewer)),

  /** The signed-in player's match for tonight (or an unfinished one that still needs signing). */
  mine: playerProc.handler(async ({ context }) => {
    const none = (reason: string) => ({ matchId: null, reason, summary: null });
    const season = await currentSeason();
    if (!season) return none("No season yet");
    if (season.status !== "active" && season.status !== "playoffs")
      return none(season.status === "setup" ? `The ${season.year} season hasn't started yet` : `The ${season.year} season is over`);
    const teamId = await playerTeamInSeason(season.id, context.player.playerId);
    if (!teamId) return none(`You're not on a team in ${season.year}`);
    const d = await loadSeason(season.id);
    const ours = d.matches.filter((m) => m.homeTeamId === teamId || m.awayTeamId === teamId);
    const weekOf = new Map(d.weeks.map((w) => [w.id, w]));
    const open = ours.filter((m) => m.status !== "scheduled" && m.status !== "signed").sort((a, b) => weekOf.get(b.weekId)!.seq - weekOf.get(a.weekId)!.seq)[0];
    const next =
      open ??
      d.weeks
        .filter((w) => w.status === "scheduled" || w.status === "live")
        .map((w) => ours.find((m) => m.weekId === w.id && m.status === "scheduled"))
        .find(Boolean);
    if (!next) return none("Nothing on the schedule for your team");
    const w = weekOf.get(next.weekId)!;
    const label = (id: number) => d.teams.find((t) => t.id === id)?.label ?? "TBD";
    const oppId = next.homeTeamId === teamId ? next.awayTeamId : next.homeTeamId;
    const nine = d.nines.find((n) => n.id === w.nineId);
    return {
      matchId: next.id,
      reason: null,
      summary: {
        status: next.status,
        weekLabel: w.label,
        date: w.date,
        nine: nine?.name ?? null,
        us: label(teamId),
        them: label(oppId),
      },
    };
  }),

  start: memberProc.input(id).handler(async ({ input, context }) => ({ status: await startMatch(input.id, context.viewer) })),

  /** Back to "Not started" (re-lock handicaps, re-pick strokes) — only while no scores are on either card. */
  reset: memberProc.input(id).handler(async ({ input, context }) => ({ status: await resetMatch(input.id, context.viewer) })),

  strokes: memberProc
    .input(z.object({ id: z.number().int(), picks: z.array(z.object({ hole: z.number().int().min(1).max(9), strokes: z.number().int().min(0).max(3) })) }))
    .handler(async ({ input, context }) => {
      await pickStrokes(input.id, context.viewer, input.picks);
      return { ok: true };
    }),

  score: memberProc
    .input(
      z.object({
        id: z.number().int(),
        cardTeamId: z.number().int(),
        entries: z
          .array(
            z.object({ participant: z.string().regex(/^[ps]\d+$/), hole: z.number().int().min(1).max(9), gross: z.number().int().min(1).max(15).nullable() }),
          )
          .max(40),
      }),
    )
    .handler(async ({ input, context }) => ({ status: await setCardScores(input.id, context.viewer, input.cardTeamId, input.entries) })),

  /** Sign for a team with a player's PIN (hand the phone over — any member session can submit). */
  sign: memberProc
    .input(z.object({ id: z.number().int(), teamId: z.number().int(), playerId: z.number().int(), pin: z.string().min(1).max(12) }))
    .handler(async ({ input }) => signMatch(input.id, input.teamId, { playerId: input.playerId, pin: input.pin })),
};
