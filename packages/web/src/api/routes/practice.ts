import { z } from "zod";
import { playerProc } from "../lib/auth";
import { practiceScore, practiceSign, practiceStrokes, practiceTheyFix, practiceView, resetPractice, startPractice } from "../lib/practice";

/** Inputs mirror matches.* (the id is ignored — a player has one practice round) so the play screens drive both. */
const anyId = z.number().int();
const key = z.string().regex(/^[pb]\d+$/);

export const practice = {
  get: playerProc.handler(({ context }) => practiceView(context.player.playerId, context.viewer)),

  start: playerProc.input(z.object({ scenario: z.enum(["us", "them", "even"]) })).handler(async ({ input, context }) => {
    await startPractice(context.player.playerId, input.scenario);
    return { ok: true };
  }),

  reset: playerProc.input(z.object({ id: anyId })).handler(async ({ context }) => {
    await resetPractice(context.player.playerId);
    return { status: "scheduled" };
  }),

  strokes: playerProc
    .input(z.object({ id: anyId, picks: z.array(z.object({ hole: z.number().int().min(1).max(9), strokes: z.number().int().min(0).max(3) })) }))
    .handler(async ({ input, context }) => {
      await practiceStrokes(context.player.playerId, input.picks);
      return { ok: true };
    }),

  score: playerProc
    .input(
      z.object({
        id: anyId,
        cardTeamId: z.number().int(),
        entries: z.array(z.object({ participant: key, hole: z.number().int().min(1).max(9), gross: z.number().int().min(1).max(15).nullable() })).max(40),
      }),
    )
    .handler(async ({ input, context }) => ({ status: await practiceScore(context.player.playerId, input.cardTeamId, input.entries) })),

  /** Your team signs with your real PIN (real lockout); the bots' PIN is 0000. */
  sign: playerProc
    .input(z.object({ id: anyId, teamId: z.number().int(), playerId: z.number().int(), pin: z.string().min(1).max(12) }))
    .handler(({ input, context }) => practiceSign(context.player.playerId, input.teamId, input.playerId, input.pin)),

  theyFix: playerProc.input(z.object({ participant: key, hole: z.number().int().min(1).max(9) })).handler(async ({ input, context }) => {
    await practiceTheyFix(context.player.playerId, input.participant, input.hole);
    return { ok: true };
  }),
};
