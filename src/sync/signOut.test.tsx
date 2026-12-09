import 'fake-indexeddb/auto';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { db, ensureLocalWorkspace } from '../db/database';
import { AuthContext } from '../features/auth/AuthContext';
import { FamilyProvider } from '../features/families/FamilyContext';
import { useFamily } from '../features/families/FamilyContextDefinition';
import { signOut as signOutOfSupabase } from '../features/auth/signInWithGoogle';
import type { Player, SyncMapping, SyncOperation } from '../types';
import { SyncProvider } from './SyncContext';
import { useSync, type SyncContextValue } from './SyncContextDefinition';
import { readSyncMapping, saveSyncMapping } from './syncState';

vi.mock('../features/auth/signInWithGoogle', () => ({
  signOut: vi.fn().mockResolvedValue(undefined),
  signInWithGoogle: vi.fn(),
  confirmSignOutDiscard: vi.fn(),
}));

const user = { id: 'u-owner', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' } as User;

function mapping(localFamilyId: string, remoteFamilyId: string | null): SyncMapping {
  return {
    kind: 'mapping', local_family_id: localFamilyId, remote_family_id: remoteFamilyId, user_id: user.id,
    role: remoteFamilyId ? 'owner' : null, enabled: false, status: 'signed-in-disabled',
    initial_download_started: false, initial_download_complete: false, initial_download_revision: null,
    initial_download_cursors: {}, download_revision: 0, last_download_completed_at: null,
    last_upload_completed_at: null, retry_count: 0, next_retry_at: null, last_error: null, updated_at: '',
  };
}

/** Local workspace with one player, linked (or not) to a remote family; returns the workspace id. */
async function seed(remoteFamilyId: string | null, pendingChanges = 0): Promise<string> {
  const workspace = await ensureLocalWorkspace();
  await saveSyncMapping(mapping(workspace.id, remoteFamilyId));
  await db.players.add({ id: 'p1', family_id: workspace.id, first_name: 'Luca', deleted: false } as unknown as Player);
  for (let index = 0; index < pendingChanges; index += 1) {
    await db.syncQueue.add({
      id: `q${index}`, operation_id: `q${index}`, family_id: workspace.id, entity_type: 'players', entity_id: 'p1',
      operation: 'upsert', created_at: '', attempts: 0,
    } as unknown as SyncOperation);
  }
  return workspace.id;
}

async function renderSync(): Promise<SyncContextValue> {
  let value: SyncContextValue | null = null;
  // The latest value, once the local workspace is loaded (signOut needs it).
  function Probe() { const sync = useSync(); if (useFamily().activeFamily) value = sync; return null; }
  render(
    <AuthContext.Provider value={{ user, loading: false }}>
      <FamilyProvider><SyncProvider><Probe /></SyncProvider></FamilyProvider>
    </AuthContext.Provider>,
  );
  await waitFor(() => expect(value).not.toBeNull());
  return value!;
}

beforeEach(async () => {
  vi.mocked(signOutOfSupabase).mockClear();
  await Promise.all([db.families.clear(), db.players.clear(), db.syncQueue.clear(), db.syncConflicts.clear(),
    db.syncMetadata.clear()]);
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(() => cleanup());

describe('sign-out and local family data', () => {
  it('removes the family data and the sync state from the device', async () => {
    const workspaceId = await seed('remote-family');
    const sync = await renderSync();
    const confirm = vi.fn(() => true);

    await expect(sync.signOut(confirm)).resolves.toBe(true);

    expect(signOutOfSupabase).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(await db.players.where('family_id').equals(workspaceId).count()).toBe(0);
    expect(await readSyncMapping()).toBeNull();
    expect(await db.families.get(workspaceId)).toBeDefined();
  });

  it('asks before losing unsynced changes and keeps everything when cancelled', async () => {
    const workspaceId = await seed('remote-family', 2);
    const sync = await renderSync();
    const cancel = vi.fn(() => false);

    await expect(sync.signOut(cancel)).resolves.toBe(false);

    expect(cancel).toHaveBeenCalledWith(2);
    expect(signOutOfSupabase).not.toHaveBeenCalled();
    expect(await db.players.where('family_id').equals(workspaceId).count()).toBe(1);
    expect(await db.syncQueue.count()).toBe(2);

    await expect(sync.signOut(() => true)).resolves.toBe(true);
    expect(await db.players.where('family_id').equals(workspaceId).count()).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);
  });

  it('keeps the data of a workspace never linked to a family', async () => {
    const workspaceId = await seed(null);
    const sync = await renderSync();

    await expect(sync.signOut(() => true)).resolves.toBe(true);

    expect(signOutOfSupabase).toHaveBeenCalledOnce();
    expect(await db.players.where('family_id').equals(workspaceId).count()).toBe(1);
  });

  it('keeps the data when the sign-out fails', async () => {
    const workspaceId = await seed('remote-family');
    vi.mocked(signOutOfSupabase).mockRejectedValueOnce(new Error('offline'));
    const sync = await renderSync();

    await expect(sync.signOut(() => true)).rejects.toThrow('offline');
    expect(await db.players.where('family_id').equals(workspaceId).count()).toBe(1);
  });
});
