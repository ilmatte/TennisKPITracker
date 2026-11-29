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
import { createMatch, createTournament, type NewMatchInput } from '../db/sportsMutations';
import { localIsoDate } from '../features/tournaments/tournaments';

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.opponents.clear(), db.tournaments.clear(), db.matches.clear(), db.syncQueue.clear(),
  ]);
  localStorage.clear();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function seedFamily() {
  const family = await ensureLocalWorkspace();
  const now = new Date().toISOString();
  await db.players.add({ id: 'p1', family_id: family.id, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
  const { tournament } = await createTournament(family.id, { name: 'Open estivo', age_category_id: 5, start_date: localIsoDate() },
    { create: { name: 'TC Lambrate', city: '', surface: null } });
  return { family, tournament };
}

/** Saved opponents, each with past matches (the most recent first in `dates`). */
async function seedOpponents(familyId: string, tournamentId: string, opponents: { id: string; name: string; club: string; ranking_id: number | null; dates: string[] }[]) {
  const now = new Date().toISOString();
  for (const { dates, ...opponent } of opponents) {
    await db.opponents.add({ ...opponent, family_id: familyId, created_at: now, updated_at: now, version: 1, deleted: false });
    for (const match_date of dates) {
      const input: NewMatchInput = {
        tournament_id: tournamentId, match_date, player_id: 'p1', opponent: opponent.name, opponent_ranking_snapshot: null,
        number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
        short_set_tiebreak_at: 3, deuce_single_point: true, first_server: null, status_id: 1,
      };
      await createMatch(familyId, input, { id: opponent.id });
    }
  }
  await db.syncQueue.clear();
}

const SAVED_OPPONENTS = [
  { id: 'o-gialli', name: 'Marco Gialli', club: 'TC Lambrate', ranking_id: 6, dates: ['2026-11-12', '2026-10-01'] },
  { id: 'o-neri', name: 'Gianluca Neri', club: 'Circolo Tennis Verona', ranking_id: 4, dates: ['2026-11-05'] },
  { id: 'o-verdi', name: 'Giacomo Verdi', club: 'ASD Tennis Bergamo', ranking_id: 8, dates: ['2026-10-20', '2026-09-01', '2026-08-01'] },
  { id: 'o-bruni', name: 'Paolo Bruni', club: '', ranking_id: null, dates: ['2026-03-01'] },
];

function renderWizard() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: { openNewMatch: true, initialPlayerId: 'p1' } }]}>
      <AuthContext.Provider value={{ user: null, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return user;
}

/** Opens the wizard at step 2 (tournament chosen). */
async function openStep2() {
  const user = renderWizard();
  const wizard = await screen.findByRole('dialog', { name: 'Nuova partita' });
  await user.click(await within(wizard).findByRole('radio', { name: /Open estivo/ }));
  await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
  await within(wizard).findByText('4.1');
  return { user, wizard };
}

const matchesAgainst = async (opponentId: string) => (await db.matches.toArray()).filter(match => match.opponent_id === opponentId);

const optionNames = (wizard: HTMLElement) =>
  within(within(wizard).getByRole('listbox')).getAllByRole('option').map(option => option.querySelector('strong')?.textContent ?? option.textContent);

describe('Nuova partita: avversario dall\'anagrafica', () => {
  it('shows the 3 most recent opponents, filters by name or club and saves the chosen one with the match', async () => {
    const { family, tournament } = await seedFamily();
    await seedOpponents(family.id, tournament.id, SAVED_OPPONENTS);
    const { user, wizard } = await openStep2();

    // Empty search: the 3 most recently played opponents, then "Nuovo avversario".
    expect(within(wizard).getByText('Recenti · 4 salvati')).toBeTruthy();
    expect(optionNames(wizard)).toEqual(['Marco Gialli', 'Gianluca Neri', 'Giacomo Verdi', 'Nuovo avversario']);
    expect(within(wizard).getByRole('option', { name: /Marco Gialli/ }).textContent).toContain('TC Lambrate · 2 partite · ultima 12 nov');
    expect(within(wizard).getByRole('option', { name: /Marco Gialli/ }).textContent).toContain('4.2');
    expect((within(wizard).getByRole('button', { name: 'Avanti' }) as HTMLButtonElement).disabled).toBe(true);

    // Case-insensitive search on the name...
    const search = within(wizard).getByLabelText('Avversario');
    await user.type(search, 'GIA');
    expect(within(wizard).getByText('Risultati · 3')).toBeTruthy();
    expect(optionNames(wizard)).toEqual(['Marco Gialli', 'Gianluca Neri', 'Giacomo Verdi', 'Crea «GIA» come nuovo avversario']);
    // ... and on the club. The clear button empties the search.
    await user.click(within(wizard).getByRole('button', { name: 'Cancella la ricerca' }));
    expect((search as HTMLInputElement).value).toBe('');
    await user.type(search, 'verona');
    expect(optionNames(wizard)).toEqual(['Gianluca Neri', 'Crea «verona» come nuovo avversario']);
    await user.clear(search);
    await user.type(search, 'Bru');
    await user.click(within(wizard).getByRole('option', { name: /Paolo Bruni/ }));

    // Chosen: card with "Cambia avversario" and its ranking.
    expect(within(wizard).getByRole('button', { name: 'Cambia avversario' })).toBeTruthy();
    expect(within(wizard).getByText('Non indicata')).toBeTruthy();
    await user.click(within(wizard).getByRole('button', { name: 'Cambia avversario' }));
    await user.click(within(wizard).getByRole('option', { name: /Marco Gialli/ }));
    await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
    expect(within(wizard).getByText('Rossi vs Marco Gialli')).toBeTruthy();
    await user.click(within(wizard).getByRole('button', { name: 'Salva in programma' }));

    await waitFor(async () => expect(await db.matches.count()).toBe(8));
    const saved = (await db.matches.toArray()).find(match => match.match_date === localIsoDate() && match.opponent_id === 'o-gialli');
    expect(saved).toMatchObject({ opponent: 'Marco Gialli', opponent_id: 'o-gialli', opponent_ranking_snapshot: 6, player_ranking_snapshot: 7 });
    // No opponent is created or changed.
    expect(await db.opponents.count()).toBe(4);
    expect(await db.opponents.get('o-gialli')).toMatchObject({ version: 1, ranking_id: 6 });
  });

  it('says when no saved opponent matches and can be driven from the keyboard', async () => {
    const { family, tournament } = await seedFamily();
    await seedOpponents(family.id, tournament.id, SAVED_OPPONENTS);
    const { user, wizard } = await openStep2();
    const search = within(wizard).getByRole('combobox', { name: 'Avversario' });
    await user.type(search, 'zzz');
    expect(within(wizard).getByText('Nessun avversario salvato corrisponde a «zzz»')).toBeTruthy();
    expect(within(wizard).getByText('Risultati · 0')).toBeTruthy();
    expect(optionNames(wizard)).toEqual(['Crea «zzz» come nuovo avversario']);

    await user.clear(search);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(search.getAttribute('aria-activedescendant')).toBe(within(wizard).getByRole('option', { name: /Gianluca Neri/ }).id);
    expect(within(wizard).getByRole('option', { name: /Gianluca Neri/ }).getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{Enter}');
    expect(within(wizard).getByText('Gianluca Neri')).toBeTruthy();
    expect(within(wizard).getByRole('button', { name: 'Cambia avversario' })).toBeTruthy();
  });

  it('creates a new opponent together with the match, with the name typed in the search', async () => {
    await seedFamily();
    const { user, wizard } = await openStep2();
    // No saved opponent yet: only "Nuovo avversario".
    expect(optionNames(wizard)).toEqual(['Nuovo avversario']);
    await user.type(within(wizard).getByLabelText('Avversario'), 'luca bianchi');
    await user.click(within(wizard).getByRole('option', { name: 'Crea «luca bianchi» come nuovo avversario' }));

    expect((within(wizard).getByLabelText('Nome e cognome') as HTMLInputElement).value).toBe('Luca Bianchi');
    await user.type(within(wizard).getByLabelText('Club (facolt.)'), 'TC Brera');
    const ranking = within(wizard).getByLabelText('Classifica') as HTMLSelectElement;
    expect(ranking.value).toBe('');
    expect([...ranking.querySelectorAll('optgroup')].map(group => group.label)).toEqual(['Quarta categoria', 'Terza categoria', 'Seconda categoria']);
    expect(ranking.options).toHaveLength(21);
    await user.selectOptions(ranking, '3.5 · III categoria 5° gruppo');
    // Nothing is written before the match is saved.
    expect(await db.opponents.count()).toBe(0);

    await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
    expect(within(wizard).getByText('Rossi vs Luca Bianchi')).toBeTruthy();
    await user.click(within(wizard).getByRole('button', { name: 'Rossi' }));
    await user.click(within(wizard).getByRole('button', { name: 'Avvia partita' }));

    await waitFor(async () => expect(await db.matches.count()).toBe(1));
    const [opponent] = await db.opponents.toArray();
    expect(opponent).toMatchObject({ name: 'Luca Bianchi', club: 'TC Brera', ranking_id: 8, version: 1, deleted: false });
    expect((await db.matches.toArray())[0]).toMatchObject({
      opponent: 'Luca Bianchi', opponent_id: opponent.id, player_ranking_snapshot: 7, opponent_ranking_snapshot: 8,
    });
    // The opponent is queued for synchronization like the match.
    expect((await db.syncQueue.toArray()).filter(operation => operation.entity_id === opponent.id))
      .toMatchObject([{ entity_type: 'opponents', operation: 'upsert', payload: { name: 'Luca Bianchi' } }]);
  });

  it('warns when the new opponent is already saved and "Usa questo" picks the saved one', async () => {
    const { family, tournament } = await seedFamily();
    await seedOpponents(family.id, tournament.id, SAVED_OPPONENTS);
    const { user, wizard } = await openStep2();
    await user.click(within(wizard).getByRole('option', { name: 'Nuovo avversario' }));
    await user.type(within(wizard).getByLabelText('Nome e cognome'), '  marco   GIALLI ');
    const warning = within(wizard).getByRole('status');
    expect(warning.textContent).toContain('Marco Gialli (4.2) è già tra i tuoi avversari.');
    await user.click(within(warning).getByRole('button', { name: 'Usa questo' }));

    expect(within(wizard).getByRole('button', { name: 'Cambia avversario' })).toBeTruthy();
    expect(within(wizard).getByText('TC Lambrate · 2 partite · ultima 12 nov')).toBeTruthy();
    await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
    await user.click(within(wizard).getByRole('button', { name: 'Salva in programma' }));
    await waitFor(async () => expect((await matchesAgainst('o-gialli')).length).toBe(3));
    expect(await db.opponents.count()).toBe(4);
  });

  it('updates the ranking of the chosen opponent with the match, leaving past matches unchanged', async () => {
    const { family, tournament } = await seedFamily();
    await seedOpponents(family.id, tournament.id, SAVED_OPPONENTS);
    // A past match played when Marco Gialli was 4.2.
    const past = (await db.matches.toArray()).filter(match => match.opponent_id === 'o-gialli');
    await db.matches.bulkPut(past.map(match => ({ ...match, opponent_ranking_snapshot: 6 })));
    const { user, wizard } = await openStep2();
    await user.click(within(wizard).getByRole('option', { name: /Marco Gialli/ }));

    await user.click(within(wizard).getByRole('button', { name: 'Modifica' }));
    const select = within(wizard).getByLabelText('Nuova classifica (attuale 4.2)') as HTMLSelectElement;
    expect(select.value).toBe('6');
    // "Annulla" closes the editor without changes.
    await user.selectOptions(select, '4.1 · IV categoria 1° gruppo');
    await user.click(within(wizard).getByRole('button', { name: 'Annulla' }));
    expect(within(wizard).queryByText(/Aggiornata da/)).toBeNull();

    await user.click(within(wizard).getByRole('button', { name: 'Modifica' }));
    await user.selectOptions(within(wizard).getByLabelText(/Nuova classifica/), '4.1 · IV categoria 1° gruppo');
    await user.click(within(wizard).getByRole('button', { name: 'Salva' }));
    expect(within(wizard).getByText('Aggiornata da 4.2')).toBeTruthy();
    expect(within(wizard).getByText('4.1', { selector: '.op-chip' })).toBeTruthy();
    // The opponent is updated only when the match is saved.
    expect(await db.opponents.get('o-gialli')).toMatchObject({ ranking_id: 6, version: 1 });

    await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
    await user.click(within(wizard).getByRole('button', { name: 'Salva in programma' }));
    await waitFor(async () => expect((await matchesAgainst('o-gialli')).length).toBe(3));
    expect(await db.opponents.get('o-gialli')).toMatchObject({ ranking_id: 7, version: 2 });
    const matches = await matchesAgainst('o-gialli');
    const created = matches.find(match => !past.some(old => old.id === match.id))!;
    expect(created.opponent_ranking_snapshot).toBe(7);
    // Past matches keep the ranking they were played with.
    for (const old of past) expect(await db.matches.get(old.id)).toMatchObject({ opponent_ranking_snapshot: 6, version: old.version });
    expect((await db.syncQueue.toArray()).filter(operation => operation.entity_type === 'opponents'))
      .toMatchObject([{ entity_id: 'o-gialli', payload: { ranking_id: 7, version: 2 } }]);
  });

  it('leaves no opponent behind when the wizard is cancelled', async () => {
    await seedFamily();
    const { user, wizard } = await openStep2();
    await user.type(within(wizard).getByLabelText('Avversario'), 'Orfano');
    await user.click(within(wizard).getByRole('option', { name: /Crea «Orfano»/ }));
    await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
    expect(within(wizard).getByText('Rossi vs Orfano')).toBeTruthy();
    // Header arrow back to step 2, step 1, then out of the wizard.
    for (let index = 0; index < 3; index++) {
      await user.click(within(wizard).getAllByRole('button', { name: 'Indietro' }).find(button => button.className === 'cw-back')!);
    }
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuova partita' })).toBeNull());
    expect(await db.opponents.count()).toBe(0);
    expect(await db.matches.count()).toBe(0);
    expect(await db.syncQueue.where('entity_type').equals('opponents').count()).toBe(0);
  });
});

async function openWizardAtStep3() {
  await seedFamily();
  const { user, wizard } = await openStep2();
  fireEvent.change(within(wizard).getByLabelText('Data partita'), { target: { value: '2026-11-30' } });
  fireEvent.change(within(wizard).getByLabelText('Ora (facoltativa)'), { target: { value: '10:00' } });
  await user.type(within(wizard).getByLabelText('Avversario'), 'Gialli');
  await user.click(within(wizard).getByRole('option', { name: 'Crea «Gialli» come nuovo avversario' }));
  await user.click(within(wizard).getByRole('button', { name: 'Avanti' }));
  return { user, wizard };
}

describe('Nuova partita: passo 3 e partite in programma', () => {
  it('shows the summary and "Decidi dopo" by default, without the Indietro button', async () => {
    const { user, wizard } = await openWizardAtStep3();
    expect(within(wizard).getByText('Rossi vs Gialli')).toBeTruthy();
    expect(within(wizard).getByText(/lun 30 nov · 10:00 · Open estivo/)).toBeTruthy();
    expect(within(wizard).getByRole('button', { name: 'Decidi dopo' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(wizard).getByText(/Lo indicherai quando avvii la partita/)).toBeTruthy();
    // Only the header arrow goes back: no "Indietro" button at the bottom.
    expect(within(wizard).getAllByRole('button', { name: 'Indietro' }).map(button => button.className)).toEqual(['cw-back']);
    expect(within(wizard).getByRole('button', { name: 'Salva in programma' })).toBeTruthy();
    expect(within(wizard).getByRole('button', { name: 'Avvia subito' })).toBeTruthy();
    expect(within(wizard).queryByRole('button', { name: 'Avvia partita' })).toBeNull();
    // Choosing a server swaps the buttons and the help text.
    await user.click(within(wizard).getByRole('button', { name: 'Gialli' }));
    expect(within(wizard).getByText(/Serve Gialli il primo game/)).toBeTruthy();
    expect(within(wizard).getByRole('button', { name: 'Avvia partita' })).toBeTruthy();
    expect(within(wizard).getByRole('button', { name: 'Salva in programma' })).toBeTruthy();
  });

  it('saves an upcoming match without a server and lists it under In programma', async () => {
    const { user, wizard } = await openWizardAtStep3();
    await user.click(within(wizard).getByRole('button', { name: 'Salva in programma' }));
    await waitFor(async () => expect(await db.matches.count()).toBe(1));
    expect((await db.matches.toArray())[0]).toMatchObject({
      status_id: 1, first_server: null, match_date: '2026-11-30', match_time: '10:00', started_at: null,
    });
    // Back to the Partite list, with the match in the In programma section.
    const section = await screen.findByRole('region', { name: 'In programma' });
    expect(within(section).getByText('Rossi vs Gialli')).toBeTruthy();
    expect(within(section).getByText('Servizio: da decidere')).toBeTruthy();
  });

  it('saves an upcoming match with the server chosen in the wizard', async () => {
    const { user, wizard } = await openWizardAtStep3();
    await user.click(within(wizard).getByRole('button', { name: 'Rossi' }));
    await user.click(within(wizard).getByRole('button', { name: 'Salva in programma' }));
    await waitFor(async () => expect(await db.matches.count()).toBe(1));
    expect((await db.matches.toArray())[0]).toMatchObject({ status_id: 1, first_server: 'player' });
    expect(await screen.findByText('Servizio: Ale Rossi')).toBeTruthy();
  });

  it('starts the match right away when the server is chosen in the wizard', async () => {
    const { user, wizard } = await openWizardAtStep3();
    await user.click(within(wizard).getByRole('button', { name: 'Gialli' }));
    await user.click(within(wizard).getByRole('button', { name: 'Avvia partita' }));
    await waitFor(async () => expect(await db.matches.count()).toBe(1));
    const [match] = await db.matches.toArray();
    expect(match).toMatchObject({ status_id: 2, first_server: 'opponent' });
    expect(match.started_at).toBe(match.created_at);
  });

  it('"Avvia subito" asks who serves and saves nothing until it is confirmed', async () => {
    const { user, wizard } = await openWizardAtStep3();
    await user.click(within(wizard).getByRole('button', { name: 'Avvia subito' }));
    let sheet = await screen.findByRole('dialog', { name: 'Chi serve per primo?' });
    expect((within(sheet).getByRole('button', { name: 'Scegli chi serve per iniziare' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(sheet).getByRole('button', { name: 'Chiudi' }));
    expect(await db.matches.count()).toBe(0);

    await user.click(within(wizard).getByRole('button', { name: 'Avvia subito' }));
    sheet = await screen.findByRole('dialog', { name: 'Chi serve per primo?' });
    await user.click(within(sheet).getByRole('button', { name: /Ale Rossi/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Inizia partita' }));
    await waitFor(async () => expect(await db.matches.count()).toBe(1));
    expect((await db.matches.toArray())[0]).toMatchObject({ status_id: 2, first_server: 'player' });
  });
});
