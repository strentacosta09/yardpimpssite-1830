import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { base } from "../__core/app";
import {
  checkAdminPassword,
  checkPlayerPin,
  createSession,
  endSession,
  playerProc,
  requirePlayerPin,
  setPlayerPin,
  withViewer,
} from "../lib/auth";
import { allPlayers, currentRosterIds } from "../lib/league";

/** In-memory throttle for the commissioner password: 5 wrong per client per 5 minutes. */
const adminFails = new Map<string, { n: number; until: number }>();
const clientKey = (h: Headers) => (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "local").split(",")[0].trim();

export const auth = {
  /** Names for the login picker: active players on the current season's teams only. */
  players: base.handler(async () => {
    const roster = await currentRosterIds();
    return (await allPlayers(true)).filter((p) => roster.has(p.id)).map((p) => ({ id: p.id, name: p.name, hasPin: p.hasPin }));
  }),

  me: withViewer.handler(({ context }) => context.viewer),

  login: base
    .input(z.object({ playerId: z.number().int(), pin: z.string().min(1).max(12) }))
    .handler(async ({ input }) => {
      if (!(await currentRosterIds()).has(input.playerId)) throw new ORPCError("FORBIDDEN", { message: "Only this season's players can sign in" });
      if (!(await checkPlayerPin(input.playerId, input.pin))) throw new ORPCError("UNAUTHORIZED", { message: "Wrong PIN" });
      return { token: await createSession("player", input.playerId) };
    }),

  adminLogin: base.input(z.object({ password: z.string().min(1).max(200) })).handler(async ({ input, context }) => {
    const key = clientKey(context.headers);
    const f = adminFails.get(key);
    if (f && f.until > Date.now()) throw new ORPCError("TOO_MANY_REQUESTS", { message: "Too many wrong passwords. Try again in a few minutes." });
    if (!(await checkAdminPassword(input.password))) {
      const n = (f && f.until <= Date.now() && f.n >= 5 ? 0 : (f?.n ?? 0)) + 1;
      adminFails.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60_000 : 0 });
      throw new ORPCError("UNAUTHORIZED", { message: "Wrong password" });
    }
    adminFails.delete(key);
    return { token: await createSession("admin", null) };
  }),

  logout: withViewer.handler(async ({ context }) => {
    const v = context.viewer;
    if (v.kind !== "public") await endSession(v.sessionId);
    return { ok: true };
  }),

  changePin: playerProc
    .input(z.object({ currentPin: z.string(), newPin: z.string().regex(/^\d{4}$/, "PIN must be 4 digits") }))
    .handler(async ({ input, context }) => {
      await requirePlayerPin(context.player.playerId, input.currentPin);
      await setPlayerPin(context.player.playerId, input.newPin);
      return { ok: true };
    }),
};
