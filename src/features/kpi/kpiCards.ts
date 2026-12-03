import { freeErrorsPer100, type ConsistencyKpis, type Rate, type SituationStat } from './consistencyKpis';
import { fmt, fmtSigned } from './format';
import type { KpiKey } from './patternCatalog';

/** Content of the KPI · Consistenza cards (design/kpi-consistenza/mockup, KpiConsistenza.dc.html), as plain data: the
 *  screen only renders it. Trend view: value of the window, "ultima X" chip and per-match series. Single match: value of
 *  the match and its gap from the average of the player's last 10 matches, on the card and on every row. */

export type Tone = 'good' | 'bad' | 'neutral';

export interface CardRow {
  label: string;
  /** Sample and description, e.g. "(732) punti al servizio". */
  sub: string;
  value: string;
  delta?: { text: string; tone: Tone };
  bar?: { pct: number; color: string };
}

export interface StackSegment { label: string; pct: number; text: string; color: string }

export interface KpiCardModel {
  key: Exclude<KpiKey, 'clean'>;
  num: string;
  name: string;
  mainLabel: string;
  main: string;
  chip: { text: string; tone: Tone };
  /** Per-match values for the mini chart (trend only). */
  spark?: { values: (number | null)[]; label: string };
  stack?: StackSegment[];
  rows: CardRow[];
  foot: string;
}

export interface HeroModel {
  value: string;
  spark?: { values: (number | null)[]; label: string };
  delta?: { text: string; tone: Tone };
  stats: { label: string; value: string }[];
}

/** Green when the change goes in the good direction for the KPI, red otherwise, grey under `eps`. */
export function tone(delta: number | null | undefined, higherBetter: boolean, eps = 0.5): Tone {
  if (delta == null || !Number.isFinite(delta) || Math.abs(delta) < eps) return 'neutral';
  return (delta > 0) === higherBetter ? 'good' : 'bad';
}

const pctText = (o: Rate | null | undefined) => o && o.v != null ? `${fmt(o.v)}%` : '–';
const nText = (o: { n: number } | null | undefined) => o ? `(${o.n})` : '';
const avg = (values: readonly (number | null)[]) => {
  const x = values.filter((v): v is number => v != null);
  return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null;
};
/** The worst value of the series (lowest when higher is better). */
export const worst = (values: readonly (number | null)[], higherBetter: boolean) => {
  const x = values.filter((v): v is number => v != null);
  return x.length ? (higherBetter ? Math.min(...x) : Math.max(...x)) : null;
};
const best = (values: readonly (number | null)[], higherBetter: boolean) => worst(values, !higherBetter);

interface Definition {
  key: KpiCardModel['key'];
  num: string;
  name: string;
  mainLabel: string;
  val: (k: ConsistencyKpis) => number | null;
  dec: number;
  unit: string;
  higherBetter: boolean;
  eps: number;
  signed?: boolean;
  stack?: (k: ConsistencyKpis) => { label: string; v: number; color: string }[];
  rows: (k: ConsistencyKpis, ref: ConsistencyKpis) => CardRow[];
  foot: (k: ConsistencyKpis) => string;
}

export interface CardsInput {
  view: 'trend' | 'match';
  /** KPIs shown: the window (trend) or the match. */
  k: ConsistencyKpis;
  /** Reference for the single match: the player's last 10 matches. */
  ref: ConsistencyKpis;
  /** Per-match KPIs of the window (trend), chronological. */
  series: readonly ConsistencyKpis[];
  /** Per-match KPIs of the player's last 10 matches (single match: best and worst). */
  refSeries: readonly ConsistencyKpis[];
}

