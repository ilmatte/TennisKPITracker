import './Sharing.css';
import './BrandBar.css';
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { confirmSignOutDiscard, signInWithGoogle } from '../features/auth/signInWithGoogle';
import { useSync } from '../sync/SyncContextDefinition';
import { supabase } from '../services/supabase/client';
import { logTechnicalDiagnostic, normalizeUiError } from '../services/uiMessages';
import {
  declineInvitation,
  getInvitationPreview,
  listMyInvitations,
  sharingErrorMessage,
  type InvitationPreview,
  type InvitationRef,
} from '../features/families/familySharingApi';
import { clearPendingInviteToken, readPendingInviteToken } from '../features/families/inviteLink';
import { formatInviteDate, initials, selectAcceptState } from '../features/families/sharingState';
import settingsBackground from '../assets/background-settings.png';
import tennisLogo from '../assets/logo.svg';
import { CheckIcon, ClockIcon, CloseIcon, LeaveIcon, PeopleIcon, SyncIcon, UserIcon, WarningIcon } from './sharingIcons';

const INVALID: InvitationPreview = { status: 'invalid' };

/**
 * Full-screen invitation acceptance (SPEC §4.5), without tab bar. Reached from the invitation link (token kept in the
 * session, so it survives the Google sign-in) or from the "INVITO IN ATTESA" card (`?id=`).
 */
