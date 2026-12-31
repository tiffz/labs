import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { KITS } from '../furniture/kit/kits';
import { thingsData } from '../data/thingsData';
import { buy } from './items';
import { newGame } from './newGame';
import { isTrying } from './tries';

it('is the same game as ever without the address: same things, same looks, same places', () => {
  expect(isTrying('things')).toBe(false);
  expect(Object.keys(KITS)).toEqual(['cardboard_box', 'ceramic_bowl']);
  const rooms = Array.from({ length: 10 }, (_, room) => {
    let game = { ...newGame(), treats: 1e30 };
    for (let i = 0; i < 24; i++) game = buy(game, thingsData[(i * (room + 1)) % thingsData.length].id, room * 100 + i);
    return game.items.map(({ thing, traits, at }) => [thing, traits, at]);
  });
  // Taken from the game as it was before the first proposal. Change it only when the game itself changes.
  expect(createHash('sha256').update(JSON.stringify(rooms)).digest('hex').slice(0, 16)).toBe('217938192c42f885');
});
