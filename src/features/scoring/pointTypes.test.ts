import { describe, expect, it } from 'vitest';
import { POINT_TYPE, pointOutcomeLabel, pointTypeWon } from './pointTypes';

describe('point types', () => {
  it('ace and double fault refer to the server, the other types to my player', () => {
    expect(pointTypeWon(POINT_TYPE.ace, true)).toBe(true);
    expect(pointTypeWon(POINT_TYPE.ace, false)).toBe(false);
    expect(pointTypeWon(POINT_TYPE.double_fault, true)).toBe(false);
    expect(pointTypeWon(POINT_TYPE.double_fault, false)).toBe(true);
    expect(pointTypeWon(POINT_TYPE.great_shot, false)).toBe(true);
    expect(pointTypeWon(POINT_TYPE.free_error, true)).toBe(false);
  });

  it('labels the opponent ace and double fault', () => {
    expect(pointOutcomeLabel({ point_type_id: POINT_TYPE.ace, serving: false })).toBe('Ace avversario');
    expect(pointOutcomeLabel({ point_type_id: POINT_TYPE.double_fault, serving: false })).toBe('Doppio fallo avversario');
    expect(pointOutcomeLabel({ point_type_id: POINT_TYPE.double_fault, serving: true })).toBe('Doppio fallo');
    expect(pointOutcomeLabel({ point_type_id: POINT_TYPE.free_error, serving: false })).toBe('Errore gratuito');
  });
});
