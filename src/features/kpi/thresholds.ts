/** Thresholds of the KPI · Consistenza patterns: initial values from design/kpi-consistenza (catalogo-pattern.json,
 *  "soglieIniziali"), to be tuned with the coach. They can be overridden per family and per player through the
 *  Supabase table kpi_thresholds (see useKpiThresholds). */
export const KPI_THRESHOLDS = {
  /** Minimum points for T03. */
  minPts: 40,
  /** Minimum points in a rally phase (E01–E03, T01, T02). */
  minBand: 12,
  /** Minimum pressure points (R01–R05). */
  minPress: 14,
  /** Minimum attacks (E04). */
  minAtt: 6,
  /** Minimum points after an error (Y01, Y04). */
  minAfter: 8,
  cleanRange: 10,
  dfGame: 0.5,
  firstLow: 55,
  phaseUe: 9,
  attErr: 30,
  attFew: 0.12,
  attGood: 60,
  longGood: 55,
  longBad: 45,
  retInLow: 75,
  p1ErrHigh: 6,
  secGap: 15,
  prUe: 4,
  prLen: -0.8,
  prLenUp: 1.0,
  prWon: -8,
  prFirst: -8,
  prDf: 4,
  resetLow: 0.92,
  resetGood: 1.0,
  chains: 3,
  afterBreak: -10,
} as const;

export type KpiThresholdKey = keyof typeof KPI_THRESHOLDS;
export type KpiThresholds = Record<KpiThresholdKey, number>;

export interface KpiThresholdRow {
  player_id: string | null;
  key: string;
  value: number;
}

const isThresholdKey = (key: string): key is KpiThresholdKey => Object.prototype.hasOwnProperty.call(KPI_THRESHOLDS, key);

/** The thresholds for one player: defaults, then the family-wide rows (player_id null), then the player's own rows.
 *  Unknown keys and non-finite values are ignored. */
export function resolveThresholds(rows: readonly KpiThresholdRow[], playerId: string | null): KpiThresholds {
  const result: KpiThresholds = { ...KPI_THRESHOLDS };
  const apply = (row: KpiThresholdRow) => {
    const value = Number(row.value);
    if (isThresholdKey(row.key) && Number.isFinite(value)) result[row.key] = value;
  };
  rows.filter(row => row.player_id == null).forEach(apply);
  if (playerId) rows.filter(row => row.player_id === playerId).forEach(apply);
  return result;
}
