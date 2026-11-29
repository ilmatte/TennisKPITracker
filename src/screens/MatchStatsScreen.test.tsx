import 'fake-indexeddb/auto';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { createMatch, createTournament } from '../db/sportsMutations';
import { setSignedInUserId } from '../features/matches/matchScorer';
import { resetTrackerPreferencesCache } from '../features/settings/trackerPreferences';
import { POINT_TYPE } from '../features/scoring/pointTypes';
import type { Match } from '../types';

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.tournaments.clear(), db.matches.clear(),
    db.sets.clear(), db.games.clear(), db.points.clear(), db.syncQueue.clear(), db.syncMetadata.clear(),
  ]);
  localStorage.clear();
  resetTrackerPreferencesCache();
  setSignedInUserId(null);
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(() => {
  cleanup();
  setSignedInUserId(null);
});

type Side = 'player' | 'opponent';

/** A match to 4 games, 4-0 4-1 for my player, started by `owner`. Every game is won 4-0 by `winner`, served by
 *  `server`; set 1 game 1 opens with an ace. */
async function seedMatch(statusId: Match['status_id'] = 3, complete = true): Promise<Match> {
  const family = await ensureLocalWorkspace();
  const now = new Date().toISOString();
  await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: null, created_at: now, updated_at: now, version: 1, deleted: false });
  const { tournament } = await createTournament(family.id, { name: 'Torneo di primavera', age_category_id: 5, start_date: '2026-11-01' },
    { create: { name: 'TC Lambrate', city: '', surface: null } });
  const match = await createMatch(family.id, {
    tournament_id: tournament.id, match_date: '2026-11-29', match_time: '10:00', player_id: 'p1', opponent: 'Gialli',
    opponent_ranking_snapshot: null, number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10,
    tiebreak_target: 7, games_to_win_set: 4, short_set_tiebreak_at: 3, deuce_single_point: true,
    first_server: 'player', status_id: 2,
  });
  const sets: [Side, Side][][] = [
    [['player', 'player'], ['opponent', 'player'], ['player', 'player'], ['opponent', 'player']],
    [['player', 'opponent'], ['opponent', 'player'], ['player', 'player'], ['opponent', 'player'], ['player', 'player']]
      .map(([server, winner]) => [server === 'player' ? 'opponent' : 'player', winner] as [Side, Side]),
  ];
  if (!complete) sets[1].length = 2;
  for (const [setIndex, games] of sets.entries()) {
    const setId = `s${setIndex + 1}`;
    await db.sets.add({ id: setId, family_id: family.id, match_id: match.id, set_number: setIndex + 1, player_games: 0, opponent_games: 0, status_id: 3, created_at: now, updated_at: now, version: 1, deleted: false });
    for (const [gameIndex, [server, winner]] of games.entries()) {
      const gameId = `${setId}g${gameIndex + 1}`;
      await db.games.add({ id: gameId, family_id: family.id, set_id: setId, game_number: gameIndex + 1, player_points: 0, opponent_points: 0, status_id: 3, created_at: now, updated_at: now, version: 1, deleted: false });
      for (let number = 1; number <= 4; number++) {
        const ace = setIndex === 0 && gameIndex === 0 && number === 1;
        await db.points.add({
          id: `${gameId}p${number}`, family_id: family.id, game_id: gameId, point_number: number,
          won: winner === 'player', serving: server === 'player', second_serve: false,
          point_type_id: ace ? POINT_TYPE.ace : winner === 'player' ? POINT_TYPE.win : POINT_TYPE.lose, shot_count: ace ? 1 : 5,
          created_at: now, updated_at: now, version: 1, deleted: false,
        });
      }
    }
  }
  await db.matches.update(match.id, { started_by: 'owner', status_id: statusId, started_at: now, duration_seconds: statusId === 3 ? 3600 + 47 * 60 : null });
  return (await db.matches.get(match.id))!;
}

