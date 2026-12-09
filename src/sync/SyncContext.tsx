import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clearLocalWorkspaceData, db } from '../db/database';
import { useAuth } from '../features/auth/AuthContext';
import { useFamily } from '../features/families/FamilyContextDefinition';
import type { SyncConflict, SyncMapping } from '../types';
import type { SyncResult } from './syncEngine';
import {
  isRecoverableSyncError,
  markSyncFailure,
  recordQueueFailure,
  resolveSyncConflict,
  runSync,
} from './syncEngine';
import { provisionSync, recordOfflineActivation } from './provisioning';
import { createSupabaseSyncRepository } from './supabaseRepository';
import { readSyncMapping, saveSyncMapping, SYNC_STATE_KEY } from './syncState';
import type { ProvisionedSync, SyncRepository } from './contracts';
import { SyncContext, type SyncContextValue } from './SyncContextDefinition';
import { logTechnicalDiagnostic, normalizeUiError } from '../services/uiMessages';
import { supabase } from '../services/supabase/client';
import { leaveFamily as leaveRemoteFamily, listMyInvitations, type InvitationRef } from '../features/families/familySharingApi';
import { readPendingInviteToken } from '../features/families/inviteLink';
import { signOut as signOutOfSupabase } from '../features/auth/signInWithGoogle';
import { clearShareStorage } from '../features/shares/shareStorage';

const EMPTY_CONFLICTS: SyncConflict[] = [];

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine;
}

