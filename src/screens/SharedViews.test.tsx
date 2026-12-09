import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { AuthContext } from '../features/auth/AuthContext';
import { SyncContext, type SyncContextValue } from '../sync/SyncContextDefinition';
import { FamilyProvider } from '../features/families/FamilyContext';
import { SyncProvider } from '../sync/SyncContext';
import { db } from '../db/database';
import { kpiCache, buildKpiMatches } from '../features/kpi/kpiView';
import { KPI_THRESHOLDS } from '../features/kpi/thresholds';
import { sharedMatches, sharedPointsByMatch, sharedPlayer } from '../features/shares/sharedPayload';
import { sharedPayload } from '../features/shares/testPayload';
import { readPendingSharedId } from '../features/shares/shareStorage';
import type { ShareDraft } from '../features/shares/types';
import type { SyncMapping } from '../types';
import TennisApp from '../TennisApp';
import { KpiConsistencyView } from './KpiConsistencyScreen';
import { PublicShareApp, SharedResource } from './SharedScreens';
import { SharedResourceView } from './SharedViews';
import { ShareSheet } from './ShareSheet';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../services/supabase/client', () => ({ supabase: { rpc, auth: {} }, isSupabaseConfigured: true }));

const TOKEN = 'c'.repeat(64);
const marco = { id: 'u-marco', email: 'm.rossi@gmail.com', user_metadata: { full_name: 'Marco Rossi' } } as unknown as User;

const statsPayload = () => sharedPayload({ resource_type: 'match_stats', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1', filter: 1 } });
const trendPayload = () => sharedPayload({ resource_type: 'kpi_trend', params: { player_id: 'p1', match_ids: ['m1', 'm2'], ref_match_ids: ['m1', 'm2'], n: 5 } });

function mapping(role: 'owner' | 'member' | null): SyncMapping {
  return {
    kind: 'mapping', local_family_id: 'local', remote_family_id: role ? 'f1' : null, user_id: 'u-marco', role, enabled: Boolean(role),
    status: role ? 'synced' : 'signed-in-disabled', initial_download_started: false, initial_download_complete: false,
    initial_download_revision: null, initial_download_cursors: {}, download_revision: 0, last_download_completed_at: null,
    last_upload_completed_at: null, retry_count: 0, next_retry_at: null, last_error: null, updated_at: '',
  };
}
const syncValue = (role: 'owner' | 'member' | null): SyncContextValue => ({
  mapping: mapping(role), status: 'synced', busy: false, error: null, conflicts: [], activate: vi.fn(), syncNow: vi.fn(),
  acceptInvitationAndSync: vi.fn(), leaveFamily: vi.fn(), signOut: vi.fn().mockResolvedValue(true), resolveConflict: vi.fn(),
});

const heroValue = () => document.querySelector('#kpi-clean .kc-hero-value strong')?.textContent;

beforeEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  localStorage.clear();
  sessionStorage.clear();
  kpiCache.clear();
  rpc.mockReset();
});
afterEach(() => {
  cleanup();
  document.head.querySelectorAll('meta[name="robots"], meta[name="referrer"]').forEach(meta => meta.remove());
});

