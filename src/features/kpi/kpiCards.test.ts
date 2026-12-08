import { describe, expect, it } from 'vitest';
import { computeKpis, computeWindow, type ConsistencyKpis } from './consistencyKpis';
import { buildCards, buildHero, buildHeroInfo, heroTrend, type CardRow, type CardsInput, type KpiCardModel } from './kpiCards';
import { KPI_COPY } from './kpiCopy';
import { computeTrendChart } from './trendChart';
import { detectPatterns } from './detectPatterns';
import { deriveContext } from './kpiPoints';
import { scoredGames, testMatch, type PointSpec } from './testFixtures';

// Points of one service game of my player, described with their shot count.
const W = (shots = 5, second = false): PointSpec => ({ serving: true, won: true, shots, second });
const E = (shots: number): PointSpec => ({ serving: true, won: false, type: 'free_error', shots });

const pointsOf = (games: PointSpec[][]) => deriveContext(testMatch(), scoredGames(games));

/** m1: one chain, max 2 lost in a row, 2/2 errors in the first 4 shots, all first serves.
 *  m2: no chain, max 1 lost, 2/2 errors in the first 4 shots, all first serves.
 *  m3 (the most recent): one chain, max 3 lost, 0/3 errors in the first 4 shots, 4/6 first serves; pressure
 *  points from 30-30 with longer rallies than the base points. No tie-break in any match. */
const M1 = pointsOf([[E(2), E(2), W(), W(), W(), W()]]);
const M2 = pointsOf([[E(2), W(), E(2), W(), W(9), W()]]);
const M3 = pointsOf([[W(2), W(2, true), E(6), E(6), E(7), W(4, true)]]);

function trend(matches: (typeof M1)[]): KpiCardModel[] {
  const series = matches.map(computeKpis);
  const k = computeWindow(matches);
  return buildCards({ view: 'trend', k, ref: k, series, refSeries: series });
}

const card = (cards: KpiCardModel[], key: KpiCardModel['key']) => cards.find(c => c.key === key)!;
const rowOf = (cards: KpiCardModel[], key: KpiCardModel['key'], label: string): CardRow =>
  card(cards, key).rows.find(r => r.label === label)!;

