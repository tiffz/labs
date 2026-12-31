import { perspectiveScale } from '../services/CatCoordinateSystem';
import { distance, middle } from './kit/color';
import type { Traits } from './kit/kit';
import { isTrying } from '../game/tries';
import { ALL_KITS, type KitThing } from './kit/kits';
import { pegsAt } from './kit/perches';
import { boxOf } from './kit/shapes';
import { PIECES } from './pieces';
import { createRng } from './rng';
import { BOUGHT_FURNITURE, CAT_X, DEFAULT_ROOM_SEED, ROOM_WIDTH, TREE, createRoom } from './room';

/** A spot on the floor, in world units. */
export interface Place {
  x: number;
  z: number;
  /** How far up the wall, for a thing that hangs there. */
  y?: number;
}

/** With everything you buy on show, there is more to fit in, so it uses the whole floor. */
const SHOWS_ALL = isTrying('things');

/** The flattest floor any window shows. Things that keep clear of each other here do so everywhere. */
export const FLOOR_DEPTH = SHOWS_ALL ? 259 : 300;
/** Behind this the couch and the counter would be in the way. */
const NEAR = 480;
/** With more to show, things also stand between and beside them, but only once the front fills up. */
const BACK = SHOWS_ALL ? 140 : NEAR;
const FIRST_FRONT = 1060;
/** Any nearer, the round buttons cover it when the camera moves. The first thing may, to be seen big. */
const FRONT = SHOWS_ALL ? 960 : FIRST_FRONT;
/** This close to the cat, it is on screen, even on a phone. */
const IN_VIEW = 385;
/** Half the width of the cat, its tail and the middle of the rug. */
const CAT_ROOM = 205;
/** How much of a thing another may stand in front of. */
export const MAX_COVERED = 0.2;
/** Things that overlap must look a little different. The pale edge does the rest. */
export const MIN_DIFFERENCE = SHOWS_ALL ? 18 : 12;
/** Two things of one colour this close look like one, even if neither covers the other. */
const TOUCHING = SHOWS_ALL ? 5 : 0;
/** A full room is full: the shop stops selling what would have to hide more than this. */
const MOST_CROWDED = 0.5;
/** Two things this tall would tangle, so one never stands before the other. */
const TALL = 85;
const TRIES = 500;

interface Footprint {
  left: number;
  right: number;
  bottom: number;
  top: number;
  z: number;
  colour: string;
  isTall?: boolean;
  /** Nothing of yours may overlap it at all. */
  isFixed?: boolean;
  /** How much of it other things cover already. */
  hidden?: number;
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
  const kit = ALL_KITS[thing];
  const shapes = kit.draw(traits);
  const { left, right, top } = boxOf(shapes.map(({ outline }) => outline));
  const face = shapes.find(({ part }) => part === 'face')!;
  return { width: (right - left) * kit.scale, height: top * kit.scale, colour: middle(face.fill) };
}

export function standAt({ width, height, colour }: Size, { x, z }: Place): Footprint {
  const scale = perspectiveScale(z);
  const bottom = (-z / 1200) * FLOOR_DEPTH;
  const half = (width * scale) / 2;
  return { left: x - half, right: x + half, bottom, top: bottom + height * scale, z, colour, isTall: SHOWS_ALL && height > TALL };
}

const { furniture: ROOM, treeX } = createRoom(DEFAULT_ROOM_SEED);
/** Kept free from the start, so that the big cat tree is never squeezed in. */
const TREE_PLACE: Place | null = treeX === undefined ? null : { x: treeX, z: TREE.z };

/** The bed keeps its place even before you own it, and nothing hides the scratching post. */
export const RESERVED: Footprint[] = [
  ...Object.values(BOUGHT_FURNITURE),
  ...ROOM.filter(({ mount, z }) => mount === 'floor' && (SHOWS_ALL || z > BACK)),
  // Where the post stands today, so that nothing moves when you switch the proposal off.
  ...(SHOWS_ALL ? createRoom(DEFAULT_ROOM_SEED, false).furniture.filter(({ kind }) => kind === 'scratching post') : []),
].map(({ kind, x, z }) => {
  const { bounds, scale } = PIECES[kind];
  const size = { width: (bounds.right - bounds.left) * scale, height: bounds.top * scale, colour: '#edabba' };
  return { ...standAt(size, { x, z }), isFixed: true };
});
if (TREE_PLACE) RESERVED.push({ ...standAt({ ...TREE, colour: '#edabba' }, TREE_PLACE), isFixed: true });

/** A cat using something behind the scratching post would have the post across its face. */
const isBehindPost = ({ x, z }: Place) =>
  ROOM.some((post) => post.kind === 'scratching post' && z < post.z && Math.abs(x - post.x) < 110 * perspectiveScale(z));

