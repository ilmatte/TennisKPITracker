import { describe, expect, it } from 'vitest';
import { automaticOutcome, outcomeLabel, outcomeOptions, resolvePointOutcome } from './gestureOutcome';
import { POINT_TYPE } from './pointTypes';

describe('gesture outcome rules', () => {
  describe('A) I serve, 0–1 shots', () => {
    it.each([0, 1])('win with %i shots opens the overlay with Ace / Vinto', shots => {
      expect(automaticOutcome('player', shots, 'win')).toBeNull();
      expect(outcomeOptions('player', shots, 'win')).toEqual(['ace', 'won']);
    });
    it('Ace saves 1 shot, Vinto saves 2', () => {
      expect(resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'win', choice: 'ace' }))
        .toEqual({ won: true, pointTypeId: POINT_TYPE.ace, secondServe: false, shotCount: 1, choice: 'ace' });
      expect(resolvePointOutcome({ server: 'player', shotCount: 0, direction: 'win', choice: 'won' }))
        .toMatchObject({ won: true, pointTypeId: POINT_TYPE.win, shotCount: 2 });
    });
    it('skipping registers the generic Vinto with 2 shots', () => {
      expect(resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'win' }))
        .toMatchObject({ won: true, pointTypeId: POINT_TYPE.win, shotCount: 2, choice: 'won' });
    });
    it('an ace on the second ball keeps the second serve', () => {
      expect(resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'win', choice: 'ace', secondBall: true }).secondServe).toBe(true);
    });
    it.each([0, 1])('lose with %i shots is an automatic double fault: lost, second serve, 1 shot', shots => {
      expect(automaticOutcome('player', shots, 'lose')).toBe('double_fault');
      expect(resolvePointOutcome({ server: 'player', shotCount: shots, direction: 'lose' }))
        .toEqual({ won: false, pointTypeId: POINT_TYPE.double_fault, secondServe: true, shotCount: 1, choice: 'double_fault' });
    });
  });

  describe('B) The opponent serves, 0–1 shots', () => {
    it.each([0, 1])('win with %i shots is an automatic opponent double fault: won, second serve, 1 shot', shots => {
      expect(automaticOutcome('opponent', shots, 'win')).toBe('double_fault');
      expect(resolvePointOutcome({ server: 'opponent', shotCount: shots, direction: 'win' }))
        .toEqual({ won: true, pointTypeId: POINT_TYPE.double_fault, secondServe: true, shotCount: 1, choice: 'double_fault' });
    });
    it('lose opens the overlay with Ace avversario / Perso', () => {
      expect(automaticOutcome('opponent', 1, 'lose')).toBeNull();
      expect(outcomeOptions('opponent', 1, 'lose')).toEqual(['ace', 'lost']);
      expect(outcomeLabel('ace', 'opponent')).toBe('Ace avversario');
    });
    it('Ace avversario saves an ace lost with 1 shot, Perso saves 2 shots', () => {
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 1, direction: 'lose', choice: 'ace' }))
        .toMatchObject({ won: false, pointTypeId: POINT_TYPE.ace, shotCount: 1 });
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 0, direction: 'lose', choice: 'lost' }))
        .toMatchObject({ won: false, pointTypeId: POINT_TYPE.lose, shotCount: 2 });
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 0, direction: 'lose' }))
        .toMatchObject({ pointTypeId: POINT_TYPE.lose, shotCount: 2 });
    });
  });

  describe('C) More than one shot, whoever serves', () => {
    it.each(['player', 'opponent'] as const)('server %s: win → Vinto / Bel colpo, lose → Errore gratuito / Perso', server => {
      expect(automaticOutcome(server, 2, 'win')).toBeNull();
      expect(automaticOutcome(server, 2, 'lose')).toBeNull();
      expect(outcomeOptions(server, 2, 'win')).toEqual(['won', 'great_shot']);
      expect(outcomeOptions(server, 9, 'lose')).toEqual(['free_error', 'lost']);
    });
    it('keeps the counted shots and the selected ball', () => {
      expect(resolvePointOutcome({ server: 'player', shotCount: 9, direction: 'win', choice: 'great_shot', secondBall: true }))
        .toEqual({ won: true, pointTypeId: POINT_TYPE.great_shot, secondServe: true, shotCount: 9, choice: 'great_shot' });
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 5, direction: 'lose', choice: 'free_error' }))
        .toMatchObject({ won: false, pointTypeId: POINT_TYPE.free_error, secondServe: false, shotCount: 5 });
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 6, direction: 'lose' }))
        .toMatchObject({ pointTypeId: POINT_TYPE.lose, shotCount: 6 });
    });
    it('rejects outcomes the rules do not allow', () => {
      expect(() => resolvePointOutcome({ server: 'player', shotCount: 6, direction: 'win', choice: 'ace' })).toThrow();
      expect(() => resolvePointOutcome({ server: 'player', shotCount: 6, direction: 'lose', choice: 'double_fault' })).toThrow();
      expect(() => resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'win', choice: 'lost' })).toThrow();
    });
  });

  describe('shot correction in the overlay', () => {
    it('from 1 to 5 shots, Ace / Vinto becomes Vinto / Bel colpo', () => {
      expect(outcomeOptions('player', 1, 'win')).toEqual(['ace', 'won']);
      expect(outcomeOptions('player', 5, 'win')).toEqual(['won', 'great_shot']);
    });
    it('from 9 to 1 shot while I serve and lose: Doppio fallo / Perso', () => {
      expect(outcomeOptions('player', 1, 'lose')).toEqual(['double_fault', 'lost']);
      expect(resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'lose', choice: 'double_fault' }))
        .toMatchObject({ won: false, pointTypeId: POINT_TYPE.double_fault, secondServe: true, shotCount: 1 });
      expect(resolvePointOutcome({ server: 'player', shotCount: 1, direction: 'lose', choice: 'lost' }))
        .toMatchObject({ won: false, pointTypeId: POINT_TYPE.lose, secondServe: false, shotCount: 2 });
    });
    it('from 9 to 0 shots while the opponent serves and I win: Doppio fallo avversario / Vinto', () => {
      expect(outcomeOptions('opponent', 0, 'win')).toEqual(['double_fault', 'won']);
      expect(outcomeLabel('double_fault', 'opponent')).toBe('Doppio fallo avversario');
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 0, direction: 'win', choice: 'double_fault' }))
        .toMatchObject({ won: true, pointTypeId: POINT_TYPE.double_fault, shotCount: 1 });
      expect(resolvePointOutcome({ server: 'opponent', shotCount: 0, direction: 'win', choice: 'won' }))
        .toMatchObject({ won: true, pointTypeId: POINT_TYPE.win, shotCount: 2 });
    });
    it('from 1 to 3 shots while the opponent serves and I lose: Errore gratuito / Perso', () => {
      expect(outcomeOptions('opponent', 3, 'lose')).toEqual(['free_error', 'lost']);
    });
  });
});
