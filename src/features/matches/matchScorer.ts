import type { Match } from '../../types';
import { STATUS } from '../statuses/statuses';

/** Match scorer (matches.started_by): while a match is In corso only its scorer updates it, its sets, games and points.
 *  The scorer is who started the match or, for a match In corso with no scorer yet, the first account that records a
 *  point; another family member can take over (take_over_match_scoring). In programma and Conclusa matches are not
 *  locked. Supabase enforces the same rule in apply_sync_record; these helpers keep the app consistent with it. */

let signedInUserId: string | null = null;

/** The signed-in account, kept by AuthProvider: the local mutations stamp it as the scorer. */
export function setSignedInUserId(userId: string | null): void {
  signedInUserId = userId;
}

export function getSignedInUserId(): string | null {
  return signedInUserId;
}

/** True when the match is In corso and scored by another account: the screen is read-only and no write is allowed. */
export function isScoringLocked(match: Pick<Match, 'status_id' | 'started_by'>, userId: string | null = signedInUserId): boolean {
  return match.status_id === STATUS.in_progress && Boolean(match.started_by) && match.started_by !== userId;
}

/** Scorer of a match after a change, as the server computes it: whoever moves it to In corso (or writes it while In
 *  corso without a scorer) becomes the scorer; otherwise the scorer does not change. */
export function scorerAfterChange(
  current: Pick<Match, 'status_id' | 'started_by'> | null,
  nextStatusId: Match['status_id'],
  userId: string | null = signedInUserId,
): string | null {
  const currentScorer = current?.started_by ?? null;
  if (nextStatusId === STATUS.in_progress &&
    (!current || current.status_id !== STATUS.in_progress || !currentScorer)) return userId ?? currentScorer;
  return currentScorer;
}

export class ScoringLockedError extends Error {
  constructor() {
    super('Questa partita la sta aggiornando un altro utente: è in sola visualizzazione.');
    this.name = 'ScoringLockedError';
  }
}

/** Rejects a write to a match locked by another scorer (see isScoringLocked). */
export function assertCanScore(match: Pick<Match, 'status_id' | 'started_by'>, userId: string | null = signedInUserId): void {
  if (isScoringLocked(match, userId)) throw new ScoringLockedError();
}