const area = (f: Footprint) => (f.right - f.left) * (f.top - f.bottom);

const APART = { covered: 0, merges: false, tangles: false };

/** How much of the one behind is hidden, from 0 to 1, and whether the two would merge. */
export function overlap(a: Footprint, b: Footprint): { covered: number; merges: boolean; tangles: boolean } {
  const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const up = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
  if (across <= -TOUCHING || up <= -TOUCHING) return APART;
  const isAlike = distance(a.colour, b.colour) < MIN_DIFFERENCE;
  if (across <= 0 || up <= 0) return { ...APART, merges: isAlike };
  // Side by side, either may be drawn on top, so the smaller one decides.
  const back = a.z === b.z ? (area(a) < area(b) ? a : b) : a.z < b.z ? a : b;
  return {
    covered: (across * up) / area(back),
    merges: isAlike,
    tangles: Boolean(a.isTall && b.isTall),
  };
}

/** Whether two things can stand where they are without hiding or blending into each other. */
export function getsAlong(a: Footprint, b: Footprint): boolean {
  const { covered, merges, tangles } = overlap(a, b);
  if (SHOWS_ALL && merges) return false;
  return covered === 0 || (!a.isFixed && !b.isFixed && covered <= MAX_COVERED && !merges && !tangles);
}

/** How bad a spot is once none is good. Null where it may never stand. */
function crowding(mine: Footprint, others: readonly Footprint[]): number | null {
  let worst = 0;
  /** Several things in front add up. */
  let onMe = 0;
  for (const other of others) {
    const { covered, merges, tangles } = overlap(mine, other);
    if ((covered > 0 && other.isFixed) || (SHOWS_ALL && merges)) return null;
    const isMine = SHOWS_ALL && other.z > mine.z;
    if (isMine) onMe += covered;
    const before = SHOWS_ALL && !isMine && covered > 0 ? (other.hidden ?? 0) : 0;
    worst = Math.max(worst, covered + before + (merges && covered > 0 ? 0.2 : 0) + (tangles ? 0.4 : 0));
  }
  return Math.max(worst, onMe);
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
  if (ALL_KITS[thing].hangs) return !hooksFor(traits).some(({ x, y }) => at.x === x && at.y === y);
  if (thing === 'cat_tree') return at.x !== TREE_PLACE?.x || at.z !== TREE_PLACE.z;
  const mine = standAt(sizeOf(thing, traits), at);
  return !isOnTheFloor(mine) || RESERVED.some((other) => overlap(mine, other).covered > 0);
}

/** Half hidden. Today's rooms are more crowded than this one allows, and a copy of today's game starts there. */
export function isBuried({ thing, traits, at }: Placed, others: readonly Placed[]): boolean {
  if (!SHOWS_ALL || !at || ALL_KITS[thing].hangs || thing === 'cat_tree') return false;
  const mine = standAt(sizeOf(thing, traits), at);
  return others.some(
    (other) => other.at && !ALL_KITS[other.thing].hangs && overlap(mine, standAt(sizeOf(other.thing, other.traits), other.at)).covered > 0.5
  );
}

/** Halfway up the window's sill. */
const SILL = 183;
/** One hammock to a window, off-centre. Two side by side looked like washing. */
const hooksFor = (traits: Traits): Place[] =>
  ROOM.filter(({ kind }) => kind === 'window').map(({ x }) => ({ x: x - 65, z: 0, y: Math.round(SILL - pegsAt(traits) * perspectiveScale(0)) }));

const findHook = (traits: Traits, others: readonly Placed[]): Place | null =>
  others.some(({ thing, at }) => ALL_KITS[thing].hangs && at) ? null : (hooksFor(traits)[0] ?? null);

/** How far the cat reaches on each side. */
const CAT_REACH = 118;

/** Whether the cat, as it stands now, would hide much of what lands there. */
const isBehindCat = (mine: Footprint, cat: Place | null) =>
  cat !== null && cat.z >= mine.z && overlap(mine, standAt({ width: 2 * CAT_REACH, height: 190, colour: '#222222' }, cat)).covered > MAX_COVERED;

/** Whether the cat could use it there, with all of itself in the picture and nothing before its face. */
const catFits = (thing: KitThing, traits: Traits, { x, z }: Place, standing: readonly Footprint[]) => {
  const kit = ALL_KITS[thing];
  const scale = perspectiveScale(z);
  const reach = CAT_REACH * scale;
  return kit.spots(traits).some((spot) => {
    const at = x + (spot.x - traits.w / 2) * kit.scale * scale;
    const chin = (-z / 1200) * FLOOR_DEPTH + (spot.y * kit.scale + 92) * scale;
    const isHidden = standing.some((f) => f.z > z && f.right > at - 62 * scale && f.left < at + 45 * scale && f.top > chin);
    return at > reach && at < ROOM_WIDTH - reach && !isHidden;
  });
};

