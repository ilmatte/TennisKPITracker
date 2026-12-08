import { describe, expect, it } from 'vitest';
import { computeKpis, type ConsistencyKpis } from './consistencyKpis';
import { detectPatterns, fillTemplate, focusPatterns } from './detectPatterns';
import { deriveContext } from './kpiPoints';
import { PATTERN_CATALOG, type Pattern, type PatternSeries } from './patternCatalog';
import { scoredGames, testMatch, type PointSpec } from './testFixtures';
import { KPI_THRESHOLDS, resolveThresholds } from './thresholds';

/** Neutral KPIs: no pattern fires on them, in either scope. */
function neutral(): { k: ConsistencyKpis; series: PatternSeries } {
  const side = { n: 40, won: 50, first: 60, dfRate: 3, ue: 6, len: 5 };
  const sit = { n: 5, won: 2, v: 40 };
  return {
    k: {
      n: 200, nCtx: 200, clean: { v: 85, n: 200 },
      serve: { dfGame: 0.2, dfN: 2, svcGames: 10, first: { v: 62, n: 100 }, second: { v: 90, n: 38 } },
      errors: { rate: [{ v: 5, n: 60 }, { v: 5, n: 50 }, { v: 5, n: 40 }], total: 10, att: { n: 30, err: 10 }, dif: { v: 10, n: 20 },
        lostRate: [{ v: 40, n: 60, lost: 24 }, { v: 45, n: 50, lost: 23 }, { v: 50, n: 40, lost: 20 }], lostPer100: { v: 44, n: 150 },
        attLost: { n: 30, lost: 10, v: 5 }, difLost: { n: 20, lost: 12, v: 6 }, ctxPoints: 50 },
      hold: { long: { v: 50, n: 40, hits: 20 }, mid: { v: 50, n: 50, hits: 25 }, retIn: { v: 85, n: 90, hits: 77 }, attWin: { v: 50, n: 30, hits: 15 } },
      plus1: {
        all: { n: 90, unret: 20, w3: 10, e3: 2, within: 33, err3: 2, l3: 3, lost3: 3 },
        first: { n: 60, unret: 15, w3: 6, e3: 1, within: 35, err3: 2, l3: 2, lost3: 3 },
        second: { n: 30, unret: 5, w3: 4, e3: 1, within: 30, err3: 3, l3: 1, lost3: 3 },
      },
      press: {
        p: side, base: { ...side, n: 160, won: 53 },
        d: { won: -3, first: -2, df: 1, ue: 2, len: 0 },
        sit: { s3030: sit, deuce: sit, bpC: sit, bpF: sit, tb: sit },
      },
      psych: { after: { v: 81, n: 20 }, reset: 0.95, chains: 1, maxLost: 3, afterBreak: { v: 80, n: 10, d: -5, clean: 8 } },
    },
    series: { clean: [80, 82, 81, 83], first: [60, 60, 60, 60], dfGame: [0.2, 0.2, 0.2, 0.2] },
  };
}

type Mutation = (k: ConsistencyKpis, s: PatternSeries) => void;
interface Case { id: string; scope: 'match' | 'trend'; fire: Mutation; lowSample?: Mutation }

