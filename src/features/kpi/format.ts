/** Italian number formatting for the KPI screen and the pattern texts: comma as decimal separator, typographic minus
 *  "−", "–" for a missing value. Rounding as in the reference engine (Math.round on the scaled value). */
export function fmt(value: number | null | undefined, decimals = 0): string {
  if (value == null || !Number.isFinite(value)) return '–';
  const scale = 10 ** decimals;
  const rounded = Math.round(value * scale) / scale;
  // -0 and values that round to 0 have no sign.
  const text = (rounded === 0 ? 0 : rounded).toString().replace('.', ',');
  return text.replace('-', '−');
}

/** Signed value for a delta: "+3", "−1,2", "±0" when it rounds to zero, "–" when missing. */
export function fmtSigned(value: number | null | undefined, decimals = 0): string {
  if (value == null || !Number.isFinite(value)) return '–';
  const scale = 10 ** decimals;
  const abs = Math.round(Math.abs(value) * scale) / scale;
  return (abs === 0 ? '±' : value > 0 ? '+' : '−') + fmt(abs, decimals);
}

/** "1 partita" / "3 partite" and the like. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
