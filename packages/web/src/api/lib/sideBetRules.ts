/** Prepaid regular-season side bets took effect in 2026; older seasons keep their recorded rules. */
export const prepaidSideBets = (season: { year: number }) => season.year >= 2026;

/** One regular-season buy-in covers both Skins and Low Team. */
export function sideBetBuyInPerPlayer(season: { skinsPerHole: number; lowManBuyIn: number; regularWeeks: number }) {
  return Math.round((season.skinsPerHole * 9 + season.lowManBuyIn) * season.regularWeeks * 100) / 100;
}

/** Split the full pot, handing any extra cents out in winner order. */
export function splitPot(pot: number, count: number): number[] {
  if (count === 0) return [];
  const cents = Math.round(pot * 100);
  const base = Math.floor(cents / count);
  return Array.from({ length: count }, (_, i) => (base + (i < cents % count ? 1 : 0)) / 100);
}

type Pot = { pot: number; carryover: number };
export type Closeout = { amount: number; winnerWeekId: number; finalWeekId: number };

/** Move the final unclaimed carry back to the most recent payout, if there was one. */
export function closeoutPot<T>(weeks: T[], idOf: (week: T) => number, potOf: (week: T) => Pot, topUp: (week: T, amount: number) => void): Closeout | null {
  const final = weeks[weeks.length - 1];
  if (!final) return null;
  const last = potOf(final);
  if (last.carryover <= 0) return null;
  const winner = [...weeks].reverse().find((week) => potOf(week).carryover === 0 && potOf(week).pot > 0);
  if (!winner) return null;
  const amount = last.carryover;
  topUp(winner, amount);
  last.carryover = 0;
  return { amount, winnerWeekId: idOf(winner), finalWeekId: idOf(final) };
}
