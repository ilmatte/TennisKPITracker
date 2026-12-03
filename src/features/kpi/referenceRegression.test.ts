import referenceSource from '../../../design/kpi-consistenza/riferimento/kpi-engine-riferimento.js?raw';
import catalogJson from '../../../design/kpi-consistenza/riferimento/catalogo-pattern.json?raw';
import examplesJson from '../../../design/kpi-consistenza/riferimento/esempi-output.json?raw';
import { describe, expect, it } from 'vitest';
import { computeKpis, computeWindow, type ConsistencyKpis } from './consistencyKpis';
import { detectPatterns } from './detectPatterns';
import type { KpiPoint, PointOutcome } from './kpiPoints';
import { PATTERN_CATALOG } from './patternCatalog';
import { KPI_THRESHOLDS } from './thresholds';

/** Regression test of the port: the reference engine of the design (design/kpi-consistenza/riferimento), run on its own
 *  simulated demo players, and this module must give the same KPIs and the same patterns. The simulator is used here
 *  only as a source of realistic input: the app never simulates data. */

interface RefPoint {
  server: 'tu' | 'avv'; ball: 1 | 2; colpi: number; winner: 'tu' | 'avv'; esito: string;
  attacco: boolean; difesa: boolean; sit: string[]; press: boolean; game: number; tb: boolean;
  gameServer: 'tu' | 'avv'; gameWinner: 'tu' | 'avv';
}
interface RefMatch { points: RefPoint[]; k: Omit<ConsistencyKpis, 'nCtx'>; opp: string; date: string; won: boolean; scoreText: string }
interface RefPlayer { name: string; first: string; matches: RefMatch[] }
interface RefPattern { id: string; title: string; evidence: string; reading: string; work: string; score: number; pol: string }
interface RefEngine {
  PLAYERS: RefPlayer[];
  computeWindow: (matches: RefMatch[]) => Omit<ConsistencyKpis, 'nCtx'>;
  detect: (ctx: unknown, scope: string, name: string) => RefPattern[];
  CATALOG: { id: string; title: string; evidence: string; reading: string; work: string; scope: string; pol: string; sev: number; group: string; kpi: string }[];
  T: Record<string, number>;
}

function loadReference(): RefEngine {
  const module = { exports: {} as RefEngine };
  new Function('module', referenceSource)(module);
  return module.exports;
}

const OUTCOME: Record<string, PointOutcome> = {
  'Doppio fallo': 'double_fault', 'Doppio fallo avv.': 'double_fault', Ace: 'ace', 'Ace avversario': 'ace',
  'Errore gratuito': 'free_error', Perso: 'lose', Vinto: 'win', 'Bel colpo': 'great_shot',
};
const side = (who: 'tu' | 'avv') => who === 'tu' ? 'player' as const : 'opponent' as const;

function toKpiPoint(q: RefPoint): KpiPoint {
  return {
    serving: q.server === 'tu', secondServe: q.ball === 2, shots: q.colpi, won: q.winner === 'tu',
    outcome: OUTCOME[q.esito], context: q.attacco ? 'attack' : q.difesa ? 'defense' : null, contextTracked: true,
    sit: q.sit as KpiPoint['sit'], press: q.press, game: q.game, tb: q.tb,
    gameServer: side(q.gameServer), gameWinner: side(q.gameWinner),
  };
}

