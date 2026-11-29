import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, recoverLegacyOpponents, TennisDatabase } from './database';
import { createMatch, createOpponent, createTournament, updateMatch, updateOpponentRanking, type NewMatchInput } from './sportsMutations';
import { capitalizeWords, legacyOpponentId, md5Hex, opponentInitials } from '../features/opponents/opponents';
import type { Match, Opponent, SyncOperation } from '../types';

const databaseName = 'TennisKPITrackerOpponentsTest';
const REMOTE_FAMILY = '11111111-1111-1111-1111-111111111111';

describe('deterministic opponent ids', () => {
  it('computes md5 like Postgres md5(text)', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    // Padding boundaries (55, 56 and 64 bytes) and several blocks.
    expect(md5Hex('a'.repeat(55))).toBe('ef1772b6dff9a122358552954ad0df65');
    expect(md5Hex('a'.repeat(56))).toBe('3b0c8ac703f828b04c6c197006d17218');
    expect(md5Hex('a'.repeat(64))).toBe('014842d480b571495a4a0363793f7367');
    expect(md5Hex('a'.repeat(1000))).toBe('cabe45dcc9ae5b66ba86600cca6b8ba8');
  });

  it('gives the same uuid as md5(family_id || \':\' || lower(btrim(name)))::uuid on Postgres', () => {
    // Values computed on Postgres with supabase/migrations/20261129_opponents.sql's expression.
    expect(legacyOpponentId(REMOTE_FAMILY, '  Marco Gialli ')).toBe('9960a9d9-fe01-4b1c-42f6-974971514d21');
    expect(legacyOpponentId(REMOTE_FAMILY, 'marco gialli')).toBe('9960a9d9-fe01-4b1c-42f6-974971514d21');
    expect(legacyOpponentId('local-family', 'Àlvaro Pérez')).toBe('faa93aa0-d445-b6ab-22ee-a3255b26644e');
  });

  it('formats names for the wizard', () => {
    expect(capitalizeWords('marco gialli')).toBe('Marco Gialli');
    expect(capitalizeWords("luca d'amico-rossi")).toBe("Luca D'Amico-Rossi");
    expect(opponentInitials(' giacomo  verdi ')).toBe('GV');
  });
});

function legacyMatch(id: string, familyId: string, opponent: string, match_date: string, ranking: number | null, deleted = false): Match {
  return {
    id, family_id: familyId, match_date, player_id: 'p1', player_ranking_snapshot: null, opponent,
    opponent_ranking_snapshot: ranking, number_of_sets: 3, last_set_type: 'normal', super_tiebreak_target: 10,
    tiebreak_target: 7, games_to_win_set: 4, deuce_single_point: true, first_server: 'player', status_id: 3,
    created_at: `${match_date}T10:00:00.000Z`, updated_at: `${match_date}T10:00:00.000Z`, version: 1, deleted,
  };
}

