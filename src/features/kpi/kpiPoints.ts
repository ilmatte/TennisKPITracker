import type { Match, PointContext, ScoredPoint } from '../../types';
import { POINT_TYPES } from '../scoring/pointTypes';
import { pointContextCode } from '../scoring/pointContext';
import { tiebreakTarget, type Side } from '../scoring/scoring';

/** KPI · Consistenza: the points of a match seen from the match player ("tu", the player whose KPIs are computed),
 *  enriched with what the KPIs need and the stored point does not say directly (pressure situations from the score
 *  before the point, who served and who won the game, tie-break). Reference: design/kpi-consistenza/riferimento. */

/** Pressure situations, from the score before the point. bpContro: break point against the player (the player serves);
 *  bpFavore: break point for the player (the player returns). With "punto secco al 40-40" the deciding point is both
 *  'deuce' and a break point. */
export type Situation = '30-30' | 'deuce' | 'bpContro' | 'bpFavore' | 'tb';

/** point_types code. ace and double_fault refer to the server; the others to the player. */
export type PointOutcome = 'double_fault' | 'free_error' | 'lose' | 'win' | 'ace' | 'great_shot';

export interface KpiPoint {
  /** The player served the point. */
  serving: boolean;
  /** The server played the second ball (always true for a double fault). */
  secondServe: boolean;
  /** Shots of the rally, the valid serve and the missed shot included (ace and double fault = 1). */
  shots: number;
  /** The player won the point. */
  won: boolean;
  outcome: PointOutcome;
  /** "In attacco" / "In difesa" chip; null when not chosen. */
  context: PointContext | null;
  /** The match records the context (at least one point has it). Matches recorded before the chips existed have no
   *  context at all: there attack and defence are missing data, not zero. */
  contextTracked: boolean;
  sit: Situation[];
  /** At least one pressure situation. */
  press: boolean;
  /** Game index, unique inside the set of points passed to computeKpis. */
  game: number;
  tb: boolean;
  /** Who served the game (for a tie-break, its first point). */
  gameServer: Side;
  /** Who won the game; null when it was left unfinished. */
  gameWinner: Side | null;
}

const OUTCOME_BY_TYPE = new Map(POINT_TYPES.map(type => [type.id, type.code as PointOutcome]));

/** Active points of one match in chronological order (set, game, point number). */
function chronological(points: readonly ScoredPoint[]): ScoredPoint[] {
  return points.filter(point => !point.deleted)
    .sort((a, b) => a.set_number - b.set_number || a.game_number - b.game_number || a.point_number - b.point_number);
}

/** Converts the stored points of ONE match to KPI points: pressure situations from the score before every point
 *  (30-30, parità / punto decisivo, palla break contro o a favore, tie-break), who served and who won each game. */
export function deriveContext(match: Pick<Match, 'deuce_single_point' | 'number_of_sets' | 'last_set_type' | 'super_tiebreak_target' | 'tiebreak_target' | 'games_to_win_set' | 'short_set_tiebreak_at'>, points: readonly ScoredPoint[]): KpiPoint[] {
  const all = chronological(points);
  const contextTracked = all.some(point => pointContextCode(point.context_id) !== null);
  const byGame: ScoredPoint[][] = [];
  for (const point of all) {
    const last = byGame.at(-1);
    if (last && last[0].set_number === point.set_number && last[0].game_number === point.game_number) last.push(point);
    else byGame.push([point]);
  }
  const result: KpiPoint[] = [];
  byGame.forEach((gamePoints, gameIndex) => {
    const { set_number: setNumber, game_number: gameNumber } = gamePoints[0];
    const target = tiebreakTarget(all, match as Match, setNumber, gameNumber);
    const tb = target !== null;
    const gameServer: Side = gamePoints[0].serving ? 'player' : 'opponent';
    let serverPoints = 0;
    let receiverPoints = 0;
    let playerPoints = 0;
    let opponentPoints = 0;
    let gameWinner: Side | null = null;
    const enriched = gamePoints.map((point): KpiPoint => {
      const sit: Situation[] = [];
      if (tb) {
        sit.push('tb');
      } else {
        const sp = serverPoints;
        const rp = receiverPoints;
        if (sp === 2 && rp === 2) sit.push('30-30');
        if (sp >= 3 && rp >= 3 && sp === rp) sit.push('deuce');
        if (rp >= 3 && (rp > sp || (match.deuce_single_point && rp === sp))) {
          sit.push(gameServer === 'player' ? 'bpContro' : 'bpFavore');
        }
      }
      if (point.won === (gameServer === 'player')) serverPoints += 1; else receiverPoints += 1;
      if (point.won) playerPoints += 1; else opponentPoints += 1;
      if (gameWinner === null) gameWinner = gameDecided(tb, target, match.deuce_single_point, gameServer, serverPoints, receiverPoints, playerPoints, opponentPoints);
      return {
        serving: point.serving,
        secondServe: point.second_serve,
        shots: point.shot_count,
        won: point.won,
        outcome: OUTCOME_BY_TYPE.get(point.point_type_id) ?? (point.won ? 'win' : 'lose'),
        context: pointContextCode(point.context_id),
        contextTracked,
        sit,
        press: sit.length > 0,
        game: gameIndex,
        tb,
        gameServer,
        gameWinner: null,
      };
    });
    for (const point of enriched) point.gameWinner = gameWinner;
    result.push(...enriched);
  });
  return result;
}

function gameDecided(tb: boolean, target: number | null, deuceSinglePoint: boolean, gameServer: Side,
  serverPoints: number, receiverPoints: number, playerPoints: number, opponentPoints: number): Side | null {
  if (tb) {
    const goal = target ?? 7;
    if ((playerPoints >= goal || opponentPoints >= goal) && Math.abs(playerPoints - opponentPoints) >= 2) {
      return playerPoints > opponentPoints ? 'player' : 'opponent';
    }
    return null;
  }
  const high = Math.max(serverPoints, receiverPoints);
  const decided = deuceSinglePoint ? high >= 4 : high >= 4 && Math.abs(serverPoints - receiverPoints) >= 2;
  if (!decided) return null;
  const receiver: Side = gameServer === 'player' ? 'opponent' : 'player';
  return serverPoints > receiverPoints ? gameServer : receiver;
}
