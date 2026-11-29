import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/database';
import type { Game, Match, Point, SyncEntityType, SyncMapping, SyncOperation, TennisSet } from '../types';
import type { ApplyRecordResult, RemoteChange, RemoteFamily, SyncRepository } from './contracts';
import { runSync } from './syncEngine';
import { saveSyncMapping, writeRecordBaseline } from './syncState';

const localFamilyId = 'local-family';
const remoteFamilyId = 'remote-family';
const now = '2026-11-29T10:00:00.000Z';

/** Server stand-in: like apply_sync_record, it refuses writes to the match In corso scored by `scorer`. */
class ScorerServer implements SyncRepository {
  records = new Map<string, Record<string, unknown>>();
  changes: RemoteChange[] = [];
  revision = 0;
  applied: string[] = [];
  private readonly scorer: string;
  private readonly caller: string;
  constructor(scorer: string, caller: string) {
    this.scorer = scorer;
    this.caller = caller;
  }
  seed(type: SyncEntityType, record: { id: string }) { this.records.set(`${type}:${record.id}`, { ...record, family_id: remoteFamilyId }); }
  change(type: SyncEntityType, record: { id: string }) {
    const payload = { ...record, family_id: remoteFamilyId };
    this.records.set(`${type}:${record.id}`, payload);
    this.revision++;
    this.changes.push({ revision: this.revision, entity_type: type, entity_id: record.id, payload });
  }
  async getAuthenticatedUserId() { return this.caller; }
  async getMemberships() { return []; }
  async getFamily(): Promise<RemoteFamily> {
    return { id: remoteFamilyId, name: 'Remote', created_by: 'owner', created_at: now, updated_at: now, sync_revision: this.revision };
  }
  async createFamily(id: string) { return id; }
  async beginInitialSnapshot() { return this.revision; }
  async listSnapshot() { return []; }
  async applyRecord(input: { entityType: SyncEntityType; entityId: string }): Promise<ApplyRecordResult> {
    const current = this.records.get(`${input.entityType}:${input.entityId}`) ?? null;
    if (['matches', 'sets', 'games', 'points'].includes(input.entityType) && this.scorer !== this.caller) {
      return { status: 'rejected', reason: 'not_scorer', remote_version: Number(current?.version ?? 0), record: current };
    }
    this.applied.push(`${input.entityType}:${input.entityId}`);
    return { status: 'applied', remote_version: 1, revision: this.revision, record: current ?? {} };
  }
  async pullChanges(_familyId: string, afterRevision: number) {
    const changes = this.changes.filter(change => change.revision > afterRevision);
    return { changes, nextRevision: changes.length ? changes[changes.length - 1].revision : afterRevision };
  }
}

function mapping(userId: string, downloadRevision = 0): SyncMapping {
  return {
    kind: 'mapping', local_family_id: localFamilyId, remote_family_id: remoteFamilyId, user_id: userId, role: 'member',
    enabled: true, status: 'syncing', initial_download_started: true, initial_download_complete: true,
    initial_download_revision: 0, initial_download_cursors: {}, download_revision: downloadRevision,
    last_download_completed_at: null, last_upload_completed_at: null, retry_count: 0, next_retry_at: null, last_error: null,
    updated_at: now,
  };
}

const match = (scorer: string, version = 2): Match => ({
  id: 'match', family_id: localFamilyId, match_date: '2026-11-29', player_id: 'p1', player_ranking_snapshot: null, opponent: 'Bea',
  number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
  deuce_single_point: true, first_server: 'player', status_id: 2, started_by: scorer,
  created_at: now, updated_at: now, version, deleted: false,
});
const set: TennisSet = { id: 'set', family_id: localFamilyId, match_id: 'match', set_number: 1, player_games: 0, opponent_games: 0, status_id: 2, created_at: now, updated_at: now, version: 1, deleted: false };
const game = (playerPoints: number, version: number): Game => ({
  id: 'game', family_id: localFamilyId, set_id: 'set', game_number: 1, player_points: playerPoints, opponent_points: 0,
  status_id: 2, created_at: now, updated_at: now, version, deleted: false,
});
const point = (id: string, gameId = 'game'): Point => ({
  id, family_id: localFamilyId, game_id: gameId, point_number: 1, won: true, serving: true, second_serve: false, point_type_id: 4,
  shot_count: 3, created_at: now, updated_at: now, version: 1, deleted: false,
});
const queued = (type: SyncEntityType, record: { id: string; version: number }): SyncOperation => ({
  id: `q-${type}-${record.id}`, operation_id: `q-${type}-${record.id}`, family_id: localFamilyId, entity_type: type,
  entity_id: record.id, operation: 'upsert', payload: record, created_at: now, attempts: 0,
});

beforeEach(async () => {
  await Promise.all([db.matches.clear(), db.sets.clear(), db.games.clear(), db.points.clear(), db.syncQueue.clear(),
    db.syncMetadata.clear(), db.syncConflicts.clear()]);
});

describe('sync of a match scored by another account', () => {
  it('discards the changes the server refuses, restoring the server version', async () => {
    // The device still believes it scores the match, but on the server another member took over.
    const server = new ScorerServer('owner', 'collab');
    server.seed('matches', match('owner'));
    server.seed('sets', set);
    server.seed('games', game(1, 2));
    await db.matches.put(match('collab', 1));
    await db.sets.put(set);
    await db.games.put(game(2, 3));
    await db.points.put(point('new-point'));
    await db.games.put({ ...game(0, 1), id: 'new-game', game_number: 2 });
    await db.points.put(point('point-of-new-game', 'new-game'));
    await writeRecordBaseline('games', 'game', 2);
    await db.syncQueue.bulkPut([queued('games', game(2, 3)), queued('points', point('new-point')),
      queued('games', { ...game(0, 1), id: 'new-game' }), queued('points', point('point-of-new-game', 'new-game'))]);
    const state = mapping('collab');
    await saveSyncMapping(state);

    const result = await runSync(server, state, server.revision);

    expect(result.rejected).toBe(3);
    expect(result.conflicts).toHaveLength(0);
    expect(server.applied).toEqual([]);
    expect(await db.games.get('game')).toMatchObject({ player_points: 1, version: 2, family_id: localFamilyId });
    expect(await db.points.get('new-point')).toBeUndefined();
    expect(await db.games.get('new-game')).toBeUndefined();
    expect(await db.points.get('point-of-new-game')).toBeUndefined();
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('lets the scorer\'s data win over local unsent changes once the scoring is taken over', async () => {
    const server = new ScorerServer('owner', 'collab');
    await db.matches.put(match('collab', 1));
    await db.sets.put(set);
    await db.games.put(game(2, 2));
    await writeRecordBaseline('matches', 'match', 1);
    await writeRecordBaseline('games', 'game', 1);
    await db.syncQueue.put(queued('games', game(2, 2)));
    server.change('matches', match('owner', 2));
    server.change('games', game(1, 2));
    const state = mapping('collab');
    await saveSyncMapping(state);

    const result = await runSync(server, state, server.revision);

    expect(result.conflicts).toHaveLength(0);
    expect(await db.matches.get('match')).toMatchObject({ started_by: 'owner' });
    expect(await db.games.get('game')).toMatchObject({ player_points: 1, version: 2 });
    expect(await db.syncQueue.count()).toBe(0);
  });
});
