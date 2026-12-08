import { freeErrorsPer100, type ConsistencyKpis, type CountRate, type Rate, type SituationStat } from './consistencyKpis';
import { fmt, fmtSigned, plural } from './format';
import { perGameFrequency } from './frequency';
import type { TrendChartOptions } from './trendChart';
import type { KpiKey } from './patternCatalog';

/** Content of the KPI · Consistenza cards (design/kpi-consistenza/mockup, KpiConsistenza.dc.html), as plain data: the
 *  screen only renders it. Trend view: value of the window, "ultima X" chip and per-match series. Single match: value of
 *  the match and its gap from the average of the player's last 10 matches, on the card and on every row. */

/** A row while it is built: besides the text, its raw value, the good direction (null: none) and the grey threshold,
 *  used by the trend view to colour the "ultima X" chip. Stripped before the row reaches the screen. */
type BuiltRow = CardRow & { num?: number | null; hb?: boolean | null; eps?: number };

export type Tone = 'good' | 'bad' | 'neutral';

export interface CardRow {
  label: string;
  /** Sample and description, e.g. "(732) punti al servizio". */
  sub: string;
  value: string;
  /** Single match: gap "vs media". Trend: "ultima X" chip, the row computed on the last match of the window. */
  delta?: { text: string; tone: Tone; ariaLabel?: string };
  bar?: { pct: number; color: string };
}

export interface StackSegment { label: string; pct: number; text: string; color: string }

/** Chart of the trend view ("Andamento B"): per-match values (chronological, null = missing), accessible label,
 *  unit of the scale ("Scala · …") and options of computeTrendChart. The dates come from the matches of the window. */
export interface SparkModel {
  values: (number | null)[]; label: string; scale: string; options: TrendChartOptions;
  /** Shown when the last point is touched (KPI 1: "3 ogni 10 game"). */
  lastDetail?: string;
}

export interface KpiCardModel {
  key: Exclude<KpiKey, 'clean'>;
  num: string;
  name: string;
  mainLabel: string;
  /** Text shown under the title, above the big number, when it differs from mainLabel (KPI 3: "Media …" in the trend). */
  mainCaption?: string;
  main: string;
  /** Smaller text after the big number (KPI 1: "1 ogni 10 game" after "0,11"). */
  mainUnit?: string;
  chip: { text: string; tone: Tone };
  spark?: SparkModel;
  /** Trend with no match of the window having a value: text shown in place of the chart. */
  sparkEmpty?: string;
  stack?: StackSegment[];
  /** Title above the stacked bar. */
  stackTitle?: string;
  /** Explanation under the legend of the stacked bar. */
  stackNote?: string;
  /** Legend as "Label: 70%" instead of "Label 70%". */
  stackColon?: boolean;
  rows: CardRow[];
  foot: string;
}

export interface HeroModel {
  value: string;
  /** Trend: how the last match moved the value of the window (↑ / ↓ / =). */
  trend?: { symbol: '↑' | '↓' | '='; tone: Tone; label: string };
  spark?: SparkModel;
  delta?: { text: string; tone: Tone };
  stats: { label: string; value: string }[];
}

/** Gap (percentage points) of the last match from the value of the window for the ↑ / ↓ indicator. */
export const HERO_TREND_STEP = 1;

/** ↑ when the last match is at least HERO_TREND_STEP points above the value of the window, ↓ at least that much
 *  below, = otherwise. With a single match in the window there is nothing to compare (the last match IS the window),
 *  so no indicator: an "=" would claim a stability that has not been measured. */
export function heroTrend(last: number | null | undefined, agg: number | null | undefined, matches: number): HeroModel['trend'] {
  if (matches < 2 || last == null || agg == null) return undefined;
  const d = last - agg;
  if (d >= HERO_TREND_STEP) return { symbol: '↑', tone: 'good', label: 'Ultima partita sopra il valore complessivo' };
  if (d <= -HERO_TREND_STEP) return { symbol: '↓', tone: 'bad', label: 'Ultima partita sotto il valore complessivo' };
  return { symbol: '=', tone: 'neutral', label: 'Ultima partita in linea con il valore complessivo' };
}

/** Window of the trend: 5 / 10 most recent matches, 0 = all. */
export type HeroWindow = 5 | 10 | 0;

