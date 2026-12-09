import './Sharing.css';
import './Share.css';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { confirmSignOutDiscard, signInWithGoogle } from '../features/auth/signInWithGoogle';
import { useSync } from '../sync/SyncContextDefinition';
import { supabase } from '../services/supabase/client';
import { logTechnicalDiagnostic, normalizeUiError } from '../services/uiMessages';
import { getSharedByToken, getSharedForMe } from '../features/shares/sharesApi';
import { clearPendingSharedId } from '../features/shares/shareStorage';
import { describeResource, formatShareMoment, RESOURCE_LABELS } from '../features/shares/shareState';
import { useSharedWithMe } from '../features/shares/useShares';
import type { SharedResult } from '../features/shares/types';
import settingsBackground from '../assets/background-settings.png';
import { BrandBar } from './BrandBar';
import { BackIcon, ChevronIcon, LockIcon, UserIcon } from './sharingIcons';
import { SharedLoader, ShareLoading, ShareStatusPage, useNoIndex } from './SharedViews';

function useLogin() {
  const { signOut } = useSync();
  const [error, setError] = useState<string | null>(null);
  const login = useCallback(async (selectAccount = false) => {
    setError(null);
    try {
      if (selectAccount && !await signOut(confirmSignOutDiscard)) return;
      await signInWithGoogle({ selectAccount });
    } catch (cause) {
      logTechnicalDiagnostic('oauth-sign-in', cause);
      setError(normalizeUiError('auth', cause));
    }
  }, [signOut]);
  return { login, error };
}

/** "Condivisi con me": the resources shared with the signed-in account's email, each opened read-only. */
export function SharedWithMe() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { rows, error, reload } = useSharedWithMe();
  const { login, error: loginError } = useLogin();

  return <div className="shr-page" style={{ '--shr-bg': `url(${settingsBackground})` } as CSSProperties}>
    <div className="shr-top" aria-hidden="true" />
    <BrandBar shadow />
    <button className="shr-back" onClick={() => navigate('/settings/sharing')} aria-label="Indietro"><BackIcon /></button>
    <h1 className="shr-title">Condivisi con me</h1>
    <div className="shr-band">
      <div className="shr-band-icon"><LockIcon color="#fff" /></div>
      <div className="shr-band-text">
        <div className="shr-band-name">Sola lettura</div>
        <div className="shr-band-state">{user?.email ?? 'Accedi per vedere cosa ti hanno condiviso'}</div>
      </div>
    </div>
    <div className="shr-list">
      {loginError && <p className="shr-feedback error" role="alert">{loginError}</p>}
      {!user && !loading && <section className="shr-card">
        <p className="shr-text body">Statistiche e KPI condivisi con la tua email compaiono qui dopo l’accesso con Google.</p>
        <button className="shr-cta" onClick={() => void login()} disabled={!supabase}><UserIcon />Accedi con Google</button>
      </section>}
      {user && <section className="shr-card tight" aria-labelledby="shs-received-title">
        <h2 className="shr-card-title" id="shs-received-title">Ricevuti<span className="shr-count">{rows?.length ?? 0}</span></h2>
        {error && <p className="shr-feedback error" role="alert">Impossibile caricare le condivisioni. <button className="shr-text-button" onClick={() => void reload()}>Riprova</button></p>}
        {!error && rows === undefined && <div className="shr-empty" aria-busy="true">Caricamento…</div>}
        {rows?.length === 0 && <div className="shr-empty">Nessuna condivisione ricevuta. Quando qualcuno condivide statistiche o KPI con {user.email}, li trovi qui.</div>}
        {rows?.map(row => <button key={row.id} className="shs-open" onClick={() => navigate(`/condivisi/${row.id}`)}>
          <span className="shr-invite-icon" aria-hidden="true"><LockIcon /></span>
          <span className="shr-member-text">
            <span className="shs-item-title">{RESOURCE_LABELS[row.resource_type]}</span>
            <span className="shs-item-meta" style={{ display: 'block' }}>{describeResource(row.resource_type, row.summary)}</span>
            <span className="shs-item-meta" style={{ display: 'block' }}>
              Da {row.shared_by || 'un utente'}{row.expires_at ? ` · scade il ${formatShareMoment(row.expires_at)}` : ''}
            </span>
          </span>
          <ChevronIcon color="#5C6B85" />
        </button>)}
      </section>}
    </div>
  </div>;
}

/** One resource shared with the signed-in account's email (link `#shared=<id>` → /condivisi/:id). */
export function SharedResource() {
  const { id } = useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { login, error: loginError } = useLogin();
  useNoIndex();
  const back = useCallback(() => navigate('/condivisi'), [navigate]);
  const load = useCallback(async (): Promise<SharedResult> => {
    if (!supabase || !id) return { status: 'invalid' };
    const result = await getSharedForMe(supabase, id);
    clearPendingSharedId();
    return result;
  }, [id]);

  if (!supabase) return <ShareStatusPage kind="unavailable" />;
  if (loading) return <ShareLoading />;
  if (!user) {
    return <div className="shs-status-page">
      <img src="/tennis-kpi-logo.svg" alt="Tennis KPI Tracker" />
      <section className="shs-status-card">
        <span className="shs-status-icon" aria-hidden="true"><LockIcon /></span>
        <h1>Ti hanno condiviso dei dati</h1>
        <p>Accedi con l’account Google a cui è stata inviata la condivisione per vederla in sola lettura.</p>
        {loginError && <p className="shs-error" role="alert">{loginError}</p>}
        <button className="shr-cta" onClick={() => void login()}><UserIcon />Accedi con Google</button>
      </section>
    </div>;
  }
  return <SharedLoader key={`${user.id}:${id}`} load={load} onBack={back} renderStatus={kind => kind === 'forbidden'
    ? <ShareStatusPage kind="forbidden" detail={`Hai effettuato l’accesso come ${user.email ?? 'utente senza email'}.`} onBack={back}>
      {loginError && <p className="shs-error" role="alert">{loginError}</p>}
      <button className="shr-cta" onClick={() => void login(true)}><UserIcon />Cambia account</button>
    </ShareStatusPage>
    : kind === 'expired' || kind === 'revoked'
      ? <ShareStatusPage kind={kind} onBack={back} />
      : undefined} />;
}

/** Public link (`/#share=<token>`), rendered outside the app: no local database, no family, no sync. */
export function PublicShareApp({ token }: { token: string }) {
  useNoIndex();
  useEffect(() => {
    document.title = 'Condivisione · Tennis KPI Tracker';
  }, []);
  const load = useCallback(async (): Promise<SharedResult> => supabase ? getSharedByToken(supabase, token) : { status: 'invalid' }, [token]);
  if (!supabase) return <ShareStatusPage kind="unavailable" />;
  return <div className="app-shell full-bleed shell-soft public-share"><main><SharedLoader load={load} /></main></div>;
}