describe('read-only views', () => {
  it('statistics: same screen with the banner and the shared period, without back or Condividi', () => {
    render(<SharedResourceView payload={statsPayload()} />);
    expect(screen.getByRole('note').textContent).toMatch(/^Sola lettura · condiviso da Marco Rossi · scade il 31 dic 2026/);
    expect(screen.getByRole('heading', { name: 'Rossi vs Gialli' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Indietro' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Condividi/ })).toBeNull();
    const periods = screen.getByRole('group', { name: 'Periodo' });
    expect(within(periods).getByRole('button', { name: /Set 1/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('KPI trend: frozen matches, no player, view, window or match choice and no Condividi', () => {
    render(<SharedResourceView payload={trendPayload()} />);
    expect(heroValue()).toBe('67%');
    expect(screen.getByText('Andamento · Ultime 5')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('button', { name: /Cambia giocatore/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ultime 10' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Condividi/ })).toBeNull();
    expect(screen.getByText(/KPI di Ale su 2 partite/)).toBeTruthy();
    // The cards still open (they change nothing).
    expect(screen.getAllByRole('button', { name: /Analisi tecnica/ }).length).toBeGreaterThan(0);
  });

  it('KPI of one match: the match is a label, not a picker', () => {
    render(<SharedResourceView payload={sharedPayload({ resource_type: 'match_kpi', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1', ref_match_ids: ['m1', 'm2'] } })} />);
    expect(heroValue()).toBe('75%');
    expect(screen.getByText('Singola partita')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cambia partita/ })).toBeNull();
    expect(screen.getByLabelText(/Partita: Rossi contro Gialli/)).toBeTruthy();
  });

  it('a shared match no longer there shows a clear message and no data', () => {
    render(<SharedResourceView payload={sharedPayload({ resource_type: 'match_stats', params: { player_id: 'p1', match_ids: ['m1'], match_id: 'm1' }, matches: [] })} />);
    expect(screen.getByRole('heading', { name: 'Dati non più disponibili' })).toBeTruthy();
  });
});

describe('Condividi from the KPI screen', () => {
  function renderView(view: 'trend' | 'match', onShare: (draft: ShareDraft) => void) {
    const payload = trendPayload();
    const points = sharedPointsByMatch(payload);
    const matches = buildKpiMatches('p1', sharedMatches(payload).map(match => ({ match, points: points.get(match.id) ?? [] })));
    render(<KpiConsistencyView player={sharedPlayer(payload)} matches={matches} thresholds={{ ...KPI_THRESHOLDS }}
      view={view} windowSize={5} matchId="m1" players={[]} onShare={onShare} />);
  }

  it('shares the trend with the matches of the window, the reference ones and N', async () => {
    const onShare = vi.fn();
    renderView('trend', onShare);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Condividi in sola lettura' }));
    expect(onShare).toHaveBeenCalledWith({
      resourceType: 'kpi_trend', playerId: 'p1', matchIds: ['m1', 'm2'], refMatchIds: ['m1', 'm2'], filters: { n: 5 },
      summary: { player_name: 'Ale Rossi', opponent: null, match_date: null, match_count: 2, n: 5 },
    });
  });

  it('shares the single match next to its picker', async () => {
    const onShare = vi.fn();
    renderView('match', onShare);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Condividi in sola lettura' }));
    expect(onShare.mock.calls[0][0]).toMatchObject({ resourceType: 'match_kpi', matchIds: ['m1'], refMatchIds: ['m1', 'm2'], filters: {} });
  });
});

describe('share sheet', () => {
  const draft: ShareDraft = {
    resourceType: 'match_stats', playerId: 'p1', matchIds: ['m1'], refMatchIds: [], filters: { filter: 'match' },
    summary: { player_name: 'Ale Rossi', opponent: 'Gialli', match_date: '2026-11-10', match_count: 1, n: null },
  };
  function renderSheet(role: 'owner' | 'member' | null, user: User | null = marco) {
    const onToast = vi.fn();
    render(<AuthContext.Provider value={{ user, loading: false }}>
      <SyncContext.Provider value={syncValue(role)}><ShareSheet draft={draft} onClose={vi.fn()} onToast={onToast} /></SyncContext.Provider>
    </AuthContext.Provider>);
    return { onToast, user: userEvent.setup() };
  }

  it('creates a public link with the chosen expiry and shows it', async () => {
    rpc.mockResolvedValue({ data: [{ share_id: 's1', share_token: TOKEN, share_expires_at: '2026-12-10T12:00:00Z' }], error: null });
    const { user } = renderSheet('owner');
    expect(screen.getByText('Ale Rossi · vs Gialli · 10 nov 2026')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: '24 ore' }));
    await user.click(screen.getByRole('button', { name: /Crea link/ }));
    expect(await screen.findByRole('heading', { name: 'Link pronto' })).toBeTruthy();
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe('create_share');
    expect(args).toMatchObject({ _family_id: 'f1', _mode: 'link', _resource_type: 'match_stats', _match_ids: ['m1'], _filters: { filter: 'match' } });
    const hours = (new Date(args._expires_at).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    expect(screen.getByText(`${window.location.origin}/#share=${TOKEN}`)).toBeTruthy();
    expect(localStorage.getItem('tennis-kpi-share-links')).toContain(TOKEN);
  });

  it('validates the email and shares without expiry by default', async () => {
    rpc.mockResolvedValue({ data: [{ share_id: 's2', share_token: null, share_expires_at: null }], error: null });
    const { user } = renderSheet('owner');
    await user.click(screen.getByRole('tab', { name: /Email/ }));
    const create = screen.getByRole('button', { name: /Condividi con questa email/ });
    expect(create).toHaveProperty('disabled', true);
    const input = screen.getByLabelText('Email dell’account Google');
    await user.type(input, 'M.Rossi@gmail.com');
    expect(screen.getByText(/È l’email del tuo account/)).toBeTruthy();
    expect(create).toHaveProperty('disabled', true);
    await user.clear(input);
    await user.type(input, ' Coach@Gmail.com ');
    expect(screen.getByRole('switch', { name: 'Scadenza' }).getAttribute('aria-checked')).toBe('false');
    await user.click(create);
    expect(await screen.findByRole('heading', { name: 'Condivisione pronta' })).toBeTruthy();
    expect(rpc.mock.calls[0][1]).toMatchObject({ _mode: 'email', _recipient_email: 'coach@gmail.com', _expires_at: null });
    expect(screen.getByText(`${window.location.origin}/#shared=s2`)).toBeTruthy();
    expect(screen.getByText(/Nessuna scadenza/)).toBeTruthy();
  });

  it('explains why sharing is not possible without sync and disables the creation', () => {
    renderSheet(null);
    expect(screen.getByText(/Attiva la sincronizzazione in Impostazioni/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Crea link/ })).toHaveProperty('disabled', true);
  });

  it('a Collaboratore not authorized by the owner cannot create', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    renderSheet('member');
    expect(await screen.findByText(/non ti ha autorizzato a condividere/)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('can_create_shares', { _family_id: 'f1' });
    expect(screen.getByRole('button', { name: /Crea link/ })).toHaveProperty('disabled', true);
  });
});

describe('public link', () => {
  it.each([
    ['expired', 'Link scaduto'],
    ['revoked', 'Link revocato'],
    ['invalid', 'Link non valido'],
    ['rate_limited', 'Troppi tentativi'],
  ])('a %s link shows "%s" and no data', async (status, title) => {
    rpc.mockResolvedValue({ data: { status }, error: null });
    render(<PublicShareApp token={TOKEN} />);
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('get_shared_resource_by_token', { _token: TOKEN });
    expect(screen.queryByRole('note')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
  });

  it('a valid link shows the shared statistics, read-only', async () => {
    rpc.mockResolvedValue({ data: { status: 'active', ...statsPayload() }, error: null });
    render(<PublicShareApp token={TOKEN} />);
    expect(await screen.findByRole('heading', { name: 'Rossi vs Gialli' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/Sola lettura/);
    expect(screen.queryByRole('button', { name: /Condividi|Indietro/ })).toBeNull();
  });

  it('a malformed token is refused without asking the server', async () => {
    render(<PublicShareApp token="not-a-token" />);
    expect(await screen.findByRole('heading', { name: 'Link non valido' })).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('email share', () => {
  function renderResource(user: User | null) {
    render(<MemoryRouter initialEntries={['/condivisi/s-9']}>
      <AuthContext.Provider value={{ user, loading: false }}>
        <SyncContext.Provider value={syncValue(null)}>
          <Routes>
            <Route path="/condivisi/:id" element={<SharedResource />} />
            <Route path="/condivisi" element={<p>Lista</p>} />
          </Routes>
        </SyncContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>);
  }

  it('asks to sign in first', () => {
    renderResource(null);
    expect(screen.getByRole('heading', { name: 'Ti hanno condiviso dei dati' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Accedi con Google/ })).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('the right account sees the resource read-only and can go back to its list', async () => {
    rpc.mockResolvedValue({ data: { status: 'active', ...trendPayload() }, error: null });
    renderResource(marco);
    await waitFor(() => expect(heroValue()).toBe('67%'));
    expect(rpc).toHaveBeenCalledWith('get_shared_resource_for_me', { _share_id: 's-9' });
    expect(screen.getByRole('note').textContent).toMatch(/Sola lettura · condiviso da Marco Rossi/);
  });

  it('another account sees "Email non autorizzata" and can change account', async () => {
    rpc.mockResolvedValue({ data: { status: 'forbidden' }, error: null });
    renderResource(marco);
    expect(await screen.findByRole('heading', { name: 'Email non autorizzata' })).toBeTruthy();
    expect(screen.getByText('Hai effettuato l’accesso come m.rossi@gmail.com.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Cambia account/ })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Torna a Condivisi con me' }));
    expect(screen.getByText('Lista')).toBeTruthy();
  });
});

describe('deep link', () => {
  it('an email share link keeps the id for the sign-in and opens the shared resource', async () => {
    await Promise.all([db.families.clear(), db.syncMetadata.clear()]);
    render(<MemoryRouter initialEntries={['/#shared=s-7']}>
      <AuthContext.Provider value={{ user: null, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Ti hanno condiviso dei dati' })).toBeTruthy();
    expect(readPendingSharedId()).toBe('s-7');
  });

  it('an account with no data of its own lands on "Condivisi con me"; Home then shows the received shares', async () => {
    await Promise.all([db.families.clear(), db.syncMetadata.clear(), db.players.clear(), db.matches.clear()]);
    rpc.mockImplementation(async (name: string) => name === 'list_shared_with_me'
      ? { data: [{ id: 'r1', resource_type: 'kpi_trend', summary: { player_name: 'Ale Rossi', opponent: null, match_date: null, match_count: 5, n: 5 }, shared_by: 'Anna', expires_at: null, created_at: '' }], error: null }
      : { data: [], error: null });
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/']}>
      <AuthContext.Provider value={{ user: marco, loading: false }}>
        <FamilyProvider><SyncProvider><TennisApp /></SyncProvider></FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Condivisi con me' })).toBeTruthy();
    expect(await screen.findByText('Ale Rossi · Ultime 5 · 5 partite')).toBeTruthy();
    // Once per session: Home stays reachable, with a card of the shares received.
    await user.click(screen.getByRole('link', { name: /Home/ }));
    const card = await screen.findByRole('region', { name: 'Condivisi con me' });
    expect(within(card).getByText('Andamento KPI')).toBeTruthy();
  });
});
