import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildInvitationLink,
  createInvitation,
  declineInvitation,
  getInvitationPreview,
  leaveFamily,
  listPendingInvitations,
  pruneInvitationLinks,
  readInvitationLink,
  rememberInvitationLink,
  revokeInvitation,
  shareInvitation,
  sharingErrorMessage,
  type CreatedInvitation,
} from './familySharingApi';

const token = 'a'.repeat(64);
const invitation: CreatedInvitation = {
  id: 'i1', email: 'collaboratore@example.com', link: `https://app.example/#invite=${token}`, expiresAt: '2026-12-06T10:00:00Z',
};

function rpcClient(result: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('family sharing', () => {
  it('puts the token in the hash of the app URL', () => {
    expect(buildInvitationLink(token, 'https://app.example', '/')).toBe(`https://app.example/#invite=${token}`);
    expect(buildInvitationLink(token, 'https://host.example', '/tennis/')).toBe(`https://host.example/tennis/#invite=${token}`);
  });

  it('creates an invitation for the normalized address and returns its link', async () => {
    const { client, rpc } = rpcClient({ data: [{ invitation_id: 'i1', token, expires_at: invitation.expiresAt, created_at: 'x' }] });
    const created = await createInvitation(client, 'f1', '  Collaboratore@Example.com ');
    expect(rpc).toHaveBeenCalledWith('create_family_invitation', expect.objectContaining({ _family_id: 'f1', _invited_email: 'collaboratore@example.com' }));
    expect(created).toMatchObject({ id: 'i1', email: 'collaboratore@example.com', expiresAt: invitation.expiresAt });
    expect(created.link.endsWith(`#invite=${token}`)).toBe(true);
  });

  it('rejects a response without token', async () => {
    const { client } = rpcClient({ data: [{ invitation_id: 'i1' }] });
    await expect(createInvitation(client, 'f1', 'a@b.it')).rejects.toThrow('invito valido');
  });

  it('cancels an invitation through its RPC and propagates errors', async () => {
    const { client, rpc } = rpcClient({});
    await revokeInvitation(client, 'i1');
    expect(rpc).toHaveBeenCalledWith('revoke_family_invitation', { _invitation_id: 'i1' });
    const failing = rpcClient({ error: { message: 'Invitation not found' } });
    await expect(revokeInvitation(failing.client, 'i1')).rejects.toMatchObject({ message: 'Invitation not found' });
  });

  it('opens the native share sheet when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share, canShare: () => true });
    expect(await shareInvitation(invitation)).toBe('shared');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: invitation.link }));
  });

  it('treats a dismissed share sheet as cancelled, without copying', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, share: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')), clipboard: { writeText } });
    expect(await shareInvitation(invitation)).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies the link when sharing is not supported or not allowed', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText } });
    expect(await shareInvitation(invitation)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(invitation.link);

    vi.stubGlobal('navigator', { ...navigator, share: vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError')), clipboard: { writeText } });
    expect(await shareInvitation(invitation)).toBe('copied');
  });

  it('reports when neither sharing nor the clipboard is available', async () => {
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    expect(await shareInvitation(invitation)).toBe('unavailable');
  });

  it('translates the RPC errors without exposing technical text', () => {
    expect(sharingErrorMessage({ message: 'This email already belongs to the family' })).toBe('Questa email fa già parte della famiglia.');
    expect(sharingErrorMessage({ message: 'A valid email address is required' })).toBe('Indirizzo email non valido.');
    expect(sharingErrorMessage({ message: 'Could not find the function public.list_family_invitations' })).toMatch(/migration/);
    expect(sharingErrorMessage(new Error('boom at https://x.supabase.co'))).toBe('Operazione non riuscita. Riprova.');
  });

  it('uses collaborator wording in the errors', () => {
    expect(sharingErrorMessage({ message: 'Only the family owner can revoke membership' })).toBe('Solo il proprietario della famiglia può gestire inviti e collaboratori.');
    expect(sharingErrorMessage({ message: 'Family member not found' })).toBe('Il collaboratore non fa più parte della famiglia.');
    expect(sharingErrorMessage({ message: 'Could not find the function public.leave_family' })).toMatch(/migration/);
  });
});

describe('sharing screen RPCs', () => {
  it('reads the invitation behind a link and hides everything of an unusable one', async () => {
    const valid = rpcClient({ data: [{ status: 'valid', invitation_id: 'i1', invited_email: 'g@gmail.com', expires_at: 'x', owner_name: 'Marco Rossi', owner_email: 'm@gmail.com' }] });
    expect(await getInvitationPreview(valid.client, ` ${token} `)).toEqual({
      status: 'valid', invitationId: 'i1', invitedEmail: 'g@gmail.com', expiresAt: 'x', ownerName: 'Marco Rossi', ownerEmail: 'm@gmail.com',
    });
    expect(valid.rpc).toHaveBeenCalledWith('get_family_invitation_preview', { _token: token });
    const invalid = rpcClient({ data: [{ status: 'invalid', invitation_id: null }] });
    expect(await getInvitationPreview(invalid.client, token)).toEqual({ status: 'invalid' });
  });

  it('declines by token or by id, and leaves a family', async () => {
    const { client, rpc } = rpcClient({});
    await declineInvitation(client, { token });
    expect(rpc).toHaveBeenCalledWith('decline_family_invitation', { _token: token });
    await declineInvitation(client, { invitationId: 'i1' });
    expect(rpc).toHaveBeenCalledWith('decline_family_invitation', { _invitation_id: 'i1' });
    await leaveFamily(client, 'f1');
    expect(rpc).toHaveBeenCalledWith('leave_family', { _family_id: 'f1' });
    const failing = rpcClient({ error: { message: 'Family member not found' } });
    await expect(leaveFamily(failing.client, 'f1')).rejects.toMatchObject({ message: 'Family member not found' });
  });

  it('returns declined_at of the pending invitations, null when absent', async () => {
    const { client } = rpcClient({ data: [{ id: 'i1', invited_email: 'a@b.it', expires_at: 'x', created_at: 'y' }] });
    expect((await listPendingInvitations(client, 'f1'))[0].declined_at).toBeNull();
  });

  it('keeps the links of this device until their invitations disappear', () => {
    localStorage.clear();
    rememberInvitationLink('i1', 'https://app/#invite=1');
    rememberInvitationLink('i2', 'https://app/#invite=2');
    expect(readInvitationLink('i1')).toBe('https://app/#invite=1');
    pruneInvitationLinks(['i2']);
    expect(readInvitationLink('i1')).toBeNull();
    expect(readInvitationLink('i2')).toBe('https://app/#invite=2');
  });
});
