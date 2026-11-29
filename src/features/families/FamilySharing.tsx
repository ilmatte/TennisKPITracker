import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSync } from '../../sync/SyncContextDefinition';
import { supabase } from '../../services/supabase/client';
import { logTechnicalDiagnostic } from '../../services/uiMessages';
import type { FamilyMember } from '../../types';
import {
  copyInvitationLink,
  createInvitation,
  listFamilyMembers,
  listPendingInvitations,
  revokeInvitation,
  revokeMember,
  shareInvitation,
  sharingErrorMessage,
  type CreatedInvitation,
  type PendingInvitation,
} from './familySharingApi';

function formatDate(value: string) {
  return new Date(value).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

/** Members of the remote family and, for its owner, the invitations: create, share, renew and cancel. */
export default function FamilySharing() {
  const { user } = useAuth();
  const { mapping } = useSync();
  const familyId = mapping?.enabled ? mapping.remote_family_id : null;
  const isOwner = mapping?.role === 'owner';
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [invitations, setInvitations] = useState<(PendingInvitation & { expired: boolean })[]>([]);
  const [email, setEmail] = useState('');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [showLink, setShowLink] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!supabase || !familyId || !user || !navigator.onLine) return;
    try {
      const [memberRows, invitationRows] = await Promise.all([
        listFamilyMembers(supabase, familyId),
        isOwner ? listPendingInvitations(supabase, familyId) : Promise.resolve([]),
      ]);
      setMembers(memberRows);
      const now = Date.now();
      setInvitations(invitationRows.map(row => ({ ...row, expired: new Date(row.expires_at).getTime() <= now })));
    } catch (cause) {
      logTechnicalDiagnostic('family-sharing', cause);
      setError(sharingErrorMessage(cause));
    }
  }, [familyId, isOwner, user]);

  useEffect(() => { void reload(); }, [reload]);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (cause) {
      logTechnicalDiagnostic('family-sharing', cause);
      setError(sharingErrorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  function issueInvitation(address: string) {
    return run(async () => {
      if (!supabase || !familyId) return;
      const invitation = await createInvitation(supabase, familyId, address);
      setCreated(invitation);
      setShowLink(false);
      setEmail('');
      await reload();
    });
  }

  async function share() {
    if (!created) return;
    setError(null);
    const outcome = await shareInvitation(created);
    if (outcome === 'shared') setMessage('Link condiviso.');
    else if (outcome === 'copied') setMessage('Link copiato: incollalo in un messaggio per la persona invitata.');
    else if (outcome === 'unavailable') { setShowLink(true); setMessage('Condivisione non disponibile: copia il link qui sotto.'); }
  }

  async function copy() {
    if (!created) return;
    const outcome = await copyInvitationLink(created.link);
    if (outcome === 'copied') setMessage('Link copiato.');
    else { setShowLink(true); setMessage('Copia automatica non disponibile: seleziona il link qui sotto.'); }
  }

  if (!supabase) return null;
  if (!user || !familyId) {
    return (
      <section className="settings-section family-manager">
        <h2>Famiglia</h2>
        <p className="cloud-state">Accedi con Google e attiva la sincronizzazione per condividere i dati con un altro genitore.</p>
      </section>
    );
  }

  const online = navigator.onLine;
  return (
    <section className="settings-section family-manager">
      <h2>Famiglia</h2>
      {error && <p className="family-feedback error" role="alert">{error}</p>}
      {message && <p className="family-feedback" role="status">{message}</p>}
      {!online && <p className="family-feedback">Serve una connessione per gestire membri e inviti.</p>}

      <h3>Membri</h3>
      <div className="family-member-list">
        {members.map(member => (
          <div className="family-member" key={member.user_id}>
            <span>{member.member_email || member.user_id}{member.user_id === user.id ? ' (tu)' : ''}</span>
            <div className="family-row-actions">
              <strong>{member.role === 'owner' ? 'Proprietario' : 'Membro'}</strong>
              {isOwner && member.role !== 'owner' && (
                <button className="danger" disabled={pending || !online} onClick={() => {
                  if (!window.confirm(`Revocare l’accesso di ${member.member_email}? Non vedrà più i dati della famiglia.`)) return;
                  void run(async () => {
                    await revokeMember(supabase!, familyId, member.user_id);
                    setMessage('Accesso revocato.');
                    await reload();
                  });
                }}>Revoca</button>
              )}
            </div>
          </div>
        ))}
      </div>

      {isOwner ? <>
        <form className="family-invite-form" onSubmit={event => { event.preventDefault(); void issueInvitation(email); }}>
          <label>Invita un genitore (email dell’account Google)
            <input type="email" inputMode="email" autoComplete="email" value={email}
              onChange={event => setEmail(event.target.value)} placeholder="nome@gmail.com" required />
          </label>
          <button className="primary wide" disabled={pending || !online || !email.trim()}>Crea invito</button>
        </form>

        {created && <div className="invitation-result">
          <p>Invito per <strong>{created.email}</strong>, valido fino al {formatDate(created.expiresAt)}. Il link si può usare una sola volta e solo con quell’account Google: conservalo ora, non potrà essere mostrato di nuovo.</p>
          <button className="primary wide" onClick={() => void share()}>Condividi link</button>
          <button className="secondary wide" onClick={() => void copy()}>Copia link</button>
          {showLink && <textarea readOnly value={created.link} rows={3} aria-label="Link di invito" onFocus={event => event.currentTarget.select()} />}
        </div>}

        {invitations.length > 0 && <>
          <h3>Inviti in sospeso</h3>
          <div className="family-member-list">
            {invitations.map(invitation => {
              const { expired } = invitation;
              return (
                <div className="family-member" key={invitation.id}>
                  <span>{invitation.invited_email}<br /><small>{expired ? 'Scaduto' : `Scade il ${formatDate(invitation.expires_at)}`}</small></span>
                  <div className="family-row-actions">
                    <button className="secondary" disabled={pending || !online} onClick={() => void issueInvitation(invitation.invited_email)}>Nuovo link</button>
                    <button className="danger" disabled={pending || !online} onClick={() => void run(async () => {
                      await revokeInvitation(supabase!, invitation.id);
                      if (created?.id === invitation.id) setCreated(null);
                      setMessage('Invito annullato.');
                      await reload();
                    })}>Annulla</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>}
      </> : <p className="cloud-state">Solo il proprietario della famiglia può invitare altri membri.</p>}
    </section>
  );
}
