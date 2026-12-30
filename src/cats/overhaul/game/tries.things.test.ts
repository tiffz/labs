// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { World as WorldType } from '../engine/ECS';
import type { GameState } from './types';

const THINGS = ['cardboard_box', 'ceramic_bowl', 'slow_feeder', 'automatic_dispenser', 'catnip_garden', 'cat_tree', 'heated_bed', 'window_perch'];

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  const [items, save, start, placing, kits, spawn, choice, ecs, room] = await Promise.all([
    import('./items'),
    import('./save'),
    import('./newGame'),
    import('../furniture/placing'),
    import('../furniture/kit/kits'),
    import('../engine/spawn'),
    import('../engine/systems/CatChoiceSystem'),
    import('../engine/ECS'),
    import('../furniture/room'),
  ]);
  return { ...items, ...save, ...start, ...placing, ...kits, ...spawn, ...choice, ...ecs, ...room };
}
type Game = Awaited<ReturnType<typeof open>>;

const PROPOSAL = '/cats/overhaul/?try=things';
const TODAY = '/cats/overhaul/';

/** Buys `count` of everything, taking turns. */
function buyAll(game: Game, count: number, seed: number): GameState {
  let state: GameState = { ...game.newGame(), treats: 1e30 };
  for (let round = 0; round < count; round++)
    THINGS.forEach((_, i) => (state = game.buy(state, THINGS[(i * 3 + seed) % THINGS.length], seed * 1000 + round * 10 + i)));
  return state;
}

/** How much of each pair is hidden, for the things on the floor. */
function covered(game: Game, state: GameState): number[] {
  const floor = state.items
    .filter(({ thing }) => !game.ALL_KITS[thing].hangs)
    .map(({ thing, traits, at }) => game.standAt(game.sizeOf(thing, traits), at!));
  return floor.flatMap((a, i) => floor.slice(i + 1).map((b) => game.overlap(a, b).covered));
}

beforeEach(() => localStorage.clear());

describe('what you buy shows up in the room (?try=things)', () => {
  it('gives everything you buy a look and a place of its own', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 5; seed++) {
      const { items } = buyAll(game, 4, seed);
      // The first bed is the round one that has always had its place.
      expect(items).toHaveLength(4 * THINGS.length - 1);
      for (const { at } of items) expect(at).not.toBeNull();
      expect(new Set(items.map(({ at }) => JSON.stringify(at))).size).toBe(items.length);
    }
  });

  it('puts nothing on top of another, on the couch, on the bed or under the buttons', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 20; seed++) {
      const few = buyAll(game, 2, seed);
      expect(Math.max(...covered(game, few))).toBeLessThanOrEqual(game.MAX_COVERED);
      const first = few.items.find(({ thing }) => !game.ALL_KITS[thing].hangs);
      for (const item of few.items) {
        const { thing, traits, at } = item;
        expect(game.isInTheWay(thing, traits, at!)).toBe(false);
        // The first thing may stand nearer, as it does today.
        if (item !== first) expect(at!.z).toBeLessThanOrEqual(960);
      }
      // A very full home may crowd, but never hides a thing.
      expect(Math.max(...covered(game, buyAll(game, 4, seed)))).toBeLessThan(0.6);
    }
  });

  it('keeps tall things from tangling', async () => {
    const game = await open(PROPOSAL);
    let tangled = 0;
    let worst = 0;
    for (let seed = 0; seed < 20; seed++) {
      const floor = buyAll(game, 3, seed)
        .items.filter(({ thing }) => !game.ALL_KITS[thing].hangs)
        .map(({ thing, traits, at }) => game.standAt(game.sizeOf(thing, traits), at!));
      const pairs = floor.flatMap((a, i) => floor.slice(i + 1).map((b) => game.overlap(a, b))).filter(({ tangles }) => tangles);
      worst = Math.max(worst, ...pairs.map(({ covered }) => covered));
      tangled += pairs.filter(({ covered }) => covered > 0.02).length;
    }
    // With three of everything, one pair in every five rooms at most.
    expect(tangled / 20).toBeLessThanOrEqual(0.2);
    expect(worst).toBeLessThan(0.35);
  });

  it('does not pile it all up on the right', async () => {
    const game = await open(PROPOSAL);
    let left = 0;
    let all = 0;
    for (let seed = 0; seed < 20; seed++)
      for (const { thing, at } of buyAll(game, 3, seed).items)
        if (!game.ALL_KITS[thing].hangs) {
          all++;
          if (at!.x < game.CAT_X) left++;
        }
    // A third of the free floor is left of the cat.
    expect(left / all).toBeGreaterThan(0.28);
  });

  it.each(THINGS.filter((thing) => thing !== 'cardboard_box' && thing !== 'ceramic_bowl'))('sends the cat to look at a new %s', async (thing) => {
    const game = await open(PROPOSAL);
    const world: WorldType = new game.World();
    game.spawnRoom(world, game.DEFAULT_ROOM_SEED);
    const cat = game.spawnCat(world, { x: game.HOME.x, y: 0, z: game.HOME.z });
    let state: GameState = { ...game.newGame(), treats: 1e30 };
    state = game.buy(state, thing, 5);
    if (thing === 'heated_bed') state = game.buy(state, thing, 6);
    const [curious] = game.syncItems(world, state.items);
    world.catWishes.set(cat, { free: true, curious, noticed: false });
    const { MovementSystem } = await import('../engine/systems/MovementSystem');
    const { JumpImpulseSystem } = await import('../engine/systems/JumpImpulseSystem');
    const { RunControlSystem } = await import('../engine/systems/RunControlSystem');
    for (let time = 0; time < 20_000 && !world.seats.get(cat); time += 16)
      for (const system of [game.CatChoiceSystem, RunControlSystem, JumpImpulseSystem, MovementSystem]) system(world, 16);
    expect(world.seats.get(cat)?.entity).toBe(curious);
  });

  it('keeps every look and place when you switch it off and on again', async () => {
    const on = await open(PROPOSAL);
    const before = buyAll(on, 3, 7);
    on.saveGame(before);

    const off = await open(TODAY);
    const between = off.loadGame()!;
    expect(new Set(between.items.map(({ thing }) => thing))).toEqual(new Set(['cardboard_box', 'ceramic_bowl']));
    expect(between).toMatchObject({ treats: before.treats, love: before.love, thingQuantities: before.thingQuantities });
    off.saveGame(between);
    off.saveGame(off.loadGame()!);

    const again = (await open(PROPOSAL)).loadGame()!;
    const byId = (state: GameState) => [...state.items].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(byId(again)).toEqual(byId(before));
    expect(again.setAside).toBeUndefined();
  });

  it('gives a save from today a look and place for all it owns', async () => {
    const off = await open(TODAY);
    const before = buyAll(off, 2, 3);
    off.saveGame(before);
    const on = await open(PROPOSAL);
    const state = on.loadGame()!;
    expect(state.items).toHaveLength(2 * THINGS.length - 1);
    for (const { at } of state.items) expect(at).not.toBeNull();
    // What was there keeps its look and stays put.
    for (const item of before.items) expect(state.items).toContainEqual(item);
  });
});