/** Contents of the info tooltip of the "Punti puliti" card (trend), for the selected window. */
export function buildHeroInfo(window: HeroWindow): { title: string; text: string }[] {
  const scope = window ? `tra le ultime ${window}` : 'tra tutte le partite';
  const step = fmt(HERO_TREND_STEP);
  const unit = HERO_TREND_STEP === 1 ? 'punto percentuale' : 'punti percentuali';
  return [
    { title: 'Punti puliti', text: `la percentuale si calcola sommando tutti i punti di tutte le partite ${scope}, compresi quelli persi.` },
    { title: 'Frecce', text: `indicano l’impatto dell’ultima partita sul numero totale. ↑ = l’ultima partita è andata almeno ${step} ${unit} sopra il valore complessivo; ↓ = almeno ${step} ${HERO_TREND_STEP === 1 ? 'punto' : 'punti'} sotto; = = in linea.` },
    { title: 'Peggiore', text: `è la percentuale di punti puliti della peggiore partita ${scope}.` },
    { title: 'Perché seguire il Peggiore', text: 'il numero grande (calcolato su tutti i punti) e la «Media» (media delle percentuali delle singole partite) possono differire di poco, perché nell’aggregato le partite con più punti pesano di più. Il numero da seguire per il progetto è il Peggiore: la consistenza migliora quando anche le giornate no diventano meno negative, quindi il Peggiore deve salire anche se la media resta ferma.' },
  ];
}

/** Green when the change goes in the good direction for the KPI, red otherwise, grey under `eps`. */
export function tone(delta: number | null | undefined, higherBetter: boolean, eps = 0.5): Tone {
  if (delta == null || !Number.isFinite(delta) || Math.abs(delta) < eps) return 'neutral';
  return (delta > 0) === higherBetter ? 'good' : 'bad';
}

