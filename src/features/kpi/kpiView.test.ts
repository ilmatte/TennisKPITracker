import { describe, expect, it } from 'vitest';
import type { ScoredPoint } from '../../types';
import { computeWindow } from './consistencyKpis';
import { detectPatterns } from './detectPatterns';
import { buildKpiMatches, KpiCache, windowOf } from './kpiView';
import { holdGame, scoredGames, testMatch, type PointSpec } from './testFixtures';

const error = (serving: boolean): PointSpec => ({ serving, won: false, type: 'free_error', shots: 6 });

describe('kpiView', () => {
  it('keeps only concluded matches of the player, in chronological order', () => {
    const points = scoredGames([holdGame(true)]);
    const entries = [
      { match: testMatch({ id: 'b', match_date: '2026-11-20' }), points },
      { match: testMatch({ id: 'a', match_date: '2026-11-10' }), points },
      { match: testMatch({ id: 'live', match_date: '2026-11-25', status_id: 2 }), points },
      { match: testMatch({ id: 'empty', match_date: '2026-11-26' }), points: [] as ScoredPoint[] },
      { match: testMatch({ id: 'other', player_id: 'p2' }), points },
    ];
    expect(buildKpiMatches('p1', entries, new KpiCache()).map(m => m.match.id)).toEqual(['a', 'b']);
  });

  it('"Ultime 10" with fewer matches shows all of them', () => {
    expect(windowOf([1, 2, 3], 10)).toEqual([1, 2, 3]);
    expect(windowOf([1, 2, 3, 4, 5, 6], 5)).toEqual([2, 3, 4, 5, 6]);
    expect(windowOf([1, 2, 3], 0)).toEqual([1, 2, 3]);
  });

  it('caches by player: two players with different data never share KPIs or analyses', () => {
    const cache = new KpiCache();
    // Same match id and same window for both players, different points.
    const clean = scoredGames([holdGame(true), holdGame(false).map(spec => ({ ...spec, won: true }))]);
    // Three chains of two errors in a row.
    const sloppy = scoredGames([[
      error(true), error(true), { serving: true, won: true }, error(true), error(true), { serving: true, won: true }, error(true), error(true),
    ]]);
    const marco = buildKpiMatches('marco', [{ match: testMatch({ id: 'm1', player_id: 'marco' }), points: clean }], cache);
    const luca = buildKpiMatches('luca', [{ match: testMatch({ id: 'm1', player_id: 'luca' }), points: sloppy }], cache);
    expect(marco[0].k.clean.v).toBe(100);
    expect(luca[0].k.clean.v).not.toBe(100);
    const marcoWindow = cache.window('marco', 'w10', marco);
    const lucaWindow = cache.window('luca', 'w10', luca);
    expect(marcoWindow).not.toBe(lucaWindow);
    expect(marcoWindow.clean.v).toBe(100);
    expect(cache.window('marco', 'w10', marco)).toBe(marcoWindow);
    const ids = (name: string, k: typeof marcoWindow) => detectPatterns({ k }, 'match', name).map(p => p.id);
    expect(ids('Luca', lucaWindow)).toContain('Y02');
    expect(ids('Marco', marcoWindow)).not.toContain('Y02');
  });

  it('recomputes a match when its points change', () => {
    const cache = new KpiCache();
    const match = testMatch();
    const points = scoredGames([holdGame(true)]);
    const before = cache.match('p1', match, points);
    const edited = points.map((point, i) => i === 0 ? { ...point, point_type_id: 2, won: false, updated_at: 'z' } : point);
    const after = cache.match('p1', match, edited);
    expect(after).not.toBe(before);
    expect(after.k.clean.v).toBe(75);
  });

  it('computes a window of 10 matches (about 2,000 points) and its patterns within 50 ms', () => {
    // 10 matches × 25 games × 8 points = 2,000 points with a mix of outcomes, contexts and shot counts.
    const matches = Array.from({ length: 10 }, (_, m) => buildKpiMatches('p1', [{
      match: testMatch({ id: `m${m}`, match_date: `2026-10-${String(m + 10)}` }),
      points: scoredGames(Array.from({ length: 25 }, (_, g) => Array.from({ length: 8 }, (_, i): PointSpec => {
        const serving = g % 2 === 0;
        const kind = (m * 7 + g * 3 + i) % 6;
        return kind === 0 ? { serving, won: false, type: 'free_error', shots: 2 + (i % 9), context: i % 3 === 0 ? 'attack' : null }
          : kind === 1 && serving ? { serving, won: false, type: 'double_fault' }
          : { serving, won: kind % 2 === 0, shots: 1 + ((g + i) % 12), context: i % 4 === 0 ? 'defense' : null };
      }))),
    }], new KpiCache())[0]);
    expect(matches.reduce((s, m) => s + m.points.length, 0)).toBe(2000);
    const started = performance.now();
    const k = computeWindow(matches.map(m => m.points));
    const series = { clean: matches.map(m => m.k.clean.v), first: matches.map(m => m.k.serve.first.v), dfGame: matches.map(m => m.k.serve.dfGame) };
    detectPatterns({ k, series }, 'trend', 'Marco');
    expect(performance.now() - started).toBeLessThan(50);
  });
});
