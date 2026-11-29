import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSync } from '../../sync/SyncContextDefinition';
import { supabase } from '../../services/supabase/client';
import { logTechnicalDiagnostic, normalizeUiError } from '../../services/uiMessages';
import { listMyInvitations, sharingErrorMessage, type MyInvitation } from './familySharingApi';
import './FamilyManager.css';

/**
 * Invitations addressed to the signed-in Google account. An app installed on the home screen never receives the
 * invitation link, so this is how the invited person finds and accepts it.
 */
export default function MyInvitations() {
  const { user } = useAuth();
  const { acceptInvitationAndSync } = useSync();
  const [invitations, setInvitations] = useState<MyInvitation[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!supabase || !user || !navigator.onLine) {
      setInvitations([]);
      return;
    }
    try {
      setInvitations(await listMyInvitations(supabase));
    } catch (cause) {
      // Shown rather than hidden: a silent failure looks exactly like "no invitations".
      logTechnicalDiagnostic('invitation-lookup', cause);
      setError(`Impossibile verificare gli inviti. ${sharingErrorMessage(cause)}`);
    }
  }, [user]);

  useEffect(() => { void reload(); }, [reload]);

  async function accept(invitation: MyInvitation) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const status = await acceptInvitationAndSync({ invitationId: invitation.id });
      setMessage(status === 'needs-attention'
        ? 'Invito accettato. Sono presenti dati locali indipendenti: la sincronizzazione è sospesa in attesa di una scelta esplicita.'
        : status === 'synced'
          ? 'Invito accettato: i dati della famiglia sono disponibili su questo dispositivo.'
          : 'Invito accettato. Il download iniziale è in attesa di connessione o di un nuovo tentativo.');
    } catch (cause) {
      logTechnicalDiagnostic('invitation', cause);
      setError(normalizeUiError('invitation', cause));
    } finally {
      setPending(false);
      await reload();
    }
  }

  if (!invitations.length && !message && !error) return null;
  return (
    <section className="stg-card stg-panel family-manager">
      <h2>Inviti per te</h2>
      {error && <p className="family-feedback error" role="alert">{error}</p>}
      {message && <p className="family-feedback" role="status">{message}</p>}
      <div className="family-member-list">
        {invitations.map(invitation => (
          <div className="family-member" key={invitation.id}>
            <span>
              {invitation.family_name}
              {invitation.invited_by_email && <><br /><small>da {invitation.invited_by_email}</small></>}
            </span>
            <div className="family-row-actions">
              <button className="primary" disabled={pending || !navigator.onLine} onClick={() => void accept(invitation)}>
                {pending ? 'Attendi…' : 'Accetta'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
