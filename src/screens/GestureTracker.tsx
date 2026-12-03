import './GestureTracker.css';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import {
  automaticOutcome, genericOutcome, isOpponentChoice, outcomeLabel, outcomeOptions,
  type GestureDirection, type OutcomeChoice,
} from '../features/scoring/gestureOutcome';
import { pointOutcomeLabel } from '../features/scoring/pointTypes';
import type { Side } from '../features/scoring/scoring';
import type { Point, PointContext } from '../types';
import { ContextChips } from './PointContextChips';
import { contextAllowed, contextTag } from '../features/scoring/pointContext';
import freeErrorIcon from '../assets/icone/currentgame/errore-gratuito-chiaro.svg';
import doubleFaultIcon from '../assets/icone/currentgame/doppio-fallo-chiaro.svg';
import pointLostIcon from '../assets/icone/currentgame/perso-chiaro.svg';
import greatShotIcon from '../assets/icone/currentgame/bel-colpo-chiaro.svg';
import pointWonIcon from '../assets/icone/currentgame/vinto-chiaro.svg';
import aceIcon from '../assets/icone/currentgame/ace-chiaro.svg';

/** Movement under this distance (px) is a tap (+1 shot); beyond it the gesture is a drag and never counts as a shot. */
const TAP_SLOP = 10;
/** Drag distance (px) beyond which releasing records the point. */
const DRAG_THRESHOLD = 80;
/** Maximum visual displacement of the pad while dragging (it follows the finger with resistance). */
const MAX_VISUAL_SHIFT = 22;
const TOAST_MS = 4000;
const MAX_SHOTS = 99;

export interface GestureRecord {
  direction: GestureDirection;
  /** Omitted for the automatic double fault and for the generic outcome. */
  choice?: OutcomeChoice;
  shotCount: number;
  /** "In attacco" / "In difesa" chip of the outcome sheet (only with more than 1 shot); null or omitted: none. */
  context?: PointContext | null;
}

const shotsLabel = (count: number) => count === 1 ? '1 colpo' : `${count} colpi`;

const CHOICE_ICON: Record<OutcomeChoice, string> = {
  ace: aceIcon, won: pointWonIcon, great_shot: greatShotIcon, double_fault: doubleFaultIcon, free_error: freeErrorIcon, lost: pointLostIcon,
};

interface OverlayState { direction: GestureDirection; server: Side; shotCount: number }

export function GesturePanel({
  server, shotCount, onShotCountChange, secondBall, onSecondBallChange, disabled, locked, lastPoint, onUndo, onEditShots,
  onRecord, alternativeButtons, showCoach, onCoachDismiss, outcomeChoice, outcomeCountdownMs, readOnly,
}: {
  server: Side;
  shotCount: number;
  onShotCountChange: (count: number) => void;
  secondBall: boolean;
  onSecondBallChange: (second: boolean) => void;
  /** The match is over or the selected game is concluded: no point can be recorded. */
  disabled: boolean;
  /** A sheet or dialog of the tracker is open: the pad ignores taps and drags. */
  locked: boolean;
  lastPoint: Point | null;
  onUndo: () => Promise<void>;
  onEditShots: () => void;
  onRecord: (record: GestureRecord) => Promise<boolean>;
  alternativeButtons: boolean;
  showCoach: boolean;
  onCoachDismiss: () => void;
  /** The outcome overlay opens after the gesture; when false the generic outcome (Vinto / Perso) is recorded at once. */
  outcomeChoice: boolean;
  /** Outcome overlay countdown: when it runs out the generic outcome (Vinto / Perso) is recorded; null = no countdown. */
  outcomeCountdownMs: number | null;
  /** The match is scored by another account: the pad and the controls only show the live state, and touching them
   *  calls onBlocked (the "Solo … può aggiornare" notice). shotCount and secondBall are then the scorer's live values. */
  readOnly?: { scorerName: string; onBlocked: () => void };
}) {
  if (readOnly) return <ReadOnlyGesturePanel shotCount={shotCount} secondBall={secondBall} lastPoint={lastPoint} {...readOnly} />;
  return <ScoringGesturePanel {...{
    server, shotCount, onShotCountChange, secondBall, onSecondBallChange, disabled, locked, lastPoint, onUndo, onEditShots,
    onRecord, alternativeButtons, showCoach, onCoachDismiss, outcomeChoice, outcomeCountdownMs,
  }} />;
}

