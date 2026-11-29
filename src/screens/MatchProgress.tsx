import './MatchProgress.css';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  courtChangeBeforeGame, deriveGameScore, deriveSetScore, getGameServer, isSetComplete, isSuperTiebreakSet, pointsToGame,
  sortedPoints, tiebreakTarget, visibleGameNumbers, visibleSetNumbers, type Side,
} from '../features/scoring/scoring';
import { pointOutcomeLabel } from '../features/scoring/pointTypes';
import type { Match, ScoredPoint } from '../types';

/** "Andamento partita": the sets played (and the one being played), the games of the selected set from the most recent,
 *  and the points of an open game. Shown at the bottom of the live match screen to whoever scores it and to whoever
 *  follows it. Everything is derived from the saved points; future sets and games are never listed. */
/** Edit / delete of a single point, offered to whoever scores the match (not to who follows it read-only). */
export interface PointActions {
  onEdit: (point: ScoredPoint) => void;
  onDelete: (point: ScoredPoint) => void;
}

export function MatchProgress({ match, points, matchOver, playerName, opponentName, pointActions }: {
  match: Match;
  points: ScoredPoint[];
  matchOver: boolean;
  /** Names shown for who serves a game and who won it (the same names as the score header). */
  playerName: string;
  opponentName: string;
  /** When given, every point of an open game has a ⋯ menu with Modifica / Elimina. */
  pointActions?: PointActions;
}) {
  const sets = visibleSetNumbers(points, match, matchOver).map(number => {
    const score = deriveSetScore(points, number, match);
    const complete = isSetComplete(score, match, number);
    return {
      number, score, complete,
      status: complete ? (score.player > score.opponent ? 'Vinto' : 'Perso') : 'In corso',
      games: visibleGameNumbers(points, match, number, complete || matchOver),
    };
  });
  // The set being played (the last one listed) is selected until another one is chosen.
  const [chosenSet, setChosenSet] = useState<number | null>(null);
  // undefined: the default (the last game of the selected set, i.e. the game being played) is open.
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);
  const selected = sets.find(set => set.number === chosenSet) ?? sets[sets.length - 1];
  const lastGame = Math.max(...selected.games);
  const open = openKey === undefined ? `${selected.number}-${lastGame}` : openKey;

  function pickSet(number: number) {
    const set = sets.find(item => item.number === number);
    setChosenSet(number);
    // Changing set opens its last game.
    setOpenKey(set ? `${number}-${Math.max(...set.games)}` : null);
  }

  // Set score after each game of the selected set, and who won each game (most recent first).
  const gameRows: GameRow[] = [];
  const setScore = { player: 0, opponent: 0 };
  for (const number of selected.games) {
    const gamePoints = sortedPoints(points, selected.number, number);
    const target = tiebreakTarget(points, match, selected.number, number);
    const result = pointsToGame(gamePoints, 'player', match.deuce_single_point, target);
    const winner: Side | null = result ? (result.player > result.opponent ? 'player' : 'opponent') : null;
    if (winner) setScore[winner] += 1;
    const liveScore = deriveGameScore(gamePoints, match.deuce_single_point, target);
    gameRows.unshift({
      number, gamePoints, target, winner, live: winner === null,
      server: getGameServer(match, points, selected.number, number),
      score: winner === null ? `${liveScore.player}-${liveScore.opponent}` : `${setScore.player}-${setScore.opponent}`,
      changeBefore: courtChangeBeforeGame(points, match, selected.number, number),
    });
  }

  return <section className="mp" aria-labelledby="mp-title">
    <div className="mp-head">
      <h2 id="mp-title">Andamento partita</h2>
      <span>Tocca un set o un game per vedere i punti</span>
    </div>

    <div className="mp-sets" role="group" aria-label="Scegli il set">
      {sets.map(set => <button key={set.number} type="button" className={`mp-set${set.number === selected.number ? ' on' : ''}`}
        aria-pressed={set.number === selected.number} onClick={() => pickSet(set.number)}>
        <span className="mp-set-label">{isSuperTiebreakSet(match, set.number) ? 'SUPER TB' : `SET ${set.number}`}</span>
        <span className="mp-set-score">{set.score.player}-{set.score.opponent}</span>
        <span className="mp-set-status">{set.status}</span>
      </button>)}
    </div>

    <div className="mp-games">
      {gameRows.map(game => {
        const key = `${selected.number}-${game.number}`;
        const isOpen = open === key;
        const title = game.target
          ? (isSuperTiebreakSet(match, selected.number) ? 'Super tie-break' : 'Tie-break')
          : `Game ${game.number}`;
        // A break: the game was won by who did not serve it (not meaningful in a tie-break).
        const isBreak = !game.live && !game.target && game.winner !== game.server;
        const sub = `Servizio ${game.server === 'player' ? playerName : opponentName}${isBreak ? ' · Break' : ''}`;
        const panelId = `mp-points-${key}`;
        const winnerName = game.winner === 'player' ? playerName : opponentName;
        return <div key={key} className="mp-game-block">
          <button type="button" className={`mp-game${isOpen ? ' open' : ''}`} aria-expanded={isOpen} aria-controls={panelId}
            onClick={() => setOpenKey(isOpen ? null : key)}>
            <span className="mp-game-titles"><span className="mp-game-title">{title}</span><span className="mp-game-sub">{sub}</span></span>
            <span className="mp-game-score">{game.score}</span>
            {game.live
              ? <span className="mp-badge live"><span className="mp-live-dot" aria-hidden="true" />In corso</span>
              : <span className={`mp-badge ${game.winner === 'player' ? 'won' : 'lost'}`} title={winnerName}>
                <span className="mp-badge-name">{winnerName}</span>
              </span>}
            <svg className="mp-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5C6B85" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          {isOpen && <GamePoints id={panelId} points={game.gamePoints} match={match} target={game.target} actions={pointActions} />}
          {game.changeBefore && <div className="mp-change">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5C6B85" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h14M14 4l4 4-4 4" /><path d="M20 16H6M10 12l-4 4 4 4" /></svg>
            Cambio campo
          </div>}
        </div>;
      })}
    </div>
  </section>;
}

