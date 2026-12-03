import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { matchWinner } from '../features/scoring/scoring';
import { setScorelines } from '../features/stats/matchStats';
import type { Match, ScoredPoint } from '../types';

/** Sets won by each side and the score of every set ("6-4 · 3-6 · 7-6"). */
function concludedScore(match: Match, points: ScoredPoint[]) {
  const sets = setScorelines(match, points);
  return {
    player: sets.filter(set => set.winner === 'player').length,
    opponent: sets.filter(set => set.winner === 'opponent').length,
    setsText: sets.map(set => `${set.player}-${set.opponent}`).join('  ·  '),
  };
}

/** Header of a concluded match: sets won by each side (the winner's box in lime) and the pill with the set scores. */
export function ConcludedHero({ match, points }: { match: Match; points: ScoredPoint[] }) {
  const score = concludedScore(match, points);
  const winner = matchWinner(points, match);
  return <>
    <div className="cg-scores" role="group" aria-label={`Set vinti: tu ${score.player}, avversario ${score.opponent}`}>
      <div className={`cg-score-card cg-sets-card${winner === 'player' ? ' winner' : ''}`}>
        <span>Tu</span><strong>{score.player}</strong><small>SET</small>
      </div>
      <div className={`cg-score-card cg-sets-card${winner === 'opponent' ? ' winner' : ''}`}>
        <span>Avversario</span><strong>{score.opponent}</strong><small>SET</small>
      </div>
    </div>
    {score.setsText && <div className="cg-set-pills cg-final-pill"><div className="cg-set-pill">{score.setsText}</div></div>}
  </>;
}

const trophyIcon = (size: number, color: string) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6" /></svg>;

/** Body of a concluded match, in place of the point buttons: outcome, "Statistiche di fine partita", how to correct a
 *  point (only for who can edit the match) and "Torna a Partite". */
export function ConcludedPanel({ match, points, canEdit }: { match: Match; points: ScoredPoint[]; canEdit: boolean }) {
  const navigate = useNavigate();
  const tournament = useLiveQuery(
    async () => match.tournament_id ? db.tournaments.get(match.tournament_id) : undefined,
    [match.tournament_id],
  );
  const winner = matchWinner(points, match);
  const score = concludedScore(match, points);
  const opponentName = match.opponent || 'Avversario';
  const [high, low] = winner === 'opponent' ? [score.opponent, score.player] : [score.player, score.opponent];
  const summary = [
    `${high} set a ${low} contro ${opponentName}`,
    tournament && !tournament.deleted ? tournament.name : null,
  ].filter(Boolean).join(' · ');
  const title = winner === 'player' ? 'Hai vinto' : winner === 'opponent' ? 'Hai perso' : 'Partita conclusa';

  return <div className="cg-concluded-panel">
    <div className="cg-outcome">
      <span className="cg-outcome-badge">{trophyIcon(28, '#C8F03A')}</span>
      <div className="cg-outcome-text">
        <h2>{title}</h2>
        <p>{summary}</p>
      </div>
    </div>
    <button type="button" className="cg-stats-button" onClick={() => navigate(`/match/${match.id}/stats`)}>
      <span className="cg-stats-icon" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.4" strokeLinecap="round"><path d="M5 20V12M10 20V6M15 20v-9M20 20V9" /></svg>
      </span>
      <span className="cg-stats-text">
        <strong>Statistiche di fine partita</strong>
        <small>Servizio, risposta, scambi e punti vinti</small>
      </span>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
    </button>
    <button type="button" className="cg-stats-button" onClick={() => navigate(`/dashboard?${new URLSearchParams({ view: 'match', player: match.player_id, match: match.id })}`)}>
      <span className="cg-stats-icon" aria-hidden="true">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z" /></svg>
      </span>
      <span className="cg-stats-text">
        <strong>KPI di questa partita</strong>
        <small>Consistenza e analisi tecnica automatica</small>
      </span>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
    </button>
    <div className="cg-concluded-info">
      {canEdit && <p>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#17488F" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>
        <span>I pulsanti dei punti non servono più. Per correggere un punto usa <b>⋯ › Modifica partita</b>: le statistiche si aggiornano.</span>
      </p>}
      <p>
        {trophyIcon(18, '#17488F')}
        <span>Le ritrovi sempre in <b>Partite</b>: tocca la partita giocata.</span>
      </p>
    </div>
    <button type="button" className="cg-back-to-matches" onClick={() => navigate('/matches')}>Torna a Partite</button>
  </div>;
}
