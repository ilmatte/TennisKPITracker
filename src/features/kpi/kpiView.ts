import type { Match, ScoredPoint } from '../../types';
import { matchWinner } from '../scoring/scoring';
import { isMatchConcluded, setScorelines } from '../stats/matchStats';
import { computeKpis, computeWindow, type ConsistencyKpis } from './consistencyKpis';
import { deriveContext, type KpiPoint } from './kpiPoints';

/** View model of the KPI · Consistenza screen: the concluded matches of ONE player, each with its KPIs, and the
 *  windows of the trend view. Everything is cached by player + match (or player + window), so that switching player,
 *  window or match does not recompute what is already known and never mixes two players. */

export interface KpiMatch {
  match: Match;
  points: KpiPoint[];
  k: ConsistencyKpis;
  /** "6-4 3-6 7-6". */
  scoreText: string;
  /** The player won the match; null when there is no winner (a match ended early by hand). */
  won: boolean | null;
}

/** 5 / 10 most recent matches, or 0 = all. */
export type WindowSize = 5 | 10 | 0;

/** Chronological order of the matches: date, then time, then start. */
export function compareMatches(a: Match, b: Match): number {
  return a.match_date.localeCompare(b.match_date)
    || (a.match_time ?? '').localeCompare(b.match_time ?? '')
    || (a.started_at ?? a.created_at).localeCompare(b.started_at ?? b.created_at);
}

/** Matches that enter the KPIs: concluded (completed, or with a winner) and with at least one point. */
export function isKpiMatch(match: Match, points: readonly ScoredPoint[]): boolean {
  return !match.deleted && points.some(point => !point.deleted) && isMatchConcluded(match, [...points]);
}

/** The last `size` matches (all of them with 0, or when there are fewer): "Ultime 10" with 7 matches shows 7. */
export function windowOf<T>(matches: readonly T[], size: WindowSize): T[] {
  return size ? matches.slice(-size) : [...matches];
}

const signature = (match: Match, points: readonly ScoredPoint[]) =>
  `${match.version}:${points.length}:${points.reduce((latest, point) => point.updated_at > latest ? point.updated_at : latest, '')}`;

const MAX_ENTRIES = 400;

export class KpiCache {
  private readonly matches = new Map<string, KpiMatch>();
  private readonly windows = new Map<string, ConsistencyKpis>();

  /** KPIs of one match of the player. */
  match(playerId: string, match: Match, points: readonly ScoredPoint[]): KpiMatch {
    const key = `${playerId}|${match.id}|${signature(match, points)}`;
    const cached = this.matches.get(key);
    if (cached) return cached;
    const kpiPoints = deriveContext(match, points);
    const sets = setScorelines(match, points);
    const winner = matchWinner([...points], match);
    const value: KpiMatch = {
      match, points: kpiPoints, k: computeKpis(kpiPoints),
      scoreText: sets.map(set => `${set.player}-${set.opponent}`).join(' '),
      won: winner ? winner === 'player' : null,
    };
    this.store(this.matches, key, value);
    return value;
  }

  /** KPIs of a window of the player's matches (summing their points). `label` names the window (e.g. "w10"). */
  window(playerId: string, label: string, matches: readonly KpiMatch[]): ConsistencyKpis {
    const key = `${playerId}|${label}|${matches.map(m => `${m.match.id}:${m.match.version}:${m.points.length}`).join(',')}`;
    const cached = this.windows.get(key);
    if (cached) return cached;
    const value = computeWindow(matches.map(m => m.points));
    this.store(this.windows, key, value);
    return value;
  }

  clear(): void {
    this.matches.clear();
    this.windows.clear();
  }

  private store<V>(map: Map<string, V>, key: string, value: V) {
    if (map.size >= MAX_ENTRIES) map.delete(map.keys().next().value as string);
    map.set(key, value);
  }
}

/** The cache shared by the screen (one per app session). */
export const kpiCache = new KpiCache();

/** The player's KPI matches in chronological order. */
export function buildKpiMatches(playerId: string, entries: readonly { match: Match; points: ScoredPoint[] }[], cache = kpiCache): KpiMatch[] {
  return entries
    .filter(entry => entry.match.player_id === playerId && isKpiMatch(entry.match, entry.points))
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(entry => cache.match(playerId, entry.match, entry.points));
}
