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

export async function signOut(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