const lastPointText = (lastPoint: Point | null) => lastPoint
  ? `${pointOutcomeLabel(lastPoint)} · ${lastPoint.second_serve ? 2 : 1}ª · ${shotsLabel(lastPoint.shot_count)}`
  : 'nessun punto';

function LastPoint({ lastPoint }: { lastPoint: Point | null }) {
  return <div className="gs-last">
    <span className={`gs-last-dot${lastPoint ? lastPoint.won ? ' won' : ' lost' : ''}`} aria-hidden="true" />
    <span className="gs-last-label">Ultimo:</span>
    <span className="gs-last-text">{lastPointText(lastPoint)}</span>
  </div>;
}

const eyeIcon = (size: number) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#C8F03A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const lockIcon = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4A5872" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

/** Read-only gesture screen: last point, a disabled pad with the live shot count, disabled ball pill and pencil. No tap,
 *  drag or arrow key records anything; no outcome sheet, double fault toast or coach mark. */
function ReadOnlyGesturePanel({ shotCount, secondBall, lastPoint, scorerName, onBlocked }: {
  shotCount: number;
  secondBall: boolean;
  lastPoint: Point | null;
  scorerName: string;
  onBlocked: () => void;
}) {
  return <div className="gs-panel readonly">
    <div className="gs-status"><LastPoint lastPoint={lastPoint} /></div>
    <button type="button" className="gs-pad gs-pad-readonly" aria-disabled="true" onClick={onBlocked}
      aria-label={`Pulsante colpi e punti non disponibile: stai guardando. Colpi dello scambio: ${shotCount}`}>
      <span className="gs-ro-eye">{eyeIcon(26)}</span>
      <span className="gs-count-label">COLPI</span>
      <span className="gs-count">{shotCount}</span>
      <span className="gs-ro-title">Stai guardando</span>
      <span className="gs-ro-sub">{lockIcon}Colpi e punti li segna {scorerName}</span>
    </button>
    <div className="gs-serve">
      <span className="gs-serve-label">Servizio</span>
      <button type="button" className="gs-balls" aria-disabled="true" onClick={onBlocked}
        aria-label={`Palla di servizio: ${secondBall ? 'seconda' : 'prima'}. Non modificabile`}>
        <span className={secondBall ? '' : 'on'}>1ª palla</span>
        <span className={secondBall ? 'on' : ''}>2ª palla</span>
      </button>
      <button type="button" className="gs-edit" aria-disabled="true" onClick={onBlocked} aria-label="Modifica numero di colpi. Non disponibile">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9AA6BA" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></svg>
      </button>
    </div>
  </div>;
}

