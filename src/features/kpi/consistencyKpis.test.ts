import { describe, expect, it } from 'vitest';
import { computeKpis, computeWindow, freeErrorsPer100 } from './consistencyKpis';
import { deriveContext } from './kpiPoints';
import { breakGame, holdGame, scoredGames, testMatch, type PointSpec } from './testFixtures';

const kpisOf = (games: PointSpec[][], match = testMatch()) => computeKpis(deriveContext(match, scoredGames(games)));

describe('deriveContext', () => {
  it('derives 30-30, deuce, break points against and in favour from the score before the point', () => {
    const match = testMatch();
    const points = deriveContext(match, scoredGames([
      // Player serves: 15-0, 30-0, 30-15, 30-30, 30-40, 40-40, AD-40, game.
      [
        { serving: true, won: true }, { serving: true, won: true }, { serving: true, won: false }, { serving: true, won: false },
        { serving: true, won: false }, { serving: true, won: true }, { serving: true, won: true }, { serving: true, won: true },
      ],
      // Opponent serves: the player wins it at love (break point in favour at 0-40).
      [{ serving: false, won: true }, { serving: false, won: true }, { serving: false, won: true }, { serving: false, won: true }],
    ]));
    expect(points.map(point => point.sit)).toEqual([
      [], [], [], [], ['30-30'], ['bpContro'], ['deuce'], [],
      [], [], [], ['bpFavore'],
    ]);
    expect(points.map(point => point.press)).toEqual(points.map(point => point.sit.length > 0));
    expect(points.slice(0, 8).every(point => point.gameServer === 'player' && point.gameWinner === 'player' && point.game === 0)).toBe(true);
    expect(points.slice(8).every(point => point.gameServer === 'opponent' && point.gameWinner === 'player' && point.game === 1)).toBe(true);
  });

  it('with the deciding point (no-ad) the 40-40 point is both deuce and a break point, and ends the game', () => {
    const points = deriveContext(testMatch({ deuce_single_point: true }), scoredGames([[
      { serving: true, won: true }, { serving: true, won: true }, { serving: true, won: true },
      { serving: true, won: false }, { serving: true, won: false }, { serving: true, won: false },
      { serving: true, won: false },
    ]]));
    expect(points.at(-1)!.sit).toEqual(['deuce', 'bpContro']);
    expect(points.at(-1)!.gameWinner).toBe('opponent');
  });

  it('marks the tie-break points and leaves them out of the service games', () => {
    // 12 holds (6-6), the player serving the odd games, then the tie-break served first by the player.
    const holds = Array.from({ length: 12 }, (_, i) => holdGame(i % 2 === 0));
    const tiebreak: PointSpec[] = Array.from({ length: 7 }, (_, i) => ({ serving: Math.floor((i + 1) / 2) % 2 === 0, won: true }));
    const points = deriveContext(testMatch(), scoredGames([...holds, tiebreak]));
    const tb = points.filter(point => point.tb);
    expect(tb).toHaveLength(7);
    expect(tb.every(point => point.sit.length === 1 && point.sit[0] === 'tb' && point.gameWinner === 'player')).toBe(true);
    const k = computeKpis(points);
    expect(k.serve.svcGames).toBe(6);
    expect(k.press.sit.tb).toEqual({ n: 7, won: 7, v: 100 });
  });

  it('flags whether the match records the context', () => {
    expect(deriveContext(testMatch(), scoredGames([[{ serving: true, won: true }]]))[0].contextTracked).toBe(false);
    expect(deriveContext(testMatch(), scoredGames([[{ serving: true, won: true }, { serving: true, won: true, context: 'attack' }]]))[0].contextTracked).toBe(true);
  });
});

