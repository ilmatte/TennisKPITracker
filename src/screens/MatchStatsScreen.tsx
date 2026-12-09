import './MatchStats.css';
import { useState, type ReactNode } from 'react';
import { ShareButton, useShareButtonVisible, useShareFlow } from './ShareSheet';
import type { ShareDraft } from '../features/shares/types';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getMatchPoints } from '../db/database';
import { useFamily } from '../features/families/FamilyContextDefinition';
import { playerFullName, playerShortName } from '../features/players/playerNames';
import { formatDuration, matchDurationSeconds } from '../features/matches/matchTime';
import { computeMatchStats, isMatchConcluded, setScorelines, type SetScoreline, type StatsFilter } from '../features/stats/matchStats';
import { compareStat, formatStat, STAT_SECTIONS, type StatDefinition } from '../features/stats/statDefinitions';
import { matchWinner } from '../features/scoring/scoring';
import type { Match, Player, ScoredPoint } from '../types';

/** "Statistiche di fine partita": read-only statistics of a concluded match, for everyone who can see the match
 *  (scorer, other family members, viewers). Opened from the concluded match screen and from the Partite list. */
export function MatchStats() {
  const { id } = useParams();
  const { activeFamily } = useFamily();
  const navigate = useNavigate();
  const location = useLocation();
  // undefined while loading (also while the family is not known yet), null when the match does not exist.
  const match = useLiveQuery(async () => {
    if (!activeFamily) return undefined;
    if (!id) return null;
    const record = await db.matches.get(id);
    return record?.family_id === activeFamily.id && !record.deleted ? record : null;
  }, [id, activeFamily?.id]);
  const points = useLiveQuery(
    () => activeFamily && id ? getMatchPoints(activeFamily.id, id) : Promise.resolve(undefined),
    [id, activeFamily?.id],
  );
  const player = useLiveQuery(async () => match ? db.players.get(match.player_id) : undefined, [match?.player_id]);
  const tournament = useLiveQuery(
    async () => match?.tournament_id ? db.tournaments.get(match.tournament_id) : undefined,
    [match?.tournament_id],
  );
  const shareVisible = useShareButtonVisible();
  const shareFlow = useShareFlow();

  // Back to where the screen was opened from (the concluded match or the Partite list); to Partite on a direct link.
  const goBack = () => {
    if (location.key !== 'default') navigate(-1); else navigate('/matches');
  };

  if (match === undefined || (match && points === undefined)) return <div className="ms-page" aria-busy="true" />;
  if (!match) return <div className="page"><div className="empty-state">Partita non trovata</div></div>;
  if (!points || !isMatchConcluded(match, points)) {
    return <div className="ms-page">
      <StatsHero title={`${playerShortName(player)} vs ${match.opponent || 'Avversario'}`} onBack={goBack} />
      <div className="ms-sheet"><div className="ms-unavailable" role="status">
        <strong>Statistiche non ancora disponibili</strong>
        <span>Le statistiche di fine partita si vedono quando la partita è conclusa.</span>
        <button className="ms-unavailable-button" onClick={() => navigate(`/match/${match.id}`)}>Vai alla partita</button>
      </div></div>
    </div>;
  }

  const share = shareVisible ? (filter: StatsFilter) => shareFlow.open(statsShareDraft(match, filter, player)) : undefined;
  return <>
    <StatsContent match={match} points={points} playerName={playerShortName(player)}
      tournamentName={tournament && !tournament.deleted ? tournament.name : null} onBack={goBack} onShare={share} />
    {shareFlow.element}
  </>;
}

/** What "Condividi" shares from the statistics: the match, its player and the period shown. */
function statsShareDraft(match: Match, filter: StatsFilter, player: Pick<Player, 'first_name' | 'last_name'> | undefined): ShareDraft {
  return {
    resourceType: 'match_stats',
    playerId: match.player_id,
    matchIds: [match.id],
    refMatchIds: [],
    filters: { filter },
    summary: { player_name: playerFullName(player), opponent: match.opponent || 'Avversario', match_date: match.match_date, match_count: 1, n: null },
  };
}

