import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/database';
import { supabase } from '../../services/supabase/client';
import { useAuth } from '../auth/AuthContext';
import { useSync } from '../../sync/SyncContextDefinition';
import { STATUS } from '../statuses/statuses';
import type { Match, Player, ScoredPoint } from '../../types';
import { buildKpiMatches, type KpiMatch } from './kpiView';
import { resolveThresholds, type KpiThresholdRow, type KpiThresholds } from './thresholds';

/** Matches of one player (not In programma) with their points, read from the local database in a few bulk queries. */
export async function loadPlayerMatchPoints(familyId: string, playerId: string): Promise<{ match: Match; points: ScoredPoint[] }[]> {
  const matches = (await db.matches.where('player_id').equals(playerId).toArray())
    .filter(match => match.family_id === familyId && !match.deleted && match.status_id !== STATUS.upcoming);
  if (!matches.length) return [];
  const matchIds = new Set(matches.map(match => match.id));
  const sets = (await db.sets.where('family_id').equals(familyId).toArray())
    .filter(set => matchIds.has(set.match_id) && !set.deleted);
  if (!sets.length) return matches.map(match => ({ match, points: [] }));
  const setById = new Map(sets.map(set => [set.id, set]));
  const games = (await db.games.where('set_id').anyOf([...setById.keys()]).toArray()).filter(game => !game.deleted && game.family_id === familyId);
  const gameById = new Map(games.map(game => [game.id, game]));
  const points = games.length ? await db.points.where('game_id').anyOf([...gameById.keys()]).toArray() : [];
  const byMatch = new Map<string, ScoredPoint[]>(matches.map(match => [match.id, []]));
  for (const point of points) {
    if (point.deleted || point.family_id !== familyId) continue;
    const game = gameById.get(point.game_id);
    const set = game ? setById.get(game.set_id) : undefined;
    if (!game || !set) continue;
    byMatch.get(set.match_id)?.push({ ...point, set_number: set.set_number, game_number: game.game_number });
  }
  return matches.map(match => ({ match, points: byMatch.get(match.id) ?? [] }));
}

export interface KpiPlayer {
  player: Player;
  /** Concluded matches of the player. */
  matchCount: number;
}

/** Active players of the family, by name, with the number of concluded matches. */
export function useKpiPlayers(familyId: string | undefined): KpiPlayer[] | undefined {
  return useLiveQuery(async () => {
    if (!familyId) return [];
    const [players, matches] = await Promise.all([
      db.players.where('family_id').equals(familyId).toArray(),
      db.matches.where('family_id').equals(familyId).toArray(),
    ]);
    const counts = new Map<string, number>();
    for (const match of matches) {
      if (!match.deleted && match.status_id === STATUS.completed) counts.set(match.player_id, (counts.get(match.player_id) ?? 0) + 1);
    }
    return players.filter(player => !player.deleted)
      .sort((a, b) => a.first_name.localeCompare(b.first_name, 'it') || a.last_name.localeCompare(b.last_name, 'it'))
      .map(player => ({ player, matchCount: counts.get(player.id) ?? 0 }));
  }, [familyId]);
}

/** KPI matches of the selected player, chronological; undefined while loading. */
export function usePlayerKpiMatches(familyId: string | undefined, playerId: string | null): KpiMatch[] | undefined {
  const entries = useLiveQuery(
    async () => familyId && playerId ? { playerId, entries: await loadPlayerMatchPoints(familyId, playerId) } : { playerId, entries: [] },
    [familyId, playerId],
  );
  return useMemo(() => {
    // Data of the previous player is never shown while the new one loads.
    if (!entries || entries.playerId !== playerId || !playerId) return playerId ? undefined : [];
    return buildKpiMatches(playerId, entries.entries);
  }, [entries, playerId]);
}

const THRESHOLDS_STORAGE_PREFIX = 'tennis-kpi-thresholds:';

/** Pattern thresholds for the player: defaults, overridden by the family's kpi_thresholds rows on Supabase (kept on
 *  the device for offline use). Without sync, or when the table cannot be read, the defaults apply. */
export function useKpiThresholds(playerId: string | null): KpiThresholds {
  const { user } = useAuth();
  const { mapping } = useSync();
  const remoteFamilyId = mapping?.enabled && mapping.user_id === user?.id ? mapping.remote_family_id : null;
  // Rows fetched for a family; until they arrive (or offline) the rows stored on the device for that family.
  const [fetched, setFetched] = useState<{ familyId: string; rows: KpiThresholdRow[] } | null>(null);
  const rows = useMemo(
    () => fetched && fetched.familyId === remoteFamilyId ? fetched.rows : readStoredRows(remoteFamilyId),
    [fetched, remoteFamilyId],
  );

  useEffect(() => {
    if (!remoteFamilyId || !supabase) return;
    let cancelled = false;
    void supabase.from('kpi_thresholds').select('player_id,key,value').eq('family_id', remoteFamilyId)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const fetched = data as KpiThresholdRow[];
        setFetched({ familyId: remoteFamilyId, rows: fetched });
        try { localStorage.setItem(THRESHOLDS_STORAGE_PREFIX + remoteFamilyId, JSON.stringify(fetched)); } catch { /* optional */ }
      }, () => { /* offline: keep the stored rows */ });
    return () => { cancelled = true; };
  }, [remoteFamilyId]);

  return useMemo(() => resolveThresholds(rows, playerId), [rows, playerId]);
}

function readStoredRows(remoteFamilyId: string | null): KpiThresholdRow[] {
  if (!remoteFamilyId) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(THRESHOLDS_STORAGE_PREFIX + remoteFamilyId) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed as KpiThresholdRow[] : [];
  } catch {
    return [];
  }
}

const PLAYER_STORAGE_PREFIX = 'tennis-kpi-selected-player:';

/** The player chosen on the KPI screen, remembered on the device per workspace. */
export function readSelectedPlayer(familyId: string): string | null {
  try { return localStorage.getItem(PLAYER_STORAGE_PREFIX + familyId); } catch { return null; }
}
export function storeSelectedPlayer(familyId: string, playerId: string): void {
  try { localStorage.setItem(PLAYER_STORAGE_PREFIX + familyId, playerId); } catch { /* optional */ }
}