export function InviteAcceptance() {
  const { user, loading: authLoading } = useAuth();
  const { acceptInvitationAndSync, signOut } = useSync();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const invitationId = params.get('id');
  const [token] = useState(() => readPendingInviteToken());
  const ref: InvitationRef | null = invitationId ? { invitationId } : token ? { token } : null;
  const [preview, setPreview] = useState<InvitationPreview | undefined>(undefined);
  const [outcome, setOutcome] = useState<'accepted' | 'declined' | null>(null);
  const [needsAttention, setNeedsAttention] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userEmail = user?.email ?? null;

  useEffect(() => {
    let active = true;
    const done = (value: InvitationPreview) => { if (active) setPreview(value); };
    const fail = (cause: unknown) => {
      logTechnicalDiagnostic('invitation-preview', cause);
      if (active) setError(sharingErrorMessage(cause));
    };
    if (!invitationId && !token) {
      done(INVALID);
    } else if (!supabase) {
      // Reported below, during render.
    } else if (token && !invitationId) {
      getInvitationPreview(supabase, token).then(done, fail);
    } else if (!authLoading) {
      // From the in-app card: the invitation is one of those addressed to the signed-in account.
      if (!userEmail) done(INVALID);
      else listMyInvitations(supabase).then(rows => {
        const row = rows.find(item => item.id === invitationId);
        done(row
          ? { status: 'valid', invitationId: row.id, invitedEmail: userEmail, expiresAt: row.expires_at, ownerName: row.invited_by_name ?? null, ownerEmail: row.invited_by_email }
          : INVALID);
      }, fail);
    }
    return () => { active = false; };
  }, [invitationId, token, authLoading, userEmail]);

  const shownError = error ?? (supabase ? null : 'Tennis Tracker Cloud non è disponibile al momento');
  const state = selectAcceptState({ authLoading, userEmail, preview, outcome });
  const valid = preview?.status === 'valid' ? preview : null;
  const owner = valid?.ownerName || valid?.ownerEmail || '';

  function close() {
    clearPendingInviteToken();
    navigate(invitationId ? '/settings/sharing' : '/', { replace: true });
  }

  async function login(selectAccount = false) {
    setError(null);
    try {
      // Switching account removes the current family's data from the device, like any other sign-out.
      if (selectAccount && !await signOut(confirmSignOutDiscard)) return;
      await signInWithGoogle({ selectAccount });
    } catch (cause) {
      logTechnicalDiagnostic('oauth-sign-in', cause);
      setError(normalizeUiError('auth', cause));
    }
  }

  async function act(kind: 'accept' | 'decline') {
    if (!ref || !supabase) return;
    setPending(true);
    setError(null);
    try {
      if (kind === 'accept') {
        // The sync starts by itself once the invitation is accepted.
        const status = await acceptInvitationAndSync(ref);
        setNeedsAttention(status === 'needs-attention');
        setOutcome('accepted');
      } else {
        await declineInvitation(supabase, ref);
        setOutcome('declined');
      }
      clearPendingInviteToken();
    } catch (cause) {
      logTechnicalDiagnostic('invitation', cause);
      const message = cause && typeof cause === 'object' ? String((cause as { message?: unknown }).message ?? '') : '';
      if (/invalid, expired, or already used/i.test(message)) setPreview(INVALID);
      else setError(normalizeUiError('invitation', cause));
    } finally {
      setPending(false);
    }
  }

  const ownerAvatar = <div className="shr-avatar owner" aria-hidden="true">{initials(valid?.ownerName, valid?.ownerEmail)}</div>;
  const header = <div className="inv-head">{ownerAvatar}<div className="shr-member-text">
    <div className="inv-eyebrow">INVITO ALLA FAMIGLIA</div>
    <h1 className="inv-lead">{owner} ti invita a condividere i dati</h1>
  </div></div>;

  return <div className="inv-page" style={{ '--shr-bg': `url(${settingsBackground})` } as CSSProperties}>
    <div className="brand-bar-logo shadow" style={{ zIndex: 2 }}>
      <img src={tennisLogo} alt="" />
      <div>Tennis<br />KPI Tracker</div>
    </div>
    <button className="inv-close" onClick={close} aria-label="Chiudi"><CloseIcon /></button>

    {shownError && <p className="shr-feedback error" role="alert" style={{ position: 'relative', zIndex: 1, marginBottom: 14 }}>{shownError}</p>}

    {state === 'loading' && <section className="inv-card" aria-busy="true"><p>Attendi…</p></section>}

    {state === 'login' && valid && <section className="inv-card">
      {header}
      <p>Entrando nella famiglia di {owner} vedrete e aggiornerete insieme gli stessi giocatori, partite, club e tornei.</p>
      <div className="inv-facts">
        <div><span>Per</span><strong>{valid.invitedEmail}</strong></div>
        <div><span>Scade</span><strong>{formatInviteDate(valid.expiresAt)}</strong></div>
      </div>
      <button className="shr-cta" onClick={() => void login()} disabled={!supabase}><UserIcon />Accedi con Google</button>
      <div className="inv-hint center">Usa l’account <strong>{valid.invitedEmail}</strong>: l’invito vale solo per quello.</div>
    </section>}

    {state === 'confirm' && valid && <section className="inv-card">
      {header}
      <div className="inv-signed"><CheckIcon /><span>Accesso come <strong>{userEmail}</strong></span></div>
      <div className="inv-points">
        <div><i><PeopleIcon size={18} color="#17488F" width={2.1} /></i><span>Vedrai e aggiornerai gli stessi giocatori e partite di {owner}.</span></div>
        <div><i><SyncIcon size={18} color="#17488F" width={2.1} /></i><span>Ogni modifica si sincronizza sui dispositivi di tutta la famiglia.</span></div>
        <div><i><LeaveIcon size={18} color="#17488F" width={2.1} /></i><span>Puoi uscire quando vuoi da Impostazioni › Condivisioni.</span></div>
      </div>
      <div className="inv-actions">
        <button className="shr-cta" onClick={() => void act('accept')} disabled={pending}>{pending ? 'Attendi…' : 'Accetta invito'}</button>
        <button className="shr-text-button" onClick={() => void act('decline')} disabled={pending}>Rifiuta</button>
      </div>
    </section>}

    {state === 'other-account' && valid && <section className="inv-card">
      <span className="inv-status-icon amber" aria-hidden="true"><WarningIcon /></span>
      <div>
        <h1>Questo invito è per un altro account</h1>
        <p>{owner} ha invitato <strong>{valid.invitedEmail}</strong>, ma hai effettuato l’accesso come <strong>{userEmail}</strong>.</p>
      </div>
      <div className="inv-actions">
        <button className="shr-cta" onClick={() => void login(true)}><UserIcon />Cambia account</button>
        <button className="shr-text-button" onClick={close}>Non ora</button>
      </div>
      <div className="inv-hint">Vuoi usare questo account? Chiedi a {owner} un nuovo invito per {userEmail}.</div>
    </section>}

    {state === 'invalid' && <section className="inv-card">
      <span className="inv-status-icon blue" aria-hidden="true"><ClockIcon size={26} color="currentColor" /></span>
      <div>
        <h1>Questo link non è più valido</h1>
        <p>È scaduto, è stato annullato oppure è stato generato un link più recente.</p>
      </div>
      <button className="shr-cta" onClick={close}>Ho capito</button>
    </section>}

    {state === 'accepted' && <section className="inv-card center" role="status">
      <span className="inv-done" aria-hidden="true"><CheckIcon size={40} width={2.8} /></span>
      <div>
        <h1>Ora fai parte della famiglia di {owner}</h1>
        <p>Stiamo scaricando giocatori e partite: compariranno tra pochi secondi.</p>
      </div>
      {/* TODO(SPEC §7.1, open point): with independent local data the first sync waits for an explicit choice. */}
      {needsAttention && <p>Invito accettato. Sono presenti dati locali indipendenti: la sincronizzazione è sospesa in attesa di una scelta esplicita.</p>}
      <span className="inv-syncing"><SyncIcon size={16} color="#17488F" width={2.1} />Sincronizzazione in corso</span>
      <button className="shr-cta" onClick={() => navigate('/', { replace: true })}>Vai alla Home</button>
    </section>}

    {state === 'declined' && <section className="inv-card" role="status">
      <div>
        <h1>Invito rifiutato</h1>
        <p>{owner} vedrà l’invito come non accettato. Se cambi idea, chiedigli un nuovo link.</p>
      </div>
      <button className="shr-cta" onClick={close}>Chiudi</button>
    </section>}
  </div>;
}
