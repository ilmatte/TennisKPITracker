import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { clearLocalWorkspaceData, db, ensureLocalWorkspace } from './database';
import { readSyncMapping } from '../sync/syncState';

describe('leaving a family', () => {
  it('removes the family data, queue, conflicts and sync state, and keeps the workspace', async () => {
    const workspace = await ensureLocalWorkspace();
    const now = new Date().toISOString();
    await db.players.bulkAdd([
      { id: 'p1', family_id: workspace.id, first_name: 'A', last_name: 'B', ranking_id: null, created_at: now, updated_at: now, version: 1, deleted: false },
      { id: 'p2', family_id: 'other', first_name: 'C', last_name: 'D', ranking_id: null, created_at: now, updated_at: now, version: 1, deleted: false },
    ]);
    await db.opponents.bulkAdd([
      { id: 'o1', family_id: workspace.id, name: 'Marco Gialli', club: '', ranking_id: null, created_at: now, updated_at: now, version: 1, deleted: false },
      { id: 'o2', family_id: 'other', name: 'Giacomo Verdi', club: '', ranking_id: null, created_at: now, updated_at: now, version: 1, deleted: false },
    ]);
    await db.family_members.add({ family_id: workspace.id, user_id: 'u1', member_email: 'a@b.it', role: 'owner', created_at: now });
    await db.syncQueue.add({ id: 'q1', family_id: workspace.id } as never);
    await db.syncConflicts.add({ id: 'c1', family_id: workspace.id, status: 'unresolved' } as never);
    await db.syncMetadata.bulkPut([
      { key: 'sync-state', value: { kind: 'mapping', enabled: true } as never, updated_at: now },
      { key: 'record:players:p1', value: { kind: 'record-baseline' } as never, updated_at: now },
    ]);

    await clearLocalWorkspaceData(workspace.id);

    expect(await db.players.toArray()).toEqual([expect.objectContaining({ id: 'p2' })]);
    expect(await db.opponents.toArray()).toEqual([expect.objectContaining({ id: 'o2' })]);
    expect(await db.family_members.count()).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);
    expect(await db.syncConflicts.count()).toBe(0);
    expect(await db.syncMetadata.count()).toBe(0);
    expect(await readSyncMapping()).toBeNull();
    expect(await db.families.get(workspace.id)).toBeTruthy();
  });
});
