import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { createMatch, createTournament, updatePoint } from '../db/sportsMutations';
import { POINT_TYPE } from '../features/scoring/pointTypes';
import { POINT_CONTEXT } from '../features/scoring/pointContext';
import { resetTrackerPreferencesCache, setTrackerPreferences } from '../features/settings/trackerPreferences';
import type { Match } from '../types';

/** "In attacco" / "In difesa" chips of the point outcome, in the gesture sheet and on the classic screen. */

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.tournaments.clear(), db.matches.clear(),
    db.sets.clear(), db.games.clear(), db.points.clear(), db.syncQueue.clear(),
  ]);
  localStorage.clear();
  resetTrackerPreferencesCache();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(() => cleanup());

async function seedMatch(): Promise<Match> {
  const family = await ensureLocalWorkspace();
  const now = new Date().toISOString();
  await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
  const { tournament } = await createTournament(family.id, { name: 'Torneo', age_category_id: 5, start_date: '2026-11-01' },
    { create: { name: 'TC Lambrate', city: '', surface: null } });
  return createMatch(family.id, {
    tournament_id: tournament.id, match_date: '2026-11-30', match_time: '10:00', player_id: 'p1', opponent: 'Gialli',
    opponent_ranking_snapshot: null, number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10,
    tiebreak_target: 7, games_to_win_set: 6, short_set_tiebreak_at: 3, deuce_single_point: false,
    first_server: 'player', status_id: 2,
  });
}

