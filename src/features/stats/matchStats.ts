import type { Match, ScoredPoint } from '../../types';
import { POINT_TYPE } from '../scoring/pointTypes';
import { deriveSetScore, isSetComplete, isSuperTiebreakSet, matchWinner, pointsToGame, tiebreakTarget, type Side } from '../scoring/scoring';
import { STATUS } from '../statuses/statuses';

/** End-of-match statistics ("Statistiche di fine partita"), computed on the client from the points already saved.
 *  Every function here is pure: same match and points, same result.
 *
 *  Conventions (from the stored points, see types/index.ts):
 *  - `serving` / `won` are from my player's side ("Tu"); the other side is the opponent;
 *  - `second_serve`: the server played the second ball ("Anche 2ª palla"); a double fault always has it;
 *  - `shot_count`: shots of the rally, the valid serve and the missed shot included (ace = 1, double fault = 1);
 *  - tie-breaks are not stored: a game is a tie-break when `tiebreakTarget` says so (super tie-break included). */

/** Period the statistics are computed on: the whole match or one set (its number). */
export type StatsFilter = 'match' | number;

export type StatValue =
  /** A plain number; `of` is the total it is a share of (shown as a percentage), when meaningful. */
  | { kind: 'count'; value: number; of?: number }
  /** num / den: shown as a percentage with the base, or as "a/b"; "–" when den is 0. */
  | { kind: 'ratio'; num: number; den: number }
  /** Not recorded by the app, so it cannot be computed. */
  | { kind: 'nd' };

export type StatKey =
  | 'ace' | 'df' | 'first' | 'firstWon' | 'secWon' | 'unret' | 'plus1'
  | 'ret1' | 'ret2' | 'bp' | 'retTot' | 'retIn'
  | 'ue' | 'short' | 'mid' | 'long' | 'tot' | 'tbWon' | 'maxPts' | 'gamesWon' | 'holds' | 'maxGames'
  | 'win' | 'fe' | 'net';

export type SideStats = Record<StatKey, StatValue>;
export interface MatchStats { player: SideStats; opponent: SideStats; pointsPlayed: number; gamesPlayed: number }

/** One game of the match, in chronological order. `winner` is null for a game left unfinished. */
export interface StatsGame {
  setNumber: number;
  gameNumber: number;
  tiebreak: boolean;
  /** Who served the game (for a tie-break, who served its first point). */
  server: Side;
  winner: Side | null;
  points: ScoredPoint[];
}

const other = (side: Side): Side => side === 'player' ? 'opponent' : 'player';
const serverOf = (point: ScoredPoint): Side => point.serving ? 'player' : 'opponent';
const winnerOf = (point: ScoredPoint): Side => point.won ? 'player' : 'opponent';
const count = (value: number, of?: number): StatValue => of === undefined ? { kind: 'count', value } : { kind: 'count', value, of };
const ratio = (num: number, den: number): StatValue => ({ kind: 'ratio', num, den });
const ND: StatValue = { kind: 'nd' };

/** Active points in chronological order (set, game, point number). */
function chronological(points: readonly ScoredPoint[]): ScoredPoint[] {
  return points.filter(point => !point.deleted)
    .sort((a, b) => a.set_number - b.set_number || a.game_number - b.game_number || a.point_number - b.point_number);
}

/** Games of the match in chronological order, with their points, server, winner and whether they are tie-breaks. */
export function statsGames(match: Match, points: readonly ScoredPoint[]): StatsGame[] {
  const all = chronological(points);
  const byGame = new Map<string, ScoredPoint[]>();
  for (const point of all) {
    const key = `${point.set_number}:${point.game_number}`;
    const list = byGame.get(key);
    if (list) list.push(point); else byGame.set(key, [point]);
  }
  return [...byGame.values()].map(gamePoints => {
    const { set_number: setNumber, game_number: gameNumber } = gamePoints[0];
    const target = tiebreakTarget(all, match, setNumber, gameNumber);
    const result = pointsToGame(gamePoints, 'player', match.deuce_single_point, target);
    return {
      setNumber, gameNumber, tiebreak: target !== null, server: serverOf(gamePoints[0]), points: gamePoints,
      winner: result ? (result.player ? 'player' : 'opponent') : null,
    };
  });
}

/** Points of the game that were break points: not in a tie-break, and before the point the receiver would win the
 *  game by winning it (at least 3 points and one more than the server; with "punto secco al 40-40" also at 40-40). */
export function breakPoints(game: StatsGame, deuceSinglePoint: boolean): ScoredPoint[] {
  if (game.tiebreak) return [];
  const result: ScoredPoint[] = [];
  let server = 0;
  let receiver = 0;
  for (const point of game.points) {
    const isBreakPoint = receiver >= 3 && (receiver > server || (deuceSinglePoint && receiver === server));
    if (isBreakPoint) result.push(point);
    if (winnerOf(point) === serverOf(point)) server += 1; else receiver += 1;
  }
  return result;
}

