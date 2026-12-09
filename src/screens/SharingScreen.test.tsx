import 'fake-indexeddb/auto';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { AuthContext } from '../features/auth/AuthContext';
import { SyncContext, type SyncContextValue } from '../sync/SyncContextDefinition';
import { FamilyProvider } from '../features/families/FamilyContext';
import { db } from '../db/database';
import * as api from '../features/families/familySharingApi';
import type { SyncMapping } from '../types';
import { Sharing } from './SharingScreen';
import { Settings } from './SettingsScreen';

vi.mock('../services/supabase/client', () => ({ supabase: { auth: {} } }));
vi.mock('../features/families/familySharingApi', async importOriginal => ({
  ...(await importOriginal<typeof import('../features/families/familySharingApi')>()),
  listSharingMembers: vi.fn(),
  listPendingInvitations: vi.fn(),
  listMyInvitations: vi.fn(),
  getInvitationPreview: vi.fn(),
  revokeMember: vi.fn(),
  revokeInvitation: vi.fn(),
  createInvitation: vi.fn(),
}));

const future = new Date(Date.now() + 5 * 864e5).toISOString();
const past = new Date(Date.now() - 864e5).toISOString();
const marco = { id: 'u-marco', email: 'm.rossi@gmail.com', user_metadata: { full_name: 'Marco Rossi' } } as unknown as User;
const laura = { id: 'u-laura', email: 'laura.bianchi@gmail.com', user_metadata: { full_name: 'Laura Bianchi' } } as unknown as User;
const members: api.SharingMember[] = [
  { user_id: 'u-marco', member_email: 'm.rossi@gmail.com', role: 'owner', display_name: 'Marco Rossi', created_at: '1' },
  { user_id: 'u-laura', member_email: 'laura.bianchi@gmail.com', role: 'member', display_name: 'Laura Bianchi', created_at: '2' },
];

function mapping(role: 'owner' | 'member' | null): SyncMapping {
  return {
    kind: 'mapping', local_family_id: 'local', remote_family_id: role ? 'f1' : null, user_id: 'u', role, enabled: Boolean(role),
    status: role ? 'synced' : 'signed-in-disabled', initial_download_started: false, initial_download_complete: false,
    initial_download_revision: null, initial_download_cursors: {}, download_revision: 0, last_download_completed_at: null,
    last_upload_completed_at: null, retry_count: 0, next_retry_at: null, last_error: null, updated_at: '',
  };
}

function syncValue(role: 'owner' | 'member' | null, overrides: Partial<SyncContextValue> = {}): SyncContextValue {
  return {
    mapping: mapping(role), status: role ? 'synced' : 'signed-in-disabled', busy: false, error: null, conflicts: [],
    activate: vi.fn().mockResolvedValue(null), syncNow: vi.fn(), acceptInvitationAndSync: vi.fn(),
    leaveFamily: vi.fn().mockResolvedValue(undefined), signOut: vi.fn().mockResolvedValue(true), resolveConflict: vi.fn(), ...overrides,
  };
}

function Where() {
  const location = useLocation();
  return <p>Pagina {location.pathname}{location.search}</p>;
}

