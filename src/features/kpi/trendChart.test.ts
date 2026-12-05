import { describe, expect, it } from 'vitest';
import examplesJson from '../../../design/kpi-consistenza/andamento-grafici/riferimento/esempi-grafico.json?raw';
import { axisDate, computeTrendChart, type TrendChartOptions } from './trendChart';

interface Example {
  input: { vals: (number | null)[]; dates: string[]; opts: TrendChartOptions & { dark?: boolean } };
  scalaY: string[];
  dateMostrate: string[];
  media: string;
  ultima: string;
  direzione: string;
  ultimoPunto: { x: number; y: number };
  linea: string;
}

const examples = JSON.parse(examplesJson) as Record<string, Example>;

describe('computeTrendChart · esempi-grafico.json (reference)', () => {
  it.each(Object.entries(examples))('%s', (_name, e) => {
    const c = computeTrendChart(e.input.vals, e.input.dates, e.input.opts);
    expect(c.yTicks.map(t => t.label)).toEqual(e.scalaY);
    expect(c.xLabels.map(t => t.label)).toEqual(e.dateMostrate);
    expect(c.avgValue).toBe(e.media);
    expect(c.last.label).toBe(e.ultima);
    expect(c.better).toBe(e.direzione);
    expect(c.last.x).toBeCloseTo(e.ultimoPunto.x, 1);
    expect(c.last.y).toBeCloseTo(e.ultimoPunto.y, 1);
    expect(c.line.trim()).toBe(e.linea);
  });
});

describe('computeTrendChart · edge cases', () => {
  it('one match: a centred point, no line segment, the average equals the last value', () => {
    const c = computeTrendChart([72], ['5 ott'], { pct: true, unitShort: '%', dec: 0, hb: true });
    expect(c.last.x).toBeCloseTo(38 + (326 - 38 - 14) / 2, 5);
    expect(c.line.trim()).not.toContain('L');
    expect(c.area).toBeNull();
    expect(c.dots).toBeNull();
    expect(c.avgValue).toBe('72%');
    expect(c.last.label).toBe('72%');
    expect(c.xLabels).toEqual([expect.objectContaining({ label: '5 ott', last: true })]);
  });

  it('missing value: the line breaks and the average ignores it', () => {
    const c = computeTrendChart([60, null, 70], ['a', 'b', 'c'], { pct: true, unitShort: '%', dec: 0, hb: true });
    expect(c.line.match(/M/g)).toHaveLength(2);
    expect(c.avgValue).toBe('65%');
  });

  it('percentages stay within 0–100, unsigned values never go below 0', () => {
    const pct = computeTrendChart([98, 100, 95], ['a', 'b', 'c'], { pct: true, unitShort: '%', dec: 0, hb: true });
    expect(pct.yTicks.at(-1)?.label).toBe('100%');
    const low = computeTrendChart([0, 0.1, 0.05], ['a', 'b', 'c'], { dec: 2, hb: false });
    expect(low.yTicks[0].label).toBe('0');
  });

  it('signed scale: always includes zero, marked by its own line', () => {
    const c = computeTrendChart([4, 9, 6], ['a', 'b', 'c'], { signed: true, dec: 0, hb: true });
    expect(c.yTicks.map(t => t.label)).toContain('0');
    expect(c.zero).not.toBeNull();
    expect(computeTrendChart([4, 9], ['a', 'b'], { pct: true, dec: 0 }).zero).toBeNull();
  });

  it('follows the width of the card', () => {
    const c = computeTrendChart([1, 2, 3], ['a', 'b', 'c'], { dec: 0 }, 400);
    expect(c.last.x).toBeCloseTo(400 - 14 - 8, 5);
    expect(c.grid).toContain('H386');
  });

  it('dates of the axis', () => {
    expect(axisDate('2026-11-16')).toBe('16 nov');
    expect(axisDate('2026-01-05')).toBe('5 gen');
  });
});