export function buildHero({ view, k, ref, series, refSeries }: CardsInput): HeroModel {
  if (view === 'trend') {
    const clean = series.map(m => m.clean.v);
    return {
      value: `${fmt(k.clean.v)}%`,
      spark: { values: clean, label: `Andamento punti puliti nelle ultime ${clean.length} partite` },
      stats: [
        { label: 'Ultima', value: `${fmt(clean.at(-1))}%` },
        { label: 'Media', value: `${fmt(avg(clean))}%` },
        { label: 'Pavimento', value: `${fmt(worst(clean, true))}%` },
      ],
    };
  }
  const delta = k.clean.v != null && ref.clean.v != null ? k.clean.v - ref.clean.v : null;
  const refClean = refSeries.map(m => m.clean.v);
  return {
    value: `${fmt(k.clean.v)}%`,
    delta: { text: `${fmtSigned(delta)} vs media`, tone: tone(delta, true, 1) },
    stats: [
      { label: 'Media ult. 10', value: `${fmt(ref.clean.v)}%` },
      { label: 'Migliore', value: `${fmt(best(refClean, true))}%` },
      { label: 'Peggiore', value: `${fmt(worst(refClean, true))}%` },
    ],
  };
}

export function buildCards(input: CardsInput): KpiCardModel[] {
  const { view, k: K, ref: REF, series } = input;
  const isTrend = view === 'trend';
  const row = (label: string, sub: string, value: string): CardRow => ({ label, sub, value });
  const withDelta = (r: CardRow, cur: number | null | undefined, ref: number | null | undefined, higherBetter: boolean, dec = 0, eps = 0.5): CardRow => {
    if (isTrend || cur == null || ref == null) return r;
    const d = cur - ref;
    return { ...r, delta: { text: fmtSigned(d, dec), tone: tone(d, higherBetter, eps) } };
  };
  const withBar = (r: CardRow, v: number | null | undefined, color: string): CardRow =>
    ({ ...r, bar: { pct: Math.max(2, Math.min(100, v || 0)), color } });
  const situation = (label: string, o: SituationStat, ro: SituationStat) =>
    withDelta(row(label, `(${o.n}) punti`, o.n ? `${fmt(o.v)}%` : '–'), o.n ? o.v : null, ro.n ? ro.v : null, true, 0, 2);
  const RED = '#C9353B';
  const GREEN = '#2F8F3E';

  const defs: Definition[] = [
    { key: 'serve', num: '1', name: 'Servizio · Doppio fallo', mainLabel: 'Doppi falli per game di servizio',
      val: k => k.serve.dfGame, dec: 2, unit: '', higherBetter: false, eps: 0.05,
      rows: (k, R) => [
        withDelta(row('Prime in campo', `${nText(k.serve.first)} punti al servizio`, pctText(k.serve.first)), k.serve.first.v, R.serve.first.v, true),
        withDelta(row('Seconda sicura', `${nText(k.serve.second)} seconde giocate`, pctText(k.serve.second)), k.serve.second.v, R.serve.second.v, true),
      ],
      foot: k => `${k.serve.dfN} doppi falli in ${k.serve.svcGames} game al servizio (tie-break esclusi).` },
    { key: 'errors', num: '2', name: 'Errore gratuito', mainLabel: 'Errori gratuiti ogni 100 punti',
      val: freeErrorsPer100, dec: 1, unit: '', higherBetter: false, eps: 0.5,
      rows: (k, R) => {
        const e = k.errors.rate;
        const er = R.errors.rate;
        return [
          withBar(withDelta(row('Primi 4 colpi', `${nText(e[0])} punti · risposta e +1`, pctText(e[0])), e[0].v, er[0].v, false), (e[0].v || 0) * 3, RED),
          withBar(withDelta(row('Costruzione · 5–8 colpi', `${nText(e[1])} punti`, pctText(e[1])), e[1].v, er[1].v, false), (e[1].v || 0) * 3, RED),
          withBar(withDelta(row('Rally · 9+ colpi', `${nText(e[2])} punti`, pctText(e[2])), e[2].v, er[2].v, false), (e[2].v || 0) * 3, RED),
          withDelta(row('Errore in attacco', `(${k.errors.att.n}) attacchi`, k.errors.att.n ? `${fmt(k.errors.att.err)}%` : '–'), k.errors.att.err, R.errors.att.err, false),
          withDelta(row('Punti giocati in difesa', `(${k.errors.dif.n}) punti`, pctText(k.errors.dif)), k.errors.dif.v, R.errors.dif.v, false),
        ];
      },
      foot: k => 'Tasso = errori gratuiti ÷ punti della fase (doppi falli esclusi). Attacco e difesa vengono dai chip facoltativi sull’esito.'
        + (k.nCtx < k.n ? ` Contesto registrato su ${k.nCtx} punti su ${k.n}.` : '') },
    { key: 'hold', num: '3', name: 'Tenuta dello scambio', mainLabel: 'Punti vinti negli scambi lunghi (9+)',
      val: k => k.hold.long.v, dec: 0, unit: '%', higherBetter: true, eps: 1,
      rows: (k, R) => [
        withBar(withDelta(row('Vinti in costruzione · 5–8', `${nText(k.hold.mid)} punti`, pctText(k.hold.mid)), k.hold.mid.v, R.hold.mid.v, true), k.hold.mid.v, GREEN),
        withBar(withDelta(row('Risposte in campo', `${nText(k.hold.retIn)} punti in risposta`, pctText(k.hold.retIn)), k.hold.retIn.v, R.hold.retIn.v, true), k.hold.retIn.v, GREEN),
        withBar(withDelta(row('Resa dell’attacco', `${nText(k.hold.attWin)} attacchi`, pctText(k.hold.attWin)), k.hold.attWin.v, R.hold.attWin.v, true), k.hold.attWin.v, GREEN),
      ],
      foot: k => `Calcolato su ${k.hold.long.n} scambi da 9 colpi in su.` },
    { key: 'plus1', num: '4', name: 'Pattern dopo il servizio', mainLabel: 'Punti vinti entro servizio +1',
      val: k => k.plus1.all.within, dec: 0, unit: '%', higherBetter: true, eps: 1,
      stack: k => {
        const a = k.plus1.all;
        const n = a.n || 1;
        const rest = a.n ? n - a.unret - a.w3 - a.e3 : 0;
        return [
          { label: 'Ace o non risposto', v: (a.unret * 100) / n, color: '#0B2A5B' },
          { label: 'Vinto al +1', v: (a.w3 * 100) / n, color: '#2F8F3E' },
          { label: 'Errore al +1', v: (a.e3 * 100) / n, color: '#E2554F' },
          { label: 'Lo scambio continua', v: (rest * 100) / n, color: '#C9D4E6' },
        ];
      },
      rows: (k, R) => [
        withDelta(row('Con la prima', `(${k.plus1.first.n}) punti`, k.plus1.first.n ? `${fmt(k.plus1.first.within)}%` : '–'), k.plus1.first.within, R.plus1.first.within, true),
        withDelta(row('Con la seconda', `(${k.plus1.second.n}) punti`, k.plus1.second.n ? `${fmt(k.plus1.second.within)}%` : '–'), k.plus1.second.within, R.plus1.second.within, true),
        withDelta(row('Errori al +1', 'punti persi al 3° colpo con errore gratuito', k.plus1.all.n ? `${fmt(k.plus1.all.err3)}%` : '–'), k.plus1.all.err3, R.plus1.all.err3, false),
      ],
      foot: k => `Su ${k.plus1.all.n} punti al servizio, doppi falli esclusi (sono nel KPI 1).` },
    { key: 'press', num: '5', name: 'Score pressure', mainLabel: 'Punti vinti sotto pressione vs punti normali',
      val: k => k.press.d.won, dec: 0, unit: ' pt', higherBetter: true, eps: 1, signed: true,
      rows: (k, R) => {
        const d = k.press.d;
        return [
          row('Prime in campo', 'scarto pressione − base', d.first == null ? '–' : `${fmtSigned(d.first)} pt`),
          row('Doppi falli ogni 100 servizi', 'scarto pressione − base', fmtSigned(d.df)),
          row('Errori gratuiti ogni 100 punti', 'scarto pressione − base', fmtSigned(d.ue)),
          row('Lunghezza media dello scambio', 'scarto pressione − base', d.len == null ? '–' : `${fmtSigned(d.len, 1)} colpi`),
          situation('A 30-30', k.press.sit.s3030, R.press.sit.s3030),
          situation('Parità / punto decisivo', k.press.sit.deuce, R.press.sit.deuce),
          situation('Palle break salvate', k.press.sit.bpC, R.press.sit.bpC),
          situation('Palle break trasformate', k.press.sit.bpF, R.press.sit.bpF),
          situation('Tie-break · punti vinti', k.press.sit.tb, R.press.sit.tb),
        ];
      },
      foot: k => `Pressione: ${k.press.p.n} punti (30-30, parità, palla break, tie-break). Base: ${k.press.base.n} punti. I valori del servizio qui sono solo scarti: i livelli assoluti sono nel KPI 1.` },
    { key: 'psych', num: '6', name: 'Psicologia', mainLabel: 'Punti puliti subito dopo un errore',
      val: k => k.psych.after.v, dec: 0, unit: '%', higherBetter: true, eps: 1,
      rows: (k, R) => {
        const y = k.psych;
        const yr = R.psych;
        const chains = isTrend ? (series.length ? `${fmt(series.reduce((s, m) => s + m.psych.chains, 0) / series.length, 1)} a partita` : '–') : String(y.chains);
        const maxLost = isTrend ? (series.length ? String(Math.max(...series.map(m => m.psych.maxLost))) : '–') : String(y.maxLost);
        return [
          withDelta(row('Indice di reset', '1 = l’errore non lo condiziona', fmt(y.reset, 2)), y.reset, yr.reset, true, 2, 0.02),
          row('Errori a catena', '2 o più errori di fila', chains),
          withDelta(row('Game dopo un break subito', `(${y.afterBreak.n}) punti · punti puliti`, y.afterBreak.n ? `${fmt(y.afterBreak.v)}%` : '–'), y.afterBreak.v, yr.afterBreak.v, true),
          row('Max punti persi di fila', isTrend ? 'record nel periodo' : 'in questa partita', maxLost),
        ];
      },
      foot: k => `Calcolato su ${k.psych.after.n} punti giocati subito dopo un doppio fallo o un errore gratuito.` },
  ];

  return defs.map(d => {
    const cur = d.val(K);
    const show = (v: number | null | undefined) => v == null ? '–' : `${d.signed ? fmtSigned(v, d.dec) : fmt(v, d.dec)}${d.unit}`;
    let chip: KpiCardModel['chip'];
    let spark: KpiCardModel['spark'];
    if (isTrend) {
      const values = series.map(d.val);
      const last = values.at(-1);
      chip = { text: `ultima ${show(last)}`, tone: tone(last != null && cur != null ? last - cur : null, d.higherBetter, d.eps) };
      spark = { values, label: `Andamento di ${d.mainLabel.toLowerCase()} nelle ultime ${values.length} partite` };
    } else {
      const ref = d.val(REF);
      const delta = cur == null || ref == null ? null : cur - ref;
      chip = { text: `${fmtSigned(delta, d.dec)} vs media`, tone: tone(delta, d.higherBetter, d.eps) };
    }
    const stack = d.stack?.(K).map(s => ({ label: s.label, pct: Math.max(0, s.v), text: `${fmt(s.v)}%`, color: s.color }));
    return {
      key: d.key, num: d.num, name: d.name, mainLabel: d.mainLabel, main: show(cur), chip, spark, stack,
      rows: d.rows(K, REF), foot: d.foot(K),
    };
  });
}