function renderAt(pathname: string, userId: string) {
  setSignedInUserId(userId);
  const user = { id: userId, email: `${userId}@example.com`, user_metadata: {} } as unknown as User;
  render(
    <MemoryRouter initialEntries={pathname === '/matches' ? [pathname] : ['/matches', pathname]} initialIndex={pathname === '/matches' ? 0 : 1}>
      <AuthContext.Provider value={{ user, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const row = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}\\.`) });

describe('Statistiche di fine partita', () => {
  it('shows the header, one filter per played set and the statistics of the whole match', async () => {
    const match = await seedMatch();
    renderAt(`/match/${match.id}/stats`, 'owner');

    expect(await screen.findByRole('heading', { name: 'Rossi vs Gialli' })).toBeTruthy();
    expect(screen.getByText('Torneo di primavera · 1h 47m')).toBeTruthy();
    const filter = screen.getByRole('group', { name: 'Periodo' });
    expect(within(filter).getAllByRole('button').map(button => button.textContent)).toEqual(['Partita2-0', 'Set 14-0', 'Set 24-1']);
    expect(within(filter).getByRole('button', { name: /Partita/ }).getAttribute('aria-pressed')).toBe('true');

    expect(row('Punti totali vinti').getAttribute('aria-label')).toBe('Punti totali vinti. Tu: 32, 89%. Gialli: 4, 11%.');
    expect(row('Ace').getAttribute('aria-label')).toBe('Ace. Tu: 1. Gialli: 0.');
    expect(row('Errori non forzati').getAttribute('aria-label')).toContain('Gialli: non disponibile');
    // A match without second serves and without tie-breaks: "–".
    expect(row('Punti vinti con la 2ª').getAttribute('aria-label')).toBe('Punti vinti con la 2ª. Tu: nessun dato. Gialli: nessun dato.');
    expect(row('Tiebreak vinti').getAttribute('aria-label')).toBe('Tiebreak vinti. Tu: nessun dato. Gialli: nessun dato.');
    expect(within(row('Vincenti')).getAllByText('ND')).toHaveLength(2);
    expect(screen.getByText(/ND = dato non disponibile/)).toBeTruthy();
  });

  it('recomputes on the chosen set', async () => {
    const match = await seedMatch();
    const user = renderAt(`/match/${match.id}/stats`, 'owner');
    await screen.findByRole('heading', { name: 'Rossi vs Gialli' });
    await user.click(screen.getByRole('button', { name: /^Set 1/ }));
    expect(screen.getByRole('button', { name: /^Set 1/ }).getAttribute('aria-pressed')).toBe('true');
    expect(row('Punti totali vinti').getAttribute('aria-label')).toBe('Punti totali vinti. Tu: 16, 100%. Gialli: 0, 0%.');
    await user.click(screen.getByRole('button', { name: /^Set 2/ }));
    expect(row('Giochi vinti').getAttribute('aria-label')).toBe('Giochi vinti. Tu: 4, 80%. Gialli: 1, 20%.');
  });

  it('opens one row at a time with its meaning, and closes it on a second touch', async () => {
    const match = await seedMatch();
    const user = renderAt(`/match/${match.id}/stats`, 'owner');
    await screen.findByRole('heading', { name: 'Rossi vs Gialli' });
    const first = row('Prime in campo');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    await user.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Percentuale di prime palle messe in campo sul totale dei punti giocati al servizio.')).toBeTruthy();
    await user.click(row('Ace'));
    expect(row('Ace').getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('ms-panel-first')?.hidden).toBe(true);
    await user.click(row('Ace'));
    expect(row('Ace').getAttribute('aria-expanded')).toBe('false');
  });

  it('is visible to who did not start the match', async () => {
    const match = await seedMatch();
    renderAt(`/match/${match.id}/stats`, 'viewer');
    expect(await screen.findByRole('heading', { name: 'Rossi vs Gialli' })).toBeTruthy();
    expect(row('Punti totali vinti')).toBeTruthy();
  });

  it('is not shown for a match not concluded', async () => {
    const match = await seedMatch(2, false);
    renderAt(`/match/${match.id}/stats`, 'owner');
    expect(await screen.findByText('Statistiche non ancora disponibili')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Periodo' })).toBeNull();
  });
});

describe('Accesso alle statistiche', () => {
  it('opens from the concluded match screen', async () => {
    const match = await seedMatch();
    const user = renderAt(`/match/${match.id}`, 'owner');
    expect(await screen.findByRole('heading', { name: 'Hai vinto' })).toBeTruthy();
    expect(screen.getByText('2 set a 0 contro Gialli · Torneo di primavera')).toBeTruthy();
    expect(screen.getByText('4-0 · 4-1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ace' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Statistiche di fine partita/ }));
    expect(await screen.findByRole('heading', { name: 'Rossi vs Gialli' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Indietro' }));
    expect(await screen.findByRole('heading', { name: 'Hai vinto' })).toBeTruthy();
  });

  it('a concluded match in the Partite list opens the concluded match screen, as from the home page', async () => {
    await seedMatch();
    const user = renderAt('/matches', 'owner');
    await user.click(await screen.findByRole('button', { name: /Rossi vs Gialli/ }));
    expect(await screen.findByRole('heading', { name: 'Hai vinto' })).toBeTruthy();
    expect(screen.queryByText('STATISTICHE DI FINE PARTITA')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Statistiche di fine partita/ }));
    expect(await screen.findByText('STATISTICHE DI FINE PARTITA')).toBeTruthy();
  });
});
