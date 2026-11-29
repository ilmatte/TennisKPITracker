import type { SupabaseClient } from '@supabase/supabase-js';
import type { FamilyMember, UUID } from '../../types';

/** Remote operations of the owner's sharing panel. All of them need a signed-in user and a connection. */

export interface PendingInvitation {
  id: UUID;
  invited_email: string;
  expires_at: string;
  created_at: string;
}

export interface CreatedInvitation {
  id: UUID;
  email: string;
  link: string;
  expiresAt: string;
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'unavailable';

/** An invitation addressed to the signed-in account. */
export interface MyInvitation {
  id: UUID;
  family_id: UUID;
  family_name: string;
  invited_by_email: string | null;
  expires_at: string;
}

/** How an invitation is accepted: the token of the link, or the id of an invitation addressed to the account. */
export type InvitationRef = { token: string } | { invitationId: UUID };

export async function listMyInvitations(client: SupabaseClient): Promise<MyInvitation[]> {
  const { data, error } = await client.rpc('list_my_family_invitations');
  if (error) throw error;
  return (data ?? []) as MyInvitation[];
}

/** Accepts the invitation and returns the id of the family joined. */
export async function acceptInvitationRef(client: SupabaseClient, invitation: InvitationRef): Promise<UUID> {
  const { data, error } = 'token' in invitation
    ? await client.rpc('accept_family_invitation', { _token: invitation.token.trim() })
    : await client.rpc('accept_family_invitation_by_id', { _invitation_id: invitation.invitationId });
  if (error) throw error;
  if (typeof data !== 'string') throw new Error('La RPC di accettazione invito ha restituito una famiglia non valida.');
  return data;
}

/** Link opened by the invited person: the token travels in the hash, so it never reaches a server log. */
export function buildInvitationLink(token: string, origin = window.location.origin, basePath = import.meta.env.BASE_URL): string {
  const url = new URL(basePath || '/', origin);
  url.hash = `invite=${encodeURIComponent(token)}`;
  return url.toString();
}

export async function listFamilyMembers(client: SupabaseClient, familyId: UUID): Promise<FamilyMember[]> {
  const { data, error } = await client
    .from('family_members')
    .select('family_id,user_id,member_email,role,created_at')
    .eq('family_id', familyId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as FamilyMember[];
}

export async function listPendingInvitations(client: SupabaseClient, familyId: UUID): Promise<PendingInvitation[]> {
  const { data, error } = await client.rpc('list_family_invitations', { _family_id: familyId });
  if (error) throw error;
  return (data ?? []) as PendingInvitation[];
}

export async function createInvitation(client: SupabaseClient, familyId: UUID, email: string): Promise<CreatedInvitation> {
  const normalized = email.trim().toLowerCase();
  const { data, error } = await client.rpc('create_family_invitation', {
    _id: crypto.randomUUID(),
    _family_id: familyId,
    _invited_email: normalized,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { invitation_id?: string; token?: string; expires_at?: string } | null;
  if (!row?.invitation_id || !row.token || !row.expires_at) {
    throw new Error('Il server non ha restituito un invito valido.');
  }
  return { id: row.invitation_id, email: normalized, link: buildInvitationLink(row.token), expiresAt: row.expires_at };
}

export async function revokeInvitation(client: SupabaseClient, invitationId: UUID): Promise<void> {
  const { error } = await client.rpc('revoke_family_invitation', { _invitation_id: invitationId });
  if (error) throw error;
}

export async function revokeMember(client: SupabaseClient, familyId: UUID, userId: UUID): Promise<void> {
  const { error } = await client.rpc('revoke_family_member', { _family_id: familyId, _user_id: userId });
  if (error) throw error;
}

/**
 * Opens the native share sheet (WhatsApp, Mail, Messages…) or, where it is not available, copies the link.
 * Must be called directly from a click: browsers allow navigator.share only during a user gesture.
 */
export async function shareInvitation(invitation: CreatedInvitation): Promise<ShareOutcome> {
  const text = `Ti invito a condividere i dati di Tennis KPI Tracker. Apri il link e accedi con l’account Google ${invitation.email}:`;
  const shareData: ShareData = { title: 'Invito a Tennis KPI Tracker', text, url: invitation.link };
  if (typeof navigator.share === 'function' && (typeof navigator.canShare !== 'function' || navigator.canShare(shareData))) {
    try {
      await navigator.share(shareData);
      return 'shared';
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return 'cancelled';
      // NotAllowedError or an unsupported target: fall back to the clipboard.
    }
  }
  return copyInvitationLink(invitation.link);
}

export async function copyInvitationLink(link: string): Promise<'copied' | 'unavailable'> {
  try {
    await navigator.clipboard.writeText(link);
    return 'copied';
  } catch {
    return 'unavailable';
  }
}

/** Italian message for the errors raised by the sharing RPCs; anything else gets a generic text. */
export function sharingErrorMessage(cause: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Nessuna connessione: riprova quando sei online.';
  const message = cause && typeof cause === 'object' && typeof (cause as { message?: unknown }).message === 'string'
    ? (cause as { message: string }).message
    : '';
  if (/already belongs to the family/i.test(message)) return 'Questa email fa già parte della famiglia.';
  if (/valid email/i.test(message)) return 'Indirizzo email non valido.';
  if (/Only the family owner/i.test(message)) return 'Solo il proprietario della famiglia può gestire inviti e membri.';
  if (/Invitation not found/i.test(message)) return 'L’invito non esiste più: potrebbe essere già stato accettato o annullato.';
  if (/Family member not found/i.test(message)) return 'Il membro non fa più parte della famiglia.';
  if (/list_family_invitations|list_my_family_invitations|revoke_family_invitation|Could not find the function/i.test(message)) {
    return 'Il database non è aggiornato: esegui la migration degli inviti su Supabase.';
  }
  return 'Operazione non riuscita. Riprova.';
}
