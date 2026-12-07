/**
 * Comparing the two team cards of a match. Pure — no DB access.
 * A card is a list of { participant, hole, gross } rows.
 */

export interface CardRow {
  participant: string;
  hole: number;
  gross: number;
}

export interface CardDifference {
  participant: string;
  hole: number;
  /** value on the home team's card (null = blank) */
  home: number | null;
  /** value on the away team's card (null = blank) */
  away: number | null;
}

export interface CardComparison {
  /** cells expected on each card (participants × holes) */
  expected: number;
  homeFilled: number;
  awayFilled: number;
  homeComplete: boolean;
  awayComplete: boolean;
  /** both cards are complete */
  bothComplete: boolean;
  /** cells where both cards have a value and they differ, plus blanks once both are complete */
  differences: CardDifference[];
  /** agreed gross per participant per hole (only cells where both cards agree) */
  agreed: Record<string, (number | null)[]>;
  /** ready to sign: both complete and zero differences */
  ready: boolean;
}

const key = (p: string, h: number) => `${p}#${h}`;

export function compareCards(participants: string[], homeCard: CardRow[], awayCard: CardRow[], holes = 9): CardComparison {
  const hm = new Map<string, number>();
  const am = new Map<string, number>();
  const valid = new Set(participants);
  for (const r of homeCard) if (valid.has(r.participant)) hm.set(key(r.participant, r.hole), r.gross);
  for (const r of awayCard) if (valid.has(r.participant)) am.set(key(r.participant, r.hole), r.gross);

  const expected = participants.length * holes;
  let homeFilled = 0;
  let awayFilled = 0;
  const differences: CardDifference[] = [];
  const agreed: Record<string, (number | null)[]> = {};

  for (const p of participants) {
    agreed[p] = [];
    for (let h = 1; h <= holes; h++) {
      const a = hm.get(key(p, h)) ?? null;
      const b = am.get(key(p, h)) ?? null;
      if (a !== null) homeFilled++;
      if (b !== null) awayFilled++;
      agreed[p].push(a !== null && a === b ? a : null);
    }
  }
  const homeComplete = homeFilled === expected;
  const awayComplete = awayFilled === expected;
  const bothComplete = homeComplete && awayComplete;

  for (let h = 1; h <= holes; h++) {
    for (const p of participants) {
      const a = hm.get(key(p, h)) ?? null;
      const b = am.get(key(p, h)) ?? null;
      if (a !== null && b !== null && a !== b) differences.push({ participant: p, hole: h, home: a, away: b });
    }
  }

  return {
    expected,
    homeFilled,
    awayFilled,
    homeComplete,
    awayComplete,
    bothComplete,
    differences,
    agreed,
    ready: bothComplete && differences.length === 0,
  };
}
