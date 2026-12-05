import { describe, expect, it } from 'vitest';
import { computeKpis, computeWindow, type ConsistencyKpis } from './consistencyKpis';
import { buildCards, type CardRow, type CardsInput, type KpiCardModel } from './kpiCards';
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
    // 4/7 errors in the first 4 shots in the window, 0/3 in the last match.
    const r = rowOf(cards, 'errors', 'Primi 4 colpi');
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

  it('a value missing in the last match (no tie-break) shows "ultima –" in grey', () => {
    const r = rowOf(cards, 'press', 'Tie-break · punti vinti');
    expect(r.delta).toEqual({ text: 'ultima –', tone: 'neutral', ariaLabel: 'Ultima partita: dato non disponibile' });
  });

  it('follows the last match of the window', () => {
    // Window m1, m2: the last match is m2 (2/2 errors in the first 4 shots, like the window).
    expect(rowOf(trend([M1, M2]), 'errors', 'Primi 4 colpi').delta).toMatchObject({ text: 'ultima 100%', tone: 'neutral' });
    // Same window in another order: the chip follows the new last match.
    expect(rowOf(trend([M2, M3]), 'serve', 'Prime in campo').delta?.text).toBe('ultima 67%');
    expect(rowOf(trend([M3, M2]), 'serve', 'Prime in campo').delta?.text).toBe('ultima 100%');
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
