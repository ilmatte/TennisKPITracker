import { describe, expect, it } from 'vitest';
import type { Match, ScoredPoint } from '../../types';
import { POINT_TYPE } from '../scoring/pointTypes';
import { tiebreakServer, type Side } from '../scoring/scoring';
import { breakPoints, computeMatchStats, isMatchConcluded, setScorelines, statsGames, type StatValue } from './matchStats';
import { compareStat, formatStat } from './statDefinitions';

const match = (overrides: Partial<Match> = {}): Match => ({
  id: 'm1', family_id: 'f1', match_date: '2026-11-29', player_id: 'p1', player_ranking_snapshot: null, opponent: 'Gialli',
  number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10, tiebreak_target: 7,
  games_to_win_set: 6, deuce_single_point: false, first_server: 'player',
  status_id: 3, created_at: '2026-11-29', updated_at: '2026-11-29', version: 1, deleted: false,
  ...overrides,
});

/** One point from my player's side: who served, who won, the outcome, the shots and the ball. */
interface Spec { server: Side; winner: Side; type?: number; shots?: number; second?: boolean }

/** Builds the stored points of a match from a list of sets, each a list of games, each a list of point specs. */
function build(sets: Spec[][][]): ScoredPoint[] {
  const points: ScoredPoint[] = [];
  sets.forEach((games, setIndex) => games.forEach((specs, gameIndex) => specs.forEach((spec, pointIndex) => {
    const won = spec.winner === 'player';
    points.push({
      id: `${setIndex + 1}-${gameIndex + 1}-${pointIndex + 1}`, family_id: 'f1', game_id: `g${setIndex + 1}-${gameIndex + 1}`,
      set_number: setIndex + 1, game_number: gameIndex + 1, point_number: pointIndex + 1,
      won, serving: spec.server === 'player', second_serve: spec.second ?? spec.type === POINT_TYPE.double_fault,
      point_type_id: spec.type ?? (won ? POINT_TYPE.win : POINT_TYPE.lose), shot_count: spec.shots ?? 4,
      created_at: '2026-11-29', updated_at: '2026-11-29', version: 1, deleted: false,
    });
  })));
  return points;
}

/** A game won by the server with four straight first-serve points of 4 shots. */
const hold = (server: Side): Spec[] => Array.from({ length: 4 }, () => ({ server, winner: server }));

const P = 'player' as const;
const O = 'opponent' as const;

// Set 1, 6-4. Game 1: my player serves and holds after two deuces (aces, a double fault, a free error, an opponent
// break point saved). Game 2: my player breaks at the second break point (opponent ace and double fault).
const game1: Spec[] = [
  { server: P, winner: P, type: POINT_TYPE.ace, shots: 1 },
  { server: P, winner: O, shots: 5 },
  { server: P, winner: P, type: POINT_TYPE.great_shot, shots: 3 },
  { server: P, winner: O, type: POINT_TYPE.free_error, shots: 6, second: true },
  { server: P, winner: P, shots: 2, second: true },
  { server: P, winner: O, type: POINT_TYPE.double_fault, shots: 1 },
  { server: P, winner: O, shots: 9 }, // 40-40 → AD opponent
  { server: P, winner: P, shots: 4 }, // break point saved
  { server: P, winner: P, shots: 10 },
  { server: P, winner: P, type: POINT_TYPE.ace, shots: 1 },
];
const game2: Spec[] = [
  { server: O, winner: P, type: POINT_TYPE.double_fault, shots: 1 },
  { server: O, winner: P, shots: 2 },
  { server: O, winner: O, type: POINT_TYPE.ace, shots: 1 },
  { server: O, winner: P, shots: 3, second: true },
  { server: O, winner: O, shots: 7 }, // break point lost
  { server: O, winner: P, type: POINT_TYPE.great_shot, shots: 5, second: true }, // break point won
];
const set1 = [game1, game2, hold(P), hold(O), hold(P), hold(O), hold(P), hold(O), hold(P), hold(O)];