function StatsHero({ title, onBack, onShare, children }: { title: string; onBack?: () => void; onShare?: () => void; children?: ReactNode }) {
  return <header className="ms-hero">
    <svg className="ms-waves" width="390" height="120" viewBox="0 0 390 120" aria-hidden="true"><path d="M140 110C230 100 320 72 390 18V54C330 92 230 122 140 124z" fill="#2F8F3E" opacity=".45" /><path d="M220 118C290 110 345 88 390 56V78C345 104 290 122 220 124z" fill="#C8F03A" opacity=".28" /></svg>
    {onBack && <button className="ms-back" onClick={onBack} aria-label="Indietro">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
    </button>}
    {onShare && <ShareButton variant="hero" onClick={onShare} />}
    <div className="ms-title">
      <span className="ms-kicker">STATISTICHE DI FINE PARTITA</span>
      <h1>{title}</h1>
    </div>
    {children}
  </header>;
}

const trophy = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Vincitore"><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6" /></svg>;

/** Games of one side in a set, with its tie-break points in superscript when it lost the tie-break (6⁵) or, for a
 *  super tie-break, on both sides (1¹⁰ / 0⁸). */
function SetCell({ set, side }: { set: SetScoreline; side: 'player' | 'opponent' }) {
  const games = set[side];
  const tiebreakPoints = set.tiebreak && (set.superTiebreak || set.winner !== side) ? set.tiebreak[side] : null;
  return <span className={`ms-set-cell${set.winner === side ? ' won' : ''}`}>
    {games}{tiebreakPoints !== null && <sup>{tiebreakPoints}</sup>}
  </span>;
}

/** The statistics of a concluded match. `readOnly` (a shared view) leaves out Condividi; a shared view passes onBack
 *  only to go back to its list ("Condivisi con me"), never to other matches. The period chips and the explanations
 *  stay. */
export function StatsContent({ match, points, playerName, tournamentName, onBack, onShare, readOnly = false, initialFilter = 'match', banner }: {
  match: Match;
  points: ScoredPoint[];
  playerName: string;
  tournamentName: string | null;
  onBack?: () => void;
  /** Shows the Condividi button; receives the period on screen. */
  onShare?: (filter: StatsFilter) => void;
  readOnly?: boolean;
  initialFilter?: StatsFilter;
  /** Read-only banner, above the header. */
  banner?: ReactNode;
}) {
  const [filter, setFilter] = useState<StatsFilter>(initialFilter);
  const [open, setOpen] = useState<string | null>(null);
  const opponentName = match.opponent || 'Avversario';
  const sets = setScorelines(match, points);
  const winner = matchWinner(points, match);
  const setsWon = (side: 'player' | 'opponent') => sets.filter(set => set.winner === side).length;
  const seconds = matchDurationSeconds(match, points);
  const details = [tournamentName, seconds !== null && seconds >= 60 ? formatDuration(seconds) : null].filter(Boolean).join(' · ');
  const activeFilter = filter === 'match' || sets.some(set => set.setNumber === filter) ? filter : 'match';
  const stats = computeMatchStats(match, points, activeFilter);
  const columns = { gridTemplateColumns: `minmax(0, 1fr) repeat(${sets.length}, 34px)` };

  const chips: { value: StatsFilter; label: string; score: string }[] = [
    { value: 'match', label: 'Partita', score: `${setsWon('player')}-${setsWon('opponent')}` },
    ...sets.map(set => ({ value: set.setNumber, label: `Set ${set.setNumber}`, score: `${set.player}-${set.opponent}` })),
  ];

  return <div className="ms-page">
    {banner}
    <StatsHero title={`${playerName} vs ${opponentName}`} onBack={onBack}
      onShare={!readOnly && onShare ? () => onShare(activeFilter) : undefined}>
      <div className="ms-board" role="table" aria-label="Punteggio set per set">
        <div className="ms-board-row ms-board-head" role="row" style={columns}>
          <span role="columnheader">{details}</span>
          {sets.map(set => <span key={set.setNumber} role="columnheader" aria-label={`Set ${set.setNumber}`}>S{set.setNumber}</span>)}
        </div>
        <div className="ms-board-row ms-board-player" role="row" style={columns}>
          <span role="rowheader" className="ms-board-name"><span className="ms-dot me" aria-hidden="true" />Tu · {playerName}{winner === 'player' && trophy}</span>
          {sets.map(set => <span key={set.setNumber} role="cell"><SetCell set={set} side="player" /></span>)}
        </div>
        <div className="ms-board-row ms-board-opponent" role="row" style={columns}>
          <span role="rowheader" className="ms-board-name"><span className="ms-dot opp" aria-hidden="true" />{opponentName}{winner === 'opponent' && trophy}</span>
          {sets.map(set => <span key={set.setNumber} role="cell"><SetCell set={set} side="opponent" /></span>)}
        </div>
      </div>
    </StatsHero>

    <main className="ms-sheet">
      <div className="ms-filter" role="group" aria-label="Periodo" style={{ gridTemplateColumns: `repeat(${chips.length}, minmax(0, 1fr))` }}>
        {chips.map(chip => <button key={chip.value} className={chip.value === activeFilter ? 'on' : ''} aria-pressed={chip.value === activeFilter}
          onClick={() => setFilter(chip.value)}>
          <span>{chip.label}</span><small>{chip.score}</small>
        </button>)}
      </div>

      <div className="ms-legend">
        <span className="ms-legend-side"><span className="ms-dot me-legend" aria-hidden="true" />Tu</span>
        <span className="ms-legend-side right">{opponentName}<span className="ms-dot opp-legend" aria-hidden="true" /></span>
        <span className="ms-legend-hint">Tocca una voce per il significato</span>
      </div>

      {STAT_SECTIONS.map(section => <section key={section.title} className="ms-section" aria-labelledby={`ms-sec-${section.title}`}>
        <div className="ms-section-head">
          <h2 id={`ms-sec-${section.title}`}>{section.title}</h2>
          {section.note && <span>{section.note}</span>}
        </div>
        <div className="ms-card">
          {section.items.map(definition => <StatRow key={definition.key} definition={definition}
            player={stats.player[definition.key]} opponent={stats.opponent[definition.key]} opponentName={opponentName}
            open={open === definition.key} onToggle={() => setOpen(current => current === definition.key ? null : definition.key)} />)}
        </div>
      </section>)}

      <p className="ms-footnote">ND = dato non disponibile: l'app non lo registra durante la partita, quindi non è ricostruibile. Le percentuali mostrano tra parentesi i punti su cui sono calcolate.</p>
    </main>
  </div>;
}

