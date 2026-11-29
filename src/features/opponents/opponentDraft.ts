import type { MatchOpponent } from '../../db/sportsMutations';
import type { Match } from '../../types';
import type { OpponentRow } from './useOpponentRows';

/** State of the "Avversario" field of the wizard (step 2): searching the anagrafica, an opponent chosen from it, or a
 *  new opponent, created only when the match is saved. */
export interface OpponentDraft {
  mode: 'search' | 'selected' | 'new';
  query: string;
  selectedId: string | null;
  /** Ranking of the chosen opponent updated in the wizard; undefined = unchanged. Written on the opponent when the match
   *  is saved. */
  rankingOverride?: number | null;
  newName: string;
  newClub: string;
  newRankingId: number | null;
}

/** Initial state: a new match starts from the search; an upcoming match being edited shows its linked opponent, or,
 *  for an old match without one, its name as a new opponent. */
export function initialOpponentDraft(editing?: Match): OpponentDraft {
  const base: OpponentDraft = { mode: 'search', query: '', selectedId: null, newName: '', newClub: '', newRankingId: null };
  if (editing?.opponent_id) return { ...base, mode: 'selected', selectedId: editing.opponent_id };
  if (editing) return { ...base, mode: 'new', newName: editing.opponent, newRankingId: editing.opponent_ranking_snapshot ?? null };
  return base;
}

/** What the wizard needs from the draft: the opponent's name (step 3), whether step 2 can go on, and how to save. */
export interface ResolvedOpponent {
  draft: OpponentDraft;
  row?: OpponentRow;
  name: string;
  /** The opponent's ranking before any change in the wizard (for an edited match, its snapshot). */
  baseRankingId: number | null;
  /** The ranking frozen in the match. */
  rankingId: number | null;
  ready: boolean;
  choice?: MatchOpponent;
}

export function resolveOpponentDraft(draft: OpponentDraft, rows: readonly OpponentRow[] | undefined, editing?: Match): ResolvedOpponent {
  const row = draft.mode === 'selected' ? rows?.find(item => item.opponent.id === draft.selectedId) : undefined;
  if (draft.mode === 'selected' && rows && !row) {
    // The linked opponent is not on this device (not synchronized yet): fall back to its name as a new opponent.
    return resolveOpponentDraft({ ...draft, mode: 'new', newName: draft.newName || editing?.opponent || '' }, rows, editing);
  }
  if (draft.mode === 'selected') {
    const baseRankingId = editing && editing.opponent_id === draft.selectedId
      ? editing.opponent_ranking_snapshot ?? null
      : row?.opponent.ranking_id ?? null;
    const rankingId = draft.rankingOverride !== undefined ? draft.rankingOverride : baseRankingId;
    return {
      draft, row, name: row?.opponent.name ?? '', baseRankingId, rankingId, ready: Boolean(row),
      choice: row ? { id: row.opponent.id, ranking_id: draft.rankingOverride } : undefined,
    };
  }
  if (draft.mode === 'new') {
    const name = draft.newName.trim().replace(/\s+/g, ' ');
    return {
      draft, name, baseRankingId: draft.newRankingId, rankingId: draft.newRankingId, ready: Boolean(name),
      choice: name ? { create: { name, club: draft.newClub, ranking_id: draft.newRankingId } } : undefined,
    };
  }
  return { draft, name: '', baseRankingId: null, rankingId: null, ready: false };
}

function formatLastMatch(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return parsed.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** "TC Lambrate · 2 partite · ultima 12 nov". */
export function opponentDetails({ opponent, matchCount, lastMatchDate }: OpponentRow): string {
  return [
    opponent.club,
    matchCount === 1 ? '1 partita' : matchCount ? `${matchCount} partite` : 'nessuna partita',
    lastMatchDate ? `ultima ${formatLastMatch(lastMatchDate)}` : '',
  ].filter(Boolean).join(' · ');
}