describe('KPI cards · "ultima" chip on every row (trend)', () => {
  const cards = trend([M1, M2, M3]);

  it('puts the chip on every detail row of the 6 cards', () => {
    for (const c of cards) for (const r of c.rows) expect(r.delta?.text, `${c.key} · ${r.label}`).toMatch(/^ultima /);
  });

  it('"higher is better" row: last match worse than the window is red', () => {
    // 16/18 first serves in the window, 4/6 in the last match.
    const r = rowOf(cards, 'serve', 'Prime in campo');
    expect(r.value).toBe('89%');
    expect(r.delta).toEqual({ text: 'ultima 67%', tone: 'bad', ariaLabel: 'Ultima partita: 67%, peggio del periodo' });
  });

  it('"lower is better" row: fewer errors in the last match is green', () => {
    // 4/7 points lost in the first 4 shots in the window, 0/3 in the last match.
    const r = rowOf(cards, 'errors', 'Perso nei Primi 4 colpi');
    expect(r.value).toBe('57%');
    expect(r.delta).toMatchObject({ text: 'ultima 0%', tone: 'good' });
    expect(r.bar).toBeDefined();
  });

  it('rally length under pressure has no better direction: always grey', () => {
    const r = rowOf(cards, 'press', 'Lunghezza media dello scambio');
    expect(r.delta?.text).toMatch(/^ultima [+−]\d/);
    expect(r.delta?.tone).toBe('neutral');
    expect(r.delta?.ariaLabel).not.toMatch(/periodo/);
  });

  it('chains: the average per match vs the number of the last match', () => {
    // 1, 0, 1 chains: 0,7 per match; the last match has 1, worse by more than 0,2.
    const r = rowOf(cards, 'psych', 'Errori a catena');
    expect(r.value).toBe('0,7 a partita');
    expect(r.delta).toMatchObject({ text: 'ultima 1', tone: 'bad' });
  });

  it('max lost in a row: the record of the window vs the last match', () => {
    // 2, 1, 3: the last match equals the record → grey.
    const r = rowOf(cards, 'psych', 'Max punti persi di fila');
    expect(r.value).toBe('3');
    expect(r.delta).toMatchObject({ text: 'ultima 3', tone: 'neutral' });
    // Window m1, m2: record 2, last 1 → green.
    const r2 = rowOf(trend([M1, M2]), 'psych', 'Max punti persi di fila');
    expect(r2.value).toBe('2');
    expect(r2.delta).toMatchObject({ text: 'ultima 1', tone: 'good' });
  });

  it('a value missing in the last match (no tie-break) shows "ultima Nessuno" in grey', () => {
    const r = rowOf(cards, 'press', 'Tie-break · punti vinti');
    expect(r).toMatchObject({ value: 'Nessuno', sub: 'nessun punto' });
    expect(r.delta).toEqual({ text: 'ultima Nessuno', tone: 'neutral', ariaLabel: 'Ultima partita: nessuno' });
  });

  it('follows the last match of the window', () => {
    // Window m1, m2: the last match is m2 (2/2 errors in the first 4 shots, like the window).
    expect(rowOf(trend([M1, M2]), 'errors', 'Perso nei Primi 4 colpi').delta).toMatchObject({ text: 'ultima 100%', tone: 'neutral' });
    // Same window in another order: the chip follows the new last match.
    expect(rowOf(trend([M2, M3]), 'serve', 'Prime in campo').delta?.text).toBe('ultima 67%');
    expect(rowOf(trend([M3, M2]), 'serve', 'Prime in campo').delta?.text).toBe('ultima 100%');
  });

  it('KPI 2: lost points by phase, bars without the ×3 factor, free errors still ×3, "Mai" for an empty phase', () => {
    const c = card(trend([M1, M2]), 'errors');
    expect(c.name).toBe('Errore · Punto perso');
    expect(c.mainLabel).toBe('Percentuale punti persi sui punti giocati');
    // m1 + m2: 12 points, none a double fault, 4 lost → 33,3%.
    expect(c.main).toBe('33,3%');
    const first = c.rows.find(r => r.label === 'Perso nei Primi 4 colpi')!;
    expect(first.sub).toBe('4 persi su 4 punti chiusi entro 4 colpi · risposta e +1');
    expect(first.value).toBe('100%');
    expect(first.bar?.pct).toBe(100);
    const build = c.rows.find(r => r.label === 'Perso in Costruzione · 5–8 colpi')!;
    expect(build.sub).toBe('0 persi su 7 punti chiusi entro 5-8 colpi');
    expect(build.value).toBe('0%');
    const rally = c.rows.find(r => r.label === 'Perso in Rally · 9+ colpi')!;
    expect(rally.sub).toBe('0 persi su 1 punto chiuso a 9+ colpi');
    // 4 free errors on 12 points: 33,3%, bar 33,3 × 3 clamped to 100.
    const ue = c.rows.find(r => r.label === 'Errori gratuiti sui punti giocati')!;
    expect(ue.value).toBe('33,3%');
    expect(ue.bar?.pct).toBe(100);
    expect(c.rows.find(r => r.label === 'Errore in attacco')).toMatchObject({ value: 'Mai', delta: { text: 'ultima Mai', tone: 'neutral' } });
    expect(c.rows.find(r => r.label === 'Errori in difesa')?.value).toBe('Mai');
    // m3 only: no point of 9+ shots.
    const m3 = card(trend([M3]), 'errors');
    const emptyRally = m3.rows.find(r => r.label === 'Perso in Rally · 9+ colpi')!;
    expect(emptyRally.value).toBe('Mai');
    expect(emptyRally.delta?.text).toBe('ultima Mai');
    expect(emptyRally.bar).toBeUndefined();
  });

  it('KPI 2: phase bar = error rate, not ×3', () => {
    // 1 lost of 3 points of 5–8 shots: 33%, bar 33 (it was 100 with the ×3).
    const k = computeKpis(pointsOf([[E(6), W(6), W(6), W(2)]]));
    const c = card(buildCards({ view: 'match', k, ref: k, series: [k], refSeries: [k] }), 'errors');
    expect(c.rows.find(r => r.label === 'Perso in Costruzione · 5–8 colpi')?.bar?.pct).toBeCloseTo(100 / 3);
  });

  it('KPI 2: distribution bar of the rally length sums to 100% and hides the empty phases', () => {
    const c = card(trend([M1, M2]), 'errors');
    expect(c.stack?.map(s => s.label)).toEqual(['Primi 4 colpi', 'Costruzione', 'Rally']);
    expect(c.stack?.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100);
    expect(card(trend([M3]), 'errors').stack?.map(s => s.label)).toEqual(['Primi 4 colpi', 'Costruzione']);
  });

  it('KPI 2: attack and defence are lost points with that context ÷ all the points; the note counts the matches the rows use', () => {
    const A = (won: boolean, context: 'attack' | 'defense'): PointSpec => ({ serving: true, won, shots: 6, context });
    const withContext = pointsOf([[A(false, 'attack'), A(true, 'attack'), A(false, 'defense'), W(), W(), W(), W(), W(), W(), W()]]);
    const series = [computeKpis(M1), computeKpis(withContext)];
    const k = computeWindow([M1, withContext]);
    const c = card(buildCards({ view: 'trend', k, ref: k, series, refSeries: series }), 'errors');
    // 1 attack lost and 1 defence lost on 16 points.
    expect(c.rows.find(r => r.label === 'Errore in attacco')).toMatchObject({ value: '6%', sub: '1 punto perso in attacco su 16 punti giocati' });
    expect(c.rows.find(r => r.label === 'Errori in difesa')?.value).toBe('6%');
    expect(c.foot).toBe('Percentuale errori su punti chiusi in ogni fase, su 2 partite.');
    expect(c.stackTitle).toBe('Durata dei punti · su 16 punti giocati');
    expect(c.stackNote).toBe('Quota dei punti chiusi in ogni fase. Le righe sotto dicono quanti di quei punti sono persi.');
  });

  it('leaves the main value, its chip and the mini chart as they were', () => {
    const c = card(cards, 'serve');
    expect(c.chip.text).toMatch(/^ultima /);
    expect(c.spark?.values).toHaveLength(3);
    expect(Object.keys(c.rows[0]).sort()).toEqual(['delta', 'label', 'sub', 'value']);
  });
});

