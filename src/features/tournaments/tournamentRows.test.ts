import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/database';
import { loadTournamentRows } from './tournamentRows';
import { STATUS } from '../statuses/statuses';
import type { Club, Match, Tournament } from '../../types';

const now = '2026-01-01T10:00:00.000Z';
const base = { created_at: now, updated_at: now, version: 1, deleted: false };

const club: Club = { id: 'club', family_id: 'f1', name: 'TC Lambrate', city: '', surface: null, ...base };
const tournament = (id: string, start_date: string, extra: Partial<Tournament> = {}): Tournament =>
  ({ id, family_id: 'f1', club_id: club.id, name: id, age_category_id: 3, start_date, status_id: 1, ...base, ...extra });
const match = (id: string, tournament_id: string | null, match_date: string, extra: Partial<Match> = {}): Match => ({
  id, family_id: 'f1', match_date, player_id: 'p', player_ranking_snapshot: null, opponent: 'Bea', tournament_id,
  number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
  deuce_single_point: true, first_server: 'player', status_id: 3, ...base, ...extra,
});

beforeEach(async () => {
  await Promise.all([db.clubs.clear(), db.tournaments.clear(), db.matches.clear()]);
});

describe('loadTournamentRows', () => {
  it('groups active matches under their tournament (highest match number first), tournaments by start date, newest first', async () => {
    await db.clubs.add(club);
    await db.tournaments.bulkAdd([
      tournament('old', '2026-01-01', { status_id: 3 }),
      tournament('current', '2026-11-20', { status_id: 2 }),
      tournament('upcoming', '2026-12-10'),
      tournament('gone', '2026-11-25', { deleted: true }),
      tournament('other-family', '2026-11-25', { family_id: 'f2' }),
    ]);
    await db.matches.bulkAdd([
      match('m1', 'current', '2026-11-21', { tournament_match_number: 3 }),
      match('m2', 'current', '2026-11-24', { tournament_match_number: 1 }),
      match('m4', 'current', '2026-11-22', { tournament_match_number: null }),
      match('deleted', 'current', '2026-11-26', { deleted: true }),
      match('m3', 'old', '2026-01-02'),
      match('no-tournament', null, '2026-11-26'),
    ]);

    const rows = await loadTournamentRows('f1');

    expect(rows.map(row => [row.tournament.id, row.status_id])).toEqual([
      ['upcoming', STATUS.upcoming], ['current', STATUS.in_progress], ['old', STATUS.completed],
    ]);
    expect(rows[1].club?.name).toBe('TC Lambrate');
    expect(rows[1].matches.map(item => item.id)).toEqual(['m1', 'm2', 'm4']);
    expect(rows[1].lastActivity).toBe('2026-11-24');
    expect(rows[0].matches).toEqual([]);
  });

  it('uses the stored status, whatever the dates', async () => {
    await db.clubs.add(club);
    await db.tournaments.bulkAdd([
      tournament('closed-early', '2026-11-25', { status_id: 3 }),
      tournament('still-running', '2026-01-01', { status_id: 2 }),
      tournament('long-past', '2020-01-01'),
    ]);
    await db.matches.add(match('recent', 'long-past', '2026-11-26'));

    const rows = await loadTournamentRows('f1');

    expect(rows.map(row => [row.tournament.id, row.status_id])).toEqual([
      ['closed-early', STATUS.completed], ['still-running', STATUS.in_progress], ['long-past', STATUS.upcoming],
    ]);
  });
});