const CASES: Case[] = [
  { id: 'P01', scope: 'trend', fire: (_, s) => { s.clean = [70, 80]; }, lowSample: (_, s) => { s.clean = [70]; } },
  { id: 'P02', scope: 'trend', fire: (_, s) => { s.clean = [76, 80]; }, lowSample: (_, s) => { s.clean = [80]; } },
  { id: 'P03', scope: 'trend', fire: (_, s) => { s.clean = [84, 80]; }, lowSample: (_, s) => { s.clean = [80]; } },
  { id: 'S01', scope: 'match', fire: k => { k.serve.dfGame = 0.8; }, lowSample: k => { k.serve.dfGame = 0.8; k.serve.svcGames = 4; } },
  { id: 'S02', scope: 'trend', fire: (_, s) => { s.first = [55, 55, 62, 62]; s.dfGame = [0.2, 0.2, 0.4, 0.4]; },
    lowSample: (_, s) => { s.first = [55, 62, 62]; s.dfGame = [0.2, 0.4, 0.4]; } },
  { id: 'S03', scope: 'match', fire: k => { k.serve.first.v = 50; }, lowSample: k => { k.serve.first = { v: 50, n: 29 }; } },
  { id: 'E01', scope: 'match', fire: k => { k.errors.rate[0].v = 12; }, lowSample: k => { k.errors.rate[0] = { v: 12, n: 11 }; } },
  { id: 'E02', scope: 'match', fire: k => { k.errors.rate[1].v = 12; }, lowSample: k => { k.errors.rate[1] = { v: 12, n: 11 }; } },
  { id: 'E03', scope: 'trend', fire: k => { k.errors.rate[2].v = 12; }, lowSample: k => { k.errors.rate[2] = { v: 12, n: 11 }; } },
  { id: 'E04', scope: 'match', fire: k => { k.errors.att.err = 40; }, lowSample: k => { k.errors.att = { n: 5, err: 40 }; } },
  { id: 'T01', scope: 'match', fire: k => { k.hold.long.v = 60; }, lowSample: k => { k.hold.long = { v: 60, n: 11, hits: 7 }; } },
  { id: 'T02', scope: 'match', fire: k => { k.hold.long.v = 40; }, lowSample: k => { k.hold.long = { v: 40, n: 11, hits: 4 }; } },
  { id: 'T03', scope: 'match', fire: k => { k.hold.attWin = { v: 70, n: 10, hits: 7 }; }, lowSample: k => { k.hold.attWin = { v: 70, n: 2, hits: 1 }; k.nCtx = 39; } },
  { id: 'T04', scope: 'match', fire: k => { k.hold.retIn.v = 70; }, lowSample: k => { k.hold.retIn = { v: 70, n: 19, hits: 13 }; } },
  { id: 'V01', scope: 'match', fire: k => { k.plus1.all.err3 = 8; }, lowSample: k => { k.plus1.all.err3 = 8; k.plus1.all.n = 24; } },
  { id: 'V02', scope: 'match', fire: k => { k.plus1.first.within = 50; }, lowSample: k => { k.plus1.first.within = 50; k.plus1.second.n = 9; } },
  { id: 'R01', scope: 'match', fire: k => { k.press.d.ue = 6; k.press.d.len = -1; }, lowSample: k => { k.press.d.ue = 6; k.press.d.len = -1; k.press.p.n = 13; } },
  { id: 'R02', scope: 'match', fire: k => { k.press.d.len = 1.5; k.press.d.won = -10; k.press.d.ue = 1; },
    lowSample: k => { k.press.d.len = 1.5; k.press.d.won = -10; k.press.d.ue = 1; k.press.p.n = 13; } },
  { id: 'R03', scope: 'trend', fire: k => { k.press.d.won = -10; k.press.d.ue = 1; k.press.d.len = 0.2; },
    lowSample: k => { k.press.d.won = -10; k.press.d.ue = 1; k.press.p.n = 13; } },
  { id: 'R04', scope: 'match', fire: k => { k.press.d.first = -10; }, lowSample: k => { k.press.d.first = -10; k.press.p.n = 13; } },
  { id: 'R05', scope: 'match', fire: k => { k.press.d.won = 2; k.press.d.ue = 0; }, lowSample: k => { k.press.d.won = 2; k.press.d.ue = 0; k.press.p.n = 13; } },
  { id: 'Y01', scope: 'match', fire: k => { k.psych.reset = 0.85; }, lowSample: k => { k.psych.reset = 0.85; k.psych.after.n = 7; } },
  { id: 'Y02', scope: 'match', fire: k => { k.psych.chains = 3; } },
  { id: 'Y03', scope: 'match', fire: k => { k.psych.afterBreak.d = -15; }, lowSample: k => { k.psych.afterBreak = { v: 65, n: 7, d: -15, clean: 5 }; } },
  { id: 'Y04', scope: 'trend', fire: k => { k.psych.reset = 1.05; }, lowSample: k => { k.psych.reset = 1.05; k.psych.after.n = 7; } },
];

const run = (mutate: Mutation | undefined, scope: 'match' | 'trend', name = 'Marco') => {
  const { k, series } = neutral();
  mutate?.(k, series);
  return detectPatterns({ k, series }, scope, name);
};

