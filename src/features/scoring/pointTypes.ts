import type { Point, PointType } from '../../types';

/** Point type ids. They mirror the rows of the `point_types` table (supabase/initial_schema.sql and the Dexie
 *  `point_types` store): never renumber them. */
export const POINT_TYPE = {
  double_fault: 1,
  free_error: 2,
  lose: 3,
  win: 4,
  ace: 5,
  great_shot: 6,
} as const;

export type PointTypeCode = keyof typeof POINT_TYPE;
export type PointTypeId = typeof POINT_TYPE[PointTypeCode];

/** Rows of the `point_types` lookup table. */
export const POINT_TYPES: readonly PointType[] = [
  { id: POINT_TYPE.double_fault, code: 'double_fault', label: 'Doppio fallo' },
  { id: POINT_TYPE.free_error, code: 'free_error', label: 'Errore gratuito' },
  { id: POINT_TYPE.lose, code: 'lose', label: 'Perso' },
  { id: POINT_TYPE.win, code: 'win', label: 'Vinto' },
  { id: POINT_TYPE.ace, code: 'ace', label: 'Ace' },
  { id: POINT_TYPE.great_shot, code: 'great_shot', label: 'Bel colpo' },
];

/** Point types won by my player when my player serves. Ace and double fault refer to the server (an ace served by the
 *  opponent is a point lost, an opponent double fault a point won); the other types refer to my player. */
const WON_POINT_TYPES: readonly number[] = [POINT_TYPE.win, POINT_TYPE.ace, POINT_TYPE.great_shot];
export const isWinningPointType = (pointTypeId: number) => WON_POINT_TYPES.includes(pointTypeId);

/** Whether my player won a point of this type: ace and double fault depend on who served (`serving`). */
export function pointTypeWon(pointTypeId: number, serving: boolean): boolean {
  if (pointTypeId === POINT_TYPE.ace) return serving;
  if (pointTypeId === POINT_TYPE.double_fault) return !serving;
  return isWinningPointType(pointTypeId);
}

/** Outcome label of a stored point from my player's side ("Ace avversario", "Doppio fallo avversario", ...). */
export function pointOutcomeLabel(point: Pick<Point, 'point_type_id' | 'serving'>): string {
  const label = POINT_TYPES.find(type => type.id === point.point_type_id)?.label ?? 'Punto';
  const serverType = point.point_type_id === POINT_TYPE.ace || point.point_type_id === POINT_TYPE.double_fault;
  return serverType && !point.serving ? `${label} avversario` : label;
}

export const isDoubleFault = (point: Pick<Point, 'point_type_id'>) => point.point_type_id === POINT_TYPE.double_fault;
export const isFreeError = (point: Pick<Point, 'point_type_id'>) => point.point_type_id === POINT_TYPE.free_error;

/** Point type of a point stored with the legacy flags (before points.point_type_id existed). Aces and great shots
 *  were not recorded separately, so they become ordinary won points; a free error on a won point was the opponent's
 *  error, so it becomes an ordinary won point too. Used when restoring version 2 JSON backups. */
export function legacyPointTypeId(point: { double_fault?: unknown; free_error?: unknown; won?: unknown }): PointTypeId {
  if (point.double_fault === true) return POINT_TYPE.double_fault;
  if (point.won === true) return POINT_TYPE.win;
  return point.free_error === true ? POINT_TYPE.free_error : POINT_TYPE.lose;
}
