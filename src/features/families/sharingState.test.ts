import { describe, expect, it } from 'vitest';
import {
  checkInviteEmail,
  formatInviteDate,
  initials,
  inviteEmailError,
  invitationState,
  invitePath,
  memberFirstName,
  selectAcceptState,
  selectSharingView,
  syncActivationTarget,
  type PendingInviteSummary,
} from './sharingState';

const NOW = Date.parse('2026-11-29T10:00:00Z');
const future = '2026-12-06T10:04:00Z';
const past = '2026-11-20T10:00:00Z';
const members = [{ member_email: 'm.rossi@gmail.com' }, { member_email: 'Laura.Bianchi@gmail.com' }];
const invitations = [
  { invited_email: 'giulia.verdi@gmail.com', expires_at: future, declined_at: null },
  { invited_email: 'scaduto@gmail.com', expires_at: past, declined_at: null },
  { invited_email: 'rifiutato@gmail.com', expires_at: future, declined_at: '2026-11-28T09:00:00Z' },
];
const invite: PendingInviteSummary = { ref: { invitationId: 'i1' }, ownerName: 'Marco Rossi', ownerEmail: 'm.rossi@gmail.com', expiresAt: future };

describe('invite email validation', () => {
  it('normalizes the address and accepts a complete, new one', () => {
    expect(checkInviteEmail('  Nuovo@Gmail.com ', members, invitations, NOW))
      .toEqual({ normalized: 'nuovo@gmail.com', valid: true, duplicate: false, canCreate: true });
  });

  it.each(['', 'nome', 'nome@', 'nome@gmail', 'nome@gmail.c', 'no me@gmail.com', 'a@b@gmail.com'])(
    'rejects the incomplete address "%s"', value => {
      const check = checkInviteEmail(value, members, invitations, NOW);
      expect(check.valid).toBe(false);
      expect(check.canCreate).toBe(false);
    });

  it('shows the incomplete-address error only once the field has been left', () => {
    const check = checkInviteEmail('nome@gmail', members, invitations, NOW);
    expect(inviteEmailError(check, false)).toBeNull();
    expect(inviteEmailError(check, true)).toBe('invalid');
    expect(inviteEmailError(checkInviteEmail('', members, invitations, NOW), true)).toBeNull();
  });

  it('flags as duplicate a member (any case) and an address with an open invitation, at once', () => {
    for (const value of ['laura.bianchi@gmail.com', 'M.Rossi@gmail.com', 'giulia.verdi@gmail.com']) {
      const check = checkInviteEmail(value, members, invitations, NOW);
      expect(check).toMatchObject({ valid: true, duplicate: true, canCreate: false });
      expect(inviteEmailError(check, false)).toBe('duplicate');
    }
  });

  it('allows a new invitation for an address whose invitation expired or was declined', () => {
    expect(checkInviteEmail('scaduto@gmail.com', members, invitations, NOW).canCreate).toBe(true);
    expect(checkInviteEmail('rifiutato@gmail.com', members, invitations, NOW).canCreate).toBe(true);
  });
});

describe('invitation state', () => {
  it('is declined, expired or pending', () => {
    expect(invitationState(invitations[0], NOW)).toBe('pending');
    expect(invitationState(invitations[1], NOW)).toBe('expired');
    expect(invitationState(invitations[2], NOW)).toBe('declined');
  });
});

describe('Condivisioni screen state', () => {
  const owner = { enabled: true, remote_family_id: 'f1', role: 'owner' as const };
  const member = { enabled: true, remote_family_id: 'f1', role: 'member' as const };
  const off = { enabled: false, remote_family_id: null, role: null };

  it('depends on the sync, the role and the pending invitation', () => {
    expect(selectSharingView(owner, null)).toBe('owner');
    expect(selectSharingView(member, null)).toBe('collaborator');
    expect(selectSharingView(off, null)).toBe('off');
    expect(selectSharingView(null, null)).toBe('off');
    expect(selectSharingView(off, invite)).toBe('off-invite');
    expect(selectSharingView(null, invite)).toBe('off-invite');
    // Once synced, an invitation (e.g. still in the session) no longer changes the state.
    expect(selectSharingView(owner, invite)).toBe('owner');
    // Activation recorded but not provisioned yet: still off.
    expect(selectSharingView({ enabled: true, remote_family_id: null, role: null }, null)).toBe('off');
  });

  it('blocks activating the sync while an invitation is pending and leads to the invitation', () => {
    expect(syncActivationTarget(invite)).toBe('invite');
    expect(syncActivationTarget(null)).toBe('activate');
    expect(invitePath({ invitationId: 'i 1' })).toBe('/invite?id=i%201');
    expect(invitePath({ token: 'a'.repeat(64) })).toBe('/invite');
  });
});

describe('acceptance screen state', () => {
  const valid = { status: 'valid' as const, invitationId: 'i1', invitedEmail: 'giulia.verdi@gmail.com', expiresAt: future, ownerName: 'Marco Rossi', ownerEmail: 'm.rossi@gmail.com' };
  const base = { authLoading: false, userEmail: null, preview: valid, outcome: null };

  it('waits for the session and the invitation', () => {
    expect(selectAcceptState({ ...base, authLoading: true })).toBe('loading');
    expect(selectAcceptState({ ...base, preview: undefined })).toBe('loading');
  });

  it('asks to sign in, confirms the right account and warns about a different one', () => {
    expect(selectAcceptState(base)).toBe('login');
    expect(selectAcceptState({ ...base, userEmail: 'Giulia.Verdi@gmail.com' })).toBe('confirm');
    expect(selectAcceptState({ ...base, userEmail: 'giulia.lavoro@gmail.com' })).toBe('other-account');
  });

  it('reports an invalid link whoever is signed in', () => {
    expect(selectAcceptState({ ...base, preview: { status: 'invalid' } })).toBe('invalid');
    expect(selectAcceptState({ ...base, userEmail: 'giulia.verdi@gmail.com', preview: { status: 'invalid' } })).toBe('invalid');
  });

  it('shows the outcome once accepted or declined', () => {
    expect(selectAcceptState({ ...base, userEmail: 'giulia.verdi@gmail.com', outcome: 'accepted' })).toBe('accepted');
    expect(selectAcceptState({ ...base, userEmail: 'giulia.verdi@gmail.com', outcome: 'declined' })).toBe('declined');
  });
});

describe('display helpers', () => {
  it('builds initials and first names, falling back to the email', () => {
    expect(initials('Marco Rossi', 'm.rossi@gmail.com')).toBe('MR');
    expect(initials(null, 'laura@gmail.com')).toBe('L');
    expect(memberFirstName({ display_name: 'Laura Bianchi', member_email: 'l@gmail.com' })).toBe('Laura');
    expect(memberFirstName({ display_name: null, member_email: 'l@gmail.com' })).toBe('l@gmail.com');
  });

  it('formats the expiry as "6 dic alle 10:04"', () => {
    expect(formatInviteDate(new Date(2026, 11, 6, 10, 4).toISOString())).toBe('6 dic alle 10:04');
  });
});
