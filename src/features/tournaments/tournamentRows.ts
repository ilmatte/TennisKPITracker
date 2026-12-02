import { db } from '../../db/database';
import { compareMatchNumbersDescending } from '../matches/matchLifecycle';
import type { Club, Match, Tournament, TournamentStatusId } from '../../types';

export type TournamentRow = {
  tournament: Tournament;
  club: Club | undefined;
  status_id: TournamentStatusId;
  /** Latest of the start date and the last match date. */
  lastActivity: string;
  /** The tournament's matches, highest match number first. */
  matches: Match[];
};

/** Active tournaments of a family with their club, status and matches, by start date (most recent first). */
export async function loadTournamentRows(familyId: string): Promise<TournamentRow[]> {
  const [tournaments, clubs, matches] = await Promise.all([
    db.tournaments.where('family_id').equals(familyId).toArray(),
    db.clubs.where('family_id').equals(familyId).toArray(),
    db.matches.where('family_id').equals(familyId).toArray(),
  ]);
  const clubById = new Map(clubs.map(club => [club.id, club]));
  const matchesByTournament = new Map<string, Match[]>();
  for (const match of matches) {
    if (match.deleted || !match.tournament_id) continue;
    matchesByTournament.set(match.tournament_id, [...matchesByTournament.get(match.tournament_id) ?? [], match]);
  }
  return tournaments.filter(tournament => !tournament.deleted).map(tournament => {
    const tournamentMatches = (matchesByTournament.get(tournament.id) ?? [])
      .sort((a, b) => compareMatchNumbersDescending(a, b)
        || b.match_date.localeCompare(a.match_date) || b.created_at.localeCompare(a.created_at));
    const last = tournamentMatches.reduce<string | null>((max, match) => !max || match.match_date > max ? match.match_date : max, null);
    return {
      tournament,
      club: clubById.get(tournament.club_id),
      status_id: tournament.status_id,
      lastActivity: last && last > tournament.start_date ? last : tournament.start_date,
      matches: tournamentMatches,
    };
  }).sort((a, b) => b.tournament.start_date.localeCompare(a.tournament.start_date)
    || b.lastActivity.localeCompare(a.lastActivity)
    || a.tournament.name.localeCompare(b.tournament.name, 'it'));
}