// Set 2, 7-6: twelve holds from 0-0 (the opponent serves first), then a tie-break won 7-5 by my player.
const tiebreakWinners: Side[] = [P, P, O, P, O, P, O, P, O, O, P, P];
const tiebreak: Spec[] = tiebreakWinners.map((winner, index) => {
  const server = tiebreakServer(O, index);
  return { server, winner, shots: 6, second: index === 1 || index === 4 };
});
const set2 = [...Array.from({ length: 12 }, (_, index) => hold(index % 2 === 0 ? O : P)), tiebreak];

const fullMatch = match();
const fullPoints = build([set1, set2]);

const ratio = (num: number, den: number): StatValue => ({ kind: 'ratio', num, den });
const count = (value: number, of?: number): StatValue => of === undefined ? { kind: 'count', value } : { kind: 'count', value, of };

describe('statsGames', () => {
  it('recognises the tie-break and the winner of every game', () => {
    const games = statsGames(fullMatch, fullPoints);
    expect(games).toHaveLength(23);
    expect(games.filter(game => game.tiebreak).map(game => [game.setNumber, game.gameNumber, game.winner])).toEqual([[2, 13, 'player']]);
  });

  it('finds break points from the score before each point, including advantages', () => {
    const [first, second] = statsGames(fullMatch, fullPoints);
    expect(breakPoints(first, false).map(point => point.point_number)).toEqual([8]);
    expect(breakPoints(second, false).map(point => point.point_number)).toEqual([5, 6]);
  });

  it('counts 40-40 as a break point when the match is played with the deciding point', () => {
    const points = build([[[
      { server: P, winner: O }, { server: P, winner: O }, { server: P, winner: O },
      { server: P, winner: P }, { server: P, winner: P }, { server: P, winner: P }, { server: P, winner: O },
    ]]]);
    const [game] = statsGames(match({ deuce_single_point: true }), points);
    expect(breakPoints(game, true).map(point => point.point_number)).toEqual([4, 5, 6, 7]);
    expect(breakPoints(game, false).map(point => point.point_number)).toEqual([4, 5, 6]);
  });
});

describe('computeMatchStats · whole match', () => {
  const stats = computeMatchStats(fullMatch, fullPoints, 'match');

  it('serve', () => {
    expect(stats.player.ace).toEqual(count(2));
    expect(stats.opponent.ace).toEqual(count(1));
    expect(stats.player.df).toEqual(count(1));
    expect(stats.opponent.df).toEqual(count(1));
    // Serve points: set 1 26, set 2 30 (24 in the holds, 6 in the tie-break), 2 second serves in set 2 game 13.
    expect(stats.player.first).toEqual(ratio(23 + 29, 56));
    expect(stats.player.firstWon).toEqual(ratio(21 + 26, 52));
    expect(stats.player.secWon).toEqual(ratio(1 + 1, 4));
    expect(stats.opponent.first).toEqual(ratio(19 + 29, 52));
    expect(stats.opponent.secWon).toEqual(ratio(0 + 1, 4));
    expect(stats.player.unret).toEqual(count(3));
    expect(stats.opponent.unret).toEqual(count(1));
    expect(stats.player.plus1).toEqual(count(1));
    expect(stats.opponent.plus1).toEqual(count(0));
  });

  it('return', () => {
    expect(stats.player.bp).toEqual(ratio(1, 2));
    expect(stats.opponent.bp).toEqual(ratio(0, 1));
    expect(stats.player.ret2).toEqual(ratio(3 + 0, 4));
    expect(stats.player.retTot).toEqual(ratio(4 + 4, 52));
    expect(stats.opponent.retTot).toEqual(ratio(4 + 3, 56));
    // Set 1 only (the tie-break points have 6 shots and are all in play).
    expect(computeMatchStats(fullMatch, fullPoints, 1).player.retIn).toEqual(ratio(20, 21));
    expect(computeMatchStats(fullMatch, fullPoints, 1).opponent.retIn).toEqual(ratio(22, 25));
  });

  it('rally and performance', () => {
    expect(stats.player.ue).toEqual(count(1));
    expect(stats.opponent.ue).toEqual({ kind: 'nd' });
    expect(stats.player.tot).toEqual(count(57, 108));
    expect(stats.opponent.tot).toEqual(count(51, 108));
    expect(stats.player.tbWon).toEqual(ratio(1, 1));
    expect(stats.opponent.tbWon).toEqual(ratio(0, 1));
    expect(stats.player.gamesWon).toEqual(count(13, 23));
    expect(stats.opponent.gamesWon).toEqual(count(10, 23));
    expect(stats.player.holds).toEqual(ratio(11, 11));
    expect(stats.opponent.holds).toEqual(ratio(10, 11));
    expect(stats.player.maxPts).toEqual(count(6));
    // The opponent's last hold of set 1 and first hold of set 2 make one streak across the two sets.
    expect(stats.opponent.maxPts).toEqual(count(8));
    expect(stats.player.maxGames).toEqual(count(3));
    expect(stats.opponent.maxGames).toEqual(count(2));
    expect(stats.player.mid).toEqual(ratio(1 + 7, 4 + 12));
    expect(stats.player.long).toEqual(ratio(1, 2));
  });

  it('never computes what the app does not record', () => {
    for (const side of [stats.player, stats.opponent]) {
      expect([side.win, side.fe, side.net]).toEqual([{ kind: 'nd' }, { kind: 'nd' }, { kind: 'nd' }]);
    }
  });
});

