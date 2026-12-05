import type { PointContext, PointContextId, PointContextRow } from '../../types';

/** Point context ids. They mirror the rows of the `point_contexts` table (supabase/initial_schema.sql and the Dexie
 *  `point_contexts` store): never renumber them. */
export const POINT_CONTEXT = {
  attack: 1,
  defense: 2,
} as const satisfies Record<PointContext, number>;

/** Rows of the `point_contexts` lookup table. */
export const POINT_CONTEXTS: readonly PointContextRow[] = [
  { id: POINT_CONTEXT.attack, code: 'attack', label: 'Attacco' },
  { id: POINT_CONTEXT.defense, code: 'defense', label: 'Difesa' },
];

/** Code of a context id ('attack' / 'defense'); null for null, missing or unknown ids. */
export function pointContextCode(id: unknown): PointContext | null {
  return POINT_CONTEXTS.find(row => row.id === id)?.code ?? null;
}

/** Context id of a code; null when no context is chosen. */
export const pointContextId = (code: PointContext | null | undefined): PointContextId | null =>
  code ? POINT_CONTEXT[code] : null;

/** Id of a legacy free-text context ("attack", " Defense ", "attacco"...), case and spaces ignored; null when it is
 *  empty or not recognised. Same mapping as supabase/migrations/20261205_point_contexts.sql. */
export function legacyPointContextId(value: unknown): PointContextId | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (text === 'attack' || text === 'attacco') return POINT_CONTEXT.attack;
  if (text === 'defense' || text === 'defence' || text === 'difesa') return POINT_CONTEXT.defense;
  return null;
}

/** Converts a point payload with the legacy text `context` column to `context_id` (FK to point_contexts). Payloads
 *  already in the current shape, and non-objects, are returned unchanged. Used for stored points, pending sync
 *  operations, records pulled from the server (older app versions, old sync log entries) and JSON backups. */
export function migrateLegacyPointContext<T>(payload: T): T {
  if (!payload || typeof payload !== 'object') return payload;
  const record = payload as Record<string, unknown>;
  if (!('context' in record)) return payload;
  const { context: legacy, ...rest } = record;
  const contextId = typeof rest.context_id === 'number' ? rest.context_id : legacyPointContextId(legacy);
  return { ...rest, context_id: contextId } as T;
}

/** The context ("In attacco" / "In difesa") is offered only for rallies of more than 1 shot: an ace or a double fault
 *  has none. */
export const contextAllowed = (shotCount: number) => shotCount > 1;

/** Label of the tag shown on the outcome buttons while a chip is on. */
export const contextTag = (context: PointContext) => context === 'attack' ? 'ATTACCO' : 'DIFESA';