describe('computeKpis', () => {
  // Player serves: double fault, ace, +1 won, +1 free error, unreturned serve, rally won. Then the opponent serves:
  // return error (2 shots), opponent double fault, opponent ace, return winner, attack won, defence lost.
  const k = kpisOf([
    [
      { serving: true, won: false, type: 'double_fault' },
      { serving: true, won: true, type: 'ace' },
      { serving: true, won: true, shots: 3 },
      { serving: true, won: false, type: 'free_error', shots: 3 },
      { serving: true, won: true, shots: 2 },
      { serving: true, won: true, shots: 7 },
    ],
    [
      { serving: false, won: false, type: 'free_error', shots: 2 },
      { serving: false, won: true, type: 'double_fault' },
      { serving: false, won: false, type: 'ace' },
      { serving: false, won: true, shots: 2 },
      { serving: false, won: true, shots: 6, context: 'attack' },
      { serving: false, won: false, shots: 9, context: 'defense' },
    ],
  ]);

  it('counts clean points without the player errors (double fault, free error)', () => {
    expect(k.n).toBe(12);
    expect(k.clean).toEqual({ v: 75, n: 12 });
  });

  it('computes the serve: double faults per service game, first serves, safe second serve', () => {
    expect(k.serve).toMatchObject({ dfGame: 1, dfN: 1, svcGames: 1, second: { v: 0, n: 1 } });
    expect(k.serve.first.v).toBeCloseTo(500 / 6);
    expect(k.serve.first.n).toBe(6);
  });

  it('computes free errors by phase without double faults; a return error counts 2 shots', () => {
    expect(k.errors.total).toBe(2);
    // 2 free errors on the 10 points that are not double faults.
    expect(freeErrorsPer100(k)).toBeCloseTo(200 / 10);
    expect(k.errors.rate[0].n).toBe(7);
    expect(k.errors.rate[0].v).toBeCloseTo(200 / 7);
    expect(k.errors.rate[1]).toEqual({ v: 0, n: 2 });
    expect(k.errors.rate[2]).toEqual({ v: 0, n: 1 });
  });

  it('computes attack and defence from the context', () => {
    expect(k.errors.att).toEqual({ n: 1, err: 0 });
    expect(k.hold.attWin).toEqual({ v: 100, n: 1, hits: 1 });
    expect(k.errors.dif.n).toBe(1);
    expect(k.errors.dif.v).toBeCloseTo(100 / 12);
  });

  it('computes rally hold and returns in play (no double faults, no aces)', () => {
    expect(k.hold.long).toEqual({ v: 0, n: 1, hits: 0 });
    expect(k.hold.mid).toEqual({ v: 100, n: 2, hits: 2 });
    expect(k.hold.retIn).toEqual({ v: 75, n: 4, hits: 3 });
  });

  it('computes the serve +1 pattern', () => {
    expect(k.plus1.all).toEqual({ n: 5, unret: 2, w3: 1, e3: 1, within: 60, err3: 20, l3: 1, lost3: 20 });
    expect(k.plus1.second.within).toBeNull();
  });

  it('computes pressure deltas and situations', () => {
    expect(k.press.p.n).toBe(3);
    expect(k.press.base.n).toBe(9);
    expect(k.press.d.won).toBeCloseTo(200 / 3 - 500 / 9);
    expect(k.press.sit.s3030).toEqual({ n: 2, won: 2, v: 100 });
    expect(k.press.sit.bpF).toEqual({ n: 1, won: 0, v: 0 });
    expect(k.press.sit.bpC.v).toBeNull();
  });

  it('computes the clean points right after an error, also across games', () => {
    expect(k.psych.after).toEqual({ v: 100, n: 3 });
    expect(k.psych.reset).toBeCloseTo(100 / 75);
    expect(k.psych.chains).toBe(0);
    expect(k.psych.maxLost).toBe(1);
  });

  it('counts chains of errors and the game after a break suffered', () => {
    const chain = kpisOf([
      [
        { serving: true, won: false, type: 'double_fault' },
        { serving: true, won: false, type: 'free_error' },
        { serving: true, won: false, type: 'free_error' },
        { serving: true, won: false },
      ],
      holdGame(true).map(spec => ({ ...spec, serving: false })),
    ]);
    expect(chain.psych.chains).toBe(1);
    expect(chain.psych.maxLost).toBe(4);
    expect(chain.psych.after.n).toBe(3);
    expect(chain.psych.after.v).toBeCloseTo(100 / 3);
    expect(chain.psych.afterBreak).toEqual({ v: 100, n: 4, d: 37.5, clean: 4 });

    const twoChains = kpisOf([[
      { serving: true, won: false, type: 'free_error' }, { serving: true, won: false, type: 'free_error' },
      { serving: true, won: true },
      { serving: true, won: false, type: 'free_error' }, { serving: true, won: false, type: 'free_error' },
    ]]);
    expect(twoChains.psych.chains).toBe(2);
  });

  it('returns null (not zero) when a denominator is 0', () => {
    const empty = computeKpis([]);
    expect(empty.clean.v).toBeNull();
    expect(empty.serve.dfGame).toBeNull();
    expect(empty.psych.reset).toBeNull();
  });

  it('treats matches without context as missing data: no attack, no defence share', () => {
    const noContext = kpisOf([holdGame(true), breakGame(false)]);
    expect(noContext.nCtx).toBe(0);
    expect(noContext.errors.dif.v).toBeNull();
    expect(noContext.errors.att).toEqual({ n: 0, err: null });
    expect(noContext.hold.attWin.v).toBeNull();
  });
});

describe('computeWindow', () => {
  it('sums the points of the matches instead of averaging the match values', () => {
    const half = deriveContext(testMatch(), scoredGames([[
      ...Array.from({ length: 5 }, (): PointSpec => ({ serving: true, won: false, type: 'free_error' })),
      ...Array.from({ length: 5 }, (): PointSpec => ({ serving: true, won: true })),
    ]]));
    const clean = deriveContext(testMatch(), scoredGames(Array.from({ length: 6 }, (_, i) => [
      ...holdGame(i % 2 === 0), { serving: i % 2 === 0, won: true },
    ])));
    expect(computeKpis(half).clean.v).toBe(50);
    expect(computeKpis(clean).clean.v).toBe(100);
    const window = computeWindow([half, clean]);
    expect(window.n).toBe(10 + 30);
    expect(window.clean.v).toBe(87.5);
    // Game indexes stay distinct across the matches: service games add up.
    expect(window.serve.svcGames).toBe(computeKpis(half).serve.svcGames + computeKpis(clean).serve.svcGames);
  });

  it('keeps the context share on the matches that record it', () => {
    const old = deriveContext(testMatch(), scoredGames([holdGame(true)]));
    const recent = deriveContext(testMatch(), scoredGames([[
      { serving: true, won: true, context: 'defense' }, { serving: true, won: true }, { serving: true, won: true }, { serving: true, won: true },
    ]]));
    const window = computeWindow([old, recent]);
    expect(window.nCtx).toBe(4);
    expect(window.errors.dif.v).toBe(25);
  });
});