function ScoringGesturePanel({
  server, shotCount, onShotCountChange, secondBall, onSecondBallChange, disabled, locked, lastPoint, onUndo, onEditShots,
  onRecord, alternativeButtons, showCoach, onCoachDismiss, outcomeChoice, outcomeCountdownMs,
}: {
  server: Side;
  shotCount: number;
  onShotCountChange: (count: number) => void;
  secondBall: boolean;
  onSecondBallChange: (second: boolean) => void;
  disabled: boolean;
  locked: boolean;
  lastPoint: Point | null;
  onUndo: () => Promise<void>;
  onEditShots: () => void;
  onRecord: (record: GestureRecord) => Promise<boolean>;
  alternativeButtons: boolean;
  showCoach: boolean;
  onCoachDismiss: () => void;
  outcomeChoice: boolean;
  outcomeCountdownMs: number | null;
}) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [overlay, setOverlay] = useState<OverlayState | null>(null);
  const [toast, setToast] = useState<{ server: Side; key: number } | null>(null);
  const drag = useRef<{ startY: number; dragging: boolean; armed: GestureDirection | null } | null>(null);
  const suppressClick = useRef(false);
  const saving = useRef(false);
  const padRef = useRef<HTMLButtonElement>(null);
  const inputOff = disabled || locked || overlay !== null || showCoach;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function record(entry: GestureRecord): Promise<boolean> {
    if (saving.current) return false;
    saving.current = true;
    try { return await onRecord(entry); } finally { saving.current = false; }
  }

  /** End of the rally: automatic double fault (rules A-lose, B-win), the outcome overlay, or, with the outcome choice
   *  off, the generic outcome at once. */
  async function endPoint(direction: GestureDirection) {
    if (inputOff || saving.current) return;
    const automatic = automaticOutcome(server, shotCount, direction);
    if (automatic) {
      if (await record({ direction, shotCount })) setToast({ server, key: Date.now() });
      return;
    }
    setToast(null);
    if (!outcomeChoice) { await record({ direction, shotCount }); return; }
    setOverlay({ direction, server, shotCount });
  }

  async function finishOverlay(choice: OutcomeChoice | undefined, shots: number, context: PointContext | null) {
    const current = overlay;
    if (!current) return;
    setOverlay(null);
    await record({ direction: current.direction, choice, shotCount: shots, context });
  }

  function addShot() {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (inputOff) return;
    onShotCountChange(Math.min(MAX_SHOTS, shotCount + 1));
  }
  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (inputOff || (event.pointerType === 'mouse' && event.button !== 0)) return;
    drag.current = { startY: event.clientY, dragging: false, armed: null };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Capture is optional. */ }
  }
  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current) return;
    const delta = event.clientY - current.startY;
    if (!current.dragging && Math.abs(delta) > TAP_SLOP) { current.dragging = true; setDragging(true); }
    if (!current.dragging) return;
    setDy(delta);
    const armed = delta <= -DRAG_THRESHOLD ? 'win' : delta >= DRAG_THRESHOLD ? 'lose' : null;
    // Haptic feedback when the threshold is crossed (where the platform allows it).
    if (armed && armed !== current.armed) { try { navigator.vibrate?.(12); } catch { /* Not supported. */ } }
    current.armed = armed;
  }
  function pointerUp(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    drag.current = null;
    if (!current?.dragging) return; // A tap: the click handler adds the shot.
    // The click that follows a drag must not count as a shot.
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 300);
    const delta = event.clientY - current.startY;
    setDy(0);
    setDragging(false);
    if (delta <= -DRAG_THRESHOLD) void endPoint('win');
    else if (delta >= DRAG_THRESHOLD) void endPoint('lose');
  }
  function pointerCancel() {
    drag.current = null;
    setDy(0);
    setDragging(false);
  }
  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowUp') { event.preventDefault(); void endPoint('win'); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); void endPoint('lose'); }
  }

  const up = dy < 0 ? Math.min(-dy / DRAG_THRESHOLD, 1) : 0;
  const down = dy > 0 ? Math.min(dy / DRAG_THRESHOLD, 1) : 0;
  const armedUp = dy <= -DRAG_THRESHOLD;
  const armedDown = dy >= DRAG_THRESHOLD;
  const shift = Math.sign(dy) * Math.min(Math.abs(dy) * 0.3, MAX_VISUAL_SHIFT);
  const padStyle = {
    '--gs-pad-shift': `${shift}px`,
    '--gs-pad-scale': dragging ? 1.015 : 1,
    backgroundImage: armedUp || armedDown ? 'none'
      : up > 0 ? `linear-gradient(180deg, rgba(31,166,74,${(0.85 * up).toFixed(2)}) 0%, rgba(31,166,74,0) 60%)`
      : down > 0 ? `linear-gradient(0deg, rgba(229,72,77,${(0.85 * down).toFixed(2)}) 0%, rgba(229,72,77,0) 60%)`
      : 'none',
  } as CSSProperties;
  const padClass = ['gs-pad', armedUp ? 'armed-up' : '', armedDown ? 'armed-down' : '', dragging ? 'dragging' : '', alternativeButtons ? 'short' : ''].filter(Boolean).join(' ');

  return <div className="gs-panel">
    <div className="gs-status">
      <LastPoint lastPoint={lastPoint} />
      <button className="gs-undo" onClick={() => { setToast(null); void onUndo(); }} disabled={!lastPoint} aria-label="Annulla ultimo punto">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12" /></svg>
        Annulla
      </button>
    </div>

    <button ref={padRef} className={padClass} style={padStyle} disabled={disabled}
      aria-label={`Colpi: ${shotCount}. Tocca per aggiungere un colpo. Trascina in su, o freccia su, per punto vinto; in giù, o freccia giù, per punto perso.`}
      onClick={addShot} onKeyDown={keyDown}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}
      onContextMenu={event => event.preventDefault()}>
      <span className={`gs-hint top${armedUp ? ' on' : ''}`}>
        <svg width="22" height="14" viewBox="0 0 26 16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12l9-8 9 8" /></svg>
        {armedUp ? 'Rilascia → Punto vinto' : 'PUNTO VINTO'}
      </span>
      {armedUp ? <>
        <svg width="88" height="88" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <span className="gs-release">Rilascia</span>
        <span className="gs-release-sub">Punto vinto</span>
      </> : armedDown ? <>
        <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        <span className="gs-release">Rilascia</span>
        <span className="gs-release-sub">Punto perso</span>
      </> : <>
        <span className="gs-count-label">COLPI</span>
        <span className="gs-count">{shotCount}</span>
        <span className="gs-tap">tocca&nbsp;+1</span>
      </>}
      <span className={`gs-hint bottom${armedDown ? ' on' : ''}`}>
        {armedDown ? 'Rilascia → Punto perso' : 'PUNTO PERSO'}
        <svg width="22" height="14" viewBox="0 0 26 16" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4l9 8 9-8" /></svg>
      </span>
    </button>

    {alternativeButtons && <div className="gs-alt">
      <button className="gs-alt-button won" onClick={() => void endPoint('win')} disabled={disabled}>
        <span aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg></span>
        Punto vinto
      </button>
      <button className="gs-alt-button lost" onClick={() => void endPoint('lose')} disabled={disabled}>
        <span aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12l7 7 7-7" /></svg></span>
        Punto perso
      </button>
    </div>}

    <div className="gs-serve">
      <span className="gs-serve-label">Servizio</span>
      <button className="gs-balls" onClick={() => onSecondBallChange(!secondBall)} disabled={disabled} aria-pressed={secondBall}
        aria-label={`Palla di servizio: ${secondBall ? 'seconda' : 'prima'}. Tocca per cambiare`}>
        <span className={secondBall ? '' : 'on'}>1ª palla</span>
        <span className={secondBall ? 'on' : ''}>2ª palla</span>
      </button>
      <button className="gs-edit" onClick={onEditShots} disabled={disabled || overlay !== null} aria-label="Modifica numero di colpi">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></svg>
      </button>
    </div>

    {toast && createPortal(<div className="gs-toast" role="status" key={toast.key}>
      <span className="gs-toast-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 48 48"><path d="M5 15l15 15M20 15 5 30" stroke="#FF8A8F" strokeWidth="6" strokeLinecap="round" /><path d="M27 15l15 15M42 15 27 30" stroke="#FFB3B6" strokeWidth="6" strokeLinecap="round" /></svg></span>
      <span className="gs-toast-text">
        <strong>{toast.server === 'player' ? 'Doppio fallo' : 'Doppio fallo avversario'}</strong>
        <small className={toast.server === 'player' ? 'lost' : 'won'}>{toast.server === 'player' ? 'Punto perso' : 'Punto vinto'} · 2ª palla registrata</small>
      </span>
      <button onClick={() => { setToast(null); void onUndo(); }}>Annulla</button>
      <span className="gs-toast-progress" aria-hidden="true" />
    </div>, document.body)}

    {/* Rendered on body, above the set/game navigation and the point history that follow the panel. */}
    {overlay && createPortal(<OutcomeSheet key={`${overlay.direction}-${overlay.server}`} {...overlay} secondBall={secondBall} countdownMs={outcomeCountdownMs} onFinish={finishOverlay} />, document.body)}
    {showCoach && createPortal(<GestureCoach padRef={padRef} onDismiss={onCoachDismiss} />, document.body)}
  </div>;
}