interface GameRow {
  number: number;
  gamePoints: ScoredPoint[];
  target: number | null;
  winner: Side | null;
  live: boolean;
  server: Side;
  /** Points of the game being played, or the set score after a concluded game (Tu–Avv). */
  score: string;
  /** A change of ends comes before this game. */
  changeBefore: boolean;
}

/** Outcome of a point from my player's side, shortened for the opponent's double fault ("Doppio fallo avv."). */
function outcomeText(point: ScoredPoint): string {
  const label = pointOutcomeLabel(point);
  return label === 'Doppio fallo avversario' ? 'Doppio fallo avv.' : label;
}

function GamePoints({ id, points, match, target, actions }: {
  id: string;
  points: ScoredPoint[];
  match: Match;
  target: number | null;
  actions?: PointActions;
}) {
  const [menu, setMenu] = useState<{ point: ScoredPoint; anchor: HTMLButtonElement } | null>(null);
  return <div id={id} className={`mp-points${actions ? ' with-actions' : ''}`}>
    <div className="mp-points-head" aria-hidden="true"><span>TU – AVV</span><span>ESITO</span><span>COLPI</span>{actions && <span />}</div>
    {points.length === 0 && <p className="mp-points-empty">Ancora nessun punto</p>}
    {points.map((point, index) => {
      const upTo = points.slice(0, index + 1);
      const closes = pointsToGame(upTo, 'player', match.deuce_single_point, target) !== null;
      const score = deriveGameScore(upTo, match.deuce_single_point, target);
      const menuOpen = menu?.point.id === point.id;
      return <div key={point.id} className="mp-point">
        <span className="mp-point-score">{closes ? 'Game' : `${score.player}-${score.opponent}`}</span>
        <span className="mp-point-outcome">
          <span className={`mp-dot ${point.won ? 'won' : 'lost'}`} role="img" aria-label={point.won ? 'Punto vinto' : 'Punto perso'} />
          <span className="mp-point-label">{outcomeText(point)}</span>
        </span>
        <span className="mp-point-shots">{point.shot_count}</span>
        {actions && <button type="button" className={`mp-point-more${menuOpen ? ' on' : ''}`} aria-label={`Azioni punto ${index + 1}`}
          aria-haspopup="menu" aria-expanded={menuOpen}
          onClick={event => { const anchor = event.currentTarget; setMenu(menuOpen ? null : { point, anchor }); }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#5C6B85" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>}
      </div>;
    })}
    {actions && menu && <PointMenu anchor={menu.anchor} label={`Azioni punto ${points.findIndex(item => item.id === menu.point.id) + 1}`}
      onClose={() => setMenu(null)}
      onEdit={() => { setMenu(null); actions.onEdit(menu.point); }}
      onDelete={() => { setMenu(null); actions.onDelete(menu.point); }} />}
  </div>;
}

const MENU_WIDTH = 200;
const MENU_HEIGHT = 112;

/** ⋯ menu of a point: rendered on body (the games card clips its content), next to its button; closed by Escape, a
 *  touch outside or a scroll. */
function PointMenu({ anchor, label, onClose, onEdit, onDelete }: {
  anchor: HTMLButtonElement;
  label: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const below = rect.bottom + 4;
    const top = below + MENU_HEIGHT > window.innerHeight ? Math.max(8, rect.top - 4 - MENU_HEIGHT) : below;
    setPosition({ top, left: Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)) });
  }, [anchor]);
  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = () => onCloseRef.current();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !anchor.contains(target)) close();
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor]);

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') { event.preventDefault(); onClose(); anchor.focus(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus(); }
    else if (event.key === 'Tab') onClose();
  }

  return createPortal(<div ref={menuRef} className="mp-menu" role="menu" aria-label={label} onKeyDown={keyDown}
    style={{ top: position?.top ?? -9999, left: position?.left ?? -9999, width: MENU_WIDTH }}>
    <button type="button" role="menuitem" onClick={onEdit}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></svg>
      Modifica punto
    </button>
    <button type="button" role="menuitem" className="danger" onClick={onDelete}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D3343A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
      Elimina punto
    </button>
  </div>, document.body);
}