function renderAt(pathname: string) {
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <AuthContext.Provider value={{ user: null, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const activePoints = async () => (await db.points.toArray()).filter(point => !point.deleted);

async function openGesture(countdown: 0 | 2 | 3 | 5 = 3) {
  setTrackerPreferences({ layout: 'gesture', gestureCoachSeen: true, outcomeChoice: true, outcomeCountdownSeconds: countdown });
  const match = await seedMatch();
  const user = renderAt(`/match/${match.id}`);
  const pad = await screen.findByRole('button', { name: /^Colpi: / });
  return { user, pad };
}

describe('Contesto del punto · Gestuale', () => {
  it('offers the chips with more than 1 shot; the chip is saved with the outcome touched', async () => {
    const { user, pad } = await openGesture();
    for (let index = 0; index < 5; index++) await user.click(pad);
    fireEvent.keyDown(pad, { key: 'ArrowDown' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    const chips = within(sheet).getByRole('group', { name: 'Contesto del punto' });
    expect(within(sheet).getByText('facoltativo · prima dell’esito')).toBeTruthy();
    const attack = within(chips).getByRole('button', { name: 'In attacco' });
    const defense = within(chips).getByRole('button', { name: 'In difesa' });
    expect(attack.getAttribute('aria-pressed')).toBe('false');

    await user.click(attack);
    expect(attack.getAttribute('aria-pressed')).toBe('true');
    expect(within(sheet).getByText('In pausa · scegli l’esito quando vuoi')).toBeTruthy();
    expect(within(sheet).getAllByText('ATTACCO')).toHaveLength(2);
    // One at a time; touching the active chip again removes it.
    await user.click(defense);
    expect(attack.getAttribute('aria-pressed')).toBe('false');
    expect(within(sheet).getAllByText('DIFESA')).toHaveLength(2);
    await user.click(defense);
    expect(defense.getAttribute('aria-pressed')).toBe('false');
    expect(within(sheet).queryByText('DIFESA')).toBeNull();

    await user.click(attack);
    await user.click(within(sheet).getByRole('button', { name: /^Errore gratuito/ }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: false, point_type_id: POINT_TYPE.free_error, shot_count: 5, context_id: POINT_CONTEXT.attack });
  });

  it('is offered on won points too, and the chip pauses the countdown', async () => {
    const { user, pad } = await openGesture(2);
    for (let index = 0; index < 4; index++) await user.click(pad);
    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    await user.click(within(sheet).getByRole('button', { name: 'In difesa' }));
    await new Promise(resolve => setTimeout(resolve, 2400));
    expect(screen.getByRole('dialog', { name: 'Com’è finito il punto?' })).toBeTruthy();
    expect(await activePoints()).toHaveLength(0);
    await user.click(within(sheet).getByRole('button', { name: /^Bel colpo/ }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.great_shot, context_id: POINT_CONTEXT.defense });
  }, 10000);

  it('has no chips with 1 shot or fewer, and lowering the shots to 1 drops the chosen context', async () => {
    const { user, pad } = await openGesture(0);
    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).queryByRole('group', { name: 'Contesto del punto' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Un colpo in più' }));
    await user.click(within(sheet).getByRole('button', { name: 'Un colpo in più' }));
    await user.click(within(sheet).getByRole('button', { name: 'In attacco' }));
    await user.click(within(sheet).getByRole('button', { name: 'Un colpo in meno' }));
    expect(within(sheet).queryByRole('group', { name: 'Contesto del punto' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Vinto' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0].context_id).toBeNull();
  });

  it('a point saved without touching a chip has no context', async () => {
    const { user, pad } = await openGesture();
    for (let index = 0; index < 3; index++) await user.click(pad);
    fireEvent.keyDown(pad, { key: 'ArrowDown' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    await user.click(within(sheet).getByRole('button', { name: 'Perso' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0].context_id).toBeNull();
  });
});

describe('Contesto del punto · Classico', () => {
  it('shows the chips above the outcomes only with more than 1 shot and saves the chosen one', async () => {
    const match = await seedMatch();
    const user = renderAt(`/match/${match.id}`);
    const add = await screen.findByRole('button', { name: 'Aggiungi un colpo' });
    expect(screen.queryByRole('group', { name: 'Contesto del punto' })).toBeNull();
    await user.click(add);
    expect(screen.queryByRole('group', { name: 'Contesto del punto' })).toBeNull();
    await user.click(add);
    await user.click(add);
    const chips = screen.getByRole('group', { name: 'Contesto del punto' });
    await user.click(within(chips).getByRole('button', { name: 'In difesa' }));
    const won = within(screen.getByRole('group', { name: 'Punto vinto' }));
    expect(won.getAllByText('DIFESA')).toHaveLength(2); // Bel colpo and Vinto, not Ace.
    await user.click(won.getByRole('button', { name: /Vinto/ }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.win, shot_count: 3, context_id: POINT_CONTEXT.defense });
    // The rally is reset: no chips until the next rally passes 1 shot.
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Contesto del punto' })).toBeNull());
  });
});

describe('updatePoint', () => {
  it('changes the context when given and keeps it when omitted', async () => {
    const match = await seedMatch();
    const family = await ensureLocalWorkspace();
    const now = new Date().toISOString();
    await db.sets.add({ id: 's1', family_id: family.id, match_id: match.id, set_number: 1, player_games: 0, opponent_games: 0, status_id: 2, created_at: now, updated_at: now, version: 1, deleted: false });
    await db.games.add({ id: 'g1', family_id: family.id, set_id: 's1', game_number: 1, player_points: 0, opponent_points: 0, status_id: 2, created_at: now, updated_at: now, version: 1, deleted: false });
    await db.points.add({ id: 'pt1', family_id: family.id, game_id: 'g1', point_number: 1, won: true, serving: true, second_serve: false, point_type_id: POINT_TYPE.win, shot_count: 6, context_id: POINT_CONTEXT.attack, created_at: now, updated_at: now, version: 1, deleted: false });
    const base = { won: true, serving: true, second_serve: false, point_type_id: POINT_TYPE.win, shot_count: 7 };
    expect((await updatePoint(family.id, 'pt1', base)).context_id).toBe(POINT_CONTEXT.attack);
    expect((await updatePoint(family.id, 'pt1', { ...base, context_id: POINT_CONTEXT.defense })).context_id).toBe(POINT_CONTEXT.defense);
    expect((await updatePoint(family.id, 'pt1', { ...base, context_id: null })).context_id).toBeNull();
    expect((await db.points.get('pt1'))?.context_id).toBeNull();
    const queued = (await db.syncQueue.toArray()).filter(op => op.entity_type === 'points' && op.entity_id === 'pt1');
    expect(queued.map(op => (op.payload as { context_id: unknown }).context_id)).toContain(null);
  });
});
