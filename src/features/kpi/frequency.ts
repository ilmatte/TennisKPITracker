/** KPI 1: a rate per game (double faults per service game) written as a frequency, "N ogni M game".
 *  1. round to 1 decimal; 2. write it over 10; 3. reduce with the GCD; 4. "N ogni game" when the denominator is 1,
 *  "N ogni M game" otherwise. Edge cases: no double fault → "nessuno"; a value above 0 that rounds to
 *  0,0 → "meno di 1 ogni 10 game". */

export interface Frequency {
  /** Big text of the card: the number ("3"), or "nessuno"; null for "meno di 1 ogni 10 game", written small. */
  count: string | null;
  /** What follows the number ("ogni 2 game"), the whole text for "meno di 1…", empty for "nessuno". */
  rest: string;
  /** Full text: "3 ogni 2 game", "nessuno", "meno di 1 ogni 10 game". */
  text: string;
}

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

export const NO_DOUBLE_FAULT = 'nessuno';
export const UNDER_ONE_IN_TEN = 'meno di 1 ogni 10 game';

/** Null when the value is missing (no service game). */
export function perGameFrequency(value: number | null | undefined): Frequency | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  if (value === 0) return { count: NO_DOUBLE_FAULT, rest: '', text: NO_DOUBLE_FAULT };
  const tenths = Math.round(value * 10);
  if (tenths === 0) return { count: null, rest: UNDER_ONE_IN_TEN, text: UNDER_ONE_IN_TEN };
  const divisor = gcd(tenths, 10);
  const count = String(tenths / divisor);
  const games = 10 / divisor;
  const rest = games === 1 ? 'ogni game' : `ogni ${games} game`;
  return { count, rest, text: `${count} ${rest}` };
}
