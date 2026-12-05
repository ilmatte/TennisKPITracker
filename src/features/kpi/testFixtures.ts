import type { Match, PointContext, ScoredPoint } from '../../types';
import { POINT_TYPE, type PointTypeCode } from '../scoring/pointTypes';
import { pointContextId } from '../scoring/pointContext';

/** Builders of small hand-written matches for the KPI tests. A point is described from my player's side. */

export interface PointSpec {
  /** My player serves. */
  serving: boolean;
  won: boolean;
  type?: PointTypeCode;
  shots?: number;
  second?: boolean;
  context?: PointContext | null;
}

export const testMatch = (overrides: Partial<Match> = {}): Match => ({
  id: 'm1', family_id: 'f1', match_date: '2026-11-01', player_id: 'p1', player_ranking_snapshot: null,
  opponent: 'Avversario', number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10, tiebreak_target: 7,
  games_to_win_set: 6, deuce_single_point: false, first_server: 'player', status_id: 3,
  created_at: 'x', updated_at: 'x', version: 1, deleted: false,
  ...overrides,
});

let counter = 0;

/** Points of consecutive games: games[i] is the list of points of game i+1 of the given set. */
export function scoredGames(games: PointSpec[][], setNumber = 1, firstGameNumber = 1): ScoredPoint[] {
  return games.flatMap((points, gameIndex) => points.map((spec, pointIndex): ScoredPoint => {
    const type = spec.type ?? (spec.won ? 'win' : 'lose');
    counter += 1;
    return {
      id: `pt${counter}`, family_id: 'f1', game_id: `g${setNumber}-${firstGameNumber + gameIndex}`, point_number: pointIndex + 1,
      won: spec.won, serving: spec.serving, second_serve: spec.second ?? type === 'double_fault',
      point_type_id: POINT_TYPE[type], shot_count: spec.shots ?? (type === 'ace' || type === 'double_fault' ? 1 : 5),
      context_id: pointContextId(spec.context),
      created_at: 'x', updated_at: 'x', version: 1, deleted: false,
      set_number: setNumber, game_number: firstGameNumber + gameIndex,
    };
  }));
}

/** A game won by the server at love (4 points). */
export const holdGame = (playerServes: boolean): PointSpec[] =>
  Array.from({ length: 4 }, () => ({ serving: playerServes, won: playerServes }));

/** A game lost by the server at love (4 points). */
export const breakGame = (playerServes: boolean): PointSpec[] =>
  Array.from({ length: 4 }, () => ({ serving: playerServes, won: !playerServes }));
