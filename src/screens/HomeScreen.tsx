import './Home.css';
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMatchPoints } from '../db/database';
import { deriveSetScore } from '../features/scoring/scoring';
import { ProfileButton } from '../features/auth/ProfileButton';
import { useFamily } from '../features/families/FamilyContextDefinition';
import { inviteTokenFromHash, readPendingInviteToken } from '../features/families/inviteLink';
import tennisLogo from '../assets/logo.svg';
import matchesIcon from '../assets/icone/trasparente/256/partite.png';
import trendIcon from '../assets/icone/trasparente/256/trend.png';
import statisticsIcon from '../assets/icone/trasparente/512/statistiche.png';
import calendarIcon from '../assets/icone/trasparente/512/calendario.png';
import historyIcon from '../assets/icone/trasparente/256/storico.png';
import tennisBallIcon from '../assets/icone/trasparente/512/pallina3d.png';
import { NewMatch } from './NewMatchWizard';
import { playerShortName } from '../features/players/playerNames';
import { STATUS, statusLabel } from '../features/statuses/statuses';
import { scheduleLabel } from '../features/matches/scheduledMatch';
import { compareMatchesForList } from '../features/matches/matchLifecycle';
import type { Match, Player, ScoredPoint } from '../types';
import { useAuth } from '../features/auth/AuthContext';
import { useSync } from '../sync/SyncContextDefinition';
import { describeResource, RESOURCE_LABELS, sharedIdFromHash } from '../features/shares/shareState';
import { readPendingSharedId } from '../features/shares/shareStorage';
import { useSharedWithMe } from '../features/shares/useShares';

const SHARED_LANDING_KEY = 'tennis-kpi-shared-landing';
export function HomeRoute() {
  const location = useLocation();
  // An opened invitation link (also back from the Google sign-in, with the token kept in the session) shows the
  // acceptance screen; TennisApp stores the token of a `#invite=` hash.
  if (!inviteTokenFromHash(location.hash) && readPendingInviteToken()) {
    return <Navigate to="/invite" replace />;
  }
  // Back from the Google sign-in with an email share link opened before it.
  const pendingShared = readPendingSharedId();
  if (!sharedIdFromHash(location.hash) && pendingShared) {
    return <Navigate to={`/condivisi/${encodeURIComponent(pendingShared)}`} replace />;
  }
  return <DashboardHome />;
}

