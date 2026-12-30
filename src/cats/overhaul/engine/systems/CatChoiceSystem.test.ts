// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { buy, type OwnedItem } from '../../game/items';
import { newGame } from '../../game/newGame';
import { BOUGHT_FURNITURE, DEFAULT_ROOM_SEED } from '../../furniture/room';
import { World, type CatWish, type EntityId } from '../ECS';
import { spawnCat, spawnFurniture, spawnRoom, syncItems } from '../spawn';
import { CatChoiceSystem, HOME, sitForTest } from './CatChoiceSystem';
import { JumpImpulseSystem } from './JumpImpulseSystem';
import { MovementSystem } from './MovementSystem';
import { RunControlSystem } from './RunControlSystem';

const TICK = 16;

let world: World;
let cat: EntityId;
let items: OwnedItem[];

const wish = (changes: CatWish) => world.catWishes.set(cat, { ...world.catWishes.get(cat), ...changes });
const at = () => world.transforms.get(cat)!;
const seat = () => world.seats.get(cat);
const isHome = () => Math.hypot(at().x - HOME.x, at().z - HOME.z) < 30;

/** Runs the real systems until something is true. Returns the seconds it took, or null. */
function until(done: () => boolean, seconds = 120): number | null {
  for (let time = 0; time < seconds * 1000; time += TICK) {
    if (done()) return time / 1000;
    for (const system of [CatChoiceSystem, RunControlSystem, JumpImpulseSystem, MovementSystem]) system(world, TICK);
  }
  return null;
}
const pass = (seconds: number) => until(() => false, seconds);

const own = (thing: string, count: number) => {
  let game = { ...newGame(), items, treats: 1e30 };
  for (let i = 0; i < count; i++) game = buy(game, thing, 100 + i);
  items = game.items;
  return syncItems(world, items);
};

beforeEach(() => {
  world = new World();
  spawnRoom(world, DEFAULT_ROOM_SEED);
  cat = spawnCat(world, { x: HOME.x, y: 0, z: HOME.z });
  items = [];
  wish({ free: true });
});