describe('KPI cards · single match (unchanged)', () => {
  const k = computeKpis(M3);
  const refSeries = [M1, M2, M3].map(computeKpis);
  const ref: ConsistencyKpis = computeWindow([M1, M2, M3]);
  const input: CardsInput = { view: 'match', k, ref, series: [], refSeries };

  it('rows keep the "vs media" gap where they had it and no chip elsewhere', () => {
    const cards = buildCards(input);
    expect(rowOf(cards, 'serve', 'Prime in campo').delta).toEqual({ text: '−22', tone: 'bad' });
    expect(rowOf(cards, 'press', 'Lunghezza media dello scambio').delta).toBeUndefined();
    expect(rowOf(cards, 'psych', 'Errori a catena')).toEqual({ label: 'Errori a catena', sub: '2 o più errori di fila', value: '1' });
    expect(rowOf(cards, 'psych', 'Max punti persi di fila').value).toBe('3');
    expect(cards).toMatchSnapshot();
  });
});

describe('KPI cards · notes count the matches with data (trend)', () => {
  it('adds the matches of the window that have data for the KPI, singular and plural', () => {
    const cards = trend([M1, M2, M3]);
    // One service game per match, no double fault.
    expect(card(cards, 'serve').foot).toBe('0 doppi falli in 3 game al servizio (tie-break esclusi) su 3 partite.');
    // Only m2 has a rally of 9+ shots; the note counts all the matches of the window.
    expect(card(cards, 'hold').foot).toBe('Calcolato su 1 scambio da 9 colpi in su, giocati in 3 partite.');
    expect(card(cards, 'plus1').foot).toMatch(/^Su \d+ punti al servizio in 3 partite, doppi falli esclusi/);
  });

  it('a single match keeps the note without the matches', () => {
    const k = computeKpis(M3);
    const cards = buildCards({ view: 'match', k, ref: k, series: [], refSeries: [k] });
    expect(card(cards, 'serve').foot).toBe('0 doppi falli in 1 game al servizio (tie-break esclusi).');
  });
});

