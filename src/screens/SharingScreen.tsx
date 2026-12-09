import './Sharing.css';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { signInWithGoogle } from '../features/auth/signInWithGoogle';
import { useSync } from '../sync/SyncContextDefinition';
import { supabase } from '../services/supabase/client';
import { logTechnicalDiagnostic, normalizeUiError } from '../services/uiMessages';
import {
  copyInvitationLink,
  createInvitation,
  listPendingInvitations,
  listSharingMembers,
  pruneInvitationLinks,
  readInvitationLink,
  rememberInvitationLink,
  revokeInvitation,
  revokeMember,
  shareInvitation,
  sharingErrorMessage,
  type CreatedInvitation,
  type PendingInvitation,
  type SharingMember,
} from '../features/families/familySharingApi';
import { useMyPendingInvitation } from '../features/families/useMyPendingInvitation';
import {
  checkInviteEmail,
  formatInviteDate,
  initials,
  INVITE_EMAIL_ERRORS,
  inviteEmailError,
  invitationState,
  invitePath,
  memberFirstName,
  memberName,
  selectSharingView,
  syncActivationTarget,
  type PendingInviteSummary,
} from '../features/families/sharingState';
import { canCreateShares, listSharePermissions, listShares, revokeShare, setSharePermission, shareErrorMessage } from '../features/shares/sharesApi';
import { pruneShareLinks } from '../features/shares/shareStorage';
import { currentShareState } from '../features/shares/shareState';
import { useSharedWithMe } from '../features/shares/useShares';
import type { ShareRow } from '../features/shares/types';
import { SharedLinksCard } from './SharedLinksCard';
import './Share.css';
import settingsBackground from '../assets/background-settings.png';
import { BrandBar } from './BrandBar';
import {
  BackIcon, CheckIcon, ChevronIcon, CopyIcon, ClockIcon, InfoIcon, LeaveIcon, LinkIcon, LockIcon, MailIcon, MoreIcon,
  PeopleIcon, PhoneIcon, ShareIcon, SyncIcon,
} from './sharingIcons';

function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { toast, show };
}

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

