import type { SupabaseClient } from '@supabase/supabase-js';
import type { UUID } from '../../types';
import { buildEmailShareLink, buildPublicShareLink } from './shareState';
import type { CreatedShare, ShareDraft, ShareMode, ShareRow, SharedPayload, SharedResult, SharedWithMeRow } from './types';

/** Remote operations of the read-only shares. Every read of shared data goes through a SECURITY DEFINER function. */

export async function createShare(client: SupabaseClient, input: {
  familyId: UUID;
  draft: ShareDraft;
  mode: ShareMode;
  email?: string | null;
  expiresAt: string | null;
}): Promise<CreatedShare> {
  const email = input.mode === 'email' ? (input.email ?? '').trim().toLowerCase() : null;
  const { data, error } = await client.rpc('create_share', {
    _family_id: input.familyId,
    _resource_type: input.draft.resourceType,
    _mode: input.mode,
    _player_id: input.draft.playerId,
    _match_ids: input.draft.matchIds,
    _ref_match_ids: input.draft.refMatchIds,
    _filters: input.draft.filters,
    _recipient_email: email,
    _expires_at: input.expiresAt,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { share_id?: string; share_token?: string | null; share_expires_at?: string | null } | null;
  if (!row?.share_id || (input.mode === 'link' && !row.share_token)) throw new Error('Il server non ha restituito una condivisione valida.');
  return {
    id: row.share_id,
    mode: input.mode,
    link: input.mode === 'link' ? buildPublicShareLink(row.share_token!) : buildEmailShareLink(row.share_id),
    email,
    expiresAt: row.share_expires_at ?? null,
  };
}

export async function revokeShare(client: SupabaseClient, shareId: UUID): Promise<void> {
  const { error } = await client.rpc('revoke_share', { _share_id: shareId });
  if (error) throw error;
}

export async function listShares(client: SupabaseClient, familyId: UUID): Promise<ShareRow[]> {
  const { data, error } = await client.rpc('list_shares', { _family_id: familyId });
  if (error) throw error;
  return (data ?? []) as ShareRow[];
}

export async function canCreateShares(client: SupabaseClient, familyId: UUID): Promise<boolean> {
  const { data, error } = await client.rpc('can_create_shares', { _family_id: familyId });
  if (error) throw error;
  return data === true;
}

/** Collaboratori the family owner allowed to create shares. */
export async function listSharePermissions(client: SupabaseClient, familyId: UUID): Promise<UUID[]> {
  const { data, error } = await client.from('share_permissions').select('user_id').eq('family_id', familyId);
  if (error) throw error;
  return ((data ?? []) as { user_id: UUID }[]).map(row => row.user_id);
}

export async function setSharePermission(client: SupabaseClient, familyId: UUID, userId: UUID, allowed: boolean): Promise<void> {
  const { error } = await client.rpc('set_share_permission', { _family_id: familyId, _user_id: userId, _allowed: allowed });
  if (error) throw error;
}

export async function listSharedWithMe(client: SupabaseClient): Promise<SharedWithMeRow[]> {
  const { data, error } = await client.rpc('list_shared_with_me');
  if (error) throw error;
  return (data ?? []) as SharedWithMeRow[];
}

const STATUSES = new Set(['expired', 'revoked', 'invalid', 'rate_limited', 'forbidden']);

/** Reads the answer of get_shared_resource_by_token / get_shared_resource_for_me. */
export function parseSharedResult(data: unknown): SharedResult {
  const value = (data && typeof data === 'object' ? data : {}) as Partial<SharedPayload> & { status?: string };
  if (value.status === 'active' && value.share_id && value.params && Array.isArray(value.matches) && Array.isArray(value.points)) {
    return {
      status: 'active',
      payload: {
        share_id: value.share_id,
        resource_type: value.resource_type!,
        params: value.params,
        expires_at: value.expires_at ?? null,
        shared_by: value.shared_by ?? null,
        player: value.player ?? null,
        matches: value.matches,
        points: value.points,
        tournaments: value.tournaments ?? [],
        thresholds: value.thresholds ?? [],
      },
    };
  }
  return { status: STATUSES.has(value.status ?? '') ? value.status as Exclude<SharedResult['status'], 'active'> : 'invalid' };
}

/** Public link: works signed in or not. */
export async function getSharedByToken(client: SupabaseClient, token: string): Promise<SharedResult> {
  const trimmed = token.trim();
  if (!/^[0-9a-f]{64}$/.test(trimmed)) return { status: 'invalid' };
  const { data, error } = await client.rpc('get_shared_resource_by_token', { _token: trimmed });
  if (error) throw error;
  return parseSharedResult(data);
}

/** Email share: the signed-in account must be the recipient. */
export async function getSharedForMe(client: SupabaseClient, shareId: UUID): Promise<SharedResult> {
  const { data, error } = await client.rpc('get_shared_resource_for_me', { _share_id: shareId });
  if (error) throw error;
  return parseSharedResult(data);
}

/** Italian message for the errors of the share functions. */
export function shareErrorMessage(cause: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Nessuna connessione: riprova quando sei online.';
  const message = cause && typeof cause === 'object' && typeof (cause as { message?: unknown }).message === 'string'
    ? (cause as { message: string }).message
    : '';
  if (/Not allowed to create shares/i.test(message)) return 'Non hai il permesso di condividere: chiedilo al proprietario della famiglia.';
  if (/Shared matches not found|Shared player not found/i.test(message)) {
    return 'I dati non sono ancora sul server: attendi la fine della sincronizzazione e riprova.';
  }
  if (/valid email/i.test(message)) return 'Indirizzo email non valido.';
  if (/own email/i.test(message)) return 'Non puoi condividere con la tua stessa email.';
  if (/Invalid share expiry/i.test(message)) return 'Scadenza non valida: scegli una data entro un anno.';
  if (/Too many active shares/i.test(message)) return 'Hai troppe condivisioni attive: revocane qualcuna e riprova.';
  if (/Share not found/i.test(message)) return 'La condivisione non esiste più.';
  if (/share permissions|Family member not found/i.test(message)) return 'Solo il proprietario della famiglia può cambiare i permessi.';
  if (/create_share|list_shares|revoke_share|share_permissions|shared_resource|shared_with_me|Could not find the function/i.test(message)) {
    return 'Il database non è aggiornato: esegui la migration delle condivisioni su Supabase.';
  }
  return 'Operazione non riuscita. Riprova.';
}
