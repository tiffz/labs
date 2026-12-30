import { perspectiveScale } from '../services/CatCoordinateSystem';
import { distance, middle } from './kit/color';
import type { Traits } from './kit/kit';
import { KITS, type KitThing } from './kit/kits';
import { boxOf } from './kit/shapes';
import { PIECES } from './pieces';
import { createRng } from './rng';
import { BOUGHT_FURNITURE, CAT_X, DEFAULT_ROOM_SEED, ROOM_WIDTH, createRoom } from './room';

/** A spot on the floor, in world units. */
export interface Place {
  x: number;
  z: number;
}

/** The flattest floor any window shows. Things that keep clear of each other here do so everywhere. */
export const FLOOR_DEPTH = 300;
/** Behind this the couch and the counter would be in the way. */
const BACK = 480;
const FRONT = 1060;
/** This close to the cat, it is on screen, even on a phone. */
const IN_VIEW = 385;
/** Half the width of the cat, its tail and the middle of the rug. */
const CAT_ROOM = 205;
/** How much of a thing another may stand in front of. */
export const MAX_COVERED = 0.2;
/** Things that overlap must look a little different. The pale edge does the rest. */
export const MIN_DIFFERENCE = 12;
const TRIES = 500;

interface Footprint {
  left: number;
  right: number;
  bottom: number;
  top: number;
  z: number;
  colour: string;
  /** Nothing of yours may overlap it at all. */
  isFixed?: boolean;
}

interface Placed {
  thing: KitThing;
  traits: Traits;
  at: Place | null;
}

/** Measured once, because finding a place tries hundreds of them. */
interface Size {
  width: number;
  height: number;
  colour: string;
}

export function sizeOf(thing: KitThing, traits: Traits): Size {
  const kit = KITS[thing];
  const shapes = kit.draw(traits);
  const { left, right, top } = boxOf(shapes.map(({ outline }) => outline));
  const face = shapes.find(({ part }) => part === 'face')!;
  return { width: (right - left) * kit.scale, height: top * kit.scale, colour: middle(face.fill) };
}

export function standAt({ width, height, colour }: Size, { x, z }: Place): Footprint {
  const scale = perspectiveScale(z);
  const bottom = (-z / 1200) * FLOOR_DEPTH;
  const half = (width * scale) / 2;
  return { left: x - half, right: x + half, bottom, top: bottom + height * scale, z, colour };
}

const ROOM = createRoom(DEFAULT_ROOM_SEED).furniture;

/** The bed keeps its place even before you own it, and nothing hides the scratching post. */
const RESERVED: Footprint[] = [
  ...Object.values(BOUGHT_FURNITURE),
  ...ROOM.filter(({ mount, z }) => mount === 'floor' && z > BACK),
].map(({ kind, x, z }) => {
  const { bounds, scale } = PIECES[kind];
  const size = { width: (bounds.right - bounds.left) * scale, height: bounds.top * scale, colour: '#edabba' };
  return { ...standAt(size, { x, z }), isFixed: true };
});

/** A cat using something behind the scratching post would have the post across its face. */
const isBehindPost = ({ x, z }: Place) =>
  ROOM.some((post) => post.kind === 'scratching post' && z < post.z && Math.abs(x - post.x) < 110 * perspectiveScale(z));

const area = (f: Footprint) => (f.right - f.left) * (f.top - f.bottom);

/** How much of the one behind is hidden, from 0 to 1, and whether the two would merge. */
export function overlap(a: Footprint, b: Footprint): { covered: number; merges: boolean } {
  const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const up = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
  if (across <= 0 || up <= 0) return { covered: 0, merges: false };
  // Side by side, either may be drawn on top, so the smaller one decides.
  const back = a.z === b.z ? (area(a) < area(b) ? a : b) : a.z < b.z ? a : b;
  return {
    covered: (across * up) / area(back),
    merges: distance(a.colour, b.colour) < MIN_DIFFERENCE,
  };
}