/** All that takes up floor, with how much of each is hidden already. */
function standingIn(others: readonly Placed[]): Footprint[] {
  const standing = [
    ...RESERVED,
    ...others.flatMap((other) => (other.at && !ALL_KITS[other.thing].hangs && other.thing !== 'cat_tree' ? [standAt(sizeOf(other.thing, other.traits), other.at)] : [])),
  ];
  if (SHOWS_ALL)
    for (const one of standing)
      one.hidden = standing.reduce((sum, other) => sum + (other.z > one.z ? overlap(one, other).covered : 0), 0);
  return standing;
}

/** In a full room: tells which looks could take this one's place, and hide no more than it does. */
export function standIns({ thing, traits, at }: Placed, others: readonly Placed[]): (next: Traits) => boolean {
  if (!at || ALL_KITS[thing].hangs) return () => false;
  const standing = standingIn(others);
  const crowdingOf = (look: Traits) => crowding(standAt(sizeOf(thing, look), at), standing) ?? Infinity;
  const most = Math.min(1, Math.max(MOST_CROWDED, crowdingOf(traits)));
  return (next) => isOnTheFloor(standAt(sizeOf(thing, next), at)) && crowdingOf(next) <= most;
}

/**
 * Somewhere for a thing to stand: clear of the resting cat, the rug and everything else you own, and
 * near the cat, so that you see it arrive. With `first`, there or as close as it fits. In a full room
 * it takes the least crowded spot, because a thing you paid for must show. Null means that the room
 * is full, or already has its one cat tree, and the shop does not sell another. With `cat`, not behind it.
 */
export function findPlace(
  thing: KitThing,
  traits: Traits,
  others: readonly Placed[],
  seed: number,
  first: Place | null = null,
  cat: Place | null = null
): Place | null {
  if (ALL_KITS[thing].hangs) return findHook(traits, others);
  if (thing === 'cat_tree') return others.some((other) => other.thing === thing && other.at) ? null : TREE_PLACE;
  const size = sizeOf(thing, traits);
  const standing = standingIn(others);
  if (first && isClear(standAt(size, first), standing)) return first;
  // The first thing must arrive where you are looking. Later ones may spread out.
  const isFirstThing = others.every(({ thing: other }) => ALL_KITS[other].hangs);
  const pull = isFirstThing ? 20 : 0.4;
  const [back, front] = isFirstThing ? [NEAR, FIRST_FRONT] : [BACK, FRONT];
  const rng = createRng(seed);
  let best: Place | null = null;
  let bestScore = Infinity;
  let spare: Place | null = null;
  let spareCrowding = Infinity;
  // Looks harder while all it has found is crowded, or off the screen.
  const isPoor = () => (best ? isFirstThing && !first && bestScore > 0 : SHOWS_ALL || spareCrowding > 0.4);
  for (let i = 0; i < TRIES || (isPoor() && i < TRIES * 6); i++) {
    const at = { x: Math.round(rng.float(40, ROOM_WIDTH - 40)), z: Math.round(rng.float(back, front)) };
    const mine = standAt(size, at);
    if (!isOnTheFloor(mine)) continue;
    if (!isClear(mine, standing)) {
      const crowded = crowding(mine, standing);
      if (crowded === null) continue;
      // Hidden from the cat is bad. Hidden from you is worse.
      const cost = crowded + (SHOWS_ALL && crowded < spareCrowding && !catFits(thing, traits, at, standing) ? 0.3 : 0) + (isBehindCat(mine, cat) ? 0.2 : 0);
      if (cost < spareCrowding) [spare, spareCrowding] = [at, cost];
      continue;
    }
    const score = first
      ? Math.hypot(at.x - first.x, at.z - first.z)
      : pull * Math.max(0, Math.max(mine.right - CAT_X, CAT_X - mine.left) - IN_VIEW) -
        roomAround(mine, standing) +
        (isBehindPost(at) ? 150 : 0) +
        (isBehindCat(mine, cat) ? 300 : 0) +
        (SHOWS_ALL ? (catFits(thing, traits, at, standing) ? 0 : 150) + Math.max(0, NEAR - at.z) * 0.3 : 0);
    if (score < bestScore) [best, bestScore] = [at, score];
  }
  return best ?? (SHOWS_ALL && spareCrowding > MOST_CROWDED ? null : spare);
}
