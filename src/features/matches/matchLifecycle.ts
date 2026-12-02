import { STATUS, isMatchStatusId } from '../statuses/statuses';
import type { Match, MatchStatusId } from '../../types';

/** A match is In programma (upcoming) until it is started. */
export const isUpcomingMatch = (match: Pick<Match, 'status_id'>): boolean => match.status_id === STATUS.upcoming;

/** Lifecycle rules of a match status change, shared by creation, update and start:
 *  - only known statuses;
 *  - a match leaves In programma (In corso or Conclusa) only with a first server;
 *  - a started match never goes back to In programma.
 *  Throws with a message shown to the user. `previous` is null for a new match. */
export function assertMatchStatusChange(
  previous: MatchStatusId | null,
  next: unknown,
  firstServer: Match['first_server'] | undefined,
): asserts next is MatchStatusId {
  if (!isMatchStatusId(next)) throw new Error('Stato della partita non valido.');
  if (next !== STATUS.upcoming && firstServer !== 'player' && firstServer !== 'opponent') {
    throw new Error('Scegli chi serve per primo prima di avviare la partita.');
  }
  if (previous !== null && previous !== STATUS.upcoming && next === STATUS.upcoming) {
    throw new Error('Una partita già avviata non può tornare in programma.');
  }
}

/** Tournament match number, descending; matches without a number after the numbered ones. */
export function compareMatchNumbersDescending(a: Pick<Match, 'tournament_match_number'>, b: Pick<Match, 'tournament_match_number'>): number {
  return (b.tournament_match_number ?? -Infinity) - (a.tournament_match_number ?? -Infinity) || 0;
}

const LIST_STATUS_ORDER: Record<number, number> = { [STATUS.upcoming]: 0, [STATUS.in_progress]: 1, [STATUS.completed]: 2 };

/** Order of the match lists (Partite and the home "Le tue ultime partite"): In programma, In corso, Concluse. The
 *  upcoming ones soonest first (by date, then planned time, matches without a time last on their day); the others
 *  most recent date first. Then by tournament match number (highest first) and by creation (latest first). */
export function compareMatchesForList(a: Match, b: Match): number {
  const byStatus = (LIST_STATUS_ORDER[a.status_id] ?? 3) - (LIST_STATUS_ORDER[b.status_id] ?? 3);
  if (byStatus) return byStatus;
  const byDate = a.status_id === STATUS.upcoming
    ? a.match_date.localeCompare(b.match_date) || (a.match_time || '99:99').localeCompare(b.match_time || '99:99')
    : b.match_date.localeCompare(a.match_date);
  return byDate || compareMatchNumbersDescending(a, b) || b.created_at.localeCompare(a.created_at);
}
