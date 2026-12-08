import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import TennisApp from '../TennisApp';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db, ensureLocalWorkspace } from '../db/database';
import { kpiCache } from '../features/kpi/kpiView';
import { scoredGames, testMatch, type PointSpec } from '../features/kpi/testFixtures';
import { resetTrackerPreferencesCache } from '../features/settings/trackerPreferences';

beforeEach(async () => {
  await Promise.all([
    db.families.clear(), db.players.clear(), db.clubs.clear(), db.tournaments.clear(), db.matches.clear(),
    db.sets.clear(), db.games.clear(), db.points.clear(), db.syncQueue.clear(),
  ]);
  localStorage.clear();
  kpiCache.clear();
  resetTrackerPreferencesCache();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
});
afterEach(() => cleanup());

const now = '2026-11-01T10:00:00.000Z';

async function addPlayer(familyId: string, id: string, first: string, last: string) {
  await db.players.add({ id, family_id: familyId, first_name: first, last_name: last, ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
}

/** A completed match of `playerId` with the given games (one set). */
async function addMatch(familyId: string, id: string, playerId: string, date: string, opponent: string, games: PointSpec[][]) {
  await db.matches.add(testMatch({ id, family_id: familyId, player_id: playerId, match_date: date, opponent, status_id: 3 }));
  await db.sets.add({ id: `${id}-s1`, family_id: familyId, match_id: id, set_number: 1, player_games: 0, opponent_games: 0, status_id: 3, created_at: now, updated_at: now, version: 1, deleted: false });
  const points = scoredGames(games);
  const gameNumbers = [...new Set(points.map(point => point.game_number))];
  for (const number of gameNumbers) {
    await db.games.add({ id: `${id}-g${number}`, family_id: familyId, set_id: `${id}-s1`, game_number: number, player_points: 0, opponent_points: 0, status_id: 3, created_at: now, updated_at: now, version: 1, deleted: false });
  }
  await db.points.bulkAdd(points.map(({ set_number: _set, game_number, ...point }) => ({ ...point, id: `${id}-${point.id}`, family_id: familyId, game_id: `${id}-g${game_number}` })));
}

const won = (serving: boolean): PointSpec => ({ serving, won: true });
const error = (serving: boolean): PointSpec => ({ serving, won: false, type: 'free_error', shots: 6 });

/** Ale: two matches, 75% (6/8) and 50% (2/4) clean points, 67% (8/12) together. Bea: one match, 100% clean points. */
async function seed() {
  const family = await ensureLocalWorkspace();
  await addPlayer(family.id, 'p1', 'Ale', 'Rossi');
  await addPlayer(family.id, 'p2', 'Bea', 'Verdi');
  await addMatch(family.id, 'm1', 'p1', '2026-11-10', 'Gialli', [[won(true), won(true), error(true), won(true), won(true), won(true), error(true), won(true)]]);
  await addMatch(family.id, 'm2', 'p1', '2026-11-20', 'Neri', [[won(true), error(true), won(true), error(true)]]);
  await addMatch(family.id, 'm3', 'p2', '2026-11-15', 'Conti', [[won(true), won(true), won(true), won(true)]]);
  return family;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={{ user: null, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const heroValue = () => document.querySelector('#kpi-clean .kc-hero-value strong')?.textContent;

describe('KPI · Consistenza', () => {
  it('shows the trend of the selected player, summing the points of the window', async () => {
    await seed();
    renderAt('/dashboard');
    expect(await screen.findByText('KPI · CONSISTENZA')).toBeTruthy();
    expect(await screen.findByText('KPI di Ale su 2 partite · 12 punti totali giocati. Ogni grafico ha la sua scala: tratteggio = media del periodo, punto verde = ultima partita.')).toBeTruthy();
    // 8 clean points out of 12 (not the 62.5% average of 75% and 50%).
    expect(heroValue()).toBe('67%');
    expect(screen.getByRole('button', { name: 'Tutte (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ultime 10' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('img', { name: 'Andamento punti puliti nelle ultime 2 partite' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual([
      'Servizio · Doppio fallo', 'Errore · Punto perso', 'Tenuta dello scambio', 'Pattern dopo il servizio', 'Score pressure', 'Psicologia',
    ]);
    expect(screen.getByText(/supporto alla lettura dell'allenatore, non una diagnosi/)).toBeTruthy();
  });

  it('the info icon of "Punti puliti" opens the explanation for the window and closes on a tap outside', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    await user.click(screen.getByRole('button', { name: 'Come leggere i punti puliti' }));
    const info = screen.getByRole('dialog', { name: 'Come leggere i punti puliti' });
    expect(within(info).getByText(/tutte le partite tra le ultime 10, compresi quelli persi/)).toBeTruthy();
    expect(within(info).getByText('Perché seguire il Peggiore')).toBeTruthy();
    await user.click(screen.getByText('Punti senza doppio fallo né errore gratuito'));
    expect(screen.queryByRole('dialog', { name: 'Come leggere i punti puliti' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Ultime 5' }));
    await user.click(screen.getByRole('button', { name: 'Come leggere i punti puliti' }));
    expect(within(screen.getByRole('dialog')).getByText(/peggiore partita tra le ultime 5\./)).toBeTruthy();
    expect(document.querySelector('#kpi-clean .kc-hero-stats')?.textContent).toMatch(/Peggiore/);
    expect(document.body.textContent).not.toMatch(/Pavimento/);
  });

  it('every KPI card has an info icon that opens a scrollable sheet with the reference value and every row', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    for (const title of ['Servizio · Doppio fallo', 'Errore · Punto perso', 'Tenuta dello scambio', 'Pattern dopo il servizio', 'Score pressure', 'Psicologia']) {
      expect(screen.getByRole('button', { name: `Come si calcola: ${title}` })).toBeTruthy();
    }
    await user.click(screen.getByRole('button', { name: 'Come si calcola: Servizio · Doppio fallo' }));
    const sheet = screen.getByRole('dialog', { name: 'Servizio · Doppio fallo' });
    expect(within(sheet).getByText(/KPI di riferimento/)).toBeTruthy();
    expect(within(sheet).getByText(/I game di tie-break non entrano nel denominatore/)).toBeTruthy();
    expect(within(sheet).getByText('Prime in campo')).toBeTruthy();
    expect(within(sheet).getByText('Seconda sicura')).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: 'Chiudi' }));
    expect(screen.queryByRole('dialog', { name: 'Servizio · Doppio fallo' })).toBeNull();
  });

  it('the header counts matches and points in every window (5 / 10 / all)', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    for (const label of ['Ultime 5', 'Tutte (2)', 'Ultime 10']) {
      await user.click(screen.getByRole('button', { name: label }));
      expect(screen.getByText('KPI di Ale su 2 partite · 12 punti totali giocati. Ogni grafico ha la sua scala: tratteggio = media del periodo, punto verde = ultima partita.')).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Pavimento/);
    }
  });

  it('trend: a large chart with scale, dates and legend on the cards with data; none in the single match view', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    const clean = document.getElementById('kpi-clean')!;
    expect(within(clean).getByText('Scala · % di punti puliti')).toBeTruthy();
    expect(within(clean).getByText('più alto è meglio ↑')).toBeTruthy();
    // 6/8 and 2/4 clean points: average of the matches 63%, last 50%.
    expect(within(clean).getByText('Media del periodo · 63%')).toBeTruthy();
    expect(within(clean).getByText('20 nov').className).toContain('last');
    expect(within(clean).getByText('10 nov')).toBeTruthy();
    const errors = document.getElementById('kpi-errors')!;
    expect(within(errors).getByText('Scala · % punti persi sui punti giocati')).toBeTruthy();
    expect(within(errors).getByText('più basso è meglio ↓')).toBeTruthy();
    // No rally of 9+ shots and no pressure point in the seed: KPI 3 and KPI 5 show a text in place of the chart.
    expect(within(document.getElementById('kpi-press')!).getByText('Nessun dato nel periodo')).toBeTruthy();
    expect(screen.getAllByText('Valore per partita')).toHaveLength(5);
    expect(within(document.getElementById('kpi-hold')!).getByText('Nessuno scambio a 9+ colpi')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Andamento di percentuale punti persi sui punti giocati nelle ultime 2 partite' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Ultime 5' }));
    expect(screen.getAllByText('Valore per partita')).toHaveLength(5);

    await user.click(screen.getByRole('tab', { name: 'Singola partita' }));
    expect(screen.queryByText('Valore per partita')).toBeNull();
    expect(screen.queryByText(/^Scala ·/)).toBeNull();
  });

  it('KPI 1: the decimal value with its frequency, and the frequency on the last point when it is touched', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    const serve = document.getElementById('kpi-serve')!;
    expect(serve.querySelector('.kc-card-number strong')?.textContent).toBe('0');
    expect(serve.querySelector('.kc-card-unit')?.textContent).toBe('(nessuno)');
    const pill = () => serve.querySelector('.kc-tc-pill')?.textContent;
    expect(pill()).toBe('0');
    await user.click(within(serve).getByRole('button', { name: 'Ultima partita: 0, nessuno' }));
    expect(pill()).toBe('nessuno');
    await user.click(within(serve).getByText(/^Scala ·/));
    expect(pill()).toBe('0');
    // Only KPI 1 has the touch on the last point.
    expect(within(document.getElementById('kpi-errors')!).queryByRole('button', { name: /^Ultima partita:/ })).toBeNull();
  });

  it('trend with one match: one centred point, the average equals the last value', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    await user.click(screen.getByRole('button', { name: /Giocatore: Ale Rossi/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Bea Verdi/ }));
    await screen.findByText(/KPI di Bea su 1 partita/);
    const clean = document.getElementById('kpi-clean')!;
    expect(within(clean).getByText('Media del periodo · 100%')).toBeTruthy();
    expect(within(clean).getByText('15 nov').className).toContain('last');
    expect(clean.querySelector('.kc-tc-pill')?.textContent).toBe('100%');
  });

  it('changing player recomputes every number, closes the cards and is remembered', async () => {
    const family = await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale su 2 partite/);
    const toggle = screen.getAllByRole('button', { name: /^Analisi tecnica/ })[1];
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    await user.click(screen.getByRole('button', { name: /Giocatore: Ale Rossi/ }));
    const sheet = screen.getByRole('dialog', { name: 'Di chi vuoi vedere i KPI?' });
    expect(within(sheet).getByText('Quarta categoria · FITP 4.1 · 2 partite')).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: /Bea Verdi/ }));

    expect(await screen.findByText('KPI di Bea su 1 partita · 4 punti totali giocati. Ogni grafico ha la sua scala: tratteggio = media del periodo, punto verde = ultima partita.')).toBeTruthy();
    expect(heroValue()).toBe('100%');
    expect(screen.queryByText(/KPI di Ale/)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Analisi tecnica/ }).every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(localStorage.getItem(`tennis-kpi-selected-player:${family.id}`)).toBe('p2');

    cleanup();
    renderAt('/dashboard');
    expect(await screen.findByText(/KPI di Bea su 1 partita/)).toBeTruthy();
  });

  it('single match: shows the chosen match and the gap from the average of the last 10', async () => {
    await seed();
    const user = renderAt('/dashboard');
    await screen.findByText(/KPI di Ale/);
    await user.click(screen.getByRole('tab', { name: 'Singola partita' }));
    // The most recent match by default: 2 clean points out of 4 against 67% on the last 10.
    const matchButton = screen.getByRole('button', { name: /Partita: Rossi contro Neri/ });
    expect(within(matchButton).getByText('Rossi vs Neri')).toBeTruthy();
    expect(heroValue()).toBe('50%');
    expect(screen.getByText('−17 vs media')).toBeTruthy();
    expect(screen.getByText('Cosa è emerso in questa partita')).toBeTruthy();

    await user.click(matchButton);
    const sheet = screen.getByRole('dialog', { name: 'Scegli la partita da analizzare' });
    const items = within(sheet).getAllByRole('button');
    expect(items.map(item => within(item).getByText(/vs/).textContent)).toEqual(['Rossi vs Neri', 'Rossi vs Gialli']);
    await user.click(items[1]);
    await waitFor(() => expect(heroValue()).toBe('75%'));
    expect(screen.getByText('+8 vs media')).toBeTruthy();
  });

  it('opens on a given player and match from "KPI di questa partita"', async () => {
    await seed();
    renderAt('/dashboard?view=match&player=p1&match=m1');
    const matchButton = await screen.findByRole('button', { name: /Partita: Rossi contro Gialli/ });
    expect(matchButton).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Singola partita' }).getAttribute('aria-selected')).toBe('true');
    expect(heroValue()).toBe('75%');
  });

  it('touching a pattern of "Su cosa lavorare" opens its card', async () => {
    const family = await ensureLocalWorkspace();
    await addPlayer(family.id, 'p1', 'Ale', 'Rossi');
    // Two errors in a row three times: Y02 «Errori a catena» in the single match.
    const chain = [error(true), error(true), won(true), won(true)];
    await addMatch(family.id, 'm1', 'p1', '2026-11-10', 'Gialli', [chain, chain, chain]);
    const user = renderAt('/dashboard?view=match&player=p1&match=m1');
    const focus = await screen.findByRole('region', { name: 'Cosa è emerso in questa partita' });
    const item = within(focus).getByRole('button', { name: /Errori a catena/ });
    await user.click(item);
    const card = document.getElementById('kpi-psych')!;
    expect(within(card).getByRole('button', { name: /^Analisi tecnica/ }).getAttribute('aria-expanded')).toBe('true');
    const analysis = within(card).getByRole('article', { name: 'Errori a catena' });
    expect(within(analysis).getByText('3 volte ha commesso due o più errori di fila.')).toBeTruthy();
    expect(within(analysis).getByText('Da allenare')).toBeTruthy();
  });

  it('explains what is missing when there are no players or no concluded matches', async () => {
    const family = await ensureLocalWorkspace();
    renderAt('/dashboard');
    expect(await screen.findByText('Nessun giocatore')).toBeTruthy();
    cleanup();
    await addPlayer(family.id, 'p1', 'Ale', 'Rossi');
    renderAt('/dashboard');
    expect(await screen.findByText('Nessuna partita conclusa di Ale')).toBeTruthy();
  });
});
