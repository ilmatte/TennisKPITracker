import type { SyncMapping } from '../../types';
import type { InvitationPreview, InvitationRef, PendingInvitation, SharingMember } from './familySharingApi';

/* Pure rules of the Condivisioni screen and of the invitation acceptance screen (SPEC §4). */

/** The four states of the Condivisioni screen (SPEC §4.1–4.4). */
export type SharingView = 'owner' | 'collaborator' | 'off' | 'off-invite';

/** A valid invitation addressed to the signed-in account, found by email or carried by an opened link. */
export interface PendingInviteSummary {
  ref: InvitationRef;
  ownerName: string | null;
  ownerEmail: string | null;
  expiresAt: string;
}

export function selectSharingView(
  mapping: Pick<SyncMapping, 'enabled' | 'remote_family_id' | 'role'> | null,
  pendingInvite: PendingInviteSummary | null,
): SharingView {
  if (mapping?.enabled && mapping.remote_family_id && mapping.role) {
    return mapping.role === 'owner' ? 'owner' : 'collaborator';
  }
  return pendingInvite ? 'off-invite' : 'off';
}

/**
 * SPEC §4.4: with a valid invitation for the account, activating the sync (which would create a new family) is not
 * allowed until the invitation is accepted or declined; the action leads to the invitation instead.
 */
export function syncActivationTarget(pendingInvite: PendingInviteSummary | null): 'invite' | 'activate' {
  return pendingInvite ? 'invite' : 'activate';
}

/** Route of the acceptance screen for an invitation. */
export function invitePath(ref: InvitationRef): string {
  return 'token' in ref ? '/invite' : `/invite?id=${encodeURIComponent(ref.invitationId)}`;
}

export type InvitationState = 'pending' | 'expired' | 'declined';

export function invitationState(invitation: Pick<PendingInvitation, 'expires_at' | 'declined_at'>, now = Date.now()): InvitationState {
  if (invitation.declined_at) return 'declined';
  return new Date(invitation.expires_at).getTime() <= now ? 'expired' : 'pending';
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export interface InviteEmailCheck {
  normalized: string;
  valid: boolean;
  /** Already a member of the family, or with an open (pending, not expired, not declined) invitation. */
  duplicate: boolean;
  canCreate: boolean;
}

export function checkInviteEmail(
  value: string,
  members: Pick<SharingMember, 'member_email'>[],
  invitations: Pick<PendingInvitation, 'invited_email' | 'expires_at' | 'declined_at'>[],
  now = Date.now(),
): InviteEmailCheck {
  const normalized = normalizeEmail(value);
  const valid = EMAIL_PATTERN.test(normalized);
  const duplicate = valid && (
    members.some(member => normalizeEmail(member.member_email) === normalized) ||
    invitations.some(invitation => invitation.invited_email === normalized && invitationState(invitation, now) === 'pending')
  );
  return { normalized, valid, duplicate, canCreate: valid && !duplicate };
}

/**
 * Error shown under the field. A duplicate is reported at once; an incomplete address only once the field has been
 * left (touched), so the error does not appear while the user is still typing.
 */
export function inviteEmailError(check: InviteEmailCheck, touched: boolean): 'invalid' | 'duplicate' | null {
  if (!check.normalized) return null;
  if (check.duplicate) return 'duplicate';
  if (!check.valid && touched) return 'invalid';
  return null;
}

export const INVITE_EMAIL_ERRORS = {
  invalid: 'Controlla l’indirizzo: sembra incompleto.',
  duplicate: 'Questo indirizzo è già nella famiglia o ha un invito in attesa.',
} as const;

/** States of the acceptance screen (SPEC §4.5), plus 'loading' while the invitation is being read. */
export type AcceptState = 'loading' | 'login' | 'confirm' | 'other-account' | 'invalid' | 'accepted' | 'declined';

export function selectAcceptState(input: {
  authLoading: boolean;
  userEmail: string | null | undefined;
  /** undefined while loading. */
  preview: InvitationPreview | undefined;
  outcome: 'accepted' | 'declined' | null;
}): AcceptState {
  if (input.outcome) return input.outcome;
  if (input.authLoading || !input.preview) return 'loading';
  if (input.preview.status === 'invalid') return 'invalid';
  if (!input.userEmail) return 'login';
  return normalizeEmail(input.userEmail) === normalizeEmail(input.preview.invitedEmail) ? 'confirm' : 'other-account';
}

/* Display helpers */

export function memberName(member: Pick<SharingMember, 'display_name' | 'member_email'>): string {
  return member.display_name?.trim() || member.member_email;
}

/** First name for short sentences ("Rimuovere Laura dalla famiglia?"); the email when there is no name. */
export function memberFirstName(member: Pick<SharingMember, 'display_name' | 'member_email'>): string {
  return member.display_name?.trim().split(/\s+/)[0] || member.member_email;
}

export function initials(name: string | null | undefined, email: string | null | undefined): string {
  const source = name?.trim();
  if (source) return source.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return (email ?? '?').slice(0, 1).toUpperCase();
}

/** "6 dic alle 10:04" */
export function formatInviteDate(value: string): string {
  const date = new Date(value);
  const month = date.toLocaleString('it-IT', { month: 'short' }).replace('.', '');
  const time = date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return `${date.getDate()} ${month} alle ${time}`;
}