describe('computeMatchStats · set filter', () => {
  it('set 1 has no tie-break and its own streaks', () => {
    const stats = computeMatchStats(fullMatch, fullPoints, 1);
    expect(stats.pointsPlayed).toBe(48);
    expect(stats.player.tbWon).toEqual(ratio(0, 0));
    expect(formatStat(stats.player.tbWon, 'frac').main).toBe('–');
    expect(stats.player.tot).toEqual(count(26, 48));
    expect(stats.player.gamesWon).toEqual(count(6, 10));
    expect(stats.opponent.maxPts).toEqual(count(4));
    expect(stats.opponent.maxGames).toEqual(count(1));
    expect(stats.player.short).toEqual(ratio(24, 42));
  });

  it('set 2 keeps the streaks inside the set', () => {
    const stats = computeMatchStats(fullMatch, fullPoints, 2);
    expect(stats.player.tbWon).toEqual(ratio(1, 1));
    expect(stats.player.gamesWon).toEqual(count(7, 13));
    expect(stats.player.maxPts).toEqual(count(6));
    expect(stats.opponent.maxPts).toEqual(count(4));
    expect(stats.opponent.maxGames).toEqual(count(1));
    expect(stats.player.firstWon).toEqual(ratio(26, 29));
    expect(stats.player.bp).toEqual(ratio(0, 0));
  });
});

describe('consistency', () => {
  for (const filter of ['match', 1, 2] as const) {
    it(`adds up for filter ${filter}`, () => {
      const stats = computeMatchStats(fullMatch, fullPoints, filter);
      const value = (stat: StatValue) => stat.kind === 'count' ? stat.value : NaN;
      const r = (stat: StatValue) => stat.kind === 'ratio' ? stat : { num: NaN, den: NaN };
      expect(value(stats.player.tot) + value(stats.opponent.tot)).toBe(stats.pointsPlayed);
      expect(value(stats.player.gamesWon) + value(stats.opponent.gamesWon)).toBe(stats.gamesPlayed);
      // Return points won by one side = serve points of the other − serve points it won.
      const opponentServeWon = r(stats.opponent.firstWon).num + r(stats.opponent.secWon).num;
      expect(r(stats.player.retTot).den).toBe(r(stats.opponent.first).den);
      expect(r(stats.player.retTot).num).toBe(r(stats.opponent.first).den - opponentServeWon);
      const playerServeWon = r(stats.player.firstWon).num + r(stats.player.secWon).num;
      expect(r(stats.opponent.retTot).num).toBe(r(stats.player.first).den - playerServeWon);
      const bands = [stats.player.short, stats.player.mid, stats.player.long].reduce((sum, band) => sum + r(band).den, 0);
      expect(bands).toBe(stats.pointsPlayed);
    });
  }
});