/** Whether two things can stand where they are without hiding or blending into each other. */
export function getsAlong(a: Footprint, b: Footprint): boolean {
  const { covered, merges } = overlap(a, b);
  return covered === 0 || (!a.isFixed && !b.isFixed && covered <= MAX_COVERED && !merges);
}

/** How bad a spot is once none is good. Null where it may never stand. */
function crowding(mine: Footprint, others: readonly Footprint[]): number | null {
  let worst = 0;
  for (const other of others) {
    const { covered, merges } = overlap(mine, other);
    if (covered > 0 && other.isFixed) return null;
    worst = Math.max(worst, covered + (merges && covered > 0 ? 0.2 : 0));
  }
  return worst;
}

/** Empty floor on every side, up to a comfortable amount. */
const roomAround = (mine: Footprint, others: readonly Footprint[]) =>
  others.reduce(
    (least, { left, right, bottom, top }) =>
      Math.min(least, Math.max(left - mine.right, mine.left - right, (bottom - mine.top) * 2, (mine.bottom - top) * 2)),
    70
  );

const isOnTheFloor = (mine: Footprint) =>
  mine.left >= 20 &&
  mine.right <= ROOM_WIDTH - 20 &&
  (mine.right <= CAT_X - CAT_ROOM || mine.left >= CAT_X + CAT_ROOM);

const isClear = (mine: Footprint, others: readonly Footprint[]) =>
  isOnTheFloor(mine) && others.every((other) => getsAlong(mine, other));

/** On the bed or the scratching post, or in the cat's way. Things move, so an older save can hold this. */
export function isInTheWay(thing: KitThing, traits: Traits, at: Place): boolean {
  const mine = standAt(sizeOf(thing, traits), at);
  return !isOnTheFloor(mine) || crowding(mine, RESERVED) === null;
}

/**
 * Somewhere for a thing to stand: clear of the resting cat, the rug and everything else you own, and
 * near the cat, so that you see it arrive. With `first`, there or as close as it fits. In a full room
 * it takes the least crowded spot, because a thing you paid for must show.
 */
export function findPlace(
  thing: KitThing,
  traits: Traits,
  others: readonly Placed[],
  seed: number,
  first: Place | null = null
): Place | null {
  const size = sizeOf(thing, traits);
  const standing = [
    ...RESERVED,
    ...others.flatMap((other) => (other.at ? [standAt(sizeOf(other.thing, other.traits), other.at)] : [])),
  ];
  if (first && isClear(standAt(size, first), standing)) return first;
  // The first thing must arrive where you are looking. Later ones may spread out.
  const isFirstThing = standing.length === RESERVED.length;
  const pull = isFirstThing ? 20 : 0.4;
  const rng = createRng(seed);
  let best: Place | null = null;
  let bestScore = Infinity;
  let spare: Place | null = null;
  let spareCrowding = Infinity;
  // Looks harder while all it has found is crowded, or off the screen.
  const isPoor = () => (best ? isFirstThing && !first && bestScore > 0 : spareCrowding > 0.4);
  for (let i = 0; i < TRIES || (isPoor() && i < TRIES * 6); i++) {
    const at = { x: Math.round(rng.float(40, ROOM_WIDTH - 40)), z: Math.round(rng.float(BACK, FRONT)) };
    const mine = standAt(size, at);
    if (!isOnTheFloor(mine)) continue;
    if (!isClear(mine, standing)) {
      const crowded = crowding(mine, standing);
      if (crowded !== null && crowded < spareCrowding) [spare, spareCrowding] = [at, crowded];
      continue;
    }
    const score = first
      ? Math.hypot(at.x - first.x, at.z - first.z)
      : pull * Math.max(0, Math.max(mine.right - CAT_X, CAT_X - mine.left) - IN_VIEW) - roomAround(mine, standing) + (isBehindPost(at) ? 150 : 0);
    if (score < bestScore) [best, bestScore] = [at, score];
  }
  return best ?? spare;
}
