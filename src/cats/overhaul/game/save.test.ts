// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { newGame } from './newGame';
import { buy } from './items';
import { loadGame, saveGame } from './save';
import type { GameState } from './types';

const KEY = 'cats:save:v1';

describe('saving the game', () => {
  beforeEach(() => localStorage.clear());

  it('carries on from a game in progress', () => {
    const bought = buy({ ...newGame(), treats: 25 }, 'cardboard_box', 7);
    const game: GameState = {
      ...bought,
      love: 412.5,
      treats: 30,
      jobLevels: { box_factory: 3 },
      jobInterviews: { box_factory: { hasOffer: false, rejections: 2 } },
      catHas: ['in cardboard_box'],
      story: { ...newGame().story, pets: 40, told: ['cat'], open: 'cat' },
    };
    saveGame(game);
    expect(loadGame()).toEqual(game);
  });

  it.each([
    ['broken text', '{"love":'],
    ['a list', '[]'],
    ['a number that is text', JSON.stringify({ ...newGame(), love: '12' })],
    ['a lost number', JSON.stringify({ ...newGame(), treats: NaN })],
    ['a bad level', JSON.stringify({ ...newGame(), jobLevels: { chef: 'x' } })],
  ])('starts a new game from %s', (_, text) => {
    localStorage.setItem(KEY, text);
    expect(loadGame()).toBeNull();
    // Kept, because the new game is about to be saved over it.
    expect(localStorage.getItem('cats:save:unreadable')).toBe(text);
  });

  it('brings over a save from when work reviewed you and reviews gave boosts', () => {
    const { goal, merits, plays, finished, ...before } = newGame().story;
    const story = { ...before, reviews: 2, open: 'strongly', theories: { pay: 1, hands: 0, room: 1 } };
    localStorage.setItem(KEY, JSON.stringify({ ...newGame(), love: 77, story }));
    const game = loadGame()!;
    expect(game.love).toBe(77);
    expect(game.story).toEqual({ ...before, reviews: 2, open: null, goal, plays, finished, merits: merits + 6 });

    saveGame(game);
    expect(loadGame()).toEqual(game);
  });

  it('swaps a goal it does not know for the first one', () => {
    const story = { ...newGame().story, goal: { kind: 'x', from: 0, count: 1, reward: 1, done: false } };
    localStorage.setItem(KEY, JSON.stringify({ ...newGame(), love: 5, story }));
    expect(loadGame()).toMatchObject({ love: 5, story: { goal: newGame().story.goal } });
  });

  it('turns a pile of old things into a few new ones that do about the same work', () => {
    const old = { ...newGame(), items: undefined, catHas: undefined, love: 90, thingQuantities: { cardboard_box: 60, ceramic_bowl: 1, heated_bed: 1 } };
    localStorage.setItem(KEY, JSON.stringify(old));
    const game = loadGame()!;
    expect(game.love).toBe(90);
    expect(game.thingQuantities.cardboard_box).toBeGreaterThan(5);
    expect(game.thingQuantities.cardboard_box).toBeLessThan(30);
    // Never takes away the only one.
    expect(game.thingQuantities).toMatchObject({ ceramic_bowl: 1, heated_bed: 1 });
    expect(game.items).toHaveLength(game.thingQuantities.cardboard_box + 1);
    expect(game.items.every(({ at }) => at)).toBe(true);

    // Only once: what you own now is what you own next time.
    saveGame(game);
    expect(loadGame()).toEqual(game);
  });

  it('loses only the one box it cannot read, never the game', () => {
    let game: GameState = { ...newGame(), treats: 1e6 };
    for (let seed = 0; seed < 3; seed++) game = buy(game, 'cardboard_box', seed);
    const [first, ...others] = game.items;
    const broken = { ...game, items: [{ ...first, traits: 'x' }, ...others] };
    localStorage.setItem(KEY, JSON.stringify(broken));
    const read = loadGame()!;
    expect(read.thingQuantities).toEqual({ cardboard_box: 3 });
    expect(read.items).toHaveLength(3);
    for (const other of others) expect(read.items).toContainEqual(other);
  });

  // Otherwise every new feature would erase everybody's cat.
  it('keeps a save from before a field existed', () => {
    const older = {
      ...newGame(),
      love: 90,
      spentMerits: undefined,
      specialActions: { noseClicks: 4 },
    };
    localStorage.setItem(KEY, JSON.stringify(older));
    const fresh = newGame();
    expect(loadGame()).toEqual({
      ...fresh,
      love: 90,
      specialActions: { ...fresh.specialActions, noseClicks: 4 },
    });
  });

  it('brings a level that does not exist back to the top one', () => {
    saveGame({ ...newGame(), jobLevels: { box_factory: 99, chef: 2.5 } });
    expect(loadGame()?.jobLevels).toEqual({ box_factory: 13, chef: 2 });
  });

  it('has nothing to load at first', () => {
    expect(loadGame()).toBeNull();
  });
});