export function DashboardHome() {
  const { activeFamily } = useFamily();
  const matchRows = useLiveQuery(
    async () => activeFamily
      ? (await db.matches.where('family_id').equals(activeFamily.id).toArray())
          .filter(match => !match.deleted).sort(compareMatchesForList)
      : undefined,
    [activeFamily?.id],
  );
  const matches = matchRows ?? [];
  const [newOpen, setNewOpen] = useState(false);
  const [initialPlayerId, setInitialPlayerId] = useState<string | undefined>();
  const navigate = useNavigate();
  const location = useLocation();
  const playerRows = useLiveQuery(
    async () => activeFamily
      ? (await db.players.where('family_id').equals(activeFamily.id).toArray()).filter(player => !player.deleted)
      : undefined,
    [activeFamily?.id],
  );
  const players = playerRows ?? [];
  const { user } = useAuth();
  const { mapping } = useSync();
  const { rows: sharedRows } = useSharedWithMe();

  // An account that only receives shares (no data of its own, no family) lands on "Condivisi con me", once per
  // session: Home stays reachable from the bottom bar.
  useEffect(() => {
    if (!user || mapping?.remote_family_id || !sharedRows?.length || matchRows?.length !== 0 || playerRows?.length !== 0) return;
    try {
      if (sessionStorage.getItem(SHARED_LANDING_KEY) === user.id) return;
      sessionStorage.setItem(SHARED_LANDING_KEY, user.id);
    } catch { /* Without session storage the landing happens every time Home opens. */ }
    navigate('/condivisi', { replace: true });
  }, [user, mapping?.remote_family_id, sharedRows, matchRows, playerRows, navigate]);

  const results = useLiveQuery(async () => {
    if (!activeFamily) return [] as { match: Match; won: boolean }[];
    return (await Promise.all(matches.map(async match => {
      const points = await getMatchPoints(activeFamily.id, match.id);
      let playerSets = 0;
      let opponentSets = 0;
      for (let setNumber = 1; setNumber <= match.number_of_sets; setNumber += 1) {
        const setScore = deriveSetScore(points, setNumber, match);
        if (setScore.player > setScore.opponent) playerSets += 1;
        if (setScore.opponent > setScore.player) opponentSets += 1;
      }
      return { match, won: playerSets > opponentSets };
    }))).filter(item => item.match.status_id === STATUS.completed);
  }, [activeFamily?.id, matches.map(match => `${match.id}:${match.status_id}`).join(',')]) ?? [];

  const wins = results.filter(result => result.won).length;
  const winRate = results.length ? Math.round((wins / results.length) * 100) : 0;
  useEffect(() => {
    const state = location.state as { openNewMatch?: boolean; initialPlayerId?: string } | null;
    if (state?.openNewMatch) {
      setInitialPlayerId(state.initialPlayerId);
      setNewOpen(true);
      navigate('/', { replace: true, state: null });
    }
  }, [location.state, navigate]);

  function openNewMatch() {
    if (!players.length) {
      navigate('/players', { state: { createMatchAfterPlayer: true } });
      return;
    }
    setInitialPlayerId(undefined);
    setNewOpen(true);
  }

  const recentDetails = useLiveQuery(async () => {
    if (!activeFamily) return [] as { match: Match; points: ScoredPoint[]; player: Player | undefined }[];
    // In programma, In corso, then Concluse; by date and match number, most recent first.
    const recentMatches = matches.slice(0, 3);
    return Promise.all(recentMatches.map(async match => ({
      match,
      points: await getMatchPoints(activeFamily.id, match.id),
      player: await db.players.get(match.player_id), // also a deleted player, so that the name is still shown
    })));
  }, [activeFamily?.id, matches.map(match => `${match.id}:${match.status_id}`).join(',')]) ?? [];

  return <div className="home-page">
    <section className="home-hero">
      <div className="home-brand">
        <img src={tennisLogo} alt="" />
        <strong>Tennis <span>KPI Tracker</span></strong>
      </div>
      <ProfileButton className="home-profile" />
      <div className="hero-tennis-ball" aria-hidden="true"><span /></div>
      <div className="home-welcome"><p>Benvenuto!</p><span>Monitora, migliora, gioca meglio</span></div>
      <button className="lime-button" onClick={openNewMatch}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
        <span>Nuova Partita</span>
      </button>
    </section>
    <section className="home-summary">
      <button className="summary-heading" onClick={() => navigate('/dashboard')}>
        <span className="summary-title"><img className="summary-kpi-icon" src={statisticsIcon} alt="" />I tuoi KPI</span>
        <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
      </button>
      <div className="summary-grid">
        <div><strong>{winRate}%</strong><span>Vittorie</span><img className="summary-icon" src={matchesIcon} alt="" /></div>
        <div><strong>{wins ? `+${wins}` : '0%'}</strong><span>vs mese scorso</span><img className="summary-icon" src={trendIcon} alt="" /></div>
        <div><strong>{matches.length}</strong><span>Partite</span><img className="summary-icon" src={calendarIcon} alt="" /></div>
      </div>
    </section>
    <section className="home-recent">
      <button className="summary-heading" onClick={() => navigate('/matches')}>
        <span className="summary-title"><img className="recent-history-icon" src={historyIcon} alt="" />Le tue ultime partite</span>
        <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
      </button>
      <div className="recent-list">
        {recentDetails.map(({ match, points, player }) => {
          let playerSets = 0;
          let opponentSets = 0;
          for (let setNumber = 1; setNumber <= match.number_of_sets; setNumber += 1) {
            const score = deriveSetScore(points, setNumber, match);
            if (score.player > score.opponent) playerSets += 1;
            if (score.opponent > score.player) opponentSets += 1;
          }
          const inProgress = match.status_id === STATUS.in_progress;
          const upcoming = match.status_id === STATUS.upcoming;
          const won = !inProgress && !upcoming && playerSets > opponentSets;
          const setLabels = [1, 2, 3].map(setNumber => deriveSetScore(points, setNumber, match)).filter(score => score.player || score.opponent);
          const scoreText = setLabels.map(score => `${score.player}-${score.opponent}`).join(' ');
          return <button className="recent-match" key={match.id} onClick={() => navigate(`/match/${match.id}`)}>
            <img className="recent-match-ball" src={tennisBallIcon} alt="" />
            <span className="recent-info"><strong>{playerShortName(player)} vs {match.opponent}</strong><small>{upcoming ? scheduleLabel(match) : new Date(match.match_date).toLocaleDateString('it-IT')}</small></span>
            <strong className="recent-score">{scoreText || '—'}</strong>
            <span className={`match-result ${upcoming ? 'upcoming' : inProgress ? 'in-progress' : won ? 'win' : 'loss'}`}>
              {upcoming ? statusLabel(STATUS.upcoming, 'match') : inProgress ? statusLabel(STATUS.in_progress, 'match') : won ? 'Vinta' : 'Persa'}
            </span>
            <svg className="recent-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
          </button>;
        })}
        {!matches.length && <div className="empty-state"><strong>Nessuna partita</strong><span>Crea la prima partita per iniziare il tracking.</span></div>}
      </div>
    </section>
    {sharedRows && sharedRows.length > 0 && <section className="home-recent" aria-label="Condivisi con me">
      <button className="summary-heading" onClick={() => navigate('/condivisi')}>
        <span className="summary-title"><img className="recent-history-icon" src={trendIcon} alt="" />Condivisi con me</span>
        <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
      </button>
      <div className="recent-list">
        {sharedRows.slice(0, 3).map(row => <button className="recent-match" key={row.id} onClick={() => navigate(`/condivisi/${row.id}`)}>
          <img className="recent-match-ball" src={statisticsIcon} alt="" />
          <span className="recent-info"><strong>{RESOURCE_LABELS[row.resource_type]}</strong><small>{describeResource(row.resource_type, row.summary)}</small></span>
          <span className="match-result upcoming">Sola lettura</span>
          <svg className="recent-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
        </button>)}
      </div>
    </section>}
    {newOpen && <NewMatch initialPlayerId={initialPlayerId} onClose={() => setNewOpen(false)} />}
  </div>;
}
