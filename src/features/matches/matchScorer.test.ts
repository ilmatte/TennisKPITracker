import { afterEach, describe, expect, it } from 'vitest';
import { assertCanScore, isScoringLocked, scorerAfterChange, ScoringLockedError, setSignedInUserId } from './matchScorer';
import { courtChangeBeforeGame, tiebreakCourtChange } from '../scoring/scoring';
import type { Match, ScoredPoint } from '../../types';

afterEach(() => setSignedInUserId(null));

describe('match scorer', () => {
  it('locks only a match In corso scored by another account', () => {
    expect(isScoringLocked({ status_id: 2, started_by: 'owner' }, 'collab')).toBe(true);
    expect(isScoringLocked({ status_id: 2, started_by: 'owner' }, 'owner')).toBe(false);
    // No scorer yet: whoever records the first point becomes the scorer.
    expect(isScoringLocked({ status_id: 2, started_by: null }, 'collab')).toBe(false);
    // In programma and Conclusa matches are never locked.
    expect(isScoringLocked({ status_id: 1, started_by: 'owner' }, 'collab')).toBe(false);
    expect(isScoringLocked({ status_id: 3, started_by: 'owner' }, 'collab')).toBe(false);
  });

  it('makes whoever starts, reopens or first writes a match In corso its scorer, and keeps it otherwise', () => {
    expect(scorerAfterChange(null, 2, 'collab')).toBe('collab');
    expect(scorerAfterChange(null, 1, 'collab')).toBeNull();
    expect(scorerAfterChange({ status_id: 1, started_by: null }, 2, 'collab')).toBe('collab');
    expect(scorerAfterChange({ status_id: 3, started_by: 'owner' }, 2, 'collab')).toBe('collab');
    expect(scorerAfterChange({ status_id: 2, started_by: null }, 2, 'collab')).toBe('collab');
    expect(scorerAfterChange({ status_id: 2, started_by: 'owner' }, 3, 'owner')).toBe('owner');
    expect(scorerAfterChange({ status_id: 2, started_by: 'owner' }, 2, 'collab')).toBe('owner');
  });

  it('refuses local writes to a match scored by another account', () => {
    setSignedInUserId('collab');
    expect(() => assertCanScore({ status_id: 2, started_by: 'owner' })).toThrow(ScoringLockedError);
    expect(() => assertCanScore({ status_id: 3, started_by: 'owner' })).not.toThrow();
    setSignedInUserId('owner');
    expect(() => assertCanScore({ status_id: 2, started_by: 'owner' })).not.toThrow();
  });
});

const match = (overrides: Partial<Match> = {}): Match => ({
  id: 'm1', family_id: 'f1', match_date: '2026-11-17', player_id: 'p1', player_ranking_snapshot: null, opponent: 'Bea',
  number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
  deuce_single_point: true, first_server: 'player', status_id: 2, created_at: '', updated_at: '', version: 1, deleted: false,
  ...overrides,
});
let pointNumber = 0;
const wonGame = (set: number, game: number, winner: 'player' | 'opponent'): ScoredPoint[] => [1, 2, 3, 4].map(() => ({
  id: crypto.randomUUID(), family_id: 'f1', game_id: `g${set}-${game}`, set_number: set, game_number: game,
  point_number: ++pointNumber, won: winner === 'player', serving: true, second_serve: false, point_type_id: 4, shot_count: 2,
  created_at: '', updated_at: '', version: 1, deleted: false,
}));

describe('change of ends', () => {
  it('happens before every even game, never before a tie-break', () => {
    const points = [1, 2, 3, 4, 5, 6].flatMap(game => wonGame(1, game, game % 2 ? 'player' : 'opponent'));
    expect([2, 3, 4, 5, 6, 7].map(game => courtChangeBeforeGame(points, match(), 1, game))).toEqual([true, false, true, false, true, false]);
    expect(courtChangeBeforeGame(points, match(), 1, 1)).toBe(false);
  });

  it('happens at the start of a set when the previous one ended with an odd number of games', () => {
    const odd = [1, 2, 3, 4, 5].flatMap(game => wonGame(1, game, game === 2 ? 'opponent' : 'player'));
    expect(courtChangeBeforeGame(odd, match(), 2, 1)).toBe(true);
    const even = [1, 2, 3, 4].flatMap(game => wonGame(1, game, 'player'));
    expect(courtChangeBeforeGame(even, match(), 2, 1)).toBe(false);
  });

  it('happens every 6 points of a tie-break', () => {
    expect(tiebreakCourtChange(7, 6)).toBe(true);
    expect(tiebreakCourtChange(7, 5)).toBe(false);
    expect(tiebreakCourtChange(null, 6)).toBe(false);
  });
});
