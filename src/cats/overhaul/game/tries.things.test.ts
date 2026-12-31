// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { World as WorldType } from '../engine/ECS';
import { boxOf, type Shape } from '../furniture/kit/shapes';
import type { GameState } from './types';

const THINGS = ['cardboard_box', 'ceramic_bowl', 'slow_feeder', 'automatic_dispenser', 'catnip_garden', 'cat_tree', 'heated_bed', 'window_perch'];

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  const [items, save, start, placing, kits, spawn, choice, ecs, room, pieces, goals] = await Promise.all([
    import('./items'),
    import('./save'),
    import('./newGame'),
    import('../furniture/placing'),
    import('../furniture/kit/kits'),
    import('../engine/spawn'),
    import('../engine/systems/CatChoiceSystem'),
    import('../engine/ECS'),
    import('../furniture/room'),
    import('../furniture/pieces'),
    import('../story/goals'),
  ]);
  return { ...items, ...save, ...start, ...placing, ...kits, ...spawn, ...choice, ...ecs, ...room, ...pieces, ...goals };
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
    .filter(({ thing, at }) => at && !game.ALL_KITS[thing].hangs)
    .map(({ thing, traits, at }) => game.standAt(game.sizeOf(thing, traits), at!));
  return floor.flatMap((a, i) => floor.slice(i + 1).map((b) => game.overlap(a, b).covered));
}

beforeEach(() => localStorage.clear());

