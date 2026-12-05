import { describe, expect, it } from 'vitest';
import { perGameFrequency } from './frequency';

describe('perGameFrequency', () => {
  it.each([
    [0.11, '1 ogni 10 game'],
    [0.52, '1 ogni 2 game'],
    [0.25, '3 ogni 10 game'],
    [1.0, '1 ogni game'],
    [2.04, '2 ogni game'],
    [1.46, '3 ogni 2 game'],
    [0, 'nessuno'],
    [0.03, 'meno di 1 ogni 10 game'],
    [0.2, '1 ogni 5 game'],
    [0.05, '1 ogni 10 game'],
  ])('%s → «%s»', (value, text) => {
    expect(perGameFrequency(value)?.text).toBe(text);
  });

  it('splits number and text for the card', () => {
    expect(perGameFrequency(1.46)).toEqual({ count: '3', rest: 'ogni 2 game', text: '3 ogni 2 game' });
    expect(perGameFrequency(0)).toEqual({ count: 'nessuno', rest: '', text: 'nessuno' });
    expect(perGameFrequency(0.03)?.count).toBeNull();
  });

  it('is missing without service games', () => {
    expect(perGameFrequency(null)).toBeNull();
    expect(perGameFrequency(undefined)).toBeNull();
    expect(perGameFrequency(Number.NaN)).toBeNull();
  });
});