describe('local recovery of the opponents of old matches (Dexie v21)', () => {
  afterEach(async () => {
    await Dexie.delete(databaseName);
  });

  it('creates one opponent per distinct name, links the matches and queues both, without duplicates on a second run', async () => {
    // A device on version 20, synchronized ('f1' is mapped to REMOTE_FAMILY), plus a second, local-only family.
    const older = new Dexie(databaseName);
    older.version(20).stores({
      families: 'id, created_by, local_only, updated_at',
      matches: 'id, family_id, match_date, player_id, status_id, tournament_id, updated_at, deleted',
      syncQueue: 'id, operation_id, family_id, entity_type, entity_id, created_at, attempts',
      syncMetadata: 'key, updated_at',
    });
    await older.open();
    await older.table('matches').bulkAdd([
      legacyMatch('m1', 'f1', 'Marco Gialli', '2026-10-01', 5),
      legacyMatch('m2', 'f1', ' marco gialli ', '2026-11-15', 6),
      legacyMatch('m3', 'f1', 'Giacomo Verdi', '2026-09-01', 8),
      legacyMatch('m4', 'f1', 'Fantasma', '2026-08-01', null, true),
      legacyMatch('m5', 'f2', 'Marco Gialli', '2026-11-01', 4),
    ]);
    await older.table('syncMetadata').put({
      key: 'sync-state', updated_at: 'x',
      value: { kind: 'mapping', local_family_id: 'f1', remote_family_id: REMOTE_FAMILY, enabled: true },
    });
    older.close();

    const upgraded = new TennisDatabase(databaseName);
    await upgraded.open();
    expect(upgraded.verno).toBe(21);
    const gialliId = legacyOpponentId(REMOTE_FAMILY, 'marco gialli');
    const verdiId = legacyOpponentId(REMOTE_FAMILY, 'giacomo verdi');
    const otherGialliId = legacyOpponentId('f2', 'marco gialli');
    const opponents = (await upgraded.opponents.toArray())
      .sort((left, right) => left.family_id.localeCompare(right.family_id) || left.name.localeCompare(right.name));
    // «Marco Gialli» and « marco gialli » are one opponent: the capitalized spelling, the latest match's ranking (4.2).
    expect(opponents.map(({ id, family_id, name, club, ranking_id, version, deleted }) => ({ id, family_id, name, club, ranking_id, version, deleted })))
      .toEqual([
        { id: verdiId, family_id: 'f1', name: 'Giacomo Verdi', club: '', ranking_id: 8, version: 1, deleted: false },
        { id: gialliId, family_id: 'f1', name: 'Marco Gialli', club: '', ranking_id: 6, version: 1, deleted: false },
        { id: otherGialliId, family_id: 'f2', name: 'Marco Gialli', club: '', ranking_id: 4, version: 1, deleted: false },
      ]);
    // Matches are linked with a new version; the frozen name and ranking are untouched. Deleted matches are skipped.
    const matches = new Map((await upgraded.matches.toArray()).map(match => [match.id, match]));
    expect(matches.get('m1')).toMatchObject({ opponent: 'Marco Gialli', opponent_id: gialliId, opponent_ranking_snapshot: 5, version: 2 });
    expect(matches.get('m2')).toMatchObject({ opponent: ' marco gialli ', opponent_id: gialliId, opponent_ranking_snapshot: 6, version: 2 });
    expect(matches.get('m3')).toMatchObject({ opponent_id: verdiId, version: 2 });
    expect(matches.get('m4')).toMatchObject({ version: 1 });
    expect(matches.get('m4')!.opponent_id).toBeUndefined();
    expect(matches.get('m5')).toMatchObject({ opponent_id: otherGialliId, version: 2 });
    // Everything is queued for synchronization.
    const queued = (operations: SyncOperation[]) => operations.map(operation => `${operation.entity_type}:${operation.entity_id}:${(operation.payload as { version: number }).version}`).sort();
    const firstQueue = queued(await upgraded.syncQueue.toArray());
    expect(firstQueue).toEqual([
      `matches:m1:2`, `matches:m2:2`, `matches:m3:2`, `matches:m5:2`,
      `opponents:${gialliId}:1`, `opponents:${otherGialliId}:1`, `opponents:${verdiId}:1`,
    ].sort());

    // Second run: nothing left to convert, nothing written or queued.
    await upgraded.transaction('rw', [upgraded.matches, upgraded.opponents, upgraded.syncQueue, upgraded.syncMetadata],
      transaction => recoverLegacyOpponents(transaction));
    expect(await upgraded.opponents.count()).toBe(3);
    expect(queued(await upgraded.syncQueue.toArray())).toEqual(firstQueue);

    // An opponent with the deterministic id that already exists (e.g. downloaded from the server) is reused.
    await upgraded.matches.add(legacyMatch('m6', 'f1', 'MARCO GIALLI', '2026-11-20', 9));
    await upgraded.transaction('rw', [upgraded.matches, upgraded.opponents, upgraded.syncQueue, upgraded.syncMetadata],
      transaction => recoverLegacyOpponents(transaction));
    expect(await upgraded.opponents.count()).toBe(3);
    expect(await upgraded.opponents.get(gialliId)).toMatchObject({ name: 'Marco Gialli', ranking_id: 6, version: 1 });
    expect(await upgraded.matches.get('m6')).toMatchObject({ opponent_id: gialliId, version: 2 });
    upgraded.close();
  });
});

