import { POINT_TYPE, type PointTypeId } from './pointTypes';
import type { Side } from './scoring';

/** Gesture tracker ("Gestuale") outcome rules. "Win" and "lose" always refer to my player; who the outcome is credited
 *  to is never chosen by the user: it follows from the direction and from who is serving.
 *
 *  A) I serve, 0–1 shots:       win → overlay Ace / Vinto;            lose → automatic double fault (no overlay).
 *  B) Opponent serves, 0–1:     win → automatic opponent double fault; lose → overlay Ace avversario / Perso.
 *  C) Anyone serves, > 1 shot:  win → overlay Vinto / Bel colpo;       lose → overlay Errore gratuito / Perso.
 *
 *  When the shots are corrected in the overlay down to 0–1 in a double-fault case, the overlay offers the double fault
 *  and the generic outcome. */

export type GestureDirection = 'win' | 'lose';
/** Outcome picked in the overlay (ace and double_fault refer to the server). */
export type OutcomeChoice = 'ace' | 'won' | 'great_shot' | 'double_fault' | 'free_error' | 'lost';

export interface PointOutcomeInput {
  server: Side;
  /** Shots counted for the rally (pad taps, or the overlay correction). */
  shotCount: number;
  direction: GestureDirection;
  /** Overlay choice; omitted for the automatic double fault and for the generic outcome (timeout, "Salta"). */
  choice?: OutcomeChoice;
  /** "Servizio" selector on the second ball. */
  secondBall?: boolean;
}

export interface PointOutcome {
  /** true when my player wins the point. */
  won: boolean;
  pointTypeId: PointTypeId;
  secondServe: boolean;
  shotCount: number;
  choice: OutcomeChoice;
}

/** A rally of at most one shot: only the serve was (possibly) hit. */
export const isShortRally = (shotCount: number) => shotCount <= 1;

/** Double fault recorded without an overlay (rules A-lose and B-win), or null when the overlay must be shown. */
export function automaticOutcome(server: Side, shotCount: number, direction: GestureDirection): OutcomeChoice | null {
  if (!isShortRally(shotCount)) return null;
  if (server === 'player' && direction === 'lose') return 'double_fault';
  if (server === 'opponent' && direction === 'win') return 'double_fault';
  return null;
}

/** The two overlay options for the current shot count, in display order. */
export function outcomeOptions(server: Side, shotCount: number, direction: GestureDirection): [OutcomeChoice, OutcomeChoice] {
  if (!isShortRally(shotCount)) return direction === 'win' ? ['won', 'great_shot'] : ['free_error', 'lost'];
  if (direction === 'win') return server === 'player' ? ['ace', 'won'] : ['double_fault', 'won'];
  return server === 'opponent' ? ['ace', 'lost'] : ['double_fault', 'lost'];
}

/** Generic outcome registered when the overlay times out or is skipped. */
export const genericOutcome = (direction: GestureDirection): OutcomeChoice => direction === 'win' ? 'won' : 'lost';

const CHOICE_POINT_TYPE: Record<OutcomeChoice, PointTypeId> = {
  ace: POINT_TYPE.ace,
  won: POINT_TYPE.win,
  great_shot: POINT_TYPE.great_shot,
  double_fault: POINT_TYPE.double_fault,
  free_error: POINT_TYPE.free_error,
  lost: POINT_TYPE.lose,
};

/** Resolves what is saved for a point ended with the gesture (or the alternative buttons). Throws when the choice is
 *  not one the rules allow for this server, shot count and direction. */
export function resolvePointOutcome({ server, shotCount, direction, choice, secondBall = false }: PointOutcomeInput): PointOutcome {
  const automatic = automaticOutcome(server, shotCount, direction);
  const picked = choice ?? automatic ?? genericOutcome(direction);
  const allowed = automatic && !choice ? [automatic] : outcomeOptions(server, shotCount, direction);
  if (!allowed.includes(picked)) throw new Error(`Esito «${picked}» non ammesso per questo punto.`);
  const short = isShortRally(shotCount);
  // Ace and double fault end on the serve (1 shot); a short rally ended otherwise ended on the return (2 shots).
  const shots = picked === 'ace' || picked === 'double_fault' ? 1 : short ? 2 : shotCount;
  return {
    won: direction === 'win',
    pointTypeId: CHOICE_POINT_TYPE[picked],
    secondServe: picked === 'double_fault' || secondBall,
    shotCount: shots,
    choice: picked,
  };
}

/** Overlay / toast label of a choice, from my player's point of view. */
export function outcomeLabel(choice: OutcomeChoice, server: Side): string {
  const opponentServe = server === 'opponent';
  switch (choice) {
    case 'ace': return opponentServe ? 'Ace avversario' : 'Ace';
    case 'double_fault': return opponentServe ? 'Doppio fallo avversario' : 'Doppio fallo';
    case 'won': return 'Vinto';
    case 'great_shot': return 'Bel colpo';
    case 'free_error': return 'Errore gratuito';
    case 'lost': return 'Perso';
  }
}

/** True for choices credited to the opponent (shown with the "AVV." badge). */
export const isOpponentChoice = (choice: OutcomeChoice, server: Side) =>
  server === 'opponent' && (choice === 'ace' || choice === 'double_fault');
