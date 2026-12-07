import { expect, test } from "bun:test";
import { closeoutPot, sideBetBuyInPerPlayer, splitPot } from "./sideBetRules";

const week = (id: number, pot: number, carryover: number) => ({ id, pot, carryover });
const settle = (weeks: ReturnType<typeof week>[]) => closeoutPot(weeks, (w) => w.id, (w) => w, (w, amount) => (w.pot += amount));

test("side bet buy-in includes Skins and Low Team over the regular season", () => {
  expect(sideBetBuyInPerPlayer({ skinsPerHole: 1, lowManBuyIn: 10, regularWeeks: 12 })).toBe(228);
  expect(sideBetBuyInPerPlayer({ skinsPerHole: 0.75, lowManBuyIn: 12.25, regularWeeks: 10 })).toBe(190);
});

test("splitPot distributes all cents even when shares are uneven", () => {
  expect(splitPot(108, 7)).toEqual([15.43, 15.43, 15.43, 15.43, 15.43, 15.43, 15.42]);
});

test("season closeout moves consecutive unclaimed weeks to the most recent payout", () => {
  const weeks = [week(1, 120, 0), week(2, 120, 0), week(3, 120, 120), week(4, 240, 240)];
  expect(settle(weeks)).toEqual({ amount: 240, winnerWeekId: 2, finalWeekId: 4 });
  expect([weeks[0].pot, weeks[1].pot, weeks[2].carryover, weeks[3].carryover]).toEqual([120, 360, 120, 0]);
  expect(settle(weeks)).toBeNull();
});

test("season closeout leaves funds unclaimed if nobody won all season", () => {
  const weeks = [week(1, 120, 120), week(2, 240, 240)];
  expect(settle(weeks)).toBeNull();
  expect(weeks[1].carryover).toBe(240);
});