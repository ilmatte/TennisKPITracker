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
  resolveConflict: (id: string, choice: 'local' | 'remote') => Promise<void>;
}

export const SyncContext = createContext<SyncContextValue | null>(null);

export function useSync() {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync must be used inside SyncProvider.');
  return value;
}
