// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { buy } from '../../game/items';
import { newGame } from '../../game/newGame';
import { BOUGHT_FURNITURE, DEFAULT_ROOM_SEED, ROOM_WIDTH } from '../../furniture/room';
import { World, type EntityId } from '../ECS';
import { spawnCat, spawnFurniture, spawnRoom, syncItems } from '../spawn';
import { CatChoiceSystem, FRONT, HOME, isAtFront, sitForTest } from './CatChoiceSystem';
import { JumpImpulseSystem } from './JumpImpulseSystem';
import { MovementSystem } from './MovementSystem';
import { RunControlSystem } from './RunControlSystem';

let world: World;
let cat: EntityId;

const pass = (seconds: number, done = () => false): number | null => {
  for (let time = 0; time < seconds * 1000; time += 16) {
    if (done()) return time / 1000;
    for (const system of [CatChoiceSystem, RunControlSystem, JumpImpulseSystem, MovementSystem]) system(world, 16);
  }
  return null;
};
const isThere = () => isAtFront(world);

beforeEach(() => {
  world = new World();
  spawnRoom(world, DEFAULT_ROOM_SEED);
  cat = spawnCat(world, { x: HOME.x, y: 0, z: HOME.z });
  let game = { ...newGame(), treats: 1e30 };
  for (let i = 0; i < 8; i++) game = buy(game, i % 2 ? 'cardboard_box' : 'ceramic_bowl', i);
  syncItems(world, game.items);
  spawnFurniture(world, BOUGHT_FURNITURE.heated_bed);
});

const PLACES = ['couch', 'cat bed', 'in cardboard_box', 'on cardboard_box', 'by ceramic_bowl'];

it.each(PLACES)('comes to the front of the rug from the %s, and stays however long you wait', (place) => {
  expect(sitForTest(world, place)).toBe(true);
  world.catWishes.set(cat, { free: true, called: true });
  expect(pass(8, isThere), place).not.toBeNull();
  // Asleep there too, though the bed is warm and there is a new thing to see.
  world.catWishes.set(cat, { free: true, called: true, sleepy: true, asleep: true, curious: 'e9' });
  expect(pass(90, () => !isThere())).toBeNull();
});

it('walks from the far wall at an easy pace, without a jump in its path', () => {
  world.transforms.set(cat, { x: ROOM_WIDTH - 60, y: 0, z: 60 });
  world.catWishes.set(cat, { free: true, called: true });
  let last = { ...world.transforms.get(cat)! };
  let widest = 0;
  const seconds = pass(12, () => {
    const now = world.transforms.get(cat)!;
    widest = Math.max(widest, Math.hypot(now.x - last.x, now.z - last.z));
    last = { ...now };
    return isThere();
  });
  expect(seconds).toBeLessThan(8.5);
  expect(widest).toBeLessThan(6);
});

it('is simply there when you asked for less motion', () => {
  sitForTest(world, 'couch');
  world.catWishes.set(cat, { free: false, called: true, still: true });
  pass(0.1);
  expect(world.transforms.get(cat)).toMatchObject({ x: FRONT.x, y: 0, z: FRONT.z });
  expect(isThere()).toBe(true);
});

it('goes back to its own life afterwards', () => {
  world.catWishes.set(cat, { free: true, called: true });
  pass(10);
  world.catWishes.set(cat, { free: true });
  expect(pass(120, () => world.seats.get(cat) !== undefined)).not.toBeNull();
});

it('stops where it is while you read, sleepy or not, and goes on afterwards', () => {
  world.catWishes.set(cat, { free: true });
  world.catPlans.set(cat, { phase: 'walk', to: { x: 300, z: 300 }, seat: null, left: 9000 });
  pass(0.5);
  world.catWishes.set(cat, { free: true, waits: true, sleepy: true });
  pass(1);
  const { x, z } = world.transforms.get(cat)!;
  pass(60);
  expect(world.transforms.get(cat)).toMatchObject({ x, z });
  world.catWishes.set(cat, { free: true });
  pass(12);
  expect(world.transforms.get(cat)!.x).not.toBe(x);
});