/** "Com'è finito il punto?" sheet: two outcomes for the shots counted, a countdown that records the generic outcome
 *  (none when countdownMs is null: the sheet waits for a choice or «Salta»), a shot correction that pauses the
 *  countdown and recomputes the options and, with more than 1 shot, the optional "In attacco" / "In difesa" chips: they
 *  are chosen before the outcome (which saves the point at once) and pause the countdown too. */
function OutcomeSheet({ direction, server, shotCount, secondBall, countdownMs, onFinish }: OverlayState & {
  secondBall: boolean;
  countdownMs: number | null;
  onFinish: (choice: OutcomeChoice | undefined, shots: number, context: PointContext | null) => void;
}) {
  const [shots, setShots] = useState(shotCount);
  const [paused, setPaused] = useState(false);
  const [context, setContext] = useState<PointContext | null>(null);
  const finished = useRef(false);
  const shotsRef = useRef(shots);
  const contextRef = useRef<PointContext | null>(null);
  const finishRef = useRef(onFinish);
  // The context applies only to rallies of more than 1 shot: lowering the shots to 1 drops it.
  const activeContext = contextAllowed(shots) ? context : null;
  useEffect(() => { shotsRef.current = shots; contextRef.current = activeContext; finishRef.current = onFinish; });
  const firstOptionRef = useRef<HTMLButtonElement>(null);
  const win = direction === 'win';

  function finish(choice: OutcomeChoice | undefined) {
    if (finished.current) return;
    finished.current = true;
    finishRef.current(choice, shotsRef.current, contextRef.current);
  }
  useEffect(() => { firstOptionRef.current?.focus(); }, []);
  useEffect(() => {
    if (paused || countdownMs === null) return;
    const timer = window.setTimeout(() => finish(undefined), countdownMs);
    return () => window.clearTimeout(timer);
  }, [paused, countdownMs]);

  function adjust(delta: number) {
    setPaused(true);
    setShots(current => Math.max(0, Math.min(MAX_SHOTS, current + delta)));
  }
  function pickContext(next: PointContext | null) {
    setPaused(true);
    setContext(next);
  }

  const options = outcomeOptions(server, shots, direction);
  const skipLabel = `Salta · registra «${outcomeLabel(genericOutcome(direction), server)}»`;
  return <div className="gs-overlay" onKeyDown={event => { if (event.key === 'Escape') finish(undefined); }}>
    <button className="gs-overlay-backdrop" onClick={() => finish(undefined)} aria-label={skipLabel} tabIndex={-1} />
    <section className={`gs-sheet ${win ? 'won' : 'lost'}`} role="dialog" aria-modal="true" aria-labelledby="gs-sheet-title" aria-describedby="gs-sheet-sub">
      <div className="gs-sheet-handle" aria-hidden="true" />
      <div className="gs-sheet-head">
        <span className="gs-sheet-badge" aria-hidden="true">
          {win
            ? <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#15803D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#C9353B" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>}
        </span>
        <div className="gs-sheet-titles">
          <div className="gs-sheet-kicker">{win ? 'PUNTO VINTO' : 'PUNTO PERSO'}</div>
          <h2 id="gs-sheet-title">Com’è finito il punto?</h2>
          <p id="gs-sheet-sub">{paused
            ? activeContext ? 'In pausa · scegli l’esito quando vuoi' : 'In pausa · scegli quando vuoi'
            : countdownMs === null ? 'Facoltativo · scegli quando vuoi' : 'Facoltativo · si chiude da solo'}</p>
        </div>
        <button className="gs-sheet-skip" onClick={() => finish(undefined)} aria-label={skipLabel}>
          {countdownMs !== null && <svg className={`gs-ring${paused ? ' paused' : ''}`} width="44" height="44" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="16" fill="none" stroke="#D3DCEC" strokeWidth="3" />
            <circle className="gs-ring-progress" cx="20" cy="20" r="16" fill="none" stroke="#0B2A5B" strokeWidth="3" strokeLinecap="round" strokeDasharray="100.5"
              style={{ animationDuration: `${countdownMs}ms` }} />
          </svg>}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {contextAllowed(shots) && <ContextChips value={activeContext} onChange={pickContext} variant="sheet" />}
      <div className="gs-options">
        {options.map((choice, index) => <button key={choice} ref={index === 0 ? firstOptionRef : undefined} className="gs-option" onClick={() => finish(choice)}
          aria-label={activeContext ? `${outcomeLabel(choice, server)}, ${contextTag(activeContext).toLowerCase()}` : undefined}>
          {isOpponentChoice(choice, server) && <span className="gs-option-opp">AVV.</span>}
          {activeContext && <span className="pc-tag">{contextTag(activeContext)}</span>}
          <img src={CHOICE_ICON[choice]} alt="" />
          <span>{outcomeLabel(choice, server)}</span>
        </button>)}
      </div>
      {contextAllowed(shots) && <p className="pc-hint">{activeContext
        ? 'Il contesto viene salvato con l’esito che tocchi. Toccando di nuovo il chip lo togli.'
        : 'Tocca un contesto solo se è chiaro: se non tocchi nulla il punto resta senza contesto.'}</p>}
      <div className="gs-sheet-foot">
        <span className="gs-sheet-ball">{secondBall ? '2ª palla' : '1ª palla'}</span>
        <div className="gs-sheet-shots" role="group" aria-label="Colpi dello scambio">
          <button onClick={() => adjust(-1)} aria-label="Un colpo in meno" disabled={shots === 0}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
          </button>
          <output aria-live="polite">{shotsLabel(shots)}</output>
          <button onClick={() => adjust(1)} aria-label="Un colpo in più" disabled={shots === MAX_SHOTS}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </div>
      </div>
      <button className="gs-sheet-skip-text" onClick={() => finish(undefined)}>{skipLabel}</button>
    </section>
  </div>;
}

/** First-use guide: dims the screen around the pad, shown once (the flag is saved by the caller). */
function GestureCoach({ padRef, onDismiss }: { padRef: RefObject<HTMLButtonElement | null>; onDismiss: () => void }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    try { window.scrollTo(0, 0); } catch { /* jsdom */ }
    const measure = () => setRect(padRef.current?.getBoundingClientRect() ?? null);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [padRef]);
  useEffect(() => { buttonRef.current?.focus(); }, []);

  return <div className="gs-coach" role="dialog" aria-modal="true" aria-labelledby="gs-coach-title" aria-describedby="gs-coach-text"
    onKeyDown={event => { if (event.key === 'Escape') onDismiss(); }}>
    {rect && <div className="gs-coach-spot" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} />}
    <div className="gs-coach-head">
      <div className="gs-coach-kicker">NUOVO</div>
      <h2 id="gs-coach-title">Un solo pulsante per tutto lo scambio</h2>
      <p id="gs-coach-text">Tocca a ogni colpo (+1). Quando il punto finisce, trascina.</p>
      <button ref={buttonRef} onClick={onDismiss}>Ho capito</button>
    </div>
    {rect && <>
      <span className="gs-coach-tag won" style={{ top: Math.max(8, rect.top - 60) }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        Trascina su · Punto vinto
      </span>
      <span className="gs-coach-tag lost" style={{ top: rect.bottom + 18 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12l7 7 7-7" /></svg>
        Trascina giù · Punto perso
      </span>
    </>}
  </div>;
}