describe('detectPatterns', () => {
  it('covers every pattern of the catalog', () => {
    expect(CASES.map(c => c.id).sort()).toEqual(PATTERN_CATALOG.map(p => p.id).sort());
  });

  it('detects nothing on neutral values', () => {
    expect(run(undefined, 'match')).toEqual([]);
    expect(run(undefined, 'trend')).toEqual([]);
  });

  it.each(CASES)('$id fires on its condition and not without it', ({ id, scope, fire }) => {
    expect(run(fire, scope).map(p => p.id)).toContain(id);
    expect(run(undefined, scope).map(p => p.id)).not.toContain(id);
  });

  it.each(CASES.filter(c => c.lowSample))('$id needs the minimum sample', ({ id, scope, lowSample }) => {
    expect(run(lowSample, scope).map(p => p.id)).not.toContain(id);
  });

  it('applies the scope: Y02 only in a match, P01 and P02 only in the trend', () => {
    expect(run(k => { k.psych.chains = 4; }, 'trend').map(p => p.id)).not.toContain('Y02');
    const floor: Mutation = (_, s) => { s.clean = [70, 80, 75, 78, 79, 80]; };
    expect(run(floor, 'trend').map(p => p.id)).toEqual(expect.arrayContaining(['P01', 'P02']));
    expect(run(floor, 'match').map(p => p.id)).not.toContain('P01');
    expect(run(floor, 'match').map(p => p.id)).not.toContain('P02');
  });

  it('P02 and P03 mirror each other and are never active together', () => {
    const shifts = [[70, 80, 75, 78, 79, 80], [80, 79, 78, 75, 70, 72], [84, 80], [80, 84], [80, 81, 82, 83]];
    for (const clean of shifts) {
      const ids = run((_, s) => { s.clean = clean; }, 'trend').map(p => p.id);
      expect(ids.includes('P02') && ids.includes('P03'), clean.join(',')).toBe(false);
    }
    // Worst of the older half 80, of the recent half 76: down by 4.
    const down = run((_, s) => { s.clean = [80, 82, 76, 85]; }, 'trend').find(p => p.id === 'P03')!;
    expect(down).toMatchObject({ polarity: 'neg', group: 'cleanFloor', title: 'Il peggiore si abbassa' });
    expect(down.evidence).toBe('La partita peggiore è passata da 80% a 76% di punti puliti.');
    expect(down.why).toBe('Rilevato perché il Peggiore è sceso da 80% (le 2 partite più vecchie) a 76% (le 2 partite più recenti): −4 punti, almeno 3 richiesti (servono almeno 2 partite).');
    // A change under 3 points fires neither.
    expect(run((_, s) => { s.clean = [80, 78]; }, 'trend').map(p => p.id)).not.toContain('P03');
    const up = run((_, s) => { s.clean = [76, 80, 81]; }, 'trend').find(p => p.id === 'P02')!;
    expect(up.title).toBe('Il peggiore si alza');
    expect(up.why).toBe('Rilevato perché il Peggiore è salito da 76% (la partita più vecchia) a 80% (le 2 partite più recenti): +4 punti, almeno 3 richiesti (servono almeno 2 partite).');
  });

  it('explains P01 with the threshold of the player', () => {
    const t = { ...KPI_THRESHOLDS, cleanRange: 12 };
    const hit = detectPatterns({ k: neutral().k, series: { clean: [70, 85, 80], first: [], dfGame: [] }, t }, 'trend', 'Marco')
      .find(p => p.id === 'P01')!;
    expect(hit.why).toBe('Rilevato perché sulle 3 partite della finestra i punti puliti vanno da 70% a 85%: 15 punti di differenza, almeno 12 richiesti (servono almeno 2 partite).');
  });

  it('keeps only the best pattern of a group (R01 / R02 / R05 under pressure)', () => {
    const { k } = neutral();
    // With these thresholds R01 and R05 both hold, and so do R02 and R05.
    k.press.d = { won: 0, first: 0, df: 0, ue: 0.5, len: -1 };
    const t = { ...KPI_THRESHOLDS, prUe: 0 };
    const single = (id: string) => detectPatterns({ k, t }, 'match', 'Marco', PATTERN_CATALOG.filter(p => p.id === id));
    expect(single('R01')).toHaveLength(1);
    expect(single('R05')).toHaveLength(1);
    const main = detectPatterns({ k, t }, 'match', 'Marco').filter(p => p.group === 'rMain');
    expect(main).toHaveLength(1);
    expect(main[0].id).toBe(single('R01')[0].score > single('R05')[0].score ? 'R01' : 'R05');

    k.press.d = { won: 0, first: 0, df: 0, ue: 0.5, len: 1.5 };
    const passive = { ...KPI_THRESHOLDS, prWon: 0 };
    const both = ['R02', 'R05'].map(id => detectPatterns({ k, t: passive }, 'match', 'Marco', PATTERN_CATALOG.filter(p => p.id === id))[0]);
    expect(both.every(Boolean)).toBe(true);
    const winner = detectPatterns({ k, t: passive }, 'match', 'Marco').filter(p => p.group === 'rMain');
    expect(winner.map(p => p.id)).toEqual([both[0].score > both[1].score ? 'R02' : 'R05']);
  });

  it('sorts negatives first, then positives, by score', () => {
    const result = run(k => {
      k.psych.reset = 1.05; k.hold.long.v = 60; k.serve.dfGame = 0.8; k.hold.retIn.v = 70; k.errors.att.err = 50;
    }, 'match');
    const polarities = result.map(p => p.polarity);
    expect(polarities).toEqual([...polarities].sort((a, b) => (a === 'neg' ? 0 : 1) - (b === 'neg' ? 0 : 1)));
    const negatives = result.filter(p => p.polarity === 'neg').map(p => p.score);
    expect(negatives).toEqual([...negatives].sort((a, b) => b - a));
    expect(focusPatterns(result).map(p => p.polarity)).toEqual(['neg', 'neg', 'neg', 'pos']);
  });

  it('fills the texts with the values (Italian format) and the player name', () => {
    const [hit] = run(k => { k.errors.rate[0].v = 12.4; }, 'match', 'Luca');
    expect(hit.id).toBe('E01');
    expect(hit.evidence).toBe('Errore gratuito nel 12% dei punti chiusi entro il 4° colpo (60 punti).');
    expect(hit.reading).toContain('Luca cerca di comandare troppo presto');
    expect(`${hit.evidence}${hit.reading}${hit.work}`).not.toMatch(/[{}]/);
    const [press] = run(k => { k.press.d.first = -10.4; k.press.d.df = 0.6; }, 'match');
    expect(press.evidence).toContain('cambia di −10 punti');
    expect(fillTemplate('{a} {b} {nome} {x}', { a: 1.25, b: 'testo' }, 'Ada')).toBe('1,3 testo Ada {x}');
  });

  it('ignores a pattern whose condition throws', () => {
    const broken: Pattern = { ...PATTERN_CATALOG[0], id: 'X01', scope: 'both', group: 'x', when: () => { throw new Error('boom'); } };
    const ok = PATTERN_CATALOG.find(p => p.id === 'S01')!;
    const result = detectPatterns({ k: (() => { const { k } = neutral(); k.serve.dfGame = 0.8; return k; })() }, 'match', 'Marco', [broken, ok]);
    expect(result.map(p => p.id)).toEqual(['S01']);
  });

  it('uses the thresholds of the player', () => {
    const fire: Mutation = k => { k.serve.first.v = 58; };
    expect(run(fire, 'match').map(p => p.id)).not.toContain('S03');
    const { k } = neutral();
    fire(k, neutral().series);
    const t = resolveThresholds([{ player_id: null, key: 'firstLow', value: 57 }, { player_id: 'p1', key: 'firstLow', value: 60 }], 'p1');
    expect(t.firstLow).toBe(60);
    expect(resolveThresholds([{ player_id: null, key: 'firstLow', value: 57 }], 'p2').firstLow).toBe(57);
    expect(resolveThresholds([{ player_id: null, key: 'nope', value: 1 }, { player_id: null, key: 'chains', value: Number.NaN }], null)).toEqual(KPI_THRESHOLDS);
    expect(detectPatterns({ k, t }, 'match', 'Marco').map(p => p.id)).toContain('S03');
  });

  it('gives different analyses to two players with different data', () => {
    const marco = run(k => { k.serve.dfGame = 0.9; }, 'match', 'Marco');
    const luca = run(k => { k.hold.long.v = 62; }, 'match', 'Luca');
    expect(marco.map(p => p.id)).toEqual(['S01']);
    expect(luca.map(p => p.id)).toEqual(['T01']);
    expect(luca[0].reading).toContain('Luca');
    expect(JSON.stringify(luca)).not.toContain('Marco');
  });
});

describe('patterns on real points', () => {
  // 60 rallies of 6 shots, the player serving; every third point a free error.
  const rallies = (context: 'attack' | null): PointSpec[][] => Array.from({ length: 15 }, () => Array.from({ length: 4 }, (_, i): PointSpec =>
    i === 0 ? { serving: true, won: false, type: 'free_error', shots: 6, context } : { serving: true, won: true, shots: 6, context: i === 1 ? context : null }));

  it('matches without context do not produce E04, T03 or the attack yield', () => {
    const k = computeKpis(deriveContext(testMatch(), scoredGames(rallies(null))));
    expect(k.hold.attWin.v).toBeNull();
    const ids = detectPatterns({ k }, 'match', 'Marco').map(p => p.id);
    expect(ids).not.toContain('E04');
    expect(ids).not.toContain('T03');
  });

  it('the same rallies tagged In attacco produce E04', () => {
    const k = computeKpis(deriveContext(testMatch(), scoredGames(rallies('attack'))));
    expect(k.errors.att).toEqual({ n: 30, err: 50 });
    expect(detectPatterns({ k }, 'match', 'Marco').map(p => p.id)).toContain('E04');
  });
});
