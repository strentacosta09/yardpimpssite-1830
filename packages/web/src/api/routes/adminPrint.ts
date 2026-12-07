import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import { matches, weeks } from "../database/schema";
import { adminProc } from "../lib/auth";
import { loadMatchCtx } from "../lib/liveCore";
import { matchView } from "../lib/liveView";

export const adminPrint = {
  week: adminProc.input(z.object({ weekId: z.number().int().positive() })).handler(async ({ input }) => {
    const week = await db.select().from(weeks).where(eq(weeks.id, input.weekId)).get();
    if (!week) throw new ORPCError("NOT_FOUND", { message: "Week not found" });
    if (week.kind === "off" || ["skipped", "rainout"].includes(week.status)) return { cards: [], seasonId: week.seasonId, label: week.label };
    const games = await db.select({ id: matches.id, status: matches.status }).from(matches).where(eq(matches.weekId, week.id));
    const cards = await Promise.all(
      games
        .filter((m) => m.status !== "scheduled" || week.status !== "decided")
        .map(async ({ id }) => {
          // Return only printable fields, never unsigned card inputs or sign-off metadata.
          const m = await matchView(await loadMatchCtx(id), { kind: "public" });
          return {
            id,
            season: m.season,
            week: m.week,
            nine: m.nine,
            holes: m.holes,
            home: m.home,
            away: m.away,
            receivingTeamId: m.receivingTeamId,
            strokes: m.strokes,
            strokeHoles: m.strokeHoles,
            strokesPicked: m.strokesPicked,
            hcpProjected: m.hcpProjected,
          };
        }),
    );
    return { cards: cards.sort((a, b) => a.home.number - b.home.number), seasonId: week.seasonId, label: week.label };
  }),
};