describe('KPI 1 · double faults as a frequency', () => {
  it('shows the big number and the "ultima" chip as a frequency', () => {
    // No double fault in the window nor in the last match.
    const c = card(trend([M1, M2, M3]), 'serve');
    expect([c.main, c.mainUnit]).toEqual(['0', 'nessuno']);
    expect(c.chip.text).toBe('ultima nessuno');
    expect(c.spark?.lastDetail).toBe('nessuno');
  });

  it('the "ultima" chip does not repeat "game" after the number of games', () => {
    // m4: 1 double fault in its single service game; window m3 + m4.
    const M4 = pointsOf([[{ serving: true, won: false, type: 'double_fault', shots: 0, second: true }, W(), W(), W()]]);
    const both = card(trend([M3, M4]), 'serve');
    expect(both.chip.text).toBe('ultima 1 ogni game');
    // Window: 1 double fault in 2 service games → 0,50 explained as "1 ogni 2 game"; last point: "1 ogni game".
    expect([both.main, both.mainUnit]).toEqual(['0,5', '1 ogni 2 game']);
    expect(both.spark?.lastDetail).toBe('1 ogni game');
    expect(card(trend([M3, M4]), 'errors').spark?.lastDetail).toBeUndefined();
    const k = computeKpis(M4);
    expect(card(buildCards({ view: 'trend', k, ref: k, series: [{ ...k, serve: { ...k.serve, dfGame: 0.3 } }], refSeries: [k] }), 'serve').chip.text).toBe('ultima 3 ogni 10');
    expect(card(buildCards({ view: 'trend', k, ref: k, series: [{ ...k, serve: { ...k.serve, dfGame: 0.02 } }], refSeries: [k] }), 'serve').chip.text).toBe('ultima meno di 1 ogni 10');
  });

  it('labels the rows with the real denominators of the window', () => {
    const cards = trend([M1, M2, M3]);
    expect(rowOf(cards, 'serve', 'Prime in campo').sub).toBe('16 su 18 punti al servizio');
    expect(rowOf(cards, 'serve', 'Seconda sicura').sub).toBe('2 su 2 seconde giocate');
    expect(rowOf(trend([M3]), 'serve', 'Seconda sicura').sub).toBe('2 su 2 seconde giocate');
  });
});

