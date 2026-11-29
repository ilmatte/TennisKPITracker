import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { AuthContext } from '../features/auth/AuthContext';
import { SyncContext, type SyncContextValue } from '../sync/SyncContextDefinition';
import * as api from '../features/families/familySharingApi';
import { readPendingInviteToken, storePendingInviteToken } from '../features/families/inviteLink';
import { InviteAcceptance } from './InviteScreen';

vi.mock('../services/supabase/client', () => ({ supabase: { auth: {} } }));
vi.mock('../features/families/familySharingApi', async importOriginal => ({
  ...(await importOriginal<typeof import('../features/families/familySharingApi')>()),
  getInvitationPreview: vi.fn(),
  listMyInvitations: vi.fn(),
  declineInvitation: vi.fn(),
}));

const token = 'a'.repeat(64);
const future = new Date(Date.now() + 5 * 864e5).toISOString();
const preview: api.InvitationPreview = {
  status: 'valid', invitationId: 'i1', invitedEmail: 'giulia.verdi@gmail.com', expiresAt: future, ownerName: 'Marco Rossi', ownerEmail: 'm.rossi@gmail.com',
};
const giulia = { id: 'u-g', email: 'giulia.verdi@gmail.com', user_metadata: {} } as unknown as User;
const other = { id: 'u-o', email: 'giulia.lavoro@gmail.com', user_metadata: {} } as unknown as User;

function Where() {
  const location = useLocation();
  return <p>Pagina {location.pathname}</p>;
}

function renderInvite(user: User | null, path = '/invite', accept = vi.fn().mockResolvedValue('synced')) {
  const sync = { acceptInvitationAndSync: accept } as unknown as SyncContextValue;
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={{ user, loading: false }}>
        <SyncContext.Provider value={sync}>
          <Routes>
            <Route path="/invite" element={<InviteAcceptance />} />
            <Route path="/" element={<Where />} />
            <Route path="/settings/sharing" element={<Where />} />
          </Routes>
        </SyncContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return accept;
}

beforeEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  sessionStorage.clear();
  storePendingInviteToken(token);
  vi.mocked(api.getInvitationPreview).mockResolvedValue(preview);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('invitation acceptance screen', () => {
  it('signed out: shows who invites, for which account, and the Google sign-in', async () => {
    renderInvite(null);
    expect(await screen.findByText('Marco Rossi ti invita a condividere i dati')).toBeTruthy();
    expect(screen.getByText('INVITO ALLA FAMIGLIA')).toBeTruthy();
    expect(screen.getByText('Per')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Accedi con Google/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chiudi' })).toBeTruthy();
    expect(api.getInvitationPreview).toHaveBeenCalledWith(expect.anything(), token);
  });

  it('right account: accepts, the sync starts and "Vai alla Home" ends the flow', async () => {
    const user = userEvent.setup();
    const accept = renderInvite(giulia);
    expect(await screen.findByText('giulia.verdi@gmail.com')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Accetta invito' }));
    expect(accept).toHaveBeenCalledWith({ token });
    expect(await screen.findByText('Ora fai parte della famiglia di Marco Rossi')).toBeTruthy();
    expect(screen.getByText('Sincronizzazione in corso')).toBeTruthy();
    expect(readPendingInviteToken()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Vai alla Home' }));
    expect(screen.getByText('Pagina /')).toBeTruthy();
  });

  it('right account: declines and shows "Invito rifiutato"', async () => {
    vi.mocked(api.declineInvitation).mockResolvedValue(undefined);
    const user = userEvent.setup();
    const accept = renderInvite(giulia);
    await user.click(await screen.findByRole('button', { name: 'Rifiuta' }));
    expect(api.declineInvitation).toHaveBeenCalledWith(expect.anything(), { token });
    expect(accept).not.toHaveBeenCalled();
    expect(await screen.findByText('Invito rifiutato')).toBeTruthy();
    expect(screen.getByText('Marco Rossi vedrà l’invito come non accettato. Se cambi idea, chiedigli un nuovo link.')).toBeTruthy();
  });

  it('different account: warns with both emails and never accepts', async () => {
    const accept = renderInvite(other);
    expect(await screen.findByText('Questo invito è per un altro account')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Cambia account/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Non ora' })).toBeTruthy();
    expect(screen.getByText(/giulia\.lavoro@gmail\.com\./)).toBeTruthy();
    expect(accept).not.toHaveBeenCalled();
  });

  it('invalid link: explains it and "Ho capito" closes the flow', async () => {
    vi.mocked(api.getInvitationPreview).mockResolvedValue({ status: 'invalid' });
    const user = userEvent.setup();
    renderInvite(giulia);
    expect(await screen.findByText('Questo link non è più valido')).toBeTruthy();
    expect(screen.getByText('È scaduto, è stato annullato oppure è stato generato un link più recente.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ho capito' }));
    expect(screen.getByText('Pagina /')).toBeTruthy();
    expect(readPendingInviteToken()).toBeNull();
  });

  it('turns into the invalid state when the invitation stopped being valid meanwhile', async () => {
    const user = userEvent.setup();
    renderInvite(giulia, '/invite', vi.fn().mockRejectedValue({ message: 'Invitation is invalid, expired, or already used' }));
    await user.click(await screen.findByRole('button', { name: 'Accetta invito' }));
    expect(await screen.findByText('Questo link non è più valido')).toBeTruthy();
  });

  it('from the in-app card: confirms the invitation found by email and accepts it by id', async () => {
    sessionStorage.clear();
    vi.mocked(api.listMyInvitations).mockResolvedValue([
      { id: 'i7', family_id: 'f1', family_name: 'x', invited_by_email: 'm.rossi@gmail.com', invited_by_name: 'Marco Rossi', expires_at: future },
    ]);
    const user = userEvent.setup();
    const accept = renderInvite(giulia, '/invite?id=i7');
    await user.click(await screen.findByRole('button', { name: 'Accetta invito' }));
    expect(accept).toHaveBeenCalledWith({ invitationId: 'i7' });
    expect(api.getInvitationPreview).not.toHaveBeenCalled();
  });

  it('without a link, says the link is not valid', async () => {
    sessionStorage.clear();
    renderInvite(giulia);
    expect(await screen.findByText('Questo link non è più valido')).toBeTruthy();
  });
});
