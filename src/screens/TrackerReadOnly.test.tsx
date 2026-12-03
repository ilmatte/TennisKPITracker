import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { createMatch, createTournament, softDeleteMatch, startMatch } from '../db/sportsMutations';
import { ScoringLockedError, setSignedInUserId } from '../features/matches/matchScorer';
import { resetTrackerPreferencesCache, setTrackerPreferences } from '../features/settings/trackerPreferences';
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
  vi.restoreAllMocks();
  setSignedInUserId(null);
});

async function seedMatch(scorer: string | null, statusId: Match['status_id'] = 2, withGame = false): Promise<Match> {
  const family = await ensureLocalWorkspace();
  const now = new Date().toISOString();
  await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
  const { tournament } = await createTournament(family.id, { name: 'Torneo', age_category_id: 5, start_date: '2026-11-01' },
    { create: { name: 'TC Lambrate', city: '', surface: null } });
  const match = await createMatch(family.id, {
    tournament_id: tournament.id, match_date: '2026-11-30', match_time: '10:00', player_id: 'p1', opponent: 'Gialli',
    opponent_ranking_snapshot: null, number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10,
    tiebreak_target: 7, games_to_win_set: 4, short_set_tiebreak_at: 3, deuce_single_point: true,
    first_server: 'player', status_id: statusId === 1 ? 1 : 2,
  });
  await db.matches.update(match.id, { started_by: scorer, status_id: statusId });
  if (withGame) {
    // Game 1 of set 1 won by the player: game 2 is even, so a change of ends is due.
    await db.sets.add({ id: 's1', family_id: family.id, match_id: match.id, set_number: 1, player_games: 1, opponent_games: 0, status_id: 2, created_at: now, updated_at: now, version: 1, deleted: false });
    await db.games.add({ id: 'g1', family_id: family.id, set_id: 's1', game_number: 1, player_points: 4, opponent_points: 0, status_id: 3, created_at: now, updated_at: now, version: 1, deleted: false });
    for (let number = 1; number <= 4; number++) {
      await db.points.add({ id: `pt${number}`, family_id: family.id, game_id: 'g1', point_number: number, won: true, serving: true, second_serve: false, point_type_id: 4, shot_count: 3, created_at: now, updated_at: now, version: 1, deleted: false });
    }
  }
  return (await db.matches.get(match.id))!;
}

function renderAt(pathname: string, userId: string) {
  // AuthProvider does this in the app: the local mutations know the signed-in account.
  setSignedInUserId(userId);
  const user = { id: userId, email: `${userId}@example.com`, user_metadata: {} } as unknown as User;
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <AuthContext.Provider value={{ user, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

/** Opens Game 1 in "Andamento partita". */
const openGameOne = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /^Game 1/ }));

const NOTICE = 'Solo il segnapunti può aggiornare questa partita';

