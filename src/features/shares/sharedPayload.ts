import type { Match, Player, ScoredPoint } from '../../types';
import { buildKpiMatches, KpiCache, type KpiMatch, type WindowSize } from '../kpi/kpiView';
import { resolveThresholds, type KpiThresholds } from '../kpi/thresholds';
import { playerShortName } from '../players/playerNames';
import type { SharedPayload, ShareStatsFilter } from './types';

/** Turns the data of a share into the models of the original screens, computed with the same code: a shared link
 *  shows exactly the numbers its creator saw. */

/** Shared rows have no family: they get the share id, so they never mix with the device's own records. */
const familyOf = (payload: SharedPayload) => `share:${payload.share_id}`;

export function sharedMatches(payload: SharedPayload): Match[] {
  return payload.matches.map(row => ({ ...row, family_id: familyOf(payload), deleted: false } as Match));
}

export function sharedPointsByMatch(payload: SharedPayload): Map<string, ScoredPoint[]> {
  const byMatch = new Map<string, ScoredPoint[]>();
  for (const { match_id: matchId, ...point } of payload.points) {
    const list = byMatch.get(matchId) ?? [];
    list.push({ ...point, family_id: familyOf(payload), deleted: false } as ScoredPoint);
    byMatch.set(matchId, list);
  }
  for (const list of byMatch.values()) {
    list.sort((a, b) => a.set_number - b.set_number || a.game_number - b.game_number || a.point_number - b.point_number);
  }
  return byMatch;
}

export function sharedPlayer(payload: SharedPayload): Player | undefined {
  const player = payload.player;
  if (!player) return undefined;
  return {
    id: player.id, family_id: familyOf(payload), first_name: player.first_name, last_name: player.last_name,
    ranking_id: player.ranking_id, created_at: '', updated_at: '', version: 1, deleted: false,
  };
}

export interface SharedStatsModel {
  match: Match;
  points: ScoredPoint[];
  playerName: string;
  tournamentName: string | null;
  filter: ShareStatsFilter;
}

/** "Statistiche di fine partita" of a match_stats share; null when its match is no longer there. */
export function sharedStatsModel(payload: SharedPayload): SharedStatsModel | null {
  const match = sharedMatches(payload).find(item => item.id === payload.params.match_id);
  if (!match) return null;
  const tournament = payload.tournaments.find(item => item.id === match.tournament_id);
  return {
    match,
    points: sharedPointsByMatch(payload).get(match.id) ?? [],
    playerName: playerShortName(sharedPlayer(payload)),
    tournamentName: tournament?.name ?? null,
    filter: payload.params.filter ?? 'match',
  };
}

export interface SharedKpiModel {
  player: Player;
  /** Every KPI match of the share (shared and reference), chronological. */
  matches: KpiMatch[];
  view: 'trend' | 'match';
  windowSize: WindowSize;
  matchId: string | null;
  /** The frozen matches of the trend, and the reference matches ("ult. 10"). */
  windowIds: string[];
  refIds: string[];
  thresholds: KpiThresholds;
}

/** One cache for the shared data, separate from the screens' own. */
const sharedCache = new KpiCache();

/** "KPI · Consistenza" of a match_kpi or kpi_trend share; null when its player is no longer there. */
export function sharedKpiModel(payload: SharedPayload): SharedKpiModel | null {
  const player = sharedPlayer(payload);
  if (!player) return null;
  const points = sharedPointsByMatch(payload);
  const matches = buildKpiMatches(player.id, sharedMatches(payload).map(match => ({ match, points: points.get(match.id) ?? [] })), sharedCache);
  const n = payload.params.n;
  return {
    player,
    matches,
    view: payload.resource_type === 'kpi_trend' ? 'trend' : 'match',
    windowSize: n === 5 || n === 10 ? n : 0,
    matchId: payload.params.match_id ?? null,
    windowIds: payload.params.match_ids,
    refIds: payload.params.ref_match_ids ?? [],
    thresholds: resolveThresholds(payload.thresholds, player.id),
  };
}