describe('opponent mutations', () => {
  const familyId = 'family-opponents';
  let tournamentId = '';
  const input = (overrides: Partial<NewMatchInput> = {}): NewMatchInput => ({
    tournament_id: tournamentId, match_date: '2026-11-30', player_id: 'p1', opponent: '', opponent_ranking_snapshot: null,
    number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
    short_set_tiebreak_at: 3, deuce_single_point: true, first_server: null, status_id: 1, ...overrides,
  });

  beforeEach(async () => {
    await Promise.all([db.families.clear(), db.players.clear(), db.clubs.clear(), db.opponents.clear(), db.tournaments.clear(), db.matches.clear(), db.syncQueue.clear()]);
    const now = new Date().toISOString();
    await db.families.add({ id: familyId, name: 'Tennis', created_at: now, updated_at: now, created_by: null, local_only: true });
    await db.players.add({ id: 'p1', family_id: familyId, first_name: 'Ale', last_name: 'Rossi', ranking_id: 7, created_at: now, updated_at: now, version: 1, deleted: false });
    tournamentId = (await createTournament(familyId, { name: 'Open', age_category_id: 5, start_date: '2026-11-01' },
      { create: { name: 'TC', city: '', surface: null } })).tournament.id;
    await db.syncQueue.clear();
  });

  it('creates an opponent and updates its ranking with versions and sync queue, like clubs', async () => {
    const opponent = await createOpponent(familyId, { name: '  Marco   Gialli ', club: ' TC Lambrate ', ranking_id: 6 });
    expect(opponent).toMatchObject({ name: 'Marco Gialli', club: 'TC Lambrate', ranking_id: 6, version: 1, deleted: false });
    const updated = await updateOpponentRanking(familyId, opponent.id, 7);
    expect(updated).toMatchObject({ ranking_id: 7, version: 2 });
    // Same ranking: nothing changes.
    expect(await updateOpponentRanking(familyId, opponent.id, 7)).toEqual(updated);
    expect((await db.syncQueue.toArray()).map(operation => [operation.entity_type, (operation.payload as Opponent).version])
      .sort((left, right) => Number(left[1]) - Number(right[1])))
      .toEqual([['opponents', 1], ['opponents', 2]]);
    await expect(createOpponent(familyId, { name: '  ', club: '', ranking_id: null })).rejects.toThrow("Il nome dell'avversario è obbligatorio.");
    await expect(updateOpponentRanking(familyId, opponent.id, 999)).rejects.toThrow('Classifica FITP non valida.');
  });

  it('creates the new opponent in the match transaction: a failed match leaves no opponent', async () => {
    await expect(createMatch(familyId, input({ tiebreak_target: 0 }), { create: { name: 'Orfano', club: '', ranking_id: null } }))
      .rejects.toThrow();
    expect(await db.opponents.count()).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);

    const match = await createMatch(familyId, input(), { create: { name: 'Luca Bianchi', club: '', ranking_id: 8 } });
    const [opponent] = await db.opponents.toArray();
    expect(match).toMatchObject({ opponent: 'Luca Bianchi', opponent_id: opponent.id, opponent_ranking_snapshot: 8 });
  });

  it('freezes the updated ranking in the new match and keeps past matches and their snapshot', async () => {
    const opponent = await createOpponent(familyId, { name: 'Marco Gialli', club: '', ranking_id: 6 });
    const past = await createMatch(familyId, input({ match_date: '2026-10-01' }), { id: opponent.id });
    expect(past).toMatchObject({ opponent_ranking_snapshot: 6, opponent: 'Marco Gialli' });
    const next = await createMatch(familyId, input(), { id: opponent.id, ranking_id: 7 });
    expect(next.opponent_ranking_snapshot).toBe(7);
    expect(await db.opponents.get(opponent.id)).toMatchObject({ ranking_id: 7, version: 2 });
    expect(await db.matches.get(past.id)).toEqual(past);

    // Editing the upcoming match without touching the ranking keeps its snapshot and leaves the opponent alone.
    await updateOpponentRanking(familyId, opponent.id, 8);
    const edited = await updateMatch(familyId, next.id, {
      ...input(), opponent: 'Marco Gialli', opponent_ranking_snapshot: 7, tournament_match_number: null, status_id: 1, result: null,
    }, { id: opponent.id });
    expect(edited.opponent_ranking_snapshot).toBe(7);
    expect(await db.opponents.get(opponent.id)).toMatchObject({ ranking_id: 8, version: 3 });
  });
});
