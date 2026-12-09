import type { Match, ScoredPoint, UUID } from '../../types';
import type { KpiThresholdRow } from '../kpi/thresholds';

/** Read-only shares of statistics and KPIs (supabase/migrations/20261209_shares.sql). Independent from the family /
 *  Collaboratore sharing: a share never gives access to anything but its own resource. */

export type ShareResourceType = 'match_stats' | 'match_kpi' | 'kpi_trend';
export type ShareMode = 'link' | 'email';
/** State of a share for its creator. A share whose creator lost the right to share counts as revoked. */
export type ShareState = 'active' | 'expired' | 'revoked';
/** "Ultime 5", "Ultime 10", "Tutte" (0). */
export type ShareWindow = 0 | 5 | 10;
/** Period of the end-of-match statistics: the whole match or one set. */
export type ShareStatsFilter = 'match' | number;

/** resource_params, frozen when the share is created. */
export interface ShareParams {
  player_id: UUID;
  /** The shared matches: one for match_stats / match_kpi, the window for kpi_trend. */
  match_ids: UUID[];
  /** The last 10 matches of the player when the share was created: reference of the KPIs ("Media ult. 10"). */
  ref_match_ids?: UUID[];
  match_id?: UUID;
  filter?: ShareStatsFilter;
  n?: ShareWindow;
}

/** What a list row says about the shared resource (computed by the server from the live records). */
export interface ShareSummary {
  player_name: string | null;
  opponent: string | null;
  match_date: string | null;
  match_count: number;
  n: ShareWindow | null;
}

/** A share in the creator's list (RPC list_shares). */
export interface ShareRow {
  id: UUID;
  owner_id: UUID;
  owner_name: string | null;
  resource_type: ShareResourceType;
  resource_params: ShareParams;
  summary: ShareSummary;
  mode: ShareMode;
  recipient_email: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  last_accessed_at: string | null;
  access_count: number;
  state: ShareState;
}

/** A share addressed to the signed-in account (RPC list_shared_with_me). */
export interface SharedWithMeRow {
  id: UUID;
  resource_type: ShareResourceType;
  summary: ShareSummary;
  shared_by: string | null;
  expires_at: string | null;
  created_at: string;
}

/** A shared match as the server returns it: no family id, no scorer account. */
export type SharedMatchRow = Omit<Match, 'family_id' | 'started_by' | 'opponent_id'>;
export type SharedPointRow = Omit<ScoredPoint, 'family_id' | 'deleted'> & { match_id: UUID };

/** The data of an active share: only its resource. */
export interface SharedPayload {
  share_id: UUID;
  resource_type: ShareResourceType;
  params: ShareParams;
  expires_at: string | null;
  shared_by: string | null;
  player: { id: UUID; first_name: string; last_name: string; ranking_id: number | null } | null;
  matches: SharedMatchRow[];
  points: SharedPointRow[];
  tournaments: { id: UUID; name: string }[];
  thresholds: KpiThresholdRow[];
}

/** Outcome of opening a share: its data, or why it cannot be shown. */
export type SharedResult =
  | { status: 'active'; payload: SharedPayload }
  | { status: 'expired' | 'revoked' | 'invalid' | 'rate_limited' | 'forbidden' };

/** What the share sheet is about to share, built by the screen that opens it. */
export interface ShareDraft {
  resourceType: ShareResourceType;
  playerId: UUID;
  matchIds: UUID[];
  refMatchIds: UUID[];
  filters: { filter?: ShareStatsFilter; n?: ShareWindow };
  summary: ShareSummary;
}

export interface CreatedShare {
  id: UUID;
  mode: ShareMode;
  link: string;
  email: string | null;
  expiresAt: string | null;
}