const pctText = (o: Rate | null | undefined) => o && o.v != null ? `${fmt(o.v)}%` : '–';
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
  /** Leave out the segments at 0% (and their label). */
  hideZeroStack?: boolean;
  stackTitle?: (k: ConsistencyKpis) => string;
  stackNote?: string;
  stackColon?: boolean;
  /** Text above the big number when it differs from mainLabel; `trend`: the value is that of the window. */
  caption?: (trend: boolean) => string;
  /** Main value (and "ultima" chip) when there is no data, in place of "–". */
  empty?: string;
  /** Text in place of the chart when no match of the window has a value (default: "Nessun dato nel periodo"). */
  noChart?: string;
  /** `one`: rows of a single match while the view is the trend (chains and max lost of that match, not of the window). */
  /** Unit of the chart scale ("Scala · …"). */
  scale: string;
  rows: (k: ConsistencyKpis, ref: ConsistencyKpis, one?: boolean) => BuiltRow[];
  /** `games(has)`: the matches of the window with data for the KPI ("3 partite"), null for a single match. */
  foot: (k: ConsistencyKpis, games: (has: (m: ConsistencyKpis) => boolean) => string | null) => string;
  /** KPI 1: the decimal value is explained as a frequency ("1 ogni 10 game") beside the number, in the "ultima"
   *  chip and on the last point of the chart. */
  frequency?: boolean;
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
      trend: heroTrend(clean.at(-1), k.clean.v, clean.length),
      spark: { values: clean, label: `Andamento punti puliti nelle ultime ${clean.length} partite`, scale: '% di punti puliti',
        options: { pct: true, unitShort: '%', dec: 0, hb: true } },
      stats: [
        { label: 'Ultima', value: `${fmt(clean.at(-1))}%` },
        { label: 'Media', value: `${fmt(avg(clean))}%` },
        { label: 'Peggiore', value: `${fmt(worst(clean, true))}%` },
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

/** Value of a KPI 2 row with no points (empty phase, no attack or defence): also in the "ultima" chip. */
const NEVER = 'Mai';
/** Value of a KPI 3 value or row with no points: also in the "ultima" chip. */
const NONE = 'Nessuno';
/** Same, for a feminine noun (KPI 5: "Prime in campo", "Palle break salvate"...). */
const NONE_F = 'Nessuna';
const EMPTY_WORDS: readonly string[] = [NEVER, NONE, NONE_F];

const TONE_WORDS: Record<Tone, string> = { good: 'meglio del periodo', bad: 'peggio del periodo', neutral: 'in linea con il periodo' };

/** "ultima X" chip of a trend row: the row on the last match vs the row on the window, with the row's direction and
 *  threshold. Grey when either value is missing or the row has no better direction. */
function lastChip(agg: BuiltRow, last: BuiltRow): NonNullable<CardRow['delta']> {
  if (EMPTY_WORDS.includes(last.value)) return { text: `ultima ${last.value}`, tone: 'neutral', ariaLabel: `Ultima partita: ${last.value.toLowerCase()}` };
  const missing = last.num == null || last.value === '–';
  const text = `ultima ${missing ? '–' : last.value}`;
  if (missing) return { text, tone: 'neutral', ariaLabel: 'Ultima partita: dato non disponibile' };
  const comparable = agg.num != null && agg.value !== '–' && agg.hb != null;
  const t = comparable ? tone(last.num! - agg.num!, agg.hb!, agg.eps) : 'neutral';
  return { text, tone: t, ariaLabel: `Ultima partita: ${last.value}${comparable ? `, ${TONE_WORDS[t]}` : ''}` };
}

export function buildCards(input: CardsInput): KpiCardModel[] {
  const { view, k: K, ref: REF, series } = input;
  const isTrend = view === 'trend';
  const row = (label: string, sub: string, value: string): BuiltRow => ({ label, sub, value });
  const nv = (r: BuiltRow, num: number | null | undefined, hb: boolean | null, eps = 0.5): BuiltRow => ({ ...r, num: num ?? null, hb, eps });
  const withDelta = (r: BuiltRow, cur: number | null | undefined, ref: number | null | undefined, higherBetter: boolean, dec = 0, eps = 0.5): BuiltRow => {
    const out = nv(r, cur, higherBetter, eps);
    if (isTrend || cur == null || ref == null) return out;
    const d = cur - ref;
    return { ...out, delta: { text: fmtSigned(d, dec), tone: tone(d, higherBetter, eps) } };
  };
  const withBar = (r: BuiltRow, v: number | null | undefined, color: string): BuiltRow =>
    ({ ...r, bar: { pct: Math.max(2, Math.min(100, v || 0)), color } });
  /** KPI 5 situation: "x punti vinti su y"; with no point the value is "Nessuno" / "Nessuna" (`none`). */
  const situation = (label: string, o: SituationStat, ro: SituationStat, none = NONE) =>
    withDelta(row(label, o.n ? `${plural(o.won, 'punto vinto', 'punti vinti')} su ${o.n}` : 'nessun punto', o.n ? `${fmt(o.v)}%` : none),
      o.n ? o.v : null, ro.n ? ro.v : null, true, 0, 2);
  /** Trend: matches of the window with data for the KPI, "3 partite" (the matches that really count, not all the
   *  selected ones). Single match: null, the note is about that match. */
  const games = (has: (m: ConsistencyKpis) => boolean) => isTrend ? plural(series.filter(has).length, 'partita', 'partite') : null;
  /** " su 3 partite" / ", in 3 partite"; empty for a single match. */
  const on = (text: string | null, prep: string) => text ? `${prep.startsWith(',') ? '' : ' '}${prep} ${text}` : '';
  const wonOnServe = (o: ConsistencyKpis['plus1']['first'], serve: string) =>
    `${plural(o.unret + o.w3, 'punto vinto', 'punti vinti')} su ${o.n} ${o.n === 1 ? 'giocato' : 'giocati'} con la ${serve} al servizio`;
  const RED = '#C9353B';
  const GREEN = '#2F8F3E';

  const defs: Definition[] = [
    { key: 'serve', num: '1', name: 'Servizio · Doppio fallo', mainLabel: 'Doppi falli per game di servizio',
      val: k => k.serve.dfGame, dec: 2, unit: '', higherBetter: false, eps: 0.05, frequency: true, scale: 'doppi falli per game',
      rows: (k, R) => [
        // x = first serves in (points on serve − second serves played), second serves in (second serves − double
        // faults): the numerators of the two percentages.
        withDelta(row('Prime in campo', `${k.serve.first.n - k.serve.second.n} su ${plural(k.serve.first.n, 'punto', 'punti')} al servizio`, pctText(k.serve.first)), k.serve.first.v, R.serve.first.v, true),
        withDelta(row('Seconda sicura', `${k.serve.second.n - k.serve.dfN} su ${plural(k.serve.second.n, 'seconda giocata', 'seconde giocate')}`, pctText(k.serve.second)), k.serve.second.v, R.serve.second.v, true),
      ],
      foot: (k, g) => `${plural(k.serve.dfN, 'doppio fallo', 'doppi falli')} in ${k.serve.svcGames} game al servizio (tie-break esclusi)${on(g(m => m.serve.svcGames > 0), 'su')}.` },
    { key: 'errors', num: '2', name: 'Errore · Punto perso', mainLabel: 'Percentuale punti persi sui punti giocati',
      val: k => k.errors.lostPer100.v, dec: 1, unit: '%', higherBetter: false, eps: 0.5, scale: '% punti persi sui punti giocati',
      stack: k => {
        // Length of the points: the same phases (and points) as the rows below, double faults excluded.
        const e = k.errors.lostRate;
        const n = e[0].n + e[1].n + e[2].n;
        if (!n) return [];
        return [
          { label: 'Primi 4 colpi', v: (e[0].n * 100) / n, color: '#0B2A5B' },
          { label: 'Costruzione', v: (e[1].n * 100) / n, color: '#5B7FB8' },
          { label: 'Rally', v: (e[2].n * 100) / n, color: '#C9D4E6' },
        ];
      },
      hideZeroStack: true,
      stackTitle: k => {
        const e = k.errors.lostRate;
        return `Durata dei punti · su ${plural(e[0].n + e[1].n + e[2].n, 'punto giocato', 'punti giocati')}`;
      },
      stackNote: 'Quota dei punti chiusi in ogni fase. Le righe sotto dicono quanti di quei punti sono persi.',
      rows: (k, R) => {
        const e = k.errors.lostRate;
        const er = R.errors.lostRate;
        const phase = (i: 0 | 1 | 2, label: string, closed: string, extra = '') => {
          const r = withDelta(row(label, `${plural(e[i].lost, 'perso', 'persi')} su ${plural(e[i].n, 'punto chiuso', 'punti chiusi')} ${closed}${extra}`, e[i].n ? pctText(e[i]) : NEVER),
            e[i].n ? e[i].v : null, er[i].n ? er[i].v : null, false);
          return e[i].n ? withBar(r, e[i].v, RED) : r;
        };
        const ue = freeErrorsPer100(k);
        const side = (label: string, o: ConsistencyKpis['errors']['attLost'], ro: ConsistencyKpis['errors']['attLost'], where: string) =>
          withDelta(row(label, o.n ? `${plural(o.lost, 'punto perso', 'punti persi')} ${where} su ${plural(k.n, 'punto giocato', 'punti giocati')}` : `nessun punto ${where}`,
            o.n ? pctText(o) : NEVER), o.n ? o.v : null, ro.n ? ro.v : null, false);
        return [
          phase(0, 'Perso nei Primi 4 colpi', 'entro 4 colpi', ' · risposta e +1'),
          phase(1, 'Perso in Costruzione · 5–8 colpi', 'entro 5-8 colpi'),
          phase(2, 'Perso in Rally · 9+ colpi', 'a 9+ colpi'),
          withBar(withDelta(row('Errori gratuiti sui punti giocati', `${k.errors.total} su ${k.errors.lostPer100.n} (doppi falli esclusi)`, ue == null ? '–' : `${fmt(ue, 1)}%`), ue, freeErrorsPer100(R), false, 1), (ue || 0) * 3, RED),
          side('Errore in attacco', k.errors.attLost, R.errors.attLost, 'in attacco'),
          side('Errori in difesa', k.errors.difLost, R.errors.difLost, 'in difesa'),
        ];
      },
      foot: k => {
        // The matches with points closed in a phase: the ones the rows are computed on.
        const phasePoints = (m: ConsistencyKpis) => m.errors.lostRate.some(r => r.n > 0);
        const matches = isTrend ? series.filter(phasePoints).length : phasePoints(k) ? 1 : 0;
        return `Percentuale errori su punti chiusi in ogni fase, su ${plural(matches, 'partita', 'partite')}.`;
      } },
    { key: 'hold', num: '3', name: 'Tenuta dello scambio', mainLabel: 'Punti vinti negli scambi lunghi (9+)',
      caption: trend => `${trend ? 'Media punti vinti' : 'Punti vinti'} negli scambi lunghi (9+) (doppi falli esclusi)`,
      empty: NONE,
      noChart: 'Nessuno scambio a 9+ colpi',
      val: k => k.hold.long.v, dec: 0, unit: '%', higherBetter: true, eps: 1, scale: '% vinti negli scambi 9+',
      rows: (k, R) => {
        // "x … su y …"; with y = 0 the value is "Nessuno" and the sub says there were no points.
        // A value of 0% or "Nessuno": only the grey track, no coloured part.
        const counted = (label: string, o: CountRate, ro: CountRate, sub: string, none: string) => {
          const r = withDelta(row(label, o.n ? sub : none, o.n ? pctText(o) : NONE), o.n ? o.v : null, ro.n ? ro.v : null, true);
          return o.n && o.v ? withBar(r, o.v, GREEN) : { ...r, bar: { pct: 0, color: GREEN } };
        };
        const { mid, long, retIn, attWin } = k.hold;
        return [
          counted('Vinti in costruzione · 5–8 colpi', mid, R.hold.mid,
            `${plural(mid.hits, 'vinto', 'vinti')} su ${plural(mid.n, 'punto chiuso', 'punti chiusi')} entro 5-8 colpi`, 'nessun punto chiuso entro 5-8 colpi'),
          counted('Vinti in rally · 9+ colpi', long, R.hold.long,
            `${plural(long.hits, 'vinto', 'vinti')} su ${plural(long.n, 'punto chiuso', 'punti chiusi')} a 9+ colpi`, 'nessun punto chiuso a 9+ colpi'),
          counted('Risposte in campo', retIn, R.hold.retIn,
            `${plural(retIn.hits, 'risposta in campo', 'risposte in campo')} su ${plural(retIn.n, 'punto in risposta', 'punti in risposta')}`, 'nessun punto in risposta'),
          counted('Resa dell’attacco', attWin, R.hold.attWin,
            `${plural(attWin.hits, 'vinto in attacco', 'vinti in attacco')} su ${plural(attWin.n, 'attacco', 'attacchi')}`, 'nessun attacco'),
        ];
      },
      // y = all the matches of the window (1 for a single match), not only those with a 9+ rally.
      foot: k => `Calcolato su ${plural(k.hold.long.n, 'scambio', 'scambi')} da 9 colpi in su, giocati in ${plural(isTrend ? series.length : 1, 'partita', 'partite')}.` },
    { key: 'plus1', num: '4', name: 'Pattern dopo il servizio', mainLabel: 'Percentuale punti vinti entro servizio + 1',
      val: k => k.plus1.all.within, dec: 0, unit: '%', higherBetter: true, eps: 1, scale: '% vinti entro il +1 su totale punti al servizio',
      stack: k => {
        // The 4 parts add up to the points on serve (double faults excluded): won with 1–2 shots, won with 3, lost
        // with 3 (any outcome), everything else.
        const a = k.plus1.all;
        const n = a.n || 1;
        const rest = a.n ? n - a.unret - a.w3 - a.l3 : 0;
        return [
          { label: 'Ace o non risposto', v: (a.unret * 100) / n, color: '#0B2A5B' },
          { label: 'Vinto al +1', v: (a.w3 * 100) / n, color: '#2F8F3E' },
          { label: 'Errore al +1', v: (a.l3 * 100) / n, color: '#E2554F' },
          { label: 'Altri punti (scambio lungo o perso entro 2 colpi)', v: (rest * 100) / n, color: '#C9D4E6' },
        ];
      },
      stackColon: true,
      rows: (k, R) => [
        // x = points won within the +1, y = points on serve with that serve (won and lost): x ÷ y is the value.
        withDelta(row('Con la prima', wonOnServe(k.plus1.first, 'prima'), k.plus1.first.n ? `${fmt(k.plus1.first.within)}%` : '–'), k.plus1.first.within, R.plus1.first.within, true),
        withDelta(row('Con la seconda', wonOnServe(k.plus1.second, 'seconda'), k.plus1.second.n ? `${fmt(k.plus1.second.within)}%` : '–'), k.plus1.second.within, R.plus1.second.within, true),
        withDelta(row('Errori al +1', `${plural(k.plus1.all.l3, 'punto perso', 'punti persi')} al 3° colpo su ${plural(k.plus1.all.n, 'punto al servizio', 'punti al servizio')}`,
          k.plus1.all.n ? `${fmt(k.plus1.all.lost3)}%` : '–'), k.plus1.all.lost3, R.plus1.all.lost3, false),
      ],
      foot: (k, g) => `Su ${plural(k.plus1.all.n, 'punto', 'punti')} al servizio${on(g(m => m.plus1.all.n > 0), 'in')}, doppi falli esclusi.` },
    { key: 'press', num: '5', name: 'Score pressure', mainLabel: 'Punti vinti sotto pressione vs punti normali',
      val: k => k.press.d.won, dec: 0, unit: ' pt', higherBetter: true, eps: 1, signed: true, scale: 'scarto percentuale punti vinti: pressione − normali',
      empty: NONE,
      rows: (k, R) => {
        const d = k.press.d;
        return [
          nv(row('Prime in campo', 'scarto: pressione − normali', d.first == null ? NONE_F : `${fmtSigned(d.first)} pt`), d.first, true, 1),
          nv(row('Doppi falli ogni 100 servizi', 'scarto: pressione − normali', d.df == null ? NONE : fmtSigned(d.df)), d.df, false, 1),
          nv(row('Errori gratuiti ogni 100 punti', 'scarto: pressione − normali', d.ue == null ? NONE : fmtSigned(d.ue)), d.ue, false, 1),
          nv(row('Lunghezza media dello scambio', 'scarto: pressione − normali', d.len == null ? NONE_F : `${fmtSigned(d.len, 1)} colpi`), d.len, null),
          situation('A 30-30', k.press.sit.s3030, R.press.sit.s3030),
          situation('40-40 / punto decisivo', k.press.sit.deuce, R.press.sit.deuce),
          situation('Palle break salvate', k.press.sit.bpC, R.press.sit.bpC, NONE_F),
          situation('Palle break trasformate', k.press.sit.bpF, R.press.sit.bpF, NONE_F),
          situation('Tie-break · punti vinti', k.press.sit.tb, R.press.sit.tb),
        ];
      },
      // "In y partite": all the matches of the window (1 for a single match), as in KPI 3.
      foot: k => `Su ${plural(isTrend ? series.length : 1, 'partita', 'partite')}, ${plural(k.press.p.n, 'punto', 'punti')} sotto pressione (30-30, 40-40, palla break, tie-break) vs ${plural(k.press.base.n, 'punto normale', 'punti normali')}` },
    { key: 'psych', num: '6', name: 'Psicologia', mainLabel: 'Punti puliti subito dopo un errore',
      val: k => k.psych.after.v, dec: 0, unit: '%', higherBetter: true, eps: 1, scale: '% punti puliti dopo un errore',
      empty: NONE,
      rows: (k, R, one) => {
        const y = k.psych;
        const yr = R.psych;
        // Trend: average chains per match and record of the window; a single match (or `one`): its own numbers.
        const agg = isTrend && !one;
        const chains = agg ? (series.length ? series.reduce((s, m) => s + m.psych.chains, 0) / series.length : null) : y.chains;
        const maxLost = agg ? (series.length ? Math.max(...series.map(m => m.psych.maxLost)) : null) : y.maxLost;
        return [
          withDelta(row('Indice di reset', '1 = l’errore non lo condiziona, < 1 = si porta dietro l’errore', y.reset == null ? NONE : fmt(y.reset, 2)), y.reset, yr.reset, true, 2, 0.02),
          nv(row('Errori a catena', '2 o più errori di fila', chains == null ? NONE : agg ? `${fmt(chains, 1)} a partita` : String(chains)), chains, false, agg ? 0.2 : 1),
          withDelta(row('Game dopo un break subito', y.afterBreak.n ? `${y.afterBreak.clean} puliti su ${y.afterBreak.n} giocati nel game successivo` : 'nessun break subito', y.afterBreak.n ? `${fmt(y.afterBreak.v)}%` : NONE), y.afterBreak.v, yr.afterBreak.v, true),
          nv(row('Max punti persi di fila', isTrend ? 'record nel periodo' : 'in questa partita', maxLost == null ? NONE : String(maxLost)), maxLost, false, 1),
        ];
      },
      foot: (k, g) => `Calcolato su ${plural(k.psych.after.n, 'punto giocato', 'punti giocati')} subito dopo un doppio fallo o un errore gratuito${on(g(m => m.psych.after.n > 0), ', in')}.` },
  ];

  return defs.map(d => {
    const cur = d.val(K);
    const show = (v: number | null | undefined) => v == null ? d.empty ?? '–' : `${d.signed ? fmtSigned(v, d.dec) : fmt(v, d.dec)}${d.unit}`;
    const frequencyOf = (v: number | null | undefined) => d.frequency ? perGameFrequency(v)?.text ?? null : null;
    let chip: KpiCardModel['chip'];
    let spark: KpiCardModel['spark'];
    let sparkEmpty: string | undefined;
    if (isTrend) {
      const values = series.map(d.val);
      const last = values.at(-1);
      // KPI 1 chip: lowercase and without the repeated "game" ("ultima 3 ogni 10", "ultima meno di 1 ogni 10",
      // "ultima nessuno"); "ogni game" keeps the word, "ultima 2 ogni" would be a broken sentence.
      const lastFrequency = frequencyOf(last);
      const lastText = d.frequency ? (lastFrequency ?? '–').replace(/^./, c => c.toLowerCase()).replace(/(ogni \d+) game$/, '$1') : show(last);
      chip = { text: `ultima ${lastText}`, tone: tone(last != null && cur != null ? last - cur : null, d.higherBetter, d.eps) };
      // The chart shows the raw values (KPI 1: double faults per game with 2 decimals, not the frequency).
      // No match with a value: no chart (its scale, average line and last point would be made up).
      const pct = d.unit === '%';
      if (values.every(v => v == null)) sparkEmpty = d.noChart ?? 'Nessun dato nel periodo';
      else spark = { values, label: `Andamento di ${d.mainLabel.toLowerCase()} nelle ultime ${values.length} partite`, scale: d.scale,
        options: { pct, unitShort: pct ? '%' : '', signed: !!d.signed, dec: d.dec, hb: d.higherBetter },
        ...lastFrequency ? { lastDetail: lastFrequency } : {} };
    } else {
      const ref = d.val(REF);
      const delta = cur == null || ref == null ? null : cur - ref;
      chip = { text: `${fmtSigned(delta, d.dec)} vs media`, tone: tone(delta, d.higherBetter, d.eps) };
    }
    let rows = d.rows(K, REF);
    const lastK = series.at(-1);
    if (isTrend && lastK) {
      // Same rows on the last match of the window, paired by position.
      const lastRows = d.rows(lastK, REF, true);
      rows = rows.map((r, i) => {
        const l = lastRows[i];
        return l ? { ...r, delta: lastChip(r, l) } : r;
      });
    }
    const segments = d.stack?.(K).filter(s => !d.hideZeroStack || s.v > 0);
    const stack = segments?.length === 0 ? undefined : segments?.map(s => ({ label: s.label, pct: Math.max(0, s.v), text: `${fmt(s.v)}%`, color: s.color }));
    const explained = frequencyOf(cur);
    return {
      key: d.key, num: d.num, name: d.name, mainLabel: d.mainLabel, main: show(cur),
      ...d.caption ? { mainCaption: d.caption(isTrend) } : {},
      ...explained ? { mainUnit: explained } : {}, chip, spark, ...sparkEmpty ? { sparkEmpty } : {}, stack,
      ...stack && d.stackTitle ? { stackTitle: d.stackTitle(K) } : {},
      ...stack && d.stackNote ? { stackNote: d.stackNote } : {},
      ...stack && d.stackColon ? { stackColon: true } : {},
      rows: rows.map(({ num: _num, hb: _hb, eps: _eps, ...r }) => r), foot: d.foot(K, games),
    };
  });
}