function StatRow({ definition, player, opponent, opponentName, open, onToggle }: {
  definition: StatDefinition;
  player: Parameters<typeof formatStat>[0];
  opponent: Parameters<typeof formatStat>[0];
  opponentName: string;
  open: boolean;
  onToggle: () => void;
}) {
  const left = formatStat(player, definition.format);
  const right = formatStat(opponent, definition.format);
  const comparison = compareStat(left, right, definition.lowerIsBetter);
  const panelId = `ms-panel-${definition.key}`;
  const spoken = (value: typeof left) => value.nd ? 'non disponibile' : value.main === '–' ? 'nessun dato' : [value.main, value.sub].filter(Boolean).join(', ');
  const valueClass = (value: typeof left, best: boolean) => `ms-value${value.comparable === null ? ' empty' : ''}${best ? ' best' : ''}`;
  return <>
    <button className={`ms-row${open ? ' open' : ''}`} aria-expanded={open} aria-controls={panelId} onClick={onToggle}
      aria-label={`${definition.label}. Tu: ${spoken(left)}. ${opponentName}: ${spoken(right)}.`}>
      <span className="ms-row-grid">
        <span className="ms-side left">
          <span className={valueClass(left, comparison.best === 'player')}>{left.main}</span>
          <span className="ms-sub">{left.sub}</span>
        </span>
        <span className="ms-label">
          <span className="ms-name">{definition.label}</span>
          <span className="ms-sigla">{definition.sigla}</span>
        </span>
        <span className="ms-side right">
          <span className={valueClass(right, comparison.best === 'opponent')}>{right.main}</span>
          <span className="ms-sub">{right.sub}</span>
        </span>
      </span>
      <span className="ms-bars" aria-hidden="true">
        <span className={`ms-track left${left.nd ? ' nd' : ''}`}><span className="ms-bar me" style={{ width: `${comparison.playerBar}%` }} /></span>
        <span className={`ms-track right${right.nd ? ' nd' : ''}`}><span className="ms-bar opp" style={{ width: `${comparison.opponentBar}%` }} /></span>
      </span>
    </button>
    <div className="ms-panel" id={panelId} hidden={!open}>
      <span>{definition.meaning}</span>
      <span><b>Come lo ricaviamo · </b>{definition.howTo}</span>
    </div>
  </>;
}
