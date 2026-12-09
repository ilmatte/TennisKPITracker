import './Sharing.css';
import './Share.css';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../features/auth/AuthContext';
import { copyInvitationLink } from '../features/families/familySharingApi';
import { supabase } from '../services/supabase/client';
import { logTechnicalDiagnostic } from '../services/uiMessages';
import { createShare, shareErrorMessage } from '../features/shares/sharesApi';
import { rememberShareLink } from '../features/shares/shareStorage';
import {
  checkShareEmail, computeExpiry, describeResource, EXPIRY_OPTIONS, formatShareMoment, isoDay, MAX_EXPIRY_DAYS,
  readOnlyBannerText, RESOURCE_LABELS, shareEmailError, shareMessage, type ExpiryChoice,
} from '../features/shares/shareState';
import { useShareCapability } from '../features/shares/useShares';
import type { CreatedShare, ShareDraft, ShareMode } from '../features/shares/types';
import { CheckIcon, ClockIcon, CopyIcon, InfoIcon, LinkIcon, LockIcon, MailIcon, ShareIcon } from './sharingIcons';

/** "Condividi" button of the statistics and KPI screens. `variant="hero"` sits in a dark header. */
export function ShareButton({ onClick, variant = 'light' }: { onClick: () => void; variant?: 'light' | 'hero' }) {
  return <button type="button" className={`shs-share-btn${variant === 'hero' ? ' hero' : ''}`} onClick={onClick}
    aria-label="Condividi in sola lettura" aria-haspopup="dialog" title="Condividi">
    <ShareIcon />
  </button>;
}

/** Whether to show the Condividi button at all (it is hidden only when the app has no Supabase project). */
export function useShareButtonVisible(): boolean {
  return useShareCapability().status !== 'hidden';
}

/** The share sheet and its toast, for a screen with a Condividi button: `open(draft)` shows the sheet. */
export function useShareFlow(): { open: (draft: ShareDraft) => void; element: ReactNode } {
  const [draft, setDraft] = useState<ShareDraft | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const close = useCallback(() => setDraft(null), []);
  const showToast = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    open: setDraft,
    element: <>
      {draft && <ShareSheet draft={draft} onClose={close} onToast={showToast} />}
      {toast && <div className="shr-toast" role="status"><CheckIcon />{toast}</div>}
    </>,
  };
}

/** "Sola lettura · condiviso da {nome} · scade il {data}" at the top of a shared view. */
export function ReadOnlyBanner({ sharedBy, expiresAt }: { sharedBy: string | null; expiresAt: string | null }) {
  return <div className="shs-banner" role="note"><LockIcon />{readOnlyBannerText(sharedBy, expiresAt)}</div>;
}

async function systemShare(link: string, text: string): Promise<'shared' | 'copied' | 'cancelled' | 'unavailable'> {
  const data: ShareData = { title: 'Tennis KPI Tracker', text, url: link };
  if (typeof navigator.share === 'function' && (typeof navigator.canShare !== 'function' || navigator.canShare(data))) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return 'cancelled';
    }
  }
  return copyInvitationLink(link);
}

