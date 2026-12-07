import { z } from "zod";
import { isMember, withViewer } from "../lib/auth";
import { seasonOrCurrent } from "../lib/league";
import { round2 } from "../lib/scoring";
import { sideBetsView } from "../lib/sideBets";

export const sideBets = {
  /** Public: skins, Low Team, carryovers, live projection. The money board is members only (null for everyone else). */
  get: withViewer.input(z.object({ seasonId: z.number().int().nullish() }).optional()).handler(async ({ input, context }) => {
    const season = await seasonOrCurrent(input?.seasonId);
    const v = await sideBetsView(season.id);
    const member = isMember(context.viewer);
    return {
      season: { id: season.id, year: season.year, status: season.status },
      ...v,
      paidOut: round2(v.money.reduce((a, r) => a + r.total, 0)),
      money: member ? v.money : null,
    };
  }),
};
