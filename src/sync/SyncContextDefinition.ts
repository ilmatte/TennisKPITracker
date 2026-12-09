import { createContext, useContext } from 'react';
import type { SyncConflict, SyncMapping } from '../types';
import type { SyncResult } from './syncEngine';
import type { InvitationRef } from '../features/families/familySharingApi';

export interface SyncContextValue {
  mapping: SyncMapping | null;
  status: SyncMapping['status'];
  busy: boolean;
  error: string | null;
  conflicts: SyncConflict[];
  activate: () => Promise<SyncResult | null>;
  syncNow: () => Promise<SyncResult | null>;
  acceptInvitationAndSync: (invitation: InvitationRef) => Promise<'needs-attention' | 'synced' | 'pending'>;
  /** A collaborator leaves the remote family: local data of the family is removed and the sync switched off. */
  leaveFamily: () => Promise<void>;
  /**
   * Signs out and, when the device is linked to a family, removes that family's local data. Changes not yet on the
   * server (after a last sync attempt) are lost: `confirmDiscard` receives their count and may cancel (false).
   * Resolves false when cancelled.
   */
  signOut: (confirmDiscard: (unsynced: number) => boolean) => Promise<boolean>;
  resolveConflict: (id: string, choice: 'local' | 'remote') => Promise<void>;
}

export const SyncContext = createContext<SyncContextValue | null>(null);

export function useSync() {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync must be used inside SyncProvider.');
  return value;
}
