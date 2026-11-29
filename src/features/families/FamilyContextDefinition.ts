import { createContext, useContext } from 'react';
import type { Family } from '../../types';
import type { InvitationRef } from './familySharingApi';

export interface FamilyContextValue {
  activeFamily: Family | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  acceptInvitation: (invitation: InvitationRef) => Promise<string>;
  setError: (message: string | null) => void;
}

export const FamilyContext = createContext<FamilyContextValue | null>(null);

export function useFamily() {
  const value = useContext(FamilyContext);
  if (!value) throw new Error('useFamily must be used inside FamilyProvider.');
  return value;
}