describe('Partita in corso · sola lettura (classica)', () => {
  it('shows the live screen read-only to whoever did not start the match', async () => {
    const match = await seedMatch('owner');
    const user = renderAt(`/match/${match.id}`, 'collab');

    expect(await screen.findByText('Stai guardando')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Solo visualizzazione' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Menu partita' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Annulla ultimo punto/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Andamento partita' })).toBeTruthy();

    const ace = screen.getByRole('button', { name: 'Ace' });
    expect(ace.getAttribute('aria-disabled')).toBe('true');
    expect(ace.hasAttribute('disabled')).toBe(false);
    for (const label of ['Errore gratuito', 'Doppio fallo', 'Perso', 'Bel colpo', 'Vinto']) {
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-disabled')).toBe('true');
    }
    expect(screen.getByRole('button', { name: /Aggiungi un colpo/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Solo 1ª palla' }).getAttribute('aria-disabled')).toBe('true');
    // No "In attacco" / "In difesa" chips for who follows the match.
    expect(screen.queryByRole('group', { name: 'Contesto del punto' })).toBeNull();

    await user.click(ace);
    expect((await screen.findByRole('status')).textContent).toBe(NOTICE);
    await user.click(screen.getByRole('button', { name: /Colpi dello scambio/ }));
    expect(screen.queryByRole('dialog', { name: 'Colpi dello scambio' })).toBeNull();
    expect(await db.points.count()).toBe(0);
    expect(await db.syncQueue.where('entity_type').equals('points').count()).toBe(0);
  });

  it('closes the notice by itself', async () => {
    const match = await seedMatch('owner');
    renderAt(`/match/${match.id}`, 'collab');
    fireEvent.click(await screen.findByRole('button', { name: 'Vinto' }));
    expect(screen.getByRole('status').textContent).toBe(NOTICE);
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull(), { timeout: 4000 });
  });

  it('never shows the change of ends popup to who follows the match: only the progress row', async () => {
    const match = await seedMatch('owner', 2, true);
    renderAt(`/match/${match.id}`, 'collab');
    expect(await screen.findByText('Cambio campo')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // The points stay readable in the progress, without the ⋯ menu (Modifica / Elimina).
    const user = userEvent.setup();
    await openGameOne(user);
    expect(screen.getAllByText('Vinto').length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByRole('button', { name: /Azioni punto/ })).toBeNull();
  });

  it('keeps today\'s screen for the scorer, with the progress at the bottom and the change of ends popup', async () => {
    const match = await seedMatch('owner', 2, true);
    const user = renderAt(`/match/${match.id}`, 'owner');
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ok, ho cambiato campo' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText('Stai guardando')).toBeNull();
    // The set / game selectors and the old point list below the controls are gone.
    expect(document.querySelector('[aria-label="Seleziona game"]')).toBeNull();
    expect(screen.queryByText(/Punti del game/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Menu partita' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ace' }).hasAttribute('aria-disabled')).toBe(false);
    expect(screen.getByRole('heading', { name: 'Andamento partita' })).toBeTruthy();

    // Each point of an open game has a ⋯ menu with Modifica / Elimina.
    await openGameOne(user);
    expect(screen.getAllByRole('button', { name: /Azioni punto/ })).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: 'Azioni punto 4' }));
    expect(screen.getByRole('menu', { name: 'Azioni punto 4' })).toBeTruthy();
    await user.click(screen.getByRole('menuitem', { name: 'Modifica punto' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Modifica punto 4' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '×' }));

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Azioni punto 4' }));
    await user.click(screen.getByRole('menuitem', { name: 'Elimina punto' }));
    await waitFor(async () => expect((await db.points.get('pt4'))?.deleted).toBe(true));
  });

  it('does not lock a finished match', async () => {
    const match = await seedMatch('owner', 3);
    renderAt(`/match/${match.id}`, 'collab');
    expect(await screen.findByRole('button', { name: 'Menu partita' })).toBeTruthy();
    expect(screen.queryByText('Stai guardando')).toBeNull();
  });
});

describe('Partita in corso · sola lettura (Gestuale)', () => {
  it('disables the pad, the ball pill and the pencil, and shows the notice on touch', async () => {
    setTrackerPreferences({ layout: 'gesture', gestureCoachSeen: false, alternativeButtons: true, outcomeCountdownSeconds: 3 });
    const match = await seedMatch('owner');
    const user = renderAt(`/match/${match.id}`, 'collab');

    const pad = await screen.findByRole('button', { name: /Pulsante colpi e punti non disponibile/ });
    expect(pad.getAttribute('aria-disabled')).toBe('true');
    expect(pad.textContent).toContain('Stai guardando');
    expect(pad.textContent).toContain('Colpi e punti li segna il segnapunti');
    expect(screen.queryByRole('button', { name: 'Annulla ultimo punto' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Punto vinto/ })).toBeNull();
    // No coach mark for who follows the match.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Ultimo:')).toBeTruthy();

    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    fireEvent.pointerDown(pad, { clientY: 500, pointerId: 1, button: 0, pointerType: 'touch' });
    fireEvent.pointerMove(pad, { clientY: 300, pointerId: 1 });
    fireEvent.pointerUp(pad, { clientY: 300, pointerId: 1 });
    await user.click(pad);
    expect((await screen.findByRole('status')).textContent).toBe(NOTICE);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await db.points.count()).toBe(0);

    expect(screen.getByRole('button', { name: /Palla di servizio/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: /Modifica numero di colpi/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Andamento partita' })).toBeTruthy();
  });
});

describe('Scorer of a match', () => {
  it('is who starts the match, and the others cannot change it locally', async () => {
    setSignedInUserId('collab');
    const upcoming = await seedMatch(null, 1);
    const started = await startMatch(upcoming.family_id, upcoming.id, 'player');
    expect(started.started_by).toBe('collab');

    setSignedInUserId('owner');
    await expect(softDeleteMatch(started.family_id, started.id)).rejects.toBeInstanceOf(ScoringLockedError);
    setSignedInUserId('collab');
    await expect(softDeleteMatch(started.family_id, started.id)).resolves.toBeUndefined();
  });
});
