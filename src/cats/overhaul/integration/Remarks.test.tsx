// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, it, vi } from 'vitest';
import App from '../App';
import { newGame } from '../game/newGame';
import { saveGame } from '../game/save';
import { AMBIENT, BEATS } from '../story/script';

let now: number;

beforeEach(() => {
  localStorage.clear();
  const portal = document.createElement('div');
  portal.id = 'heart-container';
  document.body.appendChild(portal);
  // Every story line is told, so only small remarks are left.
  const game = newGame();
  saveGame({ ...game, catHas: ['waited'], story: { ...game.story, pets: 1000, told: BEATS.map(({ id }) => id) } });
  render(<App />);
  now = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.getElementById('heart-container')?.remove();
});

const saysOne = (lines: string[]) => screen.findByText((text) => lines.includes(text));

// Both also count as an ordinary pet, whose remark came first and used up the quiet time.
it('remarks on a cheek when you pet a cheek', async () => {
  now += 60_000;
  act(() => void fireEvent.click(document.querySelector('#cheeks :first-child')!));
  await saysOne(AMBIENT.cheekPet);
});

it('remarks on a hop when the cat hops', async () => {
  const cat = screen.getByTestId('cat-body');
  for (let i = 0; i < 4; i++) act(() => void fireEvent.click(cat));
  now += 60_000;
  act(() => void fireEvent.click(cat));
  await saysOne(AMBIENT.happy);
});