describe('Punti puliti · trend indicator and info', () => {
  it('↑ / ↓ from 1 percentage point, = in between, nothing with one match', () => {
    expect(heroTrend(81, 80, 3)?.symbol).toBe('↑');
    expect(heroTrend(80.9, 80, 3)?.symbol).toBe('=');
    expect(heroTrend(79, 80, 3)).toMatchObject({ symbol: '↓', tone: 'bad' });
    expect(heroTrend(79.5, 80, 3)?.symbol).toBe('=');
    expect(heroTrend(70, 70, 1)).toBeUndefined();
  });

  it('labels the worst match "Peggiore"', () => {
    const series = [M1, M2, M3].map(computeKpis);
    const hero = buildHero({ view: 'trend', k: computeWindow([M1, M2, M3]), ref: series[0], series, refSeries: series });
    expect(hero.stats.map(s => s.label)).toEqual(['Ultima', 'Media', 'Peggiore']);
    expect(hero.trend).toBeDefined();
  });

  it('adapts the info texts to the window', () => {
    expect(buildHeroInfo(10)[0].text).toContain('tutte le partite tra le ultime 10, compresi');
    expect(buildHeroInfo(5)[2].text).toBe('è la percentuale di punti puliti della peggiore partita tra le ultime 5.');
    expect(buildHeroInfo(0)[2].text).toBe('è la percentuale di punti puliti della peggiore partita tra tutte le partite.');
    expect(buildHeroInfo(10).map(i => i.title)).toEqual(['Punti puliti', 'Frecce', 'Peggiore', 'Perché seguire il Peggiore']);
  });
});

describe('KPI info copy', () => {
  it('has an entry for every row of every card, and no stale entry', () => {
    for (const view of ['trend', 'match'] as const) {
      const k = computeWindow([M1, M2, M3]);
      const series = [M1, M2, M3].map(computeKpis);
      for (const c of buildCards({ view, k, ref: k, series: view === 'trend' ? series : [], refSeries: series })) {
        expect(Object.keys(KPI_COPY[c.key].rows).sort(), c.key).toEqual(c.rows.map(r => r.label).sort());
        expect(KPI_COPY[c.key].main.how.length).toBeGreaterThan(20);
      }
    }
  });
});

describe('Windows with 1 and 2 matches', () => {
  const clean = (ms: (typeof M1)[]) => {
    const series = ms.map(computeKpis);
    const k = computeWindow(ms);
    return { k, series, ids: detectPatterns({ k, series: { clean: series.map(s => s.clean.v) } }, 'trend', 'Ale').filter(p => p.kpi === 'clean').map(p => p.id) };
  };

  it('1 match: no arrow, no clean-points pattern, notes in the singular', () => {
    const { k, series, ids } = clean([M3]);
    const hero = buildHero({ view: 'trend', k, ref: k, series, refSeries: series });
    expect(hero.trend).toBeUndefined();
    expect(hero.stats.find(s => s.label === 'Peggiore')?.value).toBe(hero.stats.find(s => s.label === 'Ultima')?.value);
    expect(ids).toEqual([]);
    expect(card(trend([M3]), 'serve').foot).toBe('0 doppi falli in 1 game al servizio (tie-break esclusi) su 1 partita.');
  });

  it('2 matches: the clean-points patterns can already fire', () => {
    // m1 and m2: 4/6 clean, m3: 3/6 clean → worst down from 67% to 50%.
    const { ids } = clean([M1, M3]);
    expect(ids).toEqual(expect.arrayContaining(['P01', 'P03']));
    expect(ids).not.toContain('P02');
    expect(card(trend([M1, M3]), 'serve').foot).toMatch(/su 2 partite\.$/);
  });
});

