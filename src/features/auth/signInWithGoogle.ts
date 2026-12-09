import { supabase } from '../../services/supabase/client';

/**
 * Google sign-in, same redirect as the profile button. `selectAccount` forces the account chooser, used by
 * "Cambia account" on the invitation screen.
 */
export async function signInWithGoogle(options: { selectAccount?: boolean } = {}): Promise<void> {
  if (!supabase) throw new Error('Tennis Tracker Cloud non è disponibile al momento');
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
      ...(options.selectAccount ? { queryParams: { prompt: 'select_account' } } : {}),
    },
  });
  if (error) throw error;
}

/**
 * Asked before signing out when the changes not yet on the server would be lost with the family's local data.
 */
export function confirmSignOutDiscard(unsynced: number): boolean {
  const changes = unsynced === 1 ? 'C’è 1 modifica non ancora sincronizzata' : `Ci sono ${unsynced} modifiche non ancora sincronizzate`;
  return window.confirm(`${changes}. Uscendo, i dati della famiglia vengono cancellati da questo dispositivo e le modifiche andranno perse. Uscire comunque?`);
}

/** Sign-out only: use useSync().signOut, which also removes the family's local data. */
export async function signOut(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
