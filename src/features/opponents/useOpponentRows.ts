import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/database';
import type { Opponent } from '../../types';

/** An opponent of the anagrafica with the figures shown in the wizard: number of matches and date of the last one. */
export interface OpponentRow {
  opponent: Opponent;
  matchCount: number;
  /** ISO date (YYYY-MM-DD) of the most recent non-deleted match against the opponent; null when there is none. */
  lastMatchDate: string | null;
}

/** Most recently played first, then most recently updated: the order of "Recenti" and of the search results. */
function byRecency(left: OpponentRow, right: OpponentRow): number {
  return (right.lastMatchDate ?? '').localeCompare(left.lastMatchDate ?? '') ||
    right.opponent.updated_at.localeCompare(left.opponent.updated_at) ||
    left.opponent.name.localeCompare(right.opponent.name, 'it');
}

/** Every opponent of the family (deleted ones too, flagged by opponent.deleted: an upcoming match being edited may still
 *  point to one), ordered by recency. Undefined while loading. */
export function useOpponentRows(familyId: string | undefined): OpponentRow[] | undefined {
  return useLiveQuery(async () => {
    if (!familyId) return [];
    const [opponents, matches] = await Promise.all([
      db.opponents.where('family_id').equals(familyId).toArray(),
      db.matches.where('family_id').equals(familyId).toArray(),
    ]);
    const stats = new Map<string, { count: number; last: string }>();
    for (const match of matches) {
      if (match.deleted || !match.opponent_id) continue;
      const current = stats.get(match.opponent_id);
      stats.set(match.opponent_id, {
        count: (current?.count ?? 0) + 1,
        last: current && current.last > match.match_date ? current.last : match.match_date,
      });
    }
    return opponents
      .map(opponent => ({
        opponent,
        matchCount: stats.get(opponent.id)?.count ?? 0,
        lastMatchDate: stats.get(opponent.id)?.last ?? null,
      }))
      .sort(byRecency);
  }, [familyId]);
}

/** Case-insensitive search on name or club. */
export function searchOpponents(rows: readonly OpponentRow[], query: string): OpponentRow[] {
  const needle = query.trim().toLocaleLowerCase('it');
  if (!needle) return [...rows];
  return rows.filter(({ opponent }) =>
    opponent.name.toLocaleLowerCase('it').includes(needle) || opponent.club.toLocaleLowerCase('it').includes(needle));
}