function renderAt(path: string, element: React.ReactNode, user: User | null, sync: SyncContextValue) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={{ user, loading: false }}>
        <FamilyProvider>
          <SyncContext.Provider value={sync}>
            <Routes>
              <Route path={path} element={element} />
              <Route path="/invite" element={<Where />} />
            </Routes>
          </SyncContext.Provider>
        </FamilyProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  sessionStorage.clear();
  localStorage.clear();
  await Promise.all([db.families.clear(), db.syncMetadata.clear()]);
  vi.mocked(api.listSharingMembers).mockResolvedValue(members);
  vi.mocked(api.listPendingInvitations).mockResolvedValue([]);
  vi.mocked(api.listMyInvitations).mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Condivisioni · proprietario', () => {
  it('shows the family, the members and the empty pending invitations', async () => {
    renderAt('/settings/sharing', <Sharing />, marco, syncValue('owner'));
    expect(await screen.findByText('Marco Rossi (tu)')).toBeTruthy();
    expect(screen.getByText('Famiglia di Marco Rossi')).toBeTruthy();
    expect(screen.getByText('PROPRIETARIO')).toBeTruthy();
    const pending = screen.getByRole('region', { name: /Inviti in sospeso/ });
    expect(within(pending).getByText('Nessun invito in attesa.')).toBeTruthy();
    expect(within(pending).getByText('0')).toBeTruthy();
    expect(screen.queryByText(/genitore|Membro/i)).toBeNull();
  });

  it('validates the email, reports duplicates and disables the button', async () => {
    vi.mocked(api.listPendingInvitations).mockResolvedValue([
      { id: 'i1', invited_email: 'giulia.verdi@gmail.com', expires_at: future, created_at: '', declined_at: null },
    ]);
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, marco, syncValue('owner'));
    const input = await screen.findByLabelText('Email dell’account Google');
    const button = screen.getByRole('button', { name: /Crea link di invito/ });
    expect(button).toHaveProperty('disabled', true);
    await screen.findByText('Laura Bianchi');

    await user.type(input, 'Laura.Bianchi@gmail.com');
    expect(screen.getByText('Questo indirizzo è già nella famiglia o ha un invito in attesa.')).toBeTruthy();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(button).toHaveProperty('disabled', true);

    await user.clear(input);
    await user.type(input, 'giulia.verdi@gmail.com');
    expect(screen.getByText('Questo indirizzo è già nella famiglia o ha un invito in attesa.')).toBeTruthy();

    await user.clear(input);
    await user.type(input, 'nome@gmail');
    expect(screen.queryByText('Controlla l’indirizzo: sembra incompleto.')).toBeNull();
    await user.tab();
    expect(screen.getByText('Controlla l’indirizzo: sembra incompleto.')).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('Controlla l’indirizzo: sembra incompleto.').id);

    await user.clear(input);
    await user.type(input, 'nuovo@gmail.com');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(screen.getByText('Deve essere lo stesso account con cui accederà all’app.')).toBeTruthy();
    expect(button).toHaveProperty('disabled', false);
  });

  it('creates the invitation and opens the "Invito pronto" dialog', async () => {
    vi.mocked(api.createInvitation).mockResolvedValue({ id: 'i9', email: 'nuovo@gmail.com', link: 'https://app/#invite=x', expiresAt: future });
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, marco, syncValue('owner'));
    await user.type(await screen.findByLabelText('Email dell’account Google'), 'Nuovo@gmail.com');
    // After the creation the server lists the new invitation.
    vi.mocked(api.listPendingInvitations).mockResolvedValue([
      { id: 'i9', invited_email: 'nuovo@gmail.com', expires_at: future, created_at: '', declined_at: null },
    ]);
    await user.click(screen.getByRole('button', { name: /Crea link di invito/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Invito pronto' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(api.createInvitation).toHaveBeenCalledWith(expect.anything(), 'f1', 'nuovo@gmail.com');
    expect(within(dialog).getByText('https://app/#invite=x')).toBeTruthy();
    expect(api.readInvitationLink('i9')).toBe('https://app/#invite=x');
    await user.click(within(dialog).getByRole('button', { name: 'Fatto' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('labels pending, expired and declined invitations', async () => {
    vi.mocked(api.listPendingInvitations).mockResolvedValue([
      { id: 'a', invited_email: 'a@gmail.com', expires_at: future, created_at: '', declined_at: null },
      { id: 'b', invited_email: 'b@gmail.com', expires_at: past, created_at: '', declined_at: null },
      { id: 'c', invited_email: 'c@gmail.com', expires_at: future, created_at: '', declined_at: past },
    ]);
    renderAt('/settings/sharing', <Sharing />, marco, syncValue('owner'));
    expect(await screen.findByText('In attesa')).toBeTruthy();
    expect(screen.getByText('Scaduto')).toBeTruthy();
    expect(screen.getByText('Rifiutato')).toBeTruthy();
    expect(screen.getAllByText(/^Scade il /)).toHaveLength(1);
  });

  it('removes a collaborator after the inline confirmation', async () => {
    vi.mocked(api.revokeMember).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, marco, syncValue('owner'));
    await user.click(await screen.findByRole('button', { name: 'Opzioni collaboratore Laura Bianchi' }));
    expect(screen.getByText('Rimuovere Laura dalla famiglia? Non vedrà più i dati condivisi; i dati restano a te.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Rimuovi' }));
    expect(api.revokeMember).toHaveBeenCalledWith(expect.anything(), 'f1', 'u-laura');
    expect((await screen.findByRole('status')).textContent).toBe('Laura non appartiene più al gruppo');
  });
});

describe('Condivisioni · collaboratore', () => {
  it('is read only and lets the collaborator leave', async () => {
    const sync = syncValue('member');
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, laura, sync);
    expect(await screen.findByText('Laura Bianchi (tu)')).toBeTruthy();
    expect(screen.getByText('COLLABORATORE')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Opzioni collaboratore/ })).toBeNull();
    expect(screen.queryByText('Invita un collaboratore')).toBeNull();
    expect(screen.getByText('Solo Marco Rossi può invitare altri collaboratori. Puoi vedere e aggiornare tutti i dati della famiglia.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Lascia la famiglia/ }));
    expect(screen.getByText('Uscendo non vedrai più giocatori e partite della famiglia di Marco Rossi. Per rientrare servirà un nuovo invito.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Esci' }));
    expect(sync.leaveFamily).toHaveBeenCalled();
    expect((await screen.findByRole('status')).textContent).toBe('Hai lasciato il gruppo');
  });
});

describe('Condivisioni · sincronizzazione spenta', () => {
  it('without invitations, explains the steps and activates the sync', async () => {
    const sync = syncValue(null, { activate: vi.fn().mockResolvedValue({ uploaded: 0 }) });
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, marco, sync);
    expect(screen.getByText('Solo su questo dispositivo')).toBeTruthy();
    expect(screen.getByText('Diventi proprietario della famiglia')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: /Attiva sincronizzazione/ }));
    expect(sync.activate).toHaveBeenCalled();
    expect((await screen.findByRole('status')).textContent).toBe('Sincronizzazione attiva · famiglia creata');
  });

  it('signed out, the first step offers the Google sign-in and the activation is disabled', async () => {
    renderAt('/settings/sharing', <Sharing />, null, syncValue(null));
    // The step button (the profile button in the header has the same accessible name).
    expect(screen.getByText('Accedi con Google', { selector: 'button' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Attiva sincronizzazione/ })).toHaveProperty('disabled', true);
  });

  it('with an invitation for the account, shows it and hides "Attiva sincronizzazione"', async () => {
    vi.mocked(api.listMyInvitations).mockResolvedValue([
      { id: 'i1', family_id: 'f1', family_name: 'x', invited_by_email: 'm.rossi@gmail.com', invited_by_name: 'Marco Rossi', expires_at: future },
    ]);
    const sync = syncValue(null);
    const user = userEvent.setup();
    renderAt('/settings/sharing', <Sharing />, laura, sync);
    expect(await screen.findByText('INVITO IN ATTESA')).toBeTruthy();
    expect(screen.getByText('Marco Rossi ti ha invitato nella sua famiglia')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Attiva sincronizzazione/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Vedi e accetta l’invito/ }));
    expect(screen.getByText('Pagina /invite?id=i1')).toBeTruthy();
    expect(sync.activate).not.toHaveBeenCalled();
  });
});