describe('what the cat does by itself', () => {
  it('stays on the rug while you own nothing, so a new player can always find it', () => {
    expect(until(() => !isHome(), 300)).toBeNull();
  });

  it('goes and uses your things, and comes back to the rug in between', () => {
    own('cardboard_box', 4);
    own('ceramic_bowl', 1);
    for (let trip = 0; trip < 6; trip++) {
      expect(until(() => seat() !== undefined)).not.toBeNull();
      expect(at()).toMatchObject({ x: seat()!.x, y: seat()!.y, z: seat()!.z });
      expect(until(() => seat() === undefined && isHome())).not.toBeNull();
      expect(at().y).toBeLessThan(1);
    }
  });

  it('spends at least half its time on the rug, where you pet it', () => {
    own('cardboard_box', 8);
    let home = 0;
    for (let i = 0; i < 900; i++) {
      pass(1);
      if (isHome()) home++;
    }
    expect(home).toBeGreaterThan(450);
  });

  it('never sits with the scratching post across its face', () => {
    const post = [...world.renderables.entries()].find(([, { kind }]) => kind === 'scratching post')![0];
    own('ceramic_bowl', 1);
    const bowl = [...world.renderables.entries()].find(([, { owned }]) => owned)![0];
    const { x, z } = world.transforms.get(post)!;
    for (const [away, fits] of [[-10, false], [200, true]] as const) {
      world.transforms.set(bowl, { x, y: 0, z: z + away });
      expect(sitForTest(world, 'by ceramic_bowl')).toBe(fits);
    }
  });

  it('can always use the first box you buy', () => {
    for (let seed = 0; seed < 100; seed++) {
      syncItems(world, buy({ ...newGame(), treats: 25 }, 'cardboard_box', seed).items);
      expect(sitForTest(world, 'in cardboard_box'), `box ${seed}`).toBe(true);
    }
  });

  it('is never cut off by the edge of the room', () => {
    own('cardboard_box', 1);
    for (const [x, fits] of [[90, false], [1330, false], [480, true]] as const) {
      const box = [...world.renderables.entries()].find(([, { owned }]) => owned)![0];
      world.transforms.set(box, { ...world.transforms.get(box)!, x });
      expect(sitForTest(world, 'in cardboard_box')).toBe(fits);
    }
  });

  it('goes to see a new thing at once', () => {
    own('cardboard_box', 2);
    const [box] = own('cardboard_box', 1);
    wish({ curious: box, noticed: false });
    expect(until(() => seat()?.entity === box, 12)).not.toBeNull();
  });

  it('still goes to see a new thing if you pet it on the way', () => {
    own('cardboard_box', 2);
    const [box] = own('cardboard_box', 1);
    wish({ curious: box, noticed: false });
    expect(until(() => world.catPlans.get(cat)?.phase === 'walk', 12)).not.toBeNull();
    wish({ petted: true });
    pass(0.1);
    // It stays while you pet it, as it always does.
    expect(until(() => world.catPlans.get(cat)?.phase === 'walk', 6)).toBeNull();
    expect(until(() => seat()?.entity === box, 12)).not.toBeNull();
    // Once is enough.
    expect(until(() => seat() === undefined && isHome())).not.toBeNull();
    expect(world.catWishes.get(cat)?.curious).toBeUndefined();
  });

  it('never leaves while you pet it, and stops walking when you touch it', () => {
    own('cardboard_box', 4);
    for (let second = 0; second < 90; second++) {
      wish({ petted: true });
      pass(1);
      expect(isHome()).toBe(true);
    }
    expect(until(() => !isHome())).not.toBeNull();
    wish({ petted: true });
    pass(1);
    const { x, z } = at();
    pass(4);
    expect(Math.hypot(at().x - x, at().z - z)).toBeLessThan(5);
  });

  it('sleeps in the bed, and stays there until you wake it', () => {
    spawnFurniture(world, BOUGHT_FURNITURE.heated_bed);
    own('cardboard_box', 3);
    wish({ sleepy: true });
    // Drowsy at 20 seconds, asleep at 30.
    expect(until(() => seat()?.name === 'cat bed')!).toBeLessThan(10);
    wish({ asleep: true });
    pass(200);
    expect(seat()?.name).toBe('cat bed');
    wish({ sleepy: false, asleep: false });
    expect(until(isHome)).not.toBeNull();
  });

  it('sits beside the lamp, never in it', () => {
    expect(sitForTest(world, 'counter')).toBe(true);
    const lamp = [...world.renderables.entries()].find(([, { kind }]) => kind === 'lamp')!;
    expect(Math.abs(world.transforms.get(lamp[0])!.x - at().x)).toBeGreaterThan(60);
  });
});

describe('you come first', () => {
  beforeEach(() => {
    own('cardboard_box', 1);
    expect(sitForTest(world, 'in cardboard_box')).toBe(true);
  });

  it('leaves the box as soon as you pick up the wand', () => {
    expect(at().y).toBeGreaterThan(1);
    wish({ free: false });
    pass(1);
    expect(seat()).toBeUndefined();
    expect(at().y).toBe(0);
    // You lead now: it does not walk home by itself.
    const { x } = at();
    pass(60);
    expect(at().x).toBe(x);
    // Until you put the wand down.
    wish({ free: true });
    expect(until(isHome)!).toBeLessThan(8);
  });

  it('drops to the floor when you sell the box from under it', () => {
    syncItems(world, []);
    pass(1);
    expect(seat()).toBeUndefined();
    expect(at().y).toBe(0);
  });

  it('can hop for joy in the box and land in it again', () => {
    const { y } = at();
    world.catIntents.set(cat, { happyJump: true, jumpType: 'happy' });
    expect(until(() => at().y > y + 20, 2)).not.toBeNull();
    pass(1.5);
    expect(at().y).toBe(y);
    expect(seat()?.name).toBe('in cardboard_box');
  });
});
