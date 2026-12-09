import './Sharing.css';
import './Share.css';
import './MatchStats.css';
import { useEffect, useState, type ReactNode } from 'react';
import { isMatchConcluded } from '../features/stats/matchStats';
import { sharedKpiModel, sharedStatsModel } from '../features/shares/sharedPayload';
import type { SharedPayload, SharedResult } from '../features/shares/types';
import { KpiConsistencyView } from './KpiConsistencyScreen';
import { StatsContent } from './MatchStatsScreen';
import { ReadOnlyBanner } from './ShareSheet';
import { ClockIcon, InfoIcon, LinkIcon, LockIcon, WarningIcon } from './sharingIcons';

/** Read-only view of a share: the same components as the original screens, with readOnly and the banner. */
export function SharedResourceView({ payload, onBack }: { payload: SharedPayload; onBack?: () => void }) {
  const banner = <ReadOnlyBanner sharedBy={payload.shared_by} expiresAt={payload.expires_at} />;
  if (payload.resource_type === 'match_stats') {
    const model = sharedStatsModel(payload);
    if (!model) return <ShareStatusPage kind="gone" onBack={onBack} />;
    if (!isMatchConcluded(model.match, model.points)) return <ShareStatusPage kind="not-concluded" onBack={onBack} />;
    return <StatsContent readOnly banner={banner} match={model.match} points={model.points} playerName={model.playerName}
      tournamentName={model.tournamentName} initialFilter={model.filter} onBack={onBack} />;
  }
  const model = sharedKpiModel(payload);
  if (!model) return <ShareStatusPage kind="gone" onBack={onBack} />;
  return <KpiConsistencyView readOnly banner={banner} player={model.player} matches={model.matches} thresholds={model.thresholds}
    view={model.view} windowSize={model.windowSize} matchId={model.matchId}
    windowIds={model.view === 'trend' ? model.windowIds : undefined} refIds={model.refIds} />;
}

export type ShareStatusKind = Exclude<SharedResult['status'], 'active'> | 'error' | 'unavailable' | 'gone' | 'not-concluded';

const STATUS_COPY: Record<ShareStatusKind, { title: string; text: string; icon: ReactNode }> = {
  expired: { title: 'Link scaduto', text: 'Questa condivisione non è più valida perché è scaduta. Chiedi a chi te l’ha mandata di condividerla di nuovo.', icon: <ClockIcon size={28} color="#17488F" /> },
  revoked: { title: 'Link revocato', text: 'Chi ha condiviso questi dati ha revocato l’accesso. Se ti servono ancora, chiedigli una nuova condivisione.', icon: <LockIcon /> },
  invalid: { title: 'Link non valido', text: 'Il link è incompleto o non esiste. Controlla di averlo copiato per intero.', icon: <LinkIcon size={26} /> },
  rate_limited: { title: 'Troppi tentativi', text: 'Sono arrivate troppe richieste da questa connessione. Riprova tra un minuto.', icon: <ClockIcon size={28} color="#17488F" /> },
  forbidden: { title: 'Email non autorizzata', text: 'Questa condivisione è per un altro account Google, oppure non esiste più.', icon: <LockIcon /> },
  error: { title: 'Impossibile caricare', text: 'Non è stato possibile leggere la condivisione. Controlla la connessione e riprova.', icon: <WarningIcon /> },
  unavailable: { title: 'Servizio non disponibile', text: 'La condivisione non è disponibile in questa versione dell’app.', icon: <InfoIcon size={28} color="#17488F" /> },
  gone: { title: 'Dati non più disponibili', text: 'La partita condivisa è stata eliminata da chi l’ha condivisa.', icon: <InfoIcon size={28} color="#17488F" /> },
  'not-concluded': { title: 'Statistiche non ancora disponibili', text: 'Le statistiche di fine partita si vedono quando la partita è conclusa.', icon: <ClockIcon size={28} color="#17488F" /> },
};

/** Clear page for a share that cannot be shown: it never contains shared data. */
export function ShareStatusPage({ kind, detail, onBack, onRetry, children }: {
  kind: ShareStatusKind;
  detail?: string;
  onBack?: () => void;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const copy = STATUS_COPY[kind];
  return <div className="shs-status-page">
    <img src="/tennis-kpi-logo.svg" alt="Tennis KPI Tracker" />
    <section className="shs-status-card" role="alert" aria-live="polite">
      <span className="shs-status-icon" aria-hidden="true">{copy.icon}</span>
      <h1>{copy.title}</h1>
      <p>{copy.text}</p>
      {detail && <p>{detail}</p>}
      {children}
      {onRetry && <button className="shr-cta" onClick={onRetry}>Riprova</button>}
      {onBack && <button className="shr-text-button" onClick={onBack}>Torna a Condivisi con me</button>}
    </section>
  </div>;
}

/** Hides the page from search engines and keeps the URL out of the Referer while a shared view is open. */
export function useNoIndex() {
  useEffect(() => {
    const added = [
      Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow, noarchive' }),
      Object.assign(document.createElement('meta'), { name: 'referrer', content: 'no-referrer' }),
    ];
    added.forEach(meta => document.head.appendChild(meta));
    return () => added.forEach(meta => meta.remove());
  }, []);
}

/** Loading placeholder of a shared view. */
export function ShareLoading() {
  return <div className="shs-status-page" aria-busy="true"><img src="/tennis-kpi-logo.svg" alt="Tennis KPI Tracker" /><p className="shr-text">Caricamento…</p></div>;
}

/** Reads a share with `load` and renders it, or its status page. */
export function SharedLoader({ load, onBack, renderStatus }: {
  load: () => Promise<SharedResult>;
  onBack?: () => void;
  renderStatus?: (kind: ShareStatusKind, retry: () => void) => ReactNode | undefined;
}) {
  const [state, setState] = useState<SharedResult | 'loading' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    load().then(
      result => { if (!cancelled) setState(result); },
      () => { if (!cancelled) setState('error'); },
    );
    return () => { cancelled = true; };
  }, [load, attempt]);
  const retry = () => { setState('loading'); setAttempt(value => value + 1); };
  if (state === 'loading') return <ShareLoading />;
  const kind: ShareStatusKind = state === 'error' ? 'error' : state.status === 'active' ? 'invalid' : state.status;
  if (state !== 'error' && state.status === 'active') {
    return <SharedResourceView payload={state.payload} onBack={onBack} />;
  }
  return renderStatus?.(kind, retry) ?? <ShareStatusPage kind={kind} onBack={onBack} onRetry={kind === 'error' || kind === 'rate_limited' ? retry : undefined} />;
}