function makeDisabledState(localFamilyId: string, userId: string): SyncMapping {
  const updated_at = new Date().toISOString();
  return {
    kind: 'mapping',
    local_family_id: localFamilyId,
    remote_family_id: null,
    user_id: userId,
    role: null,
    enabled: false,
    status: 'signed-in-disabled',
    initial_download_started: false,
    initial_download_complete: false,
    initial_download_revision: null,
    initial_download_cursors: {},
    download_revision: 0,
    last_download_completed_at: null,
    last_upload_completed_at: null,
    retry_count: 0,
    next_retry_at: null,
    last_error: null,
    updated_at,
  };
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { activeFamily, acceptInvitation } = useFamily();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const metadata = useLiveQuery(() => db.syncMetadata.get(SYNC_STATE_KEY), []);
  const mapping = metadata?.value.kind === 'mapping' ? metadata.value : null;
  const pendingCount = useLiveQuery(() => activeFamily
    ? db.syncQueue.where('family_id').equals(activeFamily.id).count()
    : Promise.resolve(0), [activeFamily?.id]) ?? 0;
  const storedConflicts = useLiveQuery(async () => activeFamily
    ? db.syncConflicts.where('family_id').equals(activeFamily.id)
      .filter(conflict => conflict.status === 'unresolved').toArray()
    : EMPTY_CONFLICTS, [activeFamily?.id]);
  const conflicts = storedConflicts ?? EMPTY_CONFLICTS;
  const actionRef = useRef<() => Promise<SyncResult | null>>(async () => null);
  const autoSyncRef = useRef<() => void>(() => undefined);
  const previousPendingRef = useRef<number | null>(null);
  const rerunAfterBusyRef = useRef(false);

  const performSync = useCallback(async (explicit: boolean): Promise<SyncResult | null> => {
    if (!activeFamily) {
      if (explicit) setActionError('Lo spazio locale non è ancora pronto.');
      return null;
    }
    if (!user) {
      if (explicit) setActionError('Accedi con Google prima di attivare la sincronizzazione.');
      return null;
    }
    let stored: SyncMapping | null;
    try {
      stored = await readSyncMapping();
    } catch (cause) {
      logTechnicalDiagnostic('sync-state', cause);
      setActionError(normalizeUiError('sync', cause));
      return null;
    }
    if (stored?.enabled && stored.user_id && stored.user_id !== user.id) {
      setActionError('La sincronizzazione è associata a un altro account. Accedi con l’account corretto prima di procedere.');
      return null;
    }
    if (!explicit && (!stored?.enabled || stored.user_id !== user.id)) return null;
    if (!isOnline()) {
      try {
        if (explicit && stored?.enabled && stored.user_id === user.id) {
          await saveSyncMapping({
            ...stored,
            status: 'offline-pending',
            last_error: 'La sincronizzazione è in attesa di connessione.',
            updated_at: new Date().toISOString(),
          });
        } else if (explicit) {
          await recordOfflineActivation(activeFamily, user.id);
        } else if (stored) {
          await saveSyncMapping({
            ...stored,
            status: 'offline-pending',
            last_error: 'Le modifiche locali sono in attesa di connessione.',
            updated_at: new Date().toISOString(),
          });
        }
      } catch (cause) {
        logTechnicalDiagnostic('sync-offline-state', cause);
        setActionError(normalizeUiError('sync', cause));
      }
      return null;
    }
    if (stored?.status === 'needs-attention' && !stored.enabled) {
      setActionError(stored.last_error ?? 'È necessaria una scelta esplicita prima di sincronizzare.');
      return null;
    }

    setBusy(true);
    setActionError(null);
    let activeMapping = stored;
    try {
      const repository: SyncRepository = createSupabaseSyncRepository();
      const authenticatedUserId = await repository.getAuthenticatedUserId();
      if (authenticatedUserId !== user.id) {
        throw new Error(normalizeUiError('auth'));
      }
      let provisioned: ProvisionedSync;
      if (activeMapping?.enabled && activeMapping.user_id === user.id && activeMapping.remote_family_id) {
        const memberships = await repository.getMemberships(user.id);
        if (memberships.length !== 1) {
          throw new Error('Il mapping attivo non è univoco rispetto alle membership remote dell’account.');
        }
        const membership = memberships.find(item => item.family_id === activeMapping?.remote_family_id);
        if (!membership || membership.role !== activeMapping.role) {
          throw new Error('La membership remota è cambiata o non è più disponibile.');
        }
        const family = await repository.getFamily(activeMapping.remote_family_id);
        provisioned = { mapping: activeMapping, family };
      } else {
        const pending = activeMapping?.user_id === user.id && activeMapping.enabled
          ? activeMapping
          : await recordOfflineActivation(activeFamily, user.id);
        pending.status = 'syncing';
        pending.last_error = null;
        pending.updated_at = new Date().toISOString();
        await saveSyncMapping(pending);
        activeMapping = pending;
        const result = await provisionSync(repository, activeFamily, user.id);
        if ('needsAttention' in result) {
          setActionError(result.mapping.last_error);
          return null;
        }
        provisioned = result;
      }

      activeMapping = provisioned.mapping;
      if (provisioned.mapping.local_family_id !== activeFamily.id) {
        throw new Error('Il mapping remoto non corrisponde al workspace locale.');
      }
      const result = await runSync(repository, provisioned.mapping, provisioned.family.sync_revision);
      if (result.conflicts.length) {
        setActionError(`${result.conflicts.length} conflitto/i richiedono una risoluzione esplicita.`);
      } else if (result.rejected) {
        setActionError('Alcune modifiche non sono state inviate: la partita in corso la sta aggiornando un altro utente.');
      }
      return result;
    } catch (cause) {
      logTechnicalDiagnostic('sync', cause);
      const message = normalizeUiError('sync', cause);
      setActionError(message);
      await recordQueueFailure(activeFamily.id, cause);
      if (activeMapping) {
        await markSyncFailure(activeMapping, cause);
      } else if (explicit) {
        const pending = await recordOfflineActivation(activeFamily, user.id);
        pending.status = isRecoverableSyncError(cause) ? 'retryable-error' : 'permanent-error';
        pending.last_error = message;
        pending.retry_count = 1;
        pending.next_retry_at = isRecoverableSyncError(cause)
          ? new Date(Date.now() + 2000).toISOString()
          : null;
        await saveSyncMapping(pending);
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, [activeFamily, user]);

  const activate = useCallback(async () => {
    // Activating with no membership creates an owner family, after which the invitation can no longer be used.
    let pendingInvite = Boolean(readPendingInviteToken());
    if (!pendingInvite && supabase && user && isOnline()) {
      try {
        pendingInvite = (await listMyInvitations(supabase)).length > 0;
      } catch (cause) {
        // create_family refuses accounts with a pending invitation anyway.
        logTechnicalDiagnostic('invitation-lookup', cause);
      }
    }
    if (pendingInvite) {
      setActionError('Hai un invito in sospeso: accettalo prima di attivare la sincronizzazione.');
      return null;
    }
    return performSync(true);
  }, [performSync, user]);
  const syncNow = useCallback(() => performSync(false), [performSync]);

  const acceptInvitationAndSync = useCallback(async (invitation: InvitationRef): Promise<'needs-attention' | 'synced' | 'pending'> => {
    // TODO(SPEC §7.1, open point): what happens to the invited person's local data when accepting (merged or kept
    // separate) is still to be decided with product and backend. Today provisioning stops with 'needs-attention' when
    // independent local data exists.
    // TODO(SPEC §7.2, open point): an invited account already in another family is refused by the backend
    // ("already owns a family" / "A family member cannot..."); whether to block it or ask to leave first is undecided.
    const acceptedFamilyId = await acceptInvitation(invitation);
    // A mapping left from a family this device used before (e.g. one deleted to accept the invitation) would block
    // the provisioning: start from a disabled state so the accepted family is mapped instead.
    const previous = await readSyncMapping();
    if (activeFamily && user && previous?.remote_family_id && previous.remote_family_id !== acceptedFamilyId) {
      await saveSyncMapping(makeDisabledState(activeFamily.id, user.id));
    }
    setActionError(null);
    await performSync(true);
    const current = await readSyncMapping();
    if (current?.remote_family_id && current.remote_family_id !== acceptedFamilyId) {
      throw new Error('L’invito è stato accettato, ma il mapping punta a una famiglia diversa. La sincronizzazione è sospesa.');
    }
    if (current?.status === 'needs-attention') return 'needs-attention';
    return current?.status === 'synced' ? 'synced' : 'pending';
  }, [acceptInvitation, performSync, activeFamily, user]);

  const leaveFamily = useCallback(async () => {
    if (!supabase || !user || !activeFamily || !isOnline()) {
      throw new Error('Accedi e connettiti a internet per lasciare la famiglia.');
    }
    const stored = await readSyncMapping();
    if (!stored?.remote_family_id || stored.role !== 'member') {
      throw new Error('Solo un collaboratore può lasciare la famiglia.');
    }
    await leaveRemoteFamily(supabase, stored.remote_family_id);
    // No link to the family is left on this device: its data, queue, conflicts and sync state are removed and the
    // sync is switched off, so nothing is sent to Supabase any more.
    await clearLocalWorkspaceData(activeFamily.id);
    await saveSyncMapping(makeDisabledState(activeFamily.id, user.id));
    setActionError(null);
  }, [activeFamily, user]);

  const signOutAccount = useCallback(async (confirmDiscard: (unsynced: number) => boolean): Promise<boolean> => {
    const stored = await readSyncMapping();
    // Data downloaded from (or sent to) a family must not stay on the device for whoever uses it next. A workspace
    // that was never linked to a family holds only this device's own local data, which stays.
    const linkedFamily = stored?.remote_family_id ? activeFamily : null;
    if (linkedFamily) {
      // Last chance to send the pending changes, so that they are not lost with the local data.
      if (stored?.enabled && stored.user_id === user?.id && isOnline()) {
        try { await performSync(false); } catch (cause) { logTechnicalDiagnostic('sync-before-sign-out', cause); }
      }
      const pending = await db.syncQueue.where('family_id').equals(linkedFamily.id).count();
      const openConflicts = await db.syncConflicts.where('family_id').equals(linkedFamily.id)
        .filter(conflict => conflict.status === 'unresolved').count();
      if (pending + openConflicts > 0 && !confirmDiscard(pending + openConflicts)) return false;
    }
    await signOutOfSupabase();
    // Links of the account's shares (kept to copy them again) never stay for whoever uses the device next.
    clearShareStorage();
    if (linkedFamily) await clearLocalWorkspaceData(linkedFamily.id);
    return true;
  }, [activeFamily, user, performSync]);

  const resolveConflictAction = useCallback(async (id: string, choice: 'local' | 'remote') => {
    await resolveSyncConflict(id, choice);
    setActionError(null);
    const stored = await readSyncMapping();
    if (stored?.enabled) {
      await saveSyncMapping({
        ...stored,
        status: 'offline-pending',
        updated_at: new Date().toISOString(),
      });
      await performSync(false);
    }
  }, [performSync]);

  useEffect(() => {
    actionRef.current = syncNow;
    autoSyncRef.current = () => {
      if (busy) {
        rerunAfterBusyRef.current = true;
        return;
      }
      if (!mapping?.enabled || mapping.user_id !== user?.id || mapping.status === 'permanent-error') return;
      const nextRetry = mapping.next_retry_at ? Date.parse(mapping.next_retry_at) : 0;
      if (!nextRetry || nextRetry <= Date.now()) void actionRef.current();
    };
  }, [syncNow, busy, mapping, user?.id]);
  useEffect(() => {
    if (activeFamily && user && !mapping) {
      void db.syncMetadata.put({
        key: SYNC_STATE_KEY,
        value: makeDisabledState(activeFamily.id, user.id),
        updated_at: new Date().toISOString(),
      });
    }
  }, [activeFamily, user, mapping]);

  useEffect(() => {
    if (mapping?.enabled && mapping.user_id === user?.id && isOnline()) {
      const nextRetry = mapping.next_retry_at ? Date.parse(mapping.next_retry_at) : 0;
      if (!nextRetry || nextRetry <= Date.now()) autoSyncRef.current();
    }
  }, [mapping?.enabled, mapping?.user_id, mapping?.next_retry_at, user?.id]);

  useEffect(() => {
    if (mapping?.enabled && mapping.status === 'retryable-error' && mapping.next_retry_at) {
      const delay = Math.max(0, Date.parse(mapping.next_retry_at) - Date.now());
      const retryTimer = window.setTimeout(() => autoSyncRef.current(), delay);
      return () => window.clearTimeout(retryTimer);
    }
  }, [mapping?.enabled, mapping?.status, mapping?.next_retry_at]);

  useEffect(() => {
    const previous = previousPendingRef.current;
    previousPendingRef.current = pendingCount;
    if (previous !== null && pendingCount > previous &&
      mapping?.enabled && mapping.user_id === user?.id && isOnline()) {
      const timer = window.setTimeout(() => autoSyncRef.current(), 300);
      return () => window.clearTimeout(timer);
    }
  }, [pendingCount, mapping?.enabled, mapping?.user_id, user?.id]);

  useEffect(() => {
    if (!busy && rerunAfterBusyRef.current) {
      rerunAfterBusyRef.current = false;
      const timer = window.setTimeout(() => autoSyncRef.current(), 150);
      return () => window.clearTimeout(timer);
    }
  }, [busy]);

  // Realtime: every write on the server bumps families.sync_revision, so an update of the family row means there is
  // something to pull (e.g. the points of a match followed read-only). Debounced, and skipped while a sync runs.
  const realtimeFamilyId = mapping?.enabled && mapping.user_id === user?.id ? mapping.remote_family_id : null;
  useEffect(() => {
    const client = supabase;
    if (!client || !realtimeFamilyId) return;
    let timer: number | undefined;
    const channel = client.channel(`family-sync:${realtimeFamilyId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'families', filter: `id=eq.${realtimeFamilyId}` }, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { if (isOnline()) autoSyncRef.current(); }, 250);
      })
      .subscribe();
    return () => {
      window.clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [realtimeFamilyId]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'visible' && isOnline()) autoSyncRef.current();
    };
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    return () => {
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
    };
  }, []);

  const effectiveMapping = useMemo(() => mapping?.enabled && mapping.user_id !== user?.id
    ? { ...mapping, status: 'needs-attention' as const }
    : mapping, [mapping, user?.id]);
  const status = busy
    ? 'syncing'
    : effectiveMapping?.status === 'needs-attention'
      ? 'needs-attention'
      : effectiveMapping?.enabled && pendingCount > 0
        ? 'offline-pending'
        : effectiveMapping?.status ?? (user ? 'signed-in-disabled' : 'local-only');
  const value = useMemo<SyncContextValue>(() => ({
    mapping: effectiveMapping,
    status,
    busy,
    error: actionError ?? effectiveMapping?.last_error ?? null,
    conflicts,
    activate,
    syncNow,
    acceptInvitationAndSync,
    leaveFamily,
    signOut: signOutAccount,
    resolveConflict: resolveConflictAction,
  }), [
    effectiveMapping, status, busy, actionError, conflicts, activate, syncNow,
    acceptInvitationAndSync, leaveFamily, signOutAccount, resolveConflictAction,
  ]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