/** Bottom sheet to share a resource read-only, by public link (with a mandatory expiry) or to one email address. */
export function ShareSheet({ draft, onClose, onToast }: { draft: ShareDraft; onClose: () => void; onToast: (text: string) => void }) {
  const capability = useShareCapability();
  const { user } = useAuth();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<ShareMode>('link');
  const [expiry, setExpiry] = useState<ExpiryChoice>('7d');
  const [customDay, setCustomDay] = useState('');
  const [withExpiry, setWithExpiry] = useState(false);
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedShare | null>(null);
  // Bounds of the date field, fixed when the sheet opens.
  const [{ today, maxDay }] = useState(() => {
    const opened = new Date();
    return { today: opened, maxDay: new Date(opened.getTime() + MAX_EXPIRY_DAYS * 24 * 3_600_000) };
  });
  const titleId = useId();
  const emailId = useId();
  const emailHelpId = useId();
  const dateId = useId();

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

  const emailCheck = checkShareEmail(email, user?.email);
  const emailError = shareEmailError(emailCheck, touched);
  const usesExpiry = tab === 'link' || withExpiry;
  const expiryResult = usesExpiry ? computeExpiry(expiry, customDay) : null;
  const expiryError = expiryResult && !expiryResult.ok && (expiry !== 'custom' || customDay) ? expiryResult.error : null;
  const ready = capability.status === 'ready';
  const canCreate = ready && !busy && (!expiryResult || expiryResult.ok) && (tab === 'link' || emailCheck.canCreate);

  async function create() {
    if (tab === 'email' && !emailCheck.canCreate) { setTouched(true); return; }
    if (capability.status !== 'ready' || !supabase || (expiryResult && !expiryResult.ok)) return;
    setBusy(true);
    setError(null);
    try {
      const share = await createShare(supabase, {
        familyId: capability.familyId,
        draft,
        mode: tab,
        email: tab === 'email' ? emailCheck.normalized : null,
        expiresAt: expiryResult?.ok ? expiryResult.expiresAt : null,
      });
      if (share.mode === 'link') rememberShareLink(share.id, share.link);
      setCreated(share);
    } catch (cause) {
      logTechnicalDiagnostic('share-create', cause);
      setError(shareErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy(link: string) {
    if (await copyInvitationLink(link) === 'copied') onToast('Link copiato');
    else setMessage('Copia automatica non disponibile: seleziona il link qui sotto.');
  }

  async function share(result: CreatedShare) {
    const outcome = await systemShare(result.link, shareMessage(draft, result.mode, result.email));
    if (outcome === 'copied') onToast('Link copiato');
    else if (outcome === 'unavailable') setMessage('Condivisione non disponibile: copia il link qui sotto.');
  }


  return <div className="shr-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="shr-sheet shs-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialogRef} tabIndex={-1}>
      <div className="shr-grabber" aria-hidden="true" />
      {created ? <>
        <div className="shr-sheet-head"><span aria-hidden="true"><CheckIcon size={24} width={2.8} /></span>
          <h2 id={titleId}>{created.mode === 'link' ? 'Link pronto' : 'Condivisione pronta'}</h2></div>
        <p className="shr-text">
          {created.mode === 'link'
            ? <>Chiunque abbia il link può vedere in sola lettura <strong>{RESOURCE_LABELS[draft.resourceType].toLowerCase()}</strong>, anche senza accedere.</>
            : <>Quando <strong>{created.email}</strong> accede con Google vede in sola lettura solo questa risorsa. Mandagli il link:</>}
        </p>
        {message && <p className="shr-feedback" role="status">{message}</p>}
        <div className="shr-link-box">
          <LinkIcon />
          <span style={{ userSelect: 'all' }}>{created.link}</span>
          <button aria-label="Copia link" onClick={() => void copy(created.link)}><CopyIcon /></button>
        </div>
        <div className="shr-validity"><ClockIcon />
          {created.expiresAt ? `Valido fino al ${formatShareMoment(created.expiresAt)}` : 'Nessuna scadenza'} · revocabile da Impostazioni › Condivisioni
        </div>
        <button className="shr-cta" onClick={() => void share(created)}><ShareIcon />Condividi link</button>
        <button className="shr-btn light" onClick={() => void copy(created.link)}><CopyIcon />Copia link</button>
        <button className="shr-text-button" onClick={onClose}>Fatto</button>
      </> : <>
        <span className="shs-kicker">CONDIVIDI IN SOLA LETTURA</span>
        <h2 id={titleId}>{RESOURCE_LABELS[draft.resourceType]}</h2>
        <div className="shs-summary">
          <span className="shs-summary-icon" aria-hidden="true"><LockIcon /></span>
          <span><strong>{describeResource(draft.resourceType, draft.summary)}</strong>
            <small>Chi riceve la condivisione vede solo questo, senza poter modificare nulla né vedere altre partite.</small></span>
        </div>

        {capability.status === 'unavailable' && <div className="shr-note"><InfoIcon /><span>{capability.reason}</span></div>}
        {capability.status === 'checking' && <p className="shr-text" role="status">Verifica dei permessi…</p>}

        <div className="shs-tabs" role="tablist" aria-label="Modalità di condivisione">
          <button type="button" role="tab" aria-selected={tab === 'link'} onClick={() => { setTab('link'); setError(null); }}><LinkIcon size={18} />Link</button>
          <button type="button" role="tab" aria-selected={tab === 'email'} onClick={() => { setTab('email'); setError(null); }}><MailIcon />Email</button>
        </div>

        {tab === 'link'
          ? <p className="shr-text">Un link pubblico: lo vede chiunque lo riceva, anche senza l’app. Scade quando scegli tu e puoi revocarlo prima.</p>
          : <>
            <p className="shr-text">Solo l’account Google che indichi potrà vedere questa risorsa, dopo l’accesso.</p>
            <div className="shr-field">
              <label htmlFor={emailId}>Email dell’account Google</label>
              <input id={emailId} type="email" inputMode="email" autoComplete="email" placeholder="nome@gmail.com" value={email}
                onChange={event => { setEmail(event.target.value); setTouched(false); }} onBlur={() => setTouched(true)}
                aria-invalid={emailError !== null} aria-describedby={emailHelpId} />
              <div id={emailHelpId} className={`shr-help${emailError ? ' error' : ''}`}>
                {emailError ?? 'Deve essere l’account con cui la persona accederà all’app.'}
              </div>
            </div>
            <div className="shs-switch-row">
              <span><strong>Scadenza</strong><small>{withExpiry ? 'La condivisione smette di funzionare alla data scelta' : 'Nessuna: vale finché non la revochi'}</small></span>
              <button type="button" role="switch" aria-checked={withExpiry} aria-label="Scadenza" className={`shs-switch${withExpiry ? ' on' : ''}`}
                onClick={() => setWithExpiry(value => !value)} />
            </div>
          </>}

        {usesExpiry && <>
          <p className="shs-label" id={`${titleId}-expiry`}>Scade tra</p>
          <div className="shs-chips" role="radiogroup" aria-labelledby={`${titleId}-expiry`}>
            {EXPIRY_OPTIONS.map(option => <button type="button" key={option.value} role="radio" aria-checked={expiry === option.value}
              onClick={() => setExpiry(option.value)}>{option.label}</button>)}
          </div>
          {expiry === 'custom' && <div className="shr-field">
            <label htmlFor={dateId}>Ultimo giorno valido</label>
            <input id={dateId} className="shs-date" type="date" value={customDay} min={isoDay(today)} max={isoDay(maxDay)}
              onChange={event => setCustomDay(event.target.value)} />
          </div>}
          {expiryError && <p className="shs-error" role="alert">{expiryError}</p>}
        </>}

        {error && <p className="shr-feedback error" role="alert">{error}</p>}
        <button className="shr-cta" disabled={!canCreate} onClick={() => void create()}>
          {tab === 'link' ? <LinkIcon /> : <MailIcon />}
          {busy ? 'Attendi…' : tab === 'link' ? 'Crea link' : 'Condividi con questa email'}
        </button>
        <button className="shr-text-button" onClick={onClose}>Annulla</button>
      </>}
    </div>
  </div>;
}
