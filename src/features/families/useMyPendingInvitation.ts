import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../../services/supabase/client';
import { logTechnicalDiagnostic } from '../../services/uiMessages';
import { getInvitationPreview, listMyInvitations, sharingErrorMessage } from './familySharingApi';
import { readPendingInviteToken } from './inviteLink';
import { normalizeEmail, type PendingInviteSummary } from './sharingState';

/**
 * The valid invitation addressed to the signed-in account, if any: first the one of an opened link (when it is for
 * this account), then the ones found by email. Only looked up while `enabled` (sync off), online and signed in.
 */
export function useMyPendingInvitation(enabled: boolean) {
  const { user } = useAuth();
  const [invite, setInvite] = useState<PendingInviteSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled || !supabase || !user?.email || !navigator.onLine) {
      setInvite(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const token = readPendingInviteToken();
      if (token) {
        const preview = await getInvitationPreview(supabase, token);
        if (preview.status === 'valid' && normalizeEmail(preview.invitedEmail) === normalizeEmail(user.email)) {
          setInvite({ ref: { token }, ownerName: preview.ownerName, ownerEmail: preview.ownerEmail, expiresAt: preview.expiresAt });
          return;
        }
      }
      const [first] = await listMyInvitations(supabase);
      setInvite(first
        ? { ref: { invitationId: first.id }, ownerName: first.invited_by_name ?? null, ownerEmail: first.invited_by_email, expiresAt: first.expires_at }
        : null);
    } catch (cause) {
      // Shown rather than hidden: a silent failure looks exactly like "no invitations".
      logTechnicalDiagnostic('invitation-lookup', cause);
      setError(`Impossibile verificare gli inviti. ${sharingErrorMessage(cause)}`);
      setInvite(null);
    } finally {
      setLoading(false);
    }
  }, [enabled, user?.email]);

  useEffect(() => { void reload(); }, [reload]);

  return { invite, loading, error, reload };
}