/** Deep comparison with a tolerance on numbers (same formulas, possibly a different floating point order). */
function expectClose(actual: unknown, expected: unknown, path = 'k'): void {
  if (typeof expected === 'number') {
    expect(typeof actual, path).toBe('number');
    expect(Math.abs((actual as number) - expected), path).toBeLessThan(1e-9);
  } else if (expected && typeof expected === 'object') {
    for (const key of Object.keys(expected)) expectClose((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
  } else {
    expect(actual, path).toEqual(expected);
  }
}

const minus = (text: string) => text.replace(/−/g, '-');
const comparable = (p: { id: string; title: string; evidence: string; reading: string; work: string; score: number }) =>
  ({ id: p.id, title: p.title, evidence: minus(p.evidence), reading: p.reading, work: p.work, score: Math.round(p.score * 1e9) });

const E = loadReference();
const players = E.PLAYERS.map(player => ({ ...player, kpiMatches: player.matches.map(m => m.points.map(toKpiPoint)) }));

describe('KPI · Consistenza: port of the reference engine', () => {
  it('has the same 24 patterns, texts, metadata and thresholds as the reference', () => {
    expect(PATTERN_CATALOG.map(p => p.id)).toEqual(E.CATALOG.map(p => p.id));
    for (const ref of E.CATALOG) {
      const mine = PATTERN_CATALOG.find(p => p.id === ref.id)!;
      expect({ title: mine.title, evidence: mine.evidence, reading: mine.reading, work: mine.work, scope: mine.scope, pol: mine.polarity, sev: mine.severity, group: mine.group, kpi: mine.kpi })
        .toEqual({ title: ref.title, evidence: ref.evidence, reading: ref.reading, work: ref.work, scope: ref.scope, pol: ref.pol, sev: ref.sev, group: ref.group, kpi: ref.kpi });
    }
    expect({ ...KPI_THRESHOLDS }).toEqual(E.T);
  });

  it('matches the catalog JSON of the design', () => {
    const json = JSON.parse(catalogJson) as { pattern: { id: string; titolo: string; cosaDiconoIDati: string; letturaTecnica: string; suCosaLavorare: string }[] };
    for (const entry of json.pattern) {
      const mine = PATTERN_CATALOG.find(p => p.id === entry.id)!;
      expect([mine.title, mine.evidence, mine.reading, mine.work]).toEqual([entry.titolo, entry.cosaDiconoIDati, entry.letturaTecnica, entry.suCosaLavorare]);
    }
  });

  it('computes the same KPIs for every simulated match', () => {
    for (const player of players) {
      player.matches.forEach((match, i) => expectClose(computeKpis(player.kpiMatches[i]), match.k, `${player.name}#${i}`));
    }
  });

  it('computes the same window KPIs (summing the points) for the last 5, 10 and all matches', () => {
    for (const player of players) {
      for (const size of [5, 10, player.matches.length]) {
        expectClose(computeWindow(player.kpiMatches.slice(-size)), E.computeWindow(player.matches.slice(-size)), `${player.name} last ${size}`);
      }
    }
  });

  it('detects the same patterns, with the same texts and scores, per match and per window', () => {
    for (const player of players) {
      player.matches.forEach((match, i) => {
        const mine = detectPatterns({ k: computeKpis(player.kpiMatches[i]) }, 'match', player.first);
        const ref = E.detect({ k: match.k, series: { clean: [], first: [], dfGame: [] } }, 'match', player.first);
        expect(mine.map(comparable), `${player.name}#${i}`).toEqual(ref.map(comparable));
      });
      for (const size of [5, 10, player.matches.length]) {
        const window = player.matches.slice(-size);
        const series = {
          clean: window.map(m => m.k.clean.v), first: window.map(m => m.k.serve.first.v), dfGame: window.map(m => m.k.serve.dfGame),
        };
        const mine = detectPatterns({ k: computeWindow(player.kpiMatches.slice(-size)), series }, 'trend', player.first);
        const ref = E.detect({ k: E.computeWindow(window), series }, 'trend', player.first);
        expect(mine.map(comparable), `${player.name} last ${size}`).toEqual(ref.map(comparable));
      }
    }
  });

  it('reproduces esempi-output.json', () => {
    const examples = JSON.parse(examplesJson) as {
      giocatori: { nome: string; andamentoUltime10: { kpi: { puntiPuliti: number; punti: number }; pattern: { id: string; cosaDiconoIDati: string }[] }; partite: { kpi: { puntiPuliti: number }; pattern: string[] }[] }[];
    };
    for (const example of examples.giocatori) {
      const player = players.find(p => p.name === example.nome)!;
      const last10 = player.kpiMatches.slice(-10);
      const window = computeWindow(last10);
      expect(window.n).toBe(example.andamentoUltime10.kpi.punti);
      expect(window.clean.v).toBeCloseTo(example.andamentoUltime10.kpi.puntiPuliti, 2);
      const series = { clean: last10.map(m => computeKpis(m).clean.v), first: last10.map(m => computeKpis(m).serve.first.v), dfGame: last10.map(m => computeKpis(m).serve.dfGame) };
      const trend = detectPatterns({ k: window, series }, 'trend', player.first);
      expect(trend.map(p => [p.id, minus(p.evidence)])).toEqual(example.andamentoUltime10.pattern.map(p => [p.id, p.cosaDiconoIDati]));
      example.partite.forEach((match, i) => {
        const k = computeKpis(player.kpiMatches[i]);
        expect(k.clean.v).toBeCloseTo(match.kpi.puntiPuliti, 2);
        expect(detectPatterns({ k }, 'match', player.first).map(p => p.id)).toEqual(match.pattern);
      });
    }
  });
});