describe('Trend charts · unit and direction of every card', () => {
  it('follows the table of the design', () => {
    const cards = trend([M1, M2, M3]);
    const of = (key: KpiCardModel['key']) => { const sp = card(cards, key).spark!; return [sp.scale, sp.options]; };
    expect(of('serve')).toEqual(['doppi falli per game', { pct: false, unitShort: '', signed: false, dec: 2, hb: false }]);
    expect(of('errors')).toEqual(['% punti persi sui punti giocati', { pct: true, unitShort: '%', signed: false, dec: 1, hb: false }]);
    expect(of('hold')).toEqual(['% vinti negli scambi 9+', { pct: true, unitShort: '%', signed: false, dec: 0, hb: true }]);
    expect(of('plus1')).toEqual(['% vinti entro il +1 su totale punti al servizio', { pct: true, unitShort: '%', signed: false, dec: 0, hb: true }]);
    expect(of('press')).toEqual(['scarto percentuale punti vinti: pressione − normali', { pct: false, unitShort: '', signed: true, dec: 0, hb: true }]);
    expect(of('psych')).toEqual(['% punti puliti dopo un errore', { pct: true, unitShort: '%', signed: false, dec: 0, hb: true }]);
    const series = [M1, M2, M3].map(computeKpis);
    const hero = buildHero({ view: 'trend', k: computeWindow([M1, M2, M3]), ref: series[0], series, refSeries: series });
    expect([hero.spark?.scale, hero.spark?.options]).toEqual(['% di punti puliti', { pct: true, unitShort: '%', dec: 0, hb: true }]);
  });

  it('a missing value (no 9+ rally) stays null in the series', () => {
    // Only m2 has a rally of 9+ shots.
    expect(card(trend([M1, M2, M3]), 'hold').spark?.values).toEqual([null, 100, null]);
  });

  it('matches without a 9+ rally get no point; with none in the window, a text replaces the chart', () => {
    const c = computeTrendChart([null, 100, null, 50], ['1', '2', '3', '4'], { pct: true, unitShort: '%', dec: 0, hb: true });
    // Points only for the 2 matches with a value: one dot (100%) and the last point (50%).
    expect(c.dots?.match(/M/g)).toHaveLength(1);
    expect(c.last.label).toBe('50%');
    const empty = card(trend([M1, M3]), 'hold');
    expect(empty.spark).toBeUndefined();
    expect(empty.sparkEmpty).toBe('Nessuno scambio a 9+ colpi');
    expect(card(trend([M1, M2, M3]), 'hold').sparkEmpty).toBeUndefined();
  });
});

describe('KPI 3 and KPI 4 · counts in the rows', () => {
  const cards = trend([M1, M2, M3]);

  it('KPI 3: "Media" caption, x su y rows, "Nessuno" with no points', () => {
    const c = card(cards, 'hold');
    expect(c.mainCaption).toBe('Media punti vinti negli scambi lunghi (9+) (doppi falli esclusi)');
    expect(c.chip.text).toBe('ultima Nessuno');
    expect(c.rows.map(r => r.label)).toEqual(['Vinti in costruzione · 5–8 colpi', 'Vinti in rally · 9+ colpi', 'Risposte in campo', 'Resa dell’attacco']);
    expect(rowOf(cards, 'hold', 'Vinti in rally · 9+ colpi')).toMatchObject({ sub: '1 vinto su 1 punto chiuso a 9+ colpi', value: '100%', delta: { text: 'ultima Nessuno' } });
    expect(rowOf(cards, 'hold', 'Resa dell’attacco')).toMatchObject({ sub: 'nessun attacco', value: 'Nessuno' });
    const one = buildCards({ view: 'match', k: computeKpis(M3), ref: computeKpis(M3), series: [], refSeries: [] });
    expect(card(one, 'hold')).toMatchObject({ main: 'Nessuno', mainCaption: 'Punti vinti negli scambi lunghi (9+) (doppi falli esclusi)' });
  });

  it('KPI 4: "Errori al +1" counts every point lost at the 3rd shot, not only free errors', () => {
    const forced = pointsOf([[{ serving: true, won: false, type: 'lose', shots: 3 }, W(2), W(), W()]]);
    const k = computeKpis(forced);
    expect(k.plus1.all).toMatchObject({ e3: 0, l3: 1, lost3: 25 });
    const c = card(buildCards({ view: 'match', k, ref: k, series: [], refSeries: [] }), 'plus1');
    expect(c.rows.at(-1)).toMatchObject({ sub: '1 punto perso al 3° colpo su 4 punti al servizio', value: '25%' });
    expect(c.stack?.map(s => s.text)).toEqual(['25%', '0%', '25%', '50%']);
  });
});