describe('Impostazioni · interruttore Sincronizzazione', () => {
  it('with an invitation pending, leads to the invitation instead of creating a family', async () => {
    vi.mocked(api.listMyInvitations).mockResolvedValue([
      { id: 'i1', family_id: 'f1', family_name: 'x', invited_by_email: 'm.rossi@gmail.com', expires_at: future },
    ]);
    const sync = syncValue(null);
    const user = userEvent.setup();
    renderAt('/settings', <Settings />, laura, sync);
    await vi.waitFor(() => expect(api.listMyInvitations).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    await user.click(screen.getByRole('switch', { name: 'Sincronizzazione' }));
    expect(await screen.findByText('Pagina /invite?id=i1')).toBeTruthy();
    expect(sync.activate).not.toHaveBeenCalled();
  });

  it('without invitations, activates the sync; the Condivisioni row opens its screen', async () => {
    const sync = syncValue(null);
    const user = userEvent.setup();
    renderAt('/settings', <Settings />, laura, sync);
    await vi.waitFor(() => expect(api.listMyInvitations).toHaveBeenCalled());
    await user.click(screen.getByRole('switch', { name: 'Sincronizzazione' }));
    expect(sync.activate).toHaveBeenCalled();
    expect(screen.getByText('Workspace owner: solo su questo dispositivo')).toBeTruthy();
  });
});
