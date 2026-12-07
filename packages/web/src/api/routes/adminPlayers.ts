import { asc } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
import { adminProc } from "../lib/auth";
import { adminSetPin, courseUsage, createPlayer, listCourses, mergePlayers, unlockPlayer, updateHole, updateNine, updatePlayer } from "../lib/playerAdmin";

const int = z.number().int();
const pin = z.string().regex(/^\d{4}$/, "PIN must be 4 digits");
const ok = { ok: true } as const;

export const adminPlayers = {
  list: adminProc.handler(async () => {
    const [ps, tps, teams, seasons] = await db.batch([
      db.select().from(s.players).orderBy(asc(s.players.name)),
      db.select({ teamId: s.seasonTeamPlayers.seasonTeamId, playerId: s.seasonTeamPlayers.playerId }).from(s.seasonTeamPlayers),
      db.select({ id: s.seasonTeams.id, seasonId: s.seasonTeams.seasonId }).from(s.seasonTeams),
      db.select({ id: s.seasons.id, year: s.seasons.year }).from(s.seasons),
    ]);
    const now = Date.now();
    return ps.map((p) => {
      const years = tps
        .filter((x) => x.playerId === p.id)
        .map((x) => seasons.find((y) => y.id === teams.find((t) => t.id === x.teamId)?.seasonId)?.year)
        .filter((y): y is number => !!y)
        .sort();
      return {
        id: p.id,
        name: p.name,
        active: p.active,
        aliases: JSON.parse(p.aliases) as string[],
        hasPin: !!p.pinHash,
        failedAttempts: p.failedAttempts,
        lockedUntil: p.lockedUntil && p.lockedUntil.getTime() > now ? p.lockedUntil : null,
        years,
      };
    });
  }),

  create: adminProc.input(z.object({ name: z.string().min(1).max(60), pin: pin.nullish() })).handler(async ({ input }) => ({ id: await createPlayer(input) })),

  update: adminProc
    .input(z.object({ id: int, name: z.string().min(1).max(60).optional(), active: z.boolean().optional(), aliases: z.array(z.string().max(60)).max(20).optional() }))
    .handler(async ({ input }) => {
      const { id, ...patch } = input;
      await updatePlayer(id, patch);
      return ok;
    }),

  setPin: adminProc.input(z.object({ id: int, pin: pin.nullable() })).handler(async ({ input }) => {
    await adminSetPin(input.id, input.pin);
    return ok;
  }),

  unlock: adminProc.input(z.object({ id: int })).handler(async ({ input }) => {
    await unlockPlayer(input.id);
    return ok;
  }),

  merge: adminProc.input(z.object({ fromId: int, intoId: int })).handler(async ({ input }) => {
    await mergePlayers(input.fromId, input.intoId);
    return ok;
  }),

  courses: adminProc.handler(async () => {
    const cs = await listCourses();
    return Promise.all(cs.map(async (c) => ({ ...c, usedIn: await courseUsage(c.id) })));
  }),

  updateNine: adminProc
    .input(z.object({ id: int, rating: z.number().optional(), slope: z.number().optional(), name: z.string().max(40).optional() }))
    .handler(async ({ input }) => {
      const { id, ...patch } = input;
      await updateNine(id, patch);
      return ok;
    }),

  updateHole: adminProc.input(z.object({ id: int, par: int.optional(), hcp: int.optional() })).handler(async ({ input }) => {
    const { id, ...patch } = input;
    await updateHole(id, patch);
    return ok;
  }),
};
