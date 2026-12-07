import { and, asc, eq } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { db } from "../database";
import { players, seasons, seasonTeams, seasonTeamPlayers, skinsPayments } from "../database/schema";
import { adminProc } from "../lib/auth";
import { prepaidSideBets, sideBetBuyInPerPlayer } from "../lib/sideBetRules";

const id = z.number().int().positive();
const input = z.object({ seasonId: id });

async function getSeason(seasonId: number) {
  const season = await db.select().from(seasons).where(eq(seasons.id, seasonId)).get();
  if (!season) throw new ORPCError("NOT_FOUND", { message: "Season not found" });
  return season;
}

export const adminSkins = {
  list: adminProc.input(input).handler(async ({ input }) => {
    const season = await getSeason(input.seasonId);
    const enabled = prepaidSideBets(season) && season.detail !== "summary";
    const roster = enabled
      ? await db
          .selectDistinct({ playerId: players.id, name: players.name, paidAt: skinsPayments.paidAt })
          .from(seasonTeamPlayers)
          .innerJoin(seasonTeams, eq(seasonTeams.id, seasonTeamPlayers.seasonTeamId))
          .innerJoin(players, eq(players.id, seasonTeamPlayers.playerId))
          .leftJoin(skinsPayments, and(eq(skinsPayments.seasonYear, season.year), eq(skinsPayments.playerId, players.id)))
          .where(eq(seasonTeams.seasonId, season.id))
          .orderBy(asc(players.name))
      : [];
    return { year: season.year, enabled, roster, perPlayer: sideBetBuyInPerPlayer(season) };
  }),
  setPaid: adminProc.input(input.extend({ playerId: id, paid: z.boolean() })).handler(async ({ input }) => {
    const season = await getSeason(input.seasonId);
    if (!prepaidSideBets(season) || season.detail === "summary") {
      throw new ORPCError("BAD_REQUEST", { message: "This season doesn't use preseason side bet payments" });
    }
    const rostered = await db
      .select({ id: seasonTeamPlayers.id })
      .from(seasonTeamPlayers)
      .innerJoin(seasonTeams, eq(seasonTeams.id, seasonTeamPlayers.seasonTeamId))
      .where(and(eq(seasonTeams.seasonId, season.id), eq(seasonTeamPlayers.playerId, input.playerId)))
      .get();
    if (!rostered) throw new ORPCError("NOT_FOUND", { message: "Player isn't on this season's roster" });
    if (input.paid) {
      await db.insert(skinsPayments).values({ seasonYear: season.year, playerId: input.playerId, paidAt: new Date() }).onConflictDoNothing();
    } else {
      await db.delete(skinsPayments).where(and(eq(skinsPayments.seasonYear, season.year), eq(skinsPayments.playerId, input.playerId)));
    }
    return { ok: true };
  }),
};