function longestStreak<T>(items: readonly T[], won: (item: T) => boolean): number {
  let best = 0;
  let current = 0;
  for (const item of items) {
    current = won(item) ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return best;
}

function sideStats(side: Side, points: ScoredPoint[], games: StatsGame[], deuceSinglePoint: boolean): SideStats {
  const opp = other(side);
  const won = (list: ScoredPoint[]) => list.filter(point => winnerOf(point) === side).length;
  const isDoubleFault = (point: ScoredPoint) => point.point_type_id === POINT_TYPE.double_fault;

  const serve = points.filter(point => serverOf(point) === side);
  const ret = points.filter(point => serverOf(point) === opp);
  const serveFirst = serve.filter(point => !point.second_serve);
  const serveSecond = serve.filter(point => point.second_serve);
  const retFirst = ret.filter(point => !point.second_serve);
  const retSecond = ret.filter(point => point.second_serve);
  const serveWon = serve.filter(point => winnerOf(point) === side);

  const breakChances = games.filter(game => game.server === opp).flatMap(game => breakPoints(game, deuceSinglePoint));
  const returnsNoDf = ret.filter(point => !isDoubleFault(point));
  const returnsIn = returnsNoDf.filter(point => point.shot_count >= 3 || (point.shot_count === 2 && winnerOf(point) === side));
  const band = (min: number, max: number) => {
    const list = points.filter(point => point.shot_count >= min && point.shot_count <= max);
    return ratio(won(list), list.length);
  };

  const finishedGames = games.filter(game => game.winner !== null);
  const tiebreaks = finishedGames.filter(game => game.tiebreak);
  const serviceGames = finishedGames.filter(game => !game.tiebreak && game.server === side);

  return {
    ace: count(serve.filter(point => point.point_type_id === POINT_TYPE.ace).length),
    df: count(serve.filter(isDoubleFault).length),
    first: ratio(serveFirst.length, serve.length),
    firstWon: ratio(won(serveFirst), serveFirst.length),
    secWon: ratio(won(serveSecond), serveSecond.length),
    unret: count(serveWon.filter(point => point.shot_count <= 2).length),
    plus1: count(serveWon.filter(point => point.shot_count === 3).length),

    ret1: ratio(won(retFirst), retFirst.length),
    ret2: ratio(won(retSecond), retSecond.length),
    bp: ratio(won(breakChances), breakChances.length),
    retTot: ratio(won(ret), ret.length),
    retIn: ratio(returnsIn.length, returnsNoDf.length),

    // Only my player's free errors are recorded: the opponent's errors end up in "Vinto" with no distinction.
    ue: side === 'player'
      ? count(points.filter(point => point.point_type_id === POINT_TYPE.free_error && !point.won).length)
      : ND,
    short: band(0, 4),
    mid: band(5, 8),
    long: band(9, Infinity),
    tot: count(won(points), points.length),
    tbWon: ratio(tiebreaks.filter(game => game.winner === side).length, tiebreaks.length),
    maxPts: count(longestStreak(points, point => winnerOf(point) === side)),
    gamesWon: count(finishedGames.filter(game => game.winner === side).length, finishedGames.length),
    holds: ratio(serviceGames.filter(game => game.winner === side).length, serviceGames.length),
    maxGames: count(longestStreak(finishedGames, game => game.winner === side)),

    win: ND,
    fe: ND,
    net: ND,
  };
}

/** Statistics of both sides for the chosen period. With a set filter only the points and games of that set count, and
 *  the "di fila" streaks stay inside the set; with the whole match they carry on from one set to the next. */
export function computeMatchStats(match: Match, points: readonly ScoredPoint[], filter: StatsFilter = 'match'): MatchStats {
  const inPeriod = (setNumber: number) => filter === 'match' || setNumber === filter;
  const games = statsGames(match, points).filter(game => inPeriod(game.setNumber));
  const periodPoints = games.flatMap(game => game.points);
  return {
    player: sideStats('player', periodPoints, games, match.deuce_single_point),
    opponent: sideStats('opponent', periodPoints, games, match.deuce_single_point),
    pointsPlayed: periodPoints.length,
    gamesPlayed: games.filter(game => game.winner !== null).length,
  };
}

/** Score of one set for the scoreboard and the filter: games won and, when it ended with a tie-break (or is a super
 *  tie-break), the tie-break points of each side. */
export interface SetScoreline {
  setNumber: number;
  player: number;
  opponent: number;
  tiebreak: { player: number; opponent: number } | null;
  superTiebreak: boolean;
  winner: Side | null;
}

/** Sets with at least one point, in order. */
export function setScorelines(match: Match, points: readonly ScoredPoint[]): SetScoreline[] {
  const games = statsGames(match, points);
  const setNumbers = [...new Set(games.map(game => game.setNumber))].sort((a, b) => a - b);
  return setNumbers.map(setNumber => {
    const score = deriveSetScore([...points], setNumber, match);
    const tiebreakGame = games.find(game => game.setNumber === setNumber && game.tiebreak && game.winner !== null);
    const tiebreak = tiebreakGame ? {
      player: tiebreakGame.points.filter(point => point.won).length,
      opponent: tiebreakGame.points.filter(point => !point.won).length,
    } : null;
    const winner: Side | null = !isSetComplete(score, match, setNumber) ? null : score.player > score.opponent ? 'player' : 'opponent';
    return { setNumber, ...score, tiebreak, superTiebreak: isSuperTiebreakSet(match, setNumber), winner };
  });
}

/** The statistics are shown only for a concluded match: completed, or with a winner already decided. */
export function isMatchConcluded(match: Match, points: readonly ScoredPoint[]): boolean {
  return match.status_id === STATUS.completed || matchWinner([...points], match) !== null;
}
