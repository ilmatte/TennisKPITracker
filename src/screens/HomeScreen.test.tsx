import 'fake-indexeddb/auto';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { createMatch, createTournament, type NewMatchInput } from '../db/sportsMutations';

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.opponents.clear(), db.tournaments.clear(), db.matches.clear(), db.syncQueue.clear(),
  ]);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(cleanup);

describe('Home: le tue ultime partite', () => {
  it('lists the match in progress, then the next upcoming ones, then the completed ones', async () => {
    const family = await ensureLocalWorkspace();
    const now = new Date().toISOString();
    await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
    const { tournament } = await createTournament(family.id, { name: 'Open', age_category_id: 5, start_date: '2026-11-01' },
      { create: { name: 'TC Lambrate', city: '', surface: null } });
    const input = (overrides: Partial<NewMatchInput>): NewMatchInput => ({
      tournament_id: tournament.id, match_date: '2026-11-30', player_id: 'p1', opponent: '', opponent_ranking_snapshot: null,
      number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
      short_set_tiebreak_at: 3, deuce_single_point: true, first_server: null, status_id: 1, ...overrides,
    });
    await createMatch(family.id, input({ opponent: 'Verdi', match_date: '2026-12-05' }));
    await createMatch(family.id, input({ opponent: 'Gialli', match_date: '2026-11-30', match_time: '10:00' }));
    await createMatch(family.id, input({ opponent: 'Neri', match_date: '2026-11-20', first_server: 'player', status_id: 2 }));
    const completed = await createMatch(family.id, input({ opponent: 'Bianchi', match_date: '2026-11-10', first_server: 'player', status_id: 2 }));
    await db.matches.update(completed.id, { status_id: 3 });

    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthContext.Provider value={{ user: null, loading: false }}>
          <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    const gialli = (await screen.findByText('Rossi vs Gialli')).closest('button')!;
    expect(within(gialli).getByText('In programma')).toBeTruthy();
    expect(within(gialli).getByText('lun 30 nov · 10:00')).toBeTruthy();
    expect(within(gialli).getByText('—')).toBeTruthy();
    const rows = [...document.querySelectorAll('.recent-match strong:first-child')].map(row => row.textContent);
    // In corso, then the nearest upcoming match; the list shows three.
    expect(rows).toEqual(['Rossi vs Neri', 'Rossi vs Gialli', 'Rossi vs Verdi']);
  });
});