describe('edge cases', () => {
  it('a match with no second serves shows "–" for the second-serve rows', () => {
    const points = build([[hold(P), hold(O)]]);
    const stats = computeMatchStats(match({ status_id: 2 }), points, 'match');
    expect(stats.player.secWon).toEqual(ratio(0, 0));
    expect(formatStat(stats.player.secWon, 'pct')).toEqual({ main: '–', sub: '0/0', comparable: null, nd: false });
    expect(stats.player.ret2).toEqual(ratio(0, 0));
  });

  it('an unfinished game counts its points but not as a game', () => {
    const points = build([[hold(P), [{ server: O, winner: P }]]]);
    const stats = computeMatchStats(match({ status_id: 2 }), points, 'match');
    expect(stats.pointsPlayed).toBe(5);
    expect(stats.gamesPlayed).toBe(1);
  });

  it('statistics are only for concluded matches', () => {
    const unfinished = build([[hold(P), hold(O)]]);
    expect(isMatchConcluded(match({ status_id: 2 }), unfinished)).toBe(false);
    expect(isMatchConcluded(match({ status_id: 3 }), unfinished)).toBe(true);
    expect(isMatchConcluded(match({ status_id: 2 }), fullPoints)).toBe(true);
  });

  it('a deciding super tie-break counts as a tie-break and as one game', () => {
    const superMatch = match({ last_set_type: 'super-tiebreak' });
    const breaks = (winner: Side) => Array.from({ length: 6 }, (_, index) => hold(index % 2 === 0 ? P : O)
      .map(spec => ({ ...spec, winner })));
    const superWinners: Side[] = [...Array(8).fill(P), ...Array(8).fill(O), P, P];
    const superTiebreak = superWinners.map((winner, index) => ({ server: tiebreakServer(P, index), winner }));
    const points = build([breaks(P), breaks(O), [superTiebreak]]);
    const stats = computeMatchStats(superMatch, points, 'match');
    expect(stats.player.tbWon).toEqual(ratio(1, 1));
    expect(stats.player.gamesWon).toEqual(count(7, 13));
    expect(setScorelines(superMatch, points)[2]).toEqual({
      setNumber: 3, player: 1, opponent: 0, tiebreak: { player: 10, opponent: 8 }, superTiebreak: true, winner: 'player',
    });
  });
});

describe('setScorelines', () => {
  it('gives each played set its score, winner and tie-break points', () => {
    expect(setScorelines(fullMatch, fullPoints)).toEqual([
      { setNumber: 1, player: 6, opponent: 4, tiebreak: null, superTiebreak: false, winner: 'player' },
      { setNumber: 2, player: 7, opponent: 6, tiebreak: { player: 7, opponent: 5 }, superTiebreak: false, winner: 'player' },
    ]);
  });
});

describe('formatting and comparison', () => {
  it('formats percentages, fractions, counts and ND', () => {
    expect(formatStat(ratio(65, 117), 'pct')).toMatchObject({ main: '56%', sub: '65/117' });
    expect(formatStat(ratio(3, 8), 'frac')).toMatchObject({ main: '3/8', sub: '38%' });
    expect(formatStat(count(57, 108), 'count')).toMatchObject({ main: '57', sub: '53%' });
    expect(formatStat({ kind: 'nd' }, 'count')).toEqual({ main: 'ND', sub: '', comparable: null, nd: true });
  });

  it('highlights the better value, the lower one for errors, nothing on a tie or with ND', () => {
    const f = (value: number) => formatStat(count(value), 'count');
    expect(compareStat(f(4), f(7))).toEqual({ playerBar: 57, opponentBar: 100, best: 'opponent' });
    expect(compareStat(f(2), f(5), true).best).toBe('player');
    expect(compareStat(f(3), f(3)).best).toBeNull();
    expect(compareStat(f(9), formatStat({ kind: 'nd' }, 'count'))).toEqual({ playerBar: 100, opponentBar: 0, best: null });
    expect(compareStat(f(0), f(0))).toEqual({ playerBar: 0, opponentBar: 0, best: null });
  });
});
