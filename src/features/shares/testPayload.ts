import { scoredGames, testMatch, type PointSpec } from '../kpi/testFixtures';
import type { SharedPayload } from './types';

/** Builders of share payloads (the answer of the share functions) for the tests. */

const won = (serving: boolean): PointSpec => ({ serving, won: true });
const error = (serving: boolean): PointSpec => ({ serving, won: false, type: 'free_error', shots: 6 });

/** Ale Rossi: m1 75% (6/8) clean points against Gialli, m2 50% (2/4) against Neri, 67% (8/12) together. */
export const SHARED_MATCHES = {
  m1: { date: '2026-11-10', opponent: 'Gialli', games: [[won(true), won(true), error(true), won(true), won(true), won(true), error(true), won(true)]] },
  m2: { date: '2026-11-20', opponent: 'Neri', games: [[won(true), error(true), won(true), error(true)]] },
};

export function sharedPayload(overrides: Partial<SharedPayload> & Pick<SharedPayload, 'resource_type' | 'params'>): SharedPayload {
  const ids = [...new Set([...overrides.params.match_ids, ...(overrides.params.ref_match_ids ?? [])])] as (keyof typeof SHARED_MATCHES)[];
  const matches = ids.map(id => {
    const { family_id: _family, started_by: _scorer, opponent_id: _opponent, ...row } = testMatch({
      id, player_id: 'p1', match_date: SHARED_MATCHES[id].date, opponent: SHARED_MATCHES[id].opponent, games_to_win_set: 6,
    });
    return row;
  });
  const points = ids.flatMap(id => scoredGames(SHARED_MATCHES[id].games).map(({ family_id: _family, deleted: _deleted, ...point }) => ({
    ...point, id: `${id}-${point.id}`, match_id: id,
  })));
  return {
    share_id: 'share-1',
    expires_at: '2026-12-31T18:30:00.000Z',
    shared_by: 'Marco Rossi',
    player: { id: 'p1', first_name: 'Ale', last_name: 'Rossi', ranking_id: null },
    matches,
    points,
    tournaments: [],
    thresholds: [],
    ...overrides,
  };
}
