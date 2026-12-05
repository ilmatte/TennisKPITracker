import { fmt, fmtSigned } from './format';

/** Geometry of the "Andamento B" chart (per-match values of a KPI with a Y scale, dates, period average and last
 *  match). Pure port of computeTrendChart in design/kpi-consistenza/andamento-grafici/riferimento/chart-riferimento.js,
 *  the source of truth: same domain, "nice" tick step (1 / 2 / 2,5 / 5 / 10 × 10ⁿ), labels, positions, gaps for
 *  missing values, date thinning and position of the last-match pill. The only addition is `width`: the reference
 *  draws 326 px (a 390 px screen), here the chart follows the width of the card. Tested on esempi-grafico.json. */

export interface TrendChartOptions {
  /** Percentage: the domain never leaves 0–100. */
  pct?: boolean;
  /** Signed gap: zero is always in the domain and marked. */
  signed?: boolean;
  /** Suffix of the labels, e.g. "%". */
  unitShort?: string;
  /** Decimals of the average and of the last value. */
  dec: number;
  /** true: higher is better; false: lower is better; null/undefined: neutral. */
  hb?: boolean | null;
}

export interface TrendChartGeometry {
  width: number;
  height: number;
  /** Plot margins: left (Y labels), right, top, bottom (dates). */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Horizontal grid, one segment per tick. */
  grid: string;
  /** Zero line of a signed scale; null otherwise. */
  zero: string | null;
  yTicks: { label: string; y: number }[];
  /** Dates shown, thinned (every 1 / 2 / 3), always with the last one. */
  xLabels: { label: string; x: number; last: boolean }[];
  /** Value line; a missing value breaks it. */
  line: string;
  /** Soft area under the line; null with fewer than 2 values. */
  area: string | null;
  /** Points of the matches before the last one; null when there are none. */
  dots: string | null;
  /** Dashed line of the period average (missing values ignored). */
  avgPath: string;
  avgValue: string;
  /** Last match with a value: point and pill label. */
  last: { x: number; y: number; label: string };
  /** Pill of the last match: distance from the right edge and top (above the point, below it near the top edge). */
  pill: { right: number; top: number };
  /** "più alto è meglio ↑" / "più basso è meglio ↓" / "". */
  better: string;
  lowerBetter: boolean;
}

export const TREND_CHART_HEIGHT = 172;
export const TREND_CHART_WIDTH = 326;

const average = (values: readonly (number | null)[]) => {
  const x = values.filter((v): v is number => v != null);
  return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null;
};

export function computeTrendChart(values: readonly (number | null)[], dates: readonly string[], o: TrendChartOptions,
  width = TREND_CHART_WIDTH): TrendChartGeometry {
  const W = width;
  const H = TREND_CHART_HEIGHT;
  const L = 38, R = 14, T = 14, B = 26;
  const pw = W - L - R;
  const ph = H - T - B;
  const label = (v: number, d: number) => (o.signed && Math.abs(v) > 1e-9 ? fmtSigned(v, d) : fmt(v, d)) + (o.unitShort ?? '');

  const x = values.filter((v): v is number => v != null);
  let mn = x.length ? Math.min(...x) : 0;
  let mx = x.length ? Math.max(...x) : 1;
  if (o.signed) { mn = Math.min(mn, 0); mx = Math.max(mx, 0); }
  const span = (mx - mn) || Math.max(Math.abs(mx), 1);
  let lo = mn - span * 0.15;
  let hi = mx + span * 0.15;
  if (!o.signed && lo < 0) lo = 0;
  if (o.pct && hi > 100) hi = 100;
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log(raw) / Math.LN10);
  const nr = raw / mag;
  const step = (nr <= 1 ? 1 : nr <= 2 ? 2 : nr <= 2.5 ? 2.5 : nr <= 5 ? 5 : 10) * mag;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  if (!o.signed && lo < 0) lo = 0;
  let sd = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  if (step === 2.5 * mag && mag < 10) sd = Math.max(sd, mag >= 1 ? 1 : sd + 1);

  const Y = (v: number) => T + ph * (1 - (v - lo) / (hi - lo));
  const n = values.length;
  const X = (i: number) => n < 2 ? L + pw / 2 : L + 8 + (i * (pw - 16)) / (n - 1);

  let grid = '';
  let zero: string | null = null;
  const yTicks: TrendChartGeometry['yTicks'] = [];
  // Same accumulation as the reference, so that the ticks (and their float rounding) are identical.
  for (let t = lo; t <= hi + step / 1000; t += step) {
    const yy = Y(t).toFixed(1);
    grid += `M${L} ${yy} H${W - R} `;
    const isZero = Math.abs(t) < step / 1000;
    if (o.signed && isZero) zero = `M${L} ${yy} H${W - R}`;
    yTicks.push({ label: label(isZero ? 0 : t, sd), y: Y(t) });
  }

  const pts = values.map((v, i) => v == null ? null : [X(i), Y(v)] as const);
  let line = '';
  let first = true;
  for (const p of pts) {
    if (!p) { first = true; continue; }
    line += `${first ? 'M' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)} `;
    first = false;
  }
  const vp = pts.filter((p): p is readonly [number, number] => p != null);
  const base = Y(o.signed ? 0 : lo).toFixed(1);
  const area = vp.length > 1
    ? `M${vp[0][0].toFixed(1)} ${base} ${vp.map(p => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} L${vp[vp.length - 1][0].toFixed(1)} ${base} Z`
    : null;
  const r = n > 10 ? 3 : 3.5;
  const dots = vp.slice(0, -1)
    .map(p => `M${(p[0] - r).toFixed(1)} ${p[1].toFixed(1)} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`).join(' ');

  const av = average(values);
  const ay = av == null ? T : Y(av);
  const lp = vp.length ? vp[vp.length - 1] : [L, T] as const;
  let lv: number | null = null;
  for (let j = values.length - 1; j >= 0; j--) { const v = values[j]; if (v != null) { lv = v; break; } }

  const stepX = n <= 6 ? 1 : n <= 10 ? 2 : 3;
  const xLabels: TrendChartGeometry['xLabels'] = [];
  for (let i = n - 1; i >= 0; i -= stepX) xLabels.push({ label: dates[i] ?? '', x: X(i), last: i === n - 1 });
  xLabels.reverse();

  const lastAbove = lp[1] - T > 30;
  const lowerBetter = o.hb === false;
  return {
    width: W, height: H, left: L, right: R, top: T, bottom: B,
    grid, zero, yTicks, xLabels, line, area, dots: dots || null,
    avgPath: `M${L} ${ay.toFixed(1)} H${W - R}`, avgValue: av == null ? '–' : label(av, o.dec),
    last: { x: lp[0], y: lp[1], label: lv == null ? '–' : label(lv, o.dec) },
    pill: { right: Math.max(0, W - lp[0] - 12), top: lastAbove ? lp[1] - 32 : lp[1] + 12 },
    better: lowerBetter ? 'più basso è meglio ↓' : o.hb === true ? 'più alto è meglio ↑' : '',
    lowerBetter,
  };
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/** Date of the X axis from an ISO date: "2026-11-16" → "16 nov". */
export function axisDate(isoDate: string): string {
  const [, month, day] = isoDate.split('-').map(Number);
  return day && month ? `${day} ${MONTHS[month - 1] ?? ''}` : '';
}
