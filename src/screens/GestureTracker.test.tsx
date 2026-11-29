import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { createMatch, createTournament } from '../db/sportsMutations';
import { POINT_TYPE } from '../features/scoring/pointTypes';
import { resetTrackerPreferencesCache, setTrackerPreferences, TRACKER_PREFERENCES_KEY, type TrackerPreferences } from '../features/settings/trackerPreferences';
import type { Match, Point } from '../types';

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.tournaments.clear(), db.matches.clear(),
    db.sets.clear(), db.games.clear(), db.points.clear(), db.syncQueue.clear(),
  ]);
  localStorage.clear();
  resetTrackerPreferencesCache();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function seedMatch(firstServer: 'player' | 'opponent' = 'player'): Promise<Match> {
  const family = await ensureLocalWorkspace();
  const now = new Date().toISOString();
  await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
  const { tournament } = await createTournament(family.id, { name: 'Torneo', age_category_id: 5, start_date: '2026-11-01' },
    { create: { name: 'TC Lambrate', city: '', surface: null } });
  return createMatch(family.id, {
    tournament_id: tournament.id, match_date: '2026-11-30', match_time: '10:00', player_id: 'p1', opponent: 'Gialli',
    opponent_ranking_snapshot: null, number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10,
    tiebreak_target: 7, games_to_win_set: 4, short_set_tiebreak_at: 3, deuce_single_point: true,
    first_server: firstServer, status_id: 2,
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

async function openGesture(firstServer: 'player' | 'opponent' = 'player', alternativeButtons = false,
  outcome: Partial<Pick<TrackerPreferences, 'outcomeChoice' | 'outcomeCountdownSeconds'>> = {}) {
  setTrackerPreferences({ layout: 'gesture', gestureCoachSeen: true, alternativeButtons, outcomeCountdownSeconds: 3, outcomeChoice: true, ...outcome });
  const match = await seedMatch(firstServer);
  const user = renderAt(`/match/${match.id}`);
  const pad = await screen.findByRole('button', { name: /^Colpi: / });
  return { user, pad, match };
}

const activePoints = async () => (await db.points.toArray()).filter(point => !point.deleted);

/** Drags the pad vertically by `distance` px (negative = up). */
function drag(pad: HTMLElement, distance: number) {
  fireEvent.pointerDown(pad, { clientY: 500, pointerId: 1, button: 0, pointerType: 'touch' });
  const steps = 4;
  for (let index = 1; index <= steps; index++) fireEvent.pointerMove(pad, { clientY: 500 + (distance * index) / steps, pointerId: 1 });
  fireEvent.pointerUp(pad, { clientY: 500 + distance, pointerId: 1 });
  fireEvent.click(pad); // Browsers fire a click after the pointer is released on the same element.
}

describe('Partita in corso · Gestuale', () => {
  it('opens the classic screen by default and the gesture screen once chosen', async () => {
    const match = await seedMatch();
    renderAt(`/match/${match.id}`);
    expect(await screen.findByRole('button', { name: 'Aggiungi un colpo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Colpi: / })).toBeNull();
    cleanup();
    setTrackerPreferences({ layout: 'gesture', gestureCoachSeen: true });
    renderAt(`/match/${match.id}`);
    expect(await screen.findByRole('button', { name: /^Colpi: / })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aggiungi un colpo' })).toBeNull();
    // The match progress stays below, as in the classic screen.
    expect(screen.getByRole('heading', { name: 'Andamento partita' })).toBeTruthy();
  });

  it('a tap adds one shot; a drag never counts as a shot, and a short drag records nothing', async () => {
    const { user, pad } = await openGesture();
    await user.click(pad);
    await user.click(pad);
    expect(pad.getAttribute('aria-label')).toMatch(/^Colpi: 2\./);
    drag(pad, -40);
    drag(pad, 50);
    expect(pad.getAttribute('aria-label')).toMatch(/^Colpi: 2\./);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await activePoints()).toHaveLength(0);
  });

  it('A) I serve, 0–1 shots, drag up: Ace saves an ace won with 1 shot and resets the counter', async () => {
    const { user, pad } = await openGesture();
    await user.click(pad);
    drag(pad, -120);
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).getByText('PUNTO VINTO')).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: 'Ace' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    const [point] = await activePoints();
    expect(point).toMatchObject<Partial<Point>>({ won: true, serving: true, point_type_id: POINT_TYPE.ace, shot_count: 1, second_serve: false });
    await waitFor(() => expect(pad.getAttribute('aria-label')).toMatch(/^Colpi: 0\./));
    expect(await screen.findByText('Ace · 1ª · 1 colpo')).toBeTruthy();
  });

  it('A) I serve, 0–1 shots, drag down: automatic double fault with a toast whose Annulla removes it', async () => {
    const { user, pad } = await openGesture();
    drag(pad, 120);
    const toast = await screen.findByRole('status');
    expect(within(toast).getByText('Doppio fallo')).toBeTruthy();
    expect(within(toast).getByText('Punto perso · 2ª palla registrata')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: false, serving: true, point_type_id: POINT_TYPE.double_fault, second_serve: true, shot_count: 1 });
    expect(await screen.findByText('Doppio fallo · 2ª · 1 colpo')).toBeTruthy();
    await user.click(within(toast).getByRole('button', { name: 'Annulla' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(0));
  });

  it('B) the opponent serves: drag up records the opponent double fault, drag down offers Ace avversario / Perso', async () => {
    const { user, pad } = await openGesture('opponent');
    drag(pad, -120);
    expect(await screen.findByText('Doppio fallo avversario')).toBeTruthy();
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: true, serving: false, point_type_id: POINT_TYPE.double_fault, second_serve: true, shot_count: 1 });
    expect(await screen.findByText('Doppio fallo avversario · 2ª · 1 colpo')).toBeTruthy();

    drag(pad, 120);
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).getByText('AVV.')).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: /Ace avversario/ }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(2));
    const ace = (await activePoints()).find(point => point.point_type_id === POINT_TYPE.ace);
    expect(ace).toMatchObject({ won: false, serving: false, shot_count: 1 });
  });

  it('C) more than one shot: Errore gratuito keeps the counted shots and the selected ball', async () => {
    const { user, pad } = await openGesture();
    for (let index = 0; index < 5; index++) await user.click(pad);
    await user.click(screen.getByRole('button', { name: /Palla di servizio: prima/ }));
    fireEvent.keyDown(pad, { key: 'ArrowDown' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).getByText('PUNTO PERSO')).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: 'Errore gratuito' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: false, point_type_id: POINT_TYPE.free_error, shot_count: 5, second_serve: true });
  });

  it('correcting the shots in the overlay pauses the countdown and recomputes the options', async () => {
    const { user, pad } = await openGesture();
    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).getByRole('button', { name: 'Ace' })).toBeTruthy();
    for (let index = 0; index < 5; index++) await user.click(within(sheet).getByRole('button', { name: 'Un colpo in più' }));
    expect(within(sheet).getByText('In pausa · scegli quando vuoi')).toBeTruthy();
    expect(within(sheet).getByText('5 colpi')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Bel colpo' })).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: 'Ace' })).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 3300));
    expect(screen.getByRole('dialog', { name: 'Com’è finito il punto?' })).toBeTruthy();
    expect(await activePoints()).toHaveLength(0);
    await user.click(within(sheet).getByRole('button', { name: 'Bel colpo' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.great_shot, shot_count: 5 });
  }, 10000);

  it('the countdown records the generic outcome when it runs out', async () => {
    const { pad } = await openGesture();
    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    expect(await screen.findByText('Facoltativo · si chiude da solo')).toBeTruthy();
    await waitFor(async () => expect(await activePoints()).toHaveLength(1), { timeout: 4500 });
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.win, shot_count: 2 });
    expect(screen.queryByRole('dialog', { name: 'Com’è finito il punto?' })).toBeNull();
  }, 10000);

  it('the 2 s timer closes the sheet sooner, recording the generic outcome', async () => {
    const { pad } = await openGesture('player', false, { outcomeCountdownSeconds: 2 });
    fireEvent.click(pad); fireEvent.click(pad); fireEvent.click(pad);
    fireEvent.keyDown(pad, { key: 'ArrowDown' });
    await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(await activePoints()).toHaveLength(0);
    await waitFor(async () => expect(await activePoints()).toHaveLength(1), { timeout: 1500 });
    expect((await activePoints())[0]).toMatchObject({ won: false, point_type_id: POINT_TYPE.lose, shot_count: 3 });
  }, 10000);

  it('with timer «Nessuno» the sheet stays open until an outcome or Salta', async () => {
    const { user, pad } = await openGesture('player', false, { outcomeCountdownSeconds: 0 });
    fireEvent.keyDown(pad, { key: 'ArrowUp' });
    const sheet = await screen.findByRole('dialog', { name: 'Com’è finito il punto?' });
    expect(within(sheet).getByText('Facoltativo · scegli quando vuoi')).toBeTruthy();
    expect(sheet.querySelector('.gs-ring')).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 5500));
    expect(screen.getByRole('dialog', { name: 'Com’è finito il punto?' })).toBeTruthy();
    expect(await activePoints()).toHaveLength(0);
    await user.click(within(sheet).getByText(/^Salta/));
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.win });
  }, 10000);

  it('with the outcome choice off the point is saved at once, without the sheet', async () => {
    const { user, pad } = await openGesture('player', true, { outcomeChoice: false });
    fireEvent.click(pad); fireEvent.click(pad); fireEvent.click(pad);
    drag(pad, -120);
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect(screen.queryByRole('dialog', { name: 'Com’è finito il punto?' })).toBeNull();
    expect((await activePoints())[0]).toMatchObject({ won: true, point_type_id: POINT_TYPE.win, shot_count: 3 });
    fireEvent.click(pad); fireEvent.click(pad); fireEvent.click(pad);
    await user.click(screen.getByRole('button', { name: 'Punto perso' }));
    await waitFor(async () => expect(await activePoints()).toHaveLength(2));
    expect(screen.queryByRole('dialog', { name: 'Com’è finito il punto?' })).toBeNull();
  });

  it('the pencil opens the shot sheet; while it is open the pad ignores taps', async () => {
    const { user, pad } = await openGesture();
    await user.click(screen.getByRole('button', { name: 'Modifica numero di colpi' }));
    const sheet = await screen.findByRole('dialog', { name: 'Colpi dello scambio' });
    fireEvent.click(pad);
    expect(pad.getAttribute('aria-label')).toMatch(/^Colpi: 0\./);
    await user.click(within(sheet).getByRole('button', { name: '8' }));
    await user.click(within(sheet).getByRole('button', { name: 'Conferma 8 colpi' }));
    expect(pad.getAttribute('aria-label')).toMatch(/^Colpi: 8\./);
  });

  it('Annulla removes the latest point of the match', async () => {
    const { user, pad } = await openGesture();
    drag(pad, 120);
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    const undo = screen.getByRole('button', { name: 'Annulla ultimo punto' }) as HTMLButtonElement;
    await waitFor(() => expect(undo.disabled).toBe(false));
    await user.click(undo);
    await waitFor(async () => expect(await activePoints()).toHaveLength(0));
    expect(await screen.findByText('nessun punto')).toBeTruthy();
  });

  it('the alternative buttons appear only when enabled and behave like the gesture', async () => {
    const { user } = await openGesture('player', true);
    await user.click(screen.getByRole('button', { name: 'Punto perso' }));
    expect(await screen.findByText('Punto perso · 2ª palla registrata')).toBeTruthy();
    await waitFor(async () => expect(await activePoints()).toHaveLength(1));
    expect((await activePoints())[0]).toMatchObject({ point_type_id: POINT_TYPE.double_fault, won: false });
  });

  it('without the setting there are no alternative buttons', async () => {
    await openGesture('player', false);
    expect(screen.queryByRole('button', { name: 'Punto vinto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Punto perso' })).toBeNull();
  });

  it('shows the first-use guide once', async () => {
    setTrackerPreferences({ layout: 'gesture' });
    const match = await seedMatch();
    const user = renderAt(`/match/${match.id}`);
    const coach = await screen.findByRole('dialog', { name: 'Un solo pulsante per tutto lo scambio' });
    await user.click(within(coach).getByRole('button', { name: 'Ho capito' }));
    expect(screen.queryByRole('dialog', { name: 'Un solo pulsante per tutto lo scambio' })).toBeNull();
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ gestureCoachSeen: true });
  });

  it('Impostazioni: the gesture panel appears only with Gestuale and keeps the saved alternative buttons', async () => {
    await ensureLocalWorkspace();
    setTrackerPreferences({ alternativeButtons: true });
    const user = renderAt('/settings');
    await screen.findByRole('radio', { name: /Classico/ });
    expect(screen.queryByRole('group', { name: 'Configura modalità gestuale' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Pulsanti alternativi' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: /Gestuale/ }));
    const panel = screen.getByRole('group', { name: 'Configura modalità gestuale' });
    const toggle = within(panel).getByRole('switch', { name: 'Pulsanti alternativi' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ layout: 'gesture', alternativeButtons: false });
    await user.click(screen.getByRole('radio', { name: /Classico/ }));
    expect(screen.queryByRole('group', { name: 'Configura modalità gestuale' })).toBeNull();
  });

  it('Impostazioni: the outcome timer follows the outcome choice switch', async () => {
    await ensureLocalWorkspace();
    setTrackerPreferences({ layout: 'gesture' });
    const user = renderAt('/settings');
    const panel = await screen.findByRole('group', { name: 'Configura modalità gestuale' });
    const choice = within(panel).getByRole('switch', { name: 'Scelta esito del punto' });
    expect(choice.getAttribute('aria-checked')).toBe('true');
    const timer = within(panel).getByRole('radiogroup', { name: 'Timer scelta esito' });
    expect(within(timer).getByRole('radio', { name: '3 s' }).getAttribute('aria-checked')).toBe('true');
    expect(within(panel).getByText(/si chiude da solo dopo 3 s/)).toBeTruthy();
    await user.click(within(timer).getByRole('radio', { name: 'Nessuno' }));
    expect(within(timer).getByRole('radio', { name: 'Nessuno' }).getAttribute('aria-checked')).toBe('true');
    expect(within(timer).getByRole('radio', { name: '3 s' }).getAttribute('aria-checked')).toBe('false');
    expect(within(panel).getByText('Il foglio resta aperto finché scegli un esito o tocchi «Salta».')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ outcomeCountdownSeconds: 0 });
    await user.click(within(timer).getByRole('radio', { name: '5 s' }));
    expect(within(panel).getByText(/si chiude da solo dopo 5 s/)).toBeTruthy();
    await user.click(choice);
    expect(choice.getAttribute('aria-checked')).toBe('false');
    expect(within(panel).queryByRole('radiogroup', { name: 'Timer scelta esito' })).toBeNull();
    expect(JSON.parse(localStorage.getItem(TRACKER_PREFERENCES_KEY)!)).toMatchObject({ outcomeChoice: false, outcomeCountdownSeconds: 5 });
  });
});