/** Condivisioni (from Impostazioni): remote family, collaborators and invitations. SPEC §3–4. */
export function Sharing() {
  const { user } = useAuth();
  const { mapping, busy, error: syncError, activate, leaveFamily } = useSync();
  const navigate = useNavigate();
  const online = useOnline();
  const syncOn = Boolean(mapping?.enabled && mapping.remote_family_id);
  const { invite: pendingInvite, error: lookupError, reload: reloadInvite } = useMyPendingInvitation(Boolean(user) && !syncOn);
  const view = selectSharingView(mapping, pendingInvite);
  const familyId = syncOn ? mapping?.remote_family_id ?? null : null;
  const isOwner = view === 'owner';
  const [members, setMembers] = useState<SharingMember[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sheet, setSheet] = useState<{ invitation: CreatedInvitation; renewed: boolean } | null>(null);
  const { toast, show: showToast } = useToast();
  // Read-only shares: Collaboratori allowed to share (owner), the family's shares and whether this account can share.
  const [sharePermissions, setSharePermissions] = useState<string[]>([]);
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [sharesLoading, setSharesLoading] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const { rows: sharedWithMe } = useSharedWithMe();

  const reload = useCallback(async () => {
    if (!supabase || !familyId || !user || !navigator.onLine) return;
    try {
      const [memberRows, invitationRows] = await Promise.all([
        listSharingMembers(supabase, familyId),
        isOwner ? listPendingInvitations(supabase, familyId) : Promise.resolve([]),
      ]);
      setMembers(memberRows);
      setInvitations(invitationRows);
      if (isOwner) pruneInvitationLinks(invitationRows.map(row => row.id));
    } catch (cause) {
      logTechnicalDiagnostic('family-sharing', cause);
      setError(sharingErrorMessage(cause));
    }
    // The shares are a separate feature: a database without their migration must not break the family panel.
    setSharesLoading(true);
    try {
      const [shareRows, permissionRows, allowed] = await Promise.all([
        listShares(supabase, familyId),
        isOwner ? listSharePermissions(supabase, familyId) : Promise.resolve([]),
        isOwner ? Promise.resolve(true) : canCreateShares(supabase, familyId),
      ]);
      setShares(shareRows);
      setSharePermissions(permissionRows);
      setCanShare(allowed);
      pruneShareLinks(shareRows.filter(row => currentShareState(row) === 'active').map(row => row.id));
    } catch (cause) {
      logTechnicalDiagnostic('shares', cause);
      setError(current => current ?? shareErrorMessage(cause));
    } finally {
      setSharesLoading(false);
    }
  }, [familyId, isOwner, user]);

  useEffect(() => { void reload(); }, [reload, online]);

  async function run(action: () => Promise<void>, errorMessage: (cause: unknown) => string = sharingErrorMessage) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      logTechnicalDiagnostic('family-sharing', cause);
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  function issueInvitation(email: string, renewed: boolean) {
    return run(async () => {
      if (!supabase || !familyId) return;
      const invitation = await createInvitation(supabase, familyId, email);
      rememberInvitationLink(invitation.id, invitation.link);
      setSheet({ invitation, renewed });
      await reload();
    });
  }

  async function copy(link: string | null) {
    if (link && await copyInvitationLink(link) === 'copied') showToast('Link copiato');
    else setError(sharingErrorMessage(null));
  }

  async function enableSync() {
    if (syncActivationTarget(pendingInvite) === 'invite' && pendingInvite) {
      navigate(invitePath(pendingInvite.ref));
      return;
    }
    setError(null);
    const result = await activate();
    if (result) showToast('Sincronizzazione attiva · famiglia creata');
    else void reloadInvite(); // activate() refuses when it finds an invitation: show it.
  }

  async function login() {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (cause) {
      logTechnicalDiagnostic('oauth-sign-in', cause);
      setError(normalizeUiError('auth', cause));
    }
  }

  const userName = (user?.user_metadata as { full_name?: string } | undefined)?.full_name || user?.email || '';
  const owner = members.find(member => member.role === 'owner');
  const ownerName = owner ? memberName(owner) : isOwner ? userName : '';
  const feedback = error ?? lookupError ?? (view === 'off' || view === 'off-invite' ? syncError : null);

  return <div className="shr-page" style={{ '--shr-bg': `url(${settingsBackground})` } as CSSProperties}>
    <div className="shr-top" aria-hidden="true" />
    <BrandBar shadow />
    <button className="shr-back" onClick={() => navigate('/settings')} aria-label="Indietro"><BackIcon /></button>
    <h1 className="shr-title">Condivisioni</h1>

    <div className="shr-band">
      {syncOn ? <>
        <div className="shr-band-avatars" aria-hidden="true">
          {members.slice(0, 3).map(member =>
            <span key={member.user_id}>{initials(member.display_name, member.member_email)}</span>)}
        </div>
        <div className="shr-band-text">
          <div className="shr-band-name">{ownerName ? `Famiglia di ${ownerName}` : ' '}</div>
          <div className="shr-band-meta">
            <span className={`shr-role ${isOwner ? 'owner' : 'member'}`}>{isOwner ? 'PROPRIETARIO' : 'COLLABORATORE'}</span>
            <span className="shr-band-state"><span className="shr-dot" />Sincronizzata</span>
          </div>
        </div>
      </> : <>
        <div className="shr-band-icon"><PhoneIcon /></div>
        <div className="shr-band-text">
          <div className="shr-band-name">Solo su questo dispositivo</div>
          <div className="shr-band-state" style={{ marginTop: 2 }}><span className="shr-dot off" />Sincronizzazione disattivata</div>
        </div>
      </>}
    </div>

    <div className="shr-list">
      {feedback && <p className="shr-feedback error" role="alert">{feedback}</p>}
      {syncOn && !online && <p className="shr-feedback">Serve una connessione per gestire collaboratori e inviti.</p>}

      {user && <button className="shr-card shs-received-row" onClick={() => navigate('/condivisi')}>
        <span className="shr-invite-icon" aria-hidden="true"><LockIcon /></span>
        <span className="shr-member-text" style={{ textAlign: 'left' }}>
          <span className="shr-member-name" style={{ display: 'block' }}>Condivisi con me</span>
          <span className="shr-member-email" style={{ display: 'block' }}>Statistiche e KPI che altri hanno condiviso con {user.email}</span>
        </span>
        {sharedWithMe && sharedWithMe.length > 0 && <span className="shr-count">{sharedWithMe.length}</span>}
        <ChevronIcon color="#5C6B85" />
      </button>}

      {view === 'off' && <SyncOffPanel userEmail={user?.email ?? null} busy={busy} onLogin={() => void login()} onEnable={() => void enableSync()} />}
      {view === 'off-invite' && pendingInvite &&
        <PendingInvitePanel invite={pendingInvite} userEmail={user?.email ?? ''} onOpen={() => navigate(invitePath(pendingInvite.ref))} />}

      {syncOn && <MembersCard
        members={members}
        currentUserId={user?.id ?? null}
        canRemove={isOwner}
        disabled={pending || !online}
        busy={pending}
        sharePermissions={isOwner ? sharePermissions : null}
        onSharePermission={(member, allowed) => run(async () => {
          if (!supabase || !familyId) return;
          await setSharePermission(supabase, familyId, member.user_id, allowed);
          showToast(allowed ? `${memberFirstName(member)} può creare link condivisi` : `${memberFirstName(member)} non può più condividere · i suoi link sono revocati`);
          await reload();
        }, shareErrorMessage)}
        onRemove={member => run(async () => {
          if (!supabase || !familyId) return;
          await revokeMember(supabase, familyId, member.user_id);
          showToast(`${memberFirstName(member)} non appartiene più al gruppo`);
          await reload();
        })}
      />}

      {syncOn && (isOwner || canShare || shares.length > 0) && <SharedLinksCard
        shares={shares}
        loading={sharesLoading}
        currentUserId={user?.id ?? null}
        disabled={pending || !online}
        busy={pending}
        onCopy={link => void copy(link)}
        onRevoke={share => run(async () => {
          if (!supabase) return;
          await revokeShare(supabase, share.id);
          showToast('Condivisione revocata');
          await reload();
        }, shareErrorMessage)}
      />}

      {isOwner && <InviteCard
        members={members}
        invitations={invitations}
        disabled={pending || !online}
        busy={pending}
        onCreate={email => issueInvitation(email, false)}
      />}

      {isOwner && <InvitationsCard
        invitations={invitations}
        disabled={pending || !online}
        onCopy={invitation => void copy(readInvitationLink(invitation.id))}
        onRenew={invitation => void issueInvitation(invitation.invited_email, true)}
        onCancel={invitation => void run(async () => {
          if (!supabase) return;
          await revokeInvitation(supabase, invitation.id);
          if (sheet?.invitation.id === invitation.id) setSheet(null);
          showToast('Invito annullato · il link non funziona più');
          await reload();
        })}
      />}

      {view === 'collaborator' && <CollaboratorPanel
        ownerName={ownerName}
        disabled={pending || busy || !online}
        busy={pending}
        onLeave={() => run(async () => {
          await leaveFamily();
          showToast('Hai lasciato il gruppo');
          setMembers([]);
        })}
      />}
    </div>

    {sheet && <InviteSheet
      invitation={sheet.invitation}
      renewed={sheet.renewed}
      onCopied={() => showToast('Link copiato')}
      onClose={() => setSheet(null)}
    />}
    {toast && <div className="shr-toast" role="status"><CheckIcon />{toast}</div>}
  </div>;
}