describe('what you buy shows up in the room (?try=things)', () => {
  it('gives everything you buy a look and a place of its own', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 5; seed++) {
      const { items } = buyAll(game, 4, seed);
      // One tree, one hammock, and the first bed is the round one that has always had its place.
      expect(items).toHaveLength(4 * THINGS.length - 3 - 3 - 1);
      expect(items.filter(({ at }) => at === null)).toEqual([]);
      expect(new Set(items.map(({ at }) => JSON.stringify(at))).size).toBe(items.length);
    }
  });

  it('never sells what the room cannot show', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 2; seed++) {
      let state: GameState = { ...game.newGame(), treats: 1e90 };
      for (let bought = 0; bought < 100; bought++) {
        const thing = THINGS[(bought * 3 + seed) % THINGS.length];
        const next = game.buy(state, thing, seed * 1000 + bought);
        // The shop says so before you pay.
        expect(next === state).toBe(game.isRoomFull(state, thing));
        state = next;
      }
      expect(state.items.filter(({ at }) => at === null)).toEqual([]);
      expect(game.isRoomFull(state, 'cat_tree') && game.isRoomFull(state, 'window_perch')).toBe(true);
      expect(state.thingQuantities).toMatchObject({ cat_tree: 1, window_perch: 1 });
      for (const { kind } of game.goalChoices({ ...state, story: { ...state.story, reviews: 2 } }))
        if (kind === 'boxes') expect(game.isRoomFull(state, 'cardboard_box')).toBe(false);
      // A swap never takes a thing out of sight.
      for (const { id } of state.items.slice(0, 8)) state = game.reroll(state, id, seed + 5);
      expect(state.items.filter(({ at }) => at === null)).toEqual([]);
    }
  });

  it('puts nothing new behind the cat, wherever it sits', async () => {
    const game = await open(PROPOSAL);
    const kinds = THINGS.filter((thing) => !['cat_tree', 'window_perch', 'heated_bed'].includes(thing));
    let hidden = 0;
    for (let seed = 0; seed < 60; seed++) {
      const cat = { x: 200 + ((seed * 97) % 1000), z: 900 };
      const { items } = game.buy(buyAll(game, 1, seed % 5), kinds[seed % kinds.length], seed, cat);
      const { thing, traits, at } = items[items.length - 1];
      const catNow = game.standAt({ width: 236, height: 190, colour: '#222222' }, cat);
      if (at!.z <= cat.z && game.overlap(game.standAt(game.sizeOf(thing, traits), at!), catNow).covered > 0.2) hidden++;
    }
    expect(hidden).toBe(0);
  });

  it('always finds something to swap for in a full room, and keeps it in sight', async () => {
    const game = await open(PROPOSAL);
    const full = buyAll({ ...game }, 14, 1);
    for (const { id, thing, traits } of full.items) {
      const swapped = game.reroll(full, id, 77).items.find((other) => other.id === id)!;
      expect(swapped.traits.picks, thing).not.toEqual(traits.picks);
      expect(swapped.at, thing).not.toBeNull();
    }
  });

  it('finishes a goal that a full room cannot, though bowls still fit', async () => {
    const game = await open(PROPOSAL);
    let state: GameState = { ...game.newGame(), treats: 1e90 };
    const others = THINGS.filter((thing) => thing !== 'ceramic_bowl');
    for (let seed = 0; seed < 300; seed++) state = { ...game.buy(state, others[seed % others.length], seed), treats: 1e90 };
    expect(others.filter((thing) => !game.isRoomFull(state, thing))).toEqual([]);
    // Bowls do not count: a full cat cannot use another, so the shop sells none.
    expect(game.isRoomFull(state, 'ceramic_bowl')).toBe(false);
    const goal = (kind: 'things' | 'boxes') => ({ kind, from: kind === 'things' ? 99 : 0, count: 90, reward: 1, done: false });
    expect(game.goalProgress(state, goal('things'))).toBe(90);
    expect(game.goalProgress(state, goal('boxes'))).toBe(90);
    // With space left, neither is done.
    const roomy = buyAll(game, 1, 1);
    expect(game.goalProgress(roomy, goal('things'))).toBe(0);
    expect(game.goalProgress(roomy, goal('boxes'))).toBe(1);
  });

  it.each(['cat_tree', 'ceramic_bowl'])('says "Enough of these for now" on a %s it will not sell, with no price', async (thing) => {
    await open(PROPOSAL);
    const [{ createElement }, { render, screen, cleanup }, { default: ThingsPanel }] = await Promise.all([
      import('react'),
      import('@testing-library/react'),
      import('../components/panels/ThingsPanel'),
    ]);
    const onPurchaseThing = vi.fn();
    render(
      createElement(ThingsPanel, {
        thingQuantities: { ceramic_bowl: 1, cat_tree: 1 },
        onPurchaseThing,
        currentTreats: 1e9,
        economy: { boosts: { pay: 1, food: 1, room: 1 }, isCatFull: false } as never,
        loveFrom: () => undefined,
        isRoomFull: (id) => id === thing,
      })
    );
    const card = screen.getByText('Enough of these for now').closest('button')!;
    expect(card.querySelector<HTMLElement>('.thing-card-cost')!.style.visibility).toBe('hidden');
    card.click();
    expect(onPurchaseThing).not.toHaveBeenCalled();
    cleanup();
  });

  it('moves a thing that a copy of your game would leave half hidden', async () => {
    const game = await open(PROPOSAL);
    const { items } = buyAll(game, 1, 1);
    const [box, bowl] = ['cardboard_box', 'ceramic_bowl'].map((kind) => items.find(({ thing }) => thing === kind)!);
    // The bowl stands right behind the box.
    const buried = { ...bowl, at: { x: box.at!.x, z: box.at!.z - 1 } };
    expect(game.isBuried(buried, [box])).toBe(true);
    expect(game.isBuried(bowl, [box])).toBe(false);
    const settled = game.settleItems([buried, box], { cardboard_box: 1, ceramic_bowl: 1 });
    expect(settled.filter((item) => game.isBuried(item, settled.filter((other) => other !== item)))).toEqual([]);
  });

  it('keeps things of one colour apart, from each other and from the furniture', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 10; seed++) {
      const floor = buyAll(game, 4, seed)
        .items.filter(({ thing }) => !game.ALL_KITS[thing].hangs && thing !== 'cat_tree')
        .map(({ thing, traits, at }) => game.standAt(game.sizeOf(thing, traits), at!));
      expect(floor.flatMap((a, i) => floor.slice(i + 1).filter((b) => game.overlap(a, b).merges))).toEqual([]);
      for (const a of floor) expect(game.RESERVED.filter((b) => game.overlap(a, b).merges)).toEqual([]);
    }
  });

  it('hangs the one hammock by its pegs on the window sill, off-centre', async () => {
    const game = await open(PROPOSAL);
    const { x, y } = game.createRoom(game.DEFAULT_ROOM_SEED).furniture.find(({ kind }) => kind === 'window')!;
    const { bounds, scale } = game.PIECES.window;
    const half = ((bounds.right - bounds.left) * scale * 0.4) / 2;
    for (let seed = 0; seed < 40; seed++)
      for (const { thing, traits, at } of buyAll(game, 2, seed).items) {
        if (thing !== 'window_perch') continue;
        const size = 1.42 * 0.4;
        const peg = at!.y! + (traits.h - 6) * size;
        // The sill is 16 tall in the drawing.
        expect(peg).toBeGreaterThan(y);
        expect(peg).toBeLessThan(y + 16 * 0.4);
        expect(Math.abs(at!.x - x) + (traits.w / 2) * size).toBeLessThan(half);
        expect(Math.abs(at!.x - x)).toBeGreaterThan(40);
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
        if (!at) continue;
        expect(game.isInTheWay(thing, traits, at)).toBe(false);
        // The first thing may stand nearer, as it does today.
        if (item !== first) expect(at.z).toBeLessThanOrEqual(960);
      }
      // A very full home may crowd, but never hides a thing.
      expect(Math.max(...covered(game, buyAll(game, 4, seed)))).toBeLessThan(0.6);
    }
  });

  it('keeps a space for the big cat tree in 5,000 rooms, where the resting cat does not hide it', async () => {
    const game = await open(PROPOSAL);
    const { roomProblems, BOUGHT_FURNITURE, TREE } = game;
    for (let seed = 0; seed < 5000; seed++) {
      const room = game.createRoom(seed);
      const half = (TREE.width / 2) * 0.6;
      const tree = game.standAt({ ...TREE, colour: '#000000' }, { x: room.treeX!, z: TREE.z });
      expect(tree.right - tree.left).toBeCloseTo(half * 2);
      expect(Math.abs(room.treeX! - game.CAT_X), `seed ${seed}`).toBeGreaterThan(150);
      for (const depth of [300, 320, 480, 670])
        expect(roomProblems({ ...room, furniture: [...room.furniture, ...Object.values(BOUGHT_FURNITURE)] }, depth), `seed ${seed}`).toEqual([]);
      for (const { kind, mount, x, y, z } of room.furniture) {
        if (mount === 'rug' || kind === 'scratching post') continue;
        const { bounds, scale } = game.PIECES[kind];
        const wide = ((bounds.right - bounds.left) * scale * (0.4 + z / 800)) / 2;
        const isAbove = mount === 'wall' && y > tree.top;
        expect(isAbove || x + wide <= tree.left + 0.01 || x - wide >= tree.right - 0.01, `seed ${seed}: ${kind}`).toBe(true);
      }
    }
  });

  it('gives you one cat tree, in its own space', async () => {
    const game = await open(PROPOSAL);
    const { items } = buyAll(game, 3, 1);
    const trees = items.filter(({ thing }) => thing === 'cat_tree');
    expect(trees.map(({ at }) => at)).toEqual([{ x: game.createRoom(game.DEFAULT_ROOM_SEED).treeX, z: game.TREE.z }]);
  });

  it('keeps tall things from tangling', async () => {
    const game = await open(PROPOSAL);
    let tangled = 0;
    let worst = 0;
    for (let seed = 0; seed < 20; seed++) {
      const floor = buyAll(game, 3, seed)
        .items.filter(({ thing, at }) => at && !game.ALL_KITS[thing].hangs)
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
        if (at && !game.ALL_KITS[thing].hangs) {
          all++;
          if (at.x < game.CAT_X) left++;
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

  it('shows the rim and ears of a bed around the cat in it, and never before its face', async () => {
    const { lookOf } = await import('../furniture/look');
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 40; seed++) {
      const owned = game.create([], 'heated_bed', seed);
      const { front, spots, scale, bounds } = lookOf({ kind: 'heated_bed', owned } as Parameters<typeof lookOf>[0])!;
      const parts = front as readonly Shape[];
      expect(parts.map(({ part }) => part)).toEqual(owned.traits.picks.back === 'ears' ? ['flap', 'flap', 'face'] : ['face']);
      // The body is 11 left of the middle of the drawing, because of the tail. The chin is 92 up.
      const [{ x, y }] = spots;
      expect(Math.abs((x - (bounds.left + bounds.right) / 2) * scale - 11)).toBeLessThan(2);
      expect(Math.max(...parts.map(({ outline }) => boxOf([outline]).top)) * scale).toBeLessThan(y * scale + 92);
    }
  });

  it('has no heart window in a dispenser', async () => {
    const game = await open(PROPOSAL);
    for (let seed = 0; seed < 60; seed++) {
      const { thing, traits } = game.create([], 'automatic_dispenser', seed);
      expect(game.ALL_KITS[thing].describe(traits)).not.toContain('heart');
    }
  });

  it('says the catnip line once the cat has been to the plant', async () => {
    for (const [address, waits] of [[PROPOSAL, true], [TODAY, false]] as const) {
      const game = await open(address);
      const { BEATS } = await import('../story/script');
      const line = BEATS.find(({ id }) => id === 'catnip')!;
      const owned = { ...game.newGame(), thingQuantities: { catnip_garden: 1 } };
      expect(line.when(owned)).toBe(!waits);
      expect(line.when({ ...owned, catHas: ['by catnip_garden'] })).toBe(true);
    }
  });

  it('can read back every look a thing can have', async () => {
    const game = await open(PROPOSAL);
    for (const thing of THINGS)
      for (let seed = 0; seed < 60; seed++) {
        const item = game.create([], thing as Parameters<Game['create']>[1], seed);
        const count = thing === 'heated_bed' ? 2 : 1;
        expect(game.settleItems([item], { [thing]: count }), thing).toEqual([item]);
      }
  });

  it('gives a save from today a look and place for all it owns', async () => {
    const off = await open(TODAY);
    const before = buyAll(off, 2, 3);
    off.saveGame(before);
    const on = await open(PROPOSAL);
    const state = on.loadGame()!;
    expect(state.items).toHaveLength(2 * THINGS.length - 1);
    // Today you can own two trees and two perches. They all count, and the room shows one of each.
    const unseen = state.items.filter(({ at }) => at === null).map(({ thing }) => thing);
    expect(unseen).toEqual(['cat_tree', 'window_perch']);
    // What was there keeps its look and stays put.
    for (const item of before.items) expect(state.items).toContainEqual(item);
  });
});
