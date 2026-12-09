import { useCallback, useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../../services/supabase/client';
import { logTechnicalDiagnostic } from '../../services/uiMessages';
import { useAuth } from '../auth/AuthContext';
import { useSync } from '../../sync/SyncContextDefinition';
import { canCreateShares, listSharedWithMe } from './sharesApi';
import type { SharedWithMeRow } from './types';

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export type ShareCapability =
  /** Supabase is not configured: the Condividi button is not shown. */
  | { status: 'hidden' }
  | { status: 'checking' }
  | { status: 'ready'; familyId: string }
  | { status: 'unavailable'; reason: string };

/** Whether the signed-in account can share from this device: signed in, sync active, online, and family owner or
 *  Collaboratore authorized by the owner. The reason is shown in the share sheet when it cannot. */
export function useShareCapability(): ShareCapability {
  const { user } = useAuth();
  const { mapping } = useSync();
  const online = useOnline();
  const familyId = mapping?.enabled && mapping.user_id === user?.id ? mapping.remote_family_id : null;
  const role = familyId ? mapping?.role : null;
  const [allowed, setAllowed] = useState<{ familyId: string; userId: string; value: boolean } | null>(null);

  useEffect(() => {
    if (!supabase || !familyId || !user || role === 'owner' || !online) return;
    let cancelled = false;
    void canCreateShares(supabase, familyId).then(
      value => { if (!cancelled) setAllowed({ familyId, userId: user.id, value }); },
      cause => {
        logTechnicalDiagnostic('share-permission', cause);
        if (!cancelled) setAllowed({ familyId, userId: user.id, value: false });
      },
    );
    return () => { cancelled = true; };
  }, [familyId, user, role, online]);

  if (!isSupabaseConfigured) return { status: 'hidden' };
  if (!user) return { status: 'unavailable', reason: 'Accedi con Google e attiva la sincronizzazione in Impostazioni per condividere.' };
  if (!familyId) return { status: 'unavailable', reason: 'Attiva la sincronizzazione in Impostazioni: si condividono solo i dati già sul server.' };
  if (!online) return { status: 'unavailable', reason: 'Serve una connessione per condividere.' };
  if (role === 'owner') return { status: 'ready', familyId };
  if (!allowed || allowed.familyId !== familyId || allowed.userId !== user.id) return { status: 'checking' };
  return allowed.value
    ? { status: 'ready', familyId }
    : { status: 'unavailable', reason: 'Il proprietario della famiglia non ti ha autorizzato a condividere. Può farlo da Impostazioni › Condivisioni.' };
}

/** Shares addressed to the signed-in account; undefined while loading (or without an account). */
export function useSharedWithMe(): { rows: SharedWithMeRow[] | undefined; error: boolean; reload: () => Promise<void> } {
  const { user } = useAuth();
  const online = useOnline();
  const [state, setState] = useState<{ userId: string; rows: SharedWithMeRow[] | undefined; error: boolean } | null>(null);

  const reload = useCallback(async () => {
    if (!supabase || !user || !navigator.onLine) return;
    try {
      const rows = await listSharedWithMe(supabase);
      setState({ userId: user.id, rows, error: false });
    } catch (cause) {
      logTechnicalDiagnostic('shared-with-me', cause);
      setState(current => ({ userId: user.id, rows: current?.userId === user.id ? current.rows : undefined, error: true }));
    }
  }, [user]);

  useEffect(() => { void reload(); }, [reload, online]);

  const current = state && state.userId === user?.id ? state : null;
  return { rows: current?.rows, error: current?.error ?? false, reload };
}