function MembersCard({ members, currentUserId, canRemove, disabled, busy, onRemove, sharePermissions, onSharePermission }: {
  members: SharingMember[];
  currentUserId: string | null;
  canRemove: boolean;
  disabled: boolean;
  busy: boolean;
  onRemove: (member: SharingMember) => Promise<void>;
  /** Owner only: Collaboratori allowed to create read-only shares (null hides the switch). */
  sharePermissions: string[] | null;
  onSharePermission: (member: SharingMember, allowed: boolean) => Promise<void>;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [withdrawId, setWithdrawId] = useState<string | null>(null);
  return <section className="shr-card tight" aria-labelledby="shr-members-title">
    <h2 className="shr-card-title" id="shr-members-title">Collaboratori<span className="shr-count">{members.length}</span></h2>
    {members.map(member => {
      const me = member.user_id === currentUserId;
      const isOwnerRow = member.role === 'owner';
      const open = openId === member.user_id;
      const confirmId = `shr-remove-${member.user_id}`;
      return <div className="shr-member" key={member.user_id}>
        <div className="shr-member-row">
          <div className={`shr-avatar${isOwnerRow ? ' owner' : ''}`} aria-hidden="true">{initials(member.display_name, member.member_email)}</div>
          <div className="shr-member-text">
            <div className="shr-member-name">{memberName(member)}{me ? ' (tu)' : ''}</div>
            {member.display_name && <div className="shr-member-email">{member.member_email}</div>}
          </div>
          <span className="shr-pill">{isOwnerRow ? 'Proprietario' : 'Collaboratore'}</span>
          {canRemove && !me && !isOwnerRow &&
            <button className="shr-more" aria-label={`Opzioni collaboratore ${memberName(member)}`} aria-expanded={open}
              aria-controls={open ? confirmId : undefined} onClick={() => setOpenId(open ? null : member.user_id)}><MoreIcon /></button>}
        </div>
        {sharePermissions && !isOwnerRow && (() => {
          const allowed = sharePermissions.includes(member.user_id);
          const withdrawPanel = `shr-withdraw-${member.user_id}`;
          return <>
            <div className="shs-permission">
              <span id={`shr-perm-${member.user_id}`}>Può creare link condivisi</span>
              <button type="button" role="switch" aria-checked={allowed} aria-labelledby={`shr-perm-${member.user_id}`}
                className={`shs-switch${allowed ? ' on' : ''}`} disabled={disabled}
                aria-controls={withdrawId === member.user_id ? withdrawPanel : undefined}
                onClick={() => allowed ? setWithdrawId(withdrawId === member.user_id ? null : member.user_id) : void onSharePermission(member, true)} />
            </div>
            {withdrawId === member.user_id && <div className="shr-confirm" id={withdrawPanel}>
              <p>Togliere il permesso a {memberFirstName(member)}? Le condivisioni che ha creato smettono di funzionare subito.</p>
              <div className="shr-two">
                <button className="shr-btn outline" onClick={() => setWithdrawId(null)}>Annulla</button>
                <button className="shr-btn danger" disabled={disabled} onClick={() => void onSharePermission(member, false).then(() => setWithdrawId(null))}>
                  {busy ? 'Attendi…' : 'Togli permesso'}
                </button>
              </div>
            </div>}
          </>;
        })()}
        {open && <div className="shr-confirm" id={confirmId}>
          <p>Rimuovere {memberFirstName(member)} dalla famiglia? Non vedrà più i dati condivisi e i suoi link condivisi smettono di funzionare; i dati restano a te.</p>
          <div className="shr-two">
            <button className="shr-btn outline" onClick={() => setOpenId(null)}>Annulla</button>
            <button className="shr-btn danger" disabled={disabled} onClick={() => void onRemove(member).then(() => setOpenId(null))}>
              {busy ? 'Attendi…' : 'Rimuovi'}
            </button>
          </div>
        </div>}
      </div>;
    })}
  </section>;
}

function InviteCard({ members, invitations, disabled, busy, onCreate }: {
  members: SharingMember[];
  invitations: PendingInvitation[];
  disabled: boolean;
  busy: boolean;
  onCreate: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const check = checkInviteEmail(email, members, invitations);
  const errorKind = inviteEmailError(check, touched);
  const helpId = useId();
  const inputId = useId();
  return <section className="shr-card" aria-labelledby="shr-invite-title">
    <h2 className="shr-card-title" id="shr-invite-title">Invita un collaboratore</h2>
    <p className="shr-text" style={{ marginTop: -4 }}>Il link funziona solo per l’account Google che indichi e scade dopo 7 giorni.</p>
    <form className="shr-list" style={{ gap: 12 }} noValidate onSubmit={event => {
      event.preventDefault();
      if (!check.canCreate) { setTouched(true); return; }
      void onCreate(check.normalized).then(() => { setEmail(''); setTouched(false); });
    }}>
      <div className="shr-field">
        <label htmlFor={inputId}>Email dell’account Google</label>
        <input id={inputId} type="email" inputMode="email" autoComplete="email" placeholder="nome@gmail.com" value={email}
          onChange={event => { setEmail(event.target.value); setTouched(false); }} onBlur={() => setTouched(true)}
          aria-invalid={errorKind !== null} aria-describedby={helpId} />
        <div id={helpId} className={`shr-help${errorKind ? ' error' : ''}`}>
          {errorKind ? INVITE_EMAIL_ERRORS[errorKind] : 'Deve essere lo stesso account con cui accederà all’app.'}
        </div>
      </div>
      <button type="submit" className="shr-cta medium" disabled={!check.canCreate || disabled}>
        <LinkIcon />{busy ? 'Attendi…' : 'Crea link di invito'}
      </button>
    </form>
  </section>;
}

const STATE_LABELS = { pending: 'In attesa', expired: 'Scaduto', declined: 'Rifiutato' } as const;

function InvitationsCard({ invitations, disabled, onCopy, onRenew, onCancel }: {
  invitations: PendingInvitation[];
  disabled: boolean;
  onCopy: (invitation: PendingInvitation) => void;
  onRenew: (invitation: PendingInvitation) => void;
  onCancel: (invitation: PendingInvitation) => void;
}) {
  return <section className="shr-card tight" aria-labelledby="shr-pending-title">
    <h2 className="shr-card-title" id="shr-pending-title">Inviti in sospeso<span className="shr-count">{invitations.length}</span></h2>
    {!invitations.length && <div className="shr-empty">Nessun invito in attesa.</div>}
    {invitations.map(invitation => {
      const state = invitationState(invitation);
      // Only the token hash is on the server: the link can be copied again only on the device that created it.
      const link = state === 'pending' ? readInvitationLink(invitation.id) : null;
      return <div className="shr-invite" key={invitation.id}>
        <div className="shr-invite-head">
          <div className="shr-invite-icon"><MailIcon /></div>
          <div className="shr-member-text">
            <div className="shr-invite-email">{invitation.invited_email}</div>
            <div className="shr-invite-meta">
              <span className={`shr-state ${state}`}>{STATE_LABELS[state]}</span>
              {state === 'pending' && <>Scade il {formatInviteDate(invitation.expires_at)}</>}
            </div>
          </div>
        </div>
        <div className="shr-invite-actions">
          <button className="shr-btn light" disabled={!link} onClick={() => onCopy(invitation)}><CopyIcon />Copia link</button>
          <button className="shr-btn light" disabled={disabled} onClick={() => onRenew(invitation)}>Nuovo link</button>
          <button className="shr-btn cancel" disabled={disabled} onClick={() => onCancel(invitation)}>Annulla</button>
        </div>
      </div>;
    })}
  </section>;
}

function InviteSheet({ invitation, renewed, onCopied, onClose }: {
  invitation: CreatedInvitation;
  renewed: boolean;
  onCopied: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  async function copy() {
    if (await copyInvitationLink(invitation.link) === 'copied') onCopied();
    else setMessage('Copia automatica non disponibile: seleziona il link qui sotto.');
  }

  async function share() {
    const outcome = await shareInvitation(invitation);
    if (outcome === 'copied') onCopied();
    else if (outcome === 'unavailable') setMessage('Condivisione non disponibile: copia il link qui sotto.');
  }

  return <div className="shr-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="shr-sheet" role="dialog" aria-modal="true" aria-labelledby="shr-sheet-title" ref={dialogRef} tabIndex={-1}>
      <div className="shr-grabber" aria-hidden="true" />
      <div className="shr-sheet-head"><span aria-hidden="true"><CheckIcon size={24} width={2.8} /></span>
        <h2 id="shr-sheet-title">{renewed ? 'Nuovo link pronto' : 'Invito pronto'}</h2></div>
      <p className="shr-text">Invia il link a <strong>{invitation.email}</strong>. Dovrà aprirlo e accedere con quell’account Google per entrare nella famiglia.</p>
      {message && <p className="shr-feedback" role="status">{message}</p>}
      <div className="shr-link-box">
        <LinkIcon />
        <span style={{ userSelect: 'all' }}>{invitation.link}</span>
        <button aria-label="Copia link" onClick={() => void copy()}><CopyIcon /></button>
      </div>
      <div className="shr-validity"><ClockIcon />Valido fino al {formatInviteDate(invitation.expiresAt)} · un solo utilizzo</div>
      <button className="shr-cta" onClick={() => void share()}><ShareIcon />Condividi link</button>
      <button className="shr-text-button" onClick={onClose}>Fatto</button>
    </div>
  </div>;
}

function CollaboratorPanel({ ownerName, disabled, busy, onLeave }: { ownerName: string; disabled: boolean; busy: boolean; onLeave: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return <>
    <section className="shr-card">
      <div className="shr-info">
        <div className="shr-invite-icon"><LockIcon /></div>
        <div>
          <strong>Inviti gestiti dal proprietario</strong>
          <span>Solo {ownerName} può invitare altri collaboratori e autorizzarti a creare link condivisi. Puoi vedere e aggiornare tutti i dati della famiglia.</span>
        </div>
      </div>
    </section>
    <button className="shr-leave" aria-expanded={open} aria-controls={open ? 'shr-leave-confirm' : undefined} onClick={() => setOpen(value => !value)}>
      <LeaveIcon />Lascia la famiglia
    </button>
    {open && <div className="shr-confirm wide" id="shr-leave-confirm">
      <p>Uscendo non vedrai più giocatori e partite della famiglia di {ownerName}. Per rientrare servirà un nuovo invito.</p>
      <div className="shr-two">
        <button className="shr-btn outline" onClick={() => setOpen(false)}>Resta</button>
        <button className="shr-btn danger" disabled={disabled} onClick={() => void onLeave()}>{busy ? 'Attendi…' : 'Esci'}</button>
      </div>
    </div>}
  </>;
}

function SyncOffPanel({ userEmail, busy, onLogin, onEnable }: {
  userEmail: string | null;
  busy: boolean;
  onLogin: () => void;
  onEnable: () => void;
}) {
  return <>
    <section className="shr-card" style={{ gap: 14 }}>
      <div className="shr-hero-icon" aria-hidden="true"><PeopleIcon /></div>
      <div>
        <h2 className="shr-hero-title">Condividi i dati con altri collaboratori</h2>
        <p className="shr-text body" style={{ marginTop: 6 }}>Con la sincronizzazione attiva crei la tua famiglia e puoi invitare altri collaboratori: vedrete e aggiornerete gli stessi giocatori e le stesse partite.</p>
      </div>
      <ol className="shr-steps" style={{ listStyle: 'none', margin: 0 }}>
        <li className="shr-step">
          {userEmail
            ? <span className="shr-step-mark done"><CheckIcon /></span>
            : <span className="shr-step-mark">1</span>}
          <div className="shr-step-text"><strong>Accedi con Google</strong>{userEmail && <small>{userEmail}</small>}</div>
          {!userEmail && <button className="shr-btn light" onClick={onLogin} disabled={!supabase}>Accedi con Google</button>}
        </li>
        <li className="shr-step">
          <span className="shr-step-mark">2</span>
          <div className="shr-step-text"><strong>Attiva la sincronizzazione</strong><small>Diventi proprietario della famiglia</small></div>
        </li>
      </ol>
      <button className="shr-cta" onClick={onEnable} disabled={!userEmail || busy}>
        <SyncIcon color="#0B2A5B" />{busy ? 'Attendi…' : 'Attiva sincronizzazione'}
      </button>
    </section>
    <div className="shr-note"><InfoIcon /><span>Se qualcuno ti invita con l’email del tuo account Google, l’invito comparirà qui e potrai accettarlo prima di attivare la sincronizzazione.</span></div>
  </>;
}

function PendingInvitePanel({ invite, userEmail, onOpen }: { invite: PendingInviteSummary; userEmail: string; onOpen: () => void }) {
  const owner = invite.ownerName || invite.ownerEmail || '';
  return <>
    <section className="shr-card highlight" aria-labelledby="shr-pending-invite-title">
      <span className="shr-badge">INVITO IN ATTESA</span>
      <div className="shr-invite-head">
        <div className="shr-avatar owner big" aria-hidden="true">{initials(invite.ownerName, invite.ownerEmail)}</div>
        <div className="shr-member-text">
          <h2 className="shr-invite-title" id="shr-pending-invite-title">{owner} ti ha invitato nella sua famiglia</h2>
          <div className="shr-member-email" style={{ fontWeight: 600, marginTop: 3 }}>Scade il {formatInviteDate(invite.expiresAt)}</div>
        </div>
      </div>
      <p className="shr-text body">Accettando entri come collaboratore: la sincronizzazione si attiva da sola e vedrai giocatori e partite della famiglia di {owner}.</p>
      <button className="shr-cta" onClick={onOpen}>Vedi e accetta l’invito<ChevronIcon color="#0B2A5B" /></button>
    </section>
    <ol className="shr-card steps" style={{ listStyle: 'none', margin: 0 }}>
      <li className="shr-step">
        <span className="shr-step-mark done"><CheckIcon /></span>
        <div className="shr-step-text"><strong>Accedi con Google</strong><small>{userEmail}</small></div>
      </li>
      <li className="shr-step">
        <span className="shr-step-mark">2</span>
        <div className="shr-step-text"><strong>Accetta l’invito</strong><small>La sincronizzazione parte da sola</small></div>
      </li>
      <li className="shr-step dim">
        <span className="shr-step-mark">3</span>
        <div className="shr-step-text"><strong>Usa i dati condivisi</strong><small>Su tutti i dispositivi della famiglia</small></div>
      </li>
    </ol>
    <div className="shr-note"><InfoIcon /><span>Vuoi creare una famiglia tutta tua? Prima rifiuta l’invito: dopo potrai attivare la sincronizzazione come proprietario.</span></div>
  </>;
}
