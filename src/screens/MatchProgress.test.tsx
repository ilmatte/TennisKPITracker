import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchProgress } from './MatchProgress';
import { POINT_TYPE } from '../features/scoring/pointTypes';
import type { Match, ScoredPoint } from '../types';

afterEach(cleanup);

const match: Match = {
  id: 'm1', family_id: 'f1', match_date: '2026-11-29', player_id: 'p1', player_ranking_snapshot: null, opponent: 'Bea',
  number_of_sets: 3, last_set_type: 'super-tiebreak', super_tiebreak_target: 10, tiebreak_target: 7, games_to_win_set: 4,
  short_set_tiebreak_at: 3, deuce_single_point: true, first_server: 'player', status_id: 2,
  created_at: '', updated_at: '', version: 1, deleted: false,
};

let counter = 0;
function point(set: number, game: number, won: boolean, serving: boolean, extra: Partial<ScoredPoint> = {}): ScoredPoint {
  counter += 1;
  return {
    id: `pt${counter}`, family_id: 'f1', game_id: `g${set}-${game}`, set_number: set, game_number: game, point_number: counter,
    won, serving, second_serve: false, point_type_id: won ? POINT_TYPE.win : POINT_TYPE.lose, shot_count: 3,
    created_at: '', updated_at: '', version: 1, deleted: false, ...extra,
  };
}
/** A game won 4-0 (deciding point at 40-40 not needed) by `winner`, served by `server`. */
const game = (set: number, number: number, winner: 'player' | 'opponent', server: 'player' | 'opponent') =>
  [1, 2, 3, 4].map(() => point(set, number, winner === 'player', server === 'player'));

// Set 1 won 4-2 (games 1-6, the player serves the odd games), set 2 at 0-1 with game 2 being played at 30-15.
const points: ScoredPoint[] = [
  ...game(1, 1, 'player', 'player'), ...game(1, 2, 'opponent', 'opponent'), ...game(1, 3, 'player', 'player'),
  ...game(1, 4, 'opponent', 'opponent'), ...game(1, 5, 'player', 'player'), ...game(1, 6, 'player', 'opponent'),
  ...game(2, 1, 'opponent', 'player'),
  point(2, 2, true, false, { point_type_id: POINT_TYPE.double_fault, shot_count: 1 }),
  point(2, 2, true, false, { point_type_id: POINT_TYPE.great_shot, shot_count: 7 }),
  point(2, 2, false, false, { point_type_id: POINT_TYPE.ace, shot_count: 1 }),
];

describe('Andamento partita', () => {
  it('lists only the sets played and the one in progress, with the set in progress selected', () => {
    render(<MatchProgress match={match} points={points} matchOver={false} playerName="Ale Rossi" opponentName="Bea" />);
    const sets = within(screen.getByRole('group', { name: 'Scegli il set' })).getAllByRole('button');
    expect(sets.map(button => button.textContent)).toEqual(['SET 14-2Vinto', 'SET 20-1In corso']);
    expect(sets[1].getAttribute('aria-pressed')).toBe('true');
    expect(sets[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('lists the games of the set from the most recent, with the game in progress open and the change of ends', () => {
    render(<MatchProgress match={match} points={points} matchOver={false} playerName="Ale Rossi" opponentName="Bea" />);
    const games = screen.getAllByRole('button', { expanded: true }).concat(screen.getAllByRole('button', { expanded: false }));
    expect(games.map(button => button.textContent?.slice(0, 6))).toEqual(['Game 2', 'Game 1']);
    const live = screen.getByRole('button', { expanded: true });
    expect(live.textContent).toContain('30-15');
    expect(live.textContent).toContain('In corso');
    expect(live.textContent).toContain('Servizio Bea');
    const first = screen.getByRole('button', { expanded: false });
    // Game 1 of set 2: served by the player, won by the opponent.
    expect(first.textContent).toContain('Servizio Ale Rossi · Break');
    expect(first.textContent).toContain('0-1');
    expect(first.querySelector('.mp-badge')?.textContent).toBe('Bea');
    // Game 2 is even: the change of ends comes before it, between the two rows.
    expect(screen.getAllByText('Cambio campo')).toHaveLength(1);
    expect(screen.getByText('Doppio fallo avv.')).toBeTruthy();
    expect(screen.getByText('Ace avversario')).toBeTruthy();
    expect(screen.getByText('15-0')).toBeTruthy();
    // The game row and its latest point.
    expect(screen.getAllByText('30-15')).toHaveLength(2);
  });

  it('opens the last game of the chosen set and closes a game touched again', async () => {
    const user = userEvent.setup();
    render(<MatchProgress match={match} points={points} matchOver={false} playerName="Ale Rossi" opponentName="Bea" />);
    await user.click(screen.getByRole('button', { name: /SET 1/ }));
    expect(screen.getByRole('button', { name: /SET 1/ }).getAttribute('aria-pressed')).toBe('true');
    const open = screen.getByRole('button', { expanded: true });
    expect(open.textContent).toContain('Game 6');
    expect(open.textContent).toContain('Servizio Bea · Break');
    expect(open.textContent).toContain('4-2');
    expect(open.querySelector('.mp-badge')?.textContent).toBe('Ale Rossi');
    expect(screen.getByText('Game')).toBeTruthy();
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(5);
    // Changes before games 2, 4 and 6.
    expect(screen.getAllByText('Cambio campo')).toHaveLength(3);
    await user.click(open);
    expect(screen.queryByRole('button', { expanded: true })).toBeNull();
    expect(screen.queryByText('TU – AVV')).toBeNull();
  });

  it('shows no next set once the match is over', () => {
    const finished = [...points.filter(item => item.set_number === 1),
      ...game(2, 1, 'player', 'player'), ...game(2, 2, 'player', 'opponent'), ...game(2, 3, 'player', 'player'), ...game(2, 4, 'player', 'opponent')];
    render(<MatchProgress match={match} points={finished} matchOver playerName="Ale Rossi" opponentName="Bea" />);
    const sets = within(screen.getByRole('group', { name: 'Scegli il set' })).getAllByRole('button');
    expect(sets.map(button => button.textContent)).toEqual(['SET 14-2Vinto', 'SET 24-0Vinto']);
    expect(screen.queryByText('In corso')).toBeNull();
  });

  it('offers Modifica / Elimina on every point only when actions are given', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<MatchProgress match={match} points={points} matchOver={false} playerName="Ale Rossi" opponentName="Bea" />);
    expect(screen.queryByRole('button', { name: /Azioni punto/ })).toBeNull();
    unmount();

    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<MatchProgress match={match} points={points} matchOver={false} playerName="Ale Rossi" opponentName="Bea" pointActions={{ onEdit, onDelete }} />);
    const more = screen.getAllByRole('button', { name: /Azioni punto/ });
    expect(more).toHaveLength(3);
    await user.click(more[1]);
    expect(more[1].getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Modifica punto');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toContain('Elimina punto');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(more[1]);

    await user.click(more[2]);
    await user.click(screen.getByRole('menuitem', { name: 'Elimina punto' }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ point_type_id: POINT_TYPE.ace }));
    await user.click(more[0]);
    await user.click(screen.getByRole('menuitem', { name: 'Modifica punto' }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ point_type_id: POINT_TYPE.double_fault }));
  });
});
