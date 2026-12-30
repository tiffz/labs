import { perspectiveScale } from '../services/CatCoordinateSystem';
import { PIECES, type FurnitureKind } from './pieces';
import { createRng, type Rng } from './rng';
import { isTrying } from '../game/tries';

export const ROOM_WIDTH = 1400;
/** The room every player starts in. */
export const DEFAULT_ROOM_SEED = 3281;
/** The wall is at least this tall, in world units, at every window size. */
const WALL_HEIGHT = 450;
/** Bare wall between neighbours. The calm comes from the empty space, so keep it generous. */
const GAP = 56;
/** The big cat tree, in world units before perspective. It stands under whichever wall piece hangs alone. */
export const TREE = { width: 320, height: 240, z: 160 };

export interface PlacedFurniture {
  kind: FurnitureKind;
  mount: 'floor' | 'wall' | 'rug';
  /** World position of the middle of the piece. */
  x: number;
  /** Height above the skirting for wall pieces, or above the floor for things on furniture. */
  y: number;
  /** Depth of the piece's foot, or of a rug's middle. */
  z: number;
}

export interface Room {
  seed: number;
  furniture: PlacedFurniture[];
  /** The middle of the space kept for the big cat tree. Only in the proposal. */
  treeX?: number;
}

const sizeAt = (kind: FurnitureKind, z: number) =>
  PIECES[kind].scale * perspectiveScale(z);

function sizeOf({ kind, z }: Pick<PlacedFurniture, 'kind' | 'z'>) {
  const { left, right, bottom, top } = PIECES[kind].bounds;
  const scale = sizeAt(kind, z);
  return { width: (right - left) * scale, height: (top - bottom) * scale };
}

/** Things stacked around one vertical line: a couch and what hangs above it, a counter and its lamp. */
type Column = Array<Omit<PlacedFurniture, 'x'> & { dx?: number }>;

/** The window or the painting that hangs over bare floor. */
const isAlone = (column: Column) => column.length === 1 && column[0].mount === 'wall';

const widthOf = (column: Column, hasTree: boolean) =>
  Math.max(
    ...column.map((item) => sizeOf(item).width),
    hasTree && isAlone(column) ? TREE.width * perspectiveScale(TREE.z) : 0
  );

/** Where the resting cat is drawn: a little left of the room's middle, because its tail is on the right. */
export const CAT_X = ROOM_WIDTH / 2 - 18;

/** Sets columns side by side, centred in the room. */
function pack(columns: Column[], hasTree: boolean): PlacedFurniture[] {
  const total =
    columns.reduce((sum, column) => sum + widthOf(column, hasTree), 0) +
    GAP * (columns.length - 1);
  let left = (ROOM_WIDTH - total) / 2;
  return columns.flatMap((column) => {
    const middle = left + widthOf(column, hasTree) / 2;
    left += widthOf(column, hasTree) + GAP;
    return column.map(({ dx = 0, ...item }) => ({ ...item, x: middle + dx }));
  });
}

/** Left of the cat, close enough to see on a phone. */
const BED_X = CAT_X - 335;

/** The post stands low and near the front, so the resting cat or the bed would cover it. */
const hidesPost = (furniture: PlacedFurniture[]) =>
  furniture.some(
    ({ kind, x }) =>
      kind === 'scratching post' &&
      (Math.abs(x - CAT_X) < 190 || Math.abs(x - BED_X) < 175)
  );

const RUG: PlacedFurniture = { kind: 'rug', mount: 'rug', x: CAT_X, y: 0, z: 710 };

/** Moves the tree's column as little as it can, until the resting cat hides under half of the tree. */
function withTree(order: Column[], layoutsOf: (columns: Column[]) => PlacedFurniture[][], rng: Rng) {
  const from = order.findIndex(isAlone);
  const { kind } = order[from][0];
  const others = order.filter((_, i) => i !== from);
  const treeXOf = (layout: PlacedFurniture[]) => layout.find((item) => item.kind === kind)!.x;
  for (const to of order.map((_, i) => i).sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b)) {
    const layouts = layoutsOf([...others.slice(0, to), order[from], ...others.slice(to)]).filter((layout) => Math.abs(treeXOf(layout) - CAT_X) > 150);
    if (layouts.length === 0) continue;
    const furniture = rng.pick(layouts);
    return { furniture: [...furniture, RUG], treeX: treeXOf(furniture) };
  }
  throw new Error('no room for the cat tree');
}

/**
 * Builds a room by packing columns side by side by their drawn width. Overlap is not checked for
 * and retried: the packing cannot produce it.
 */
export function createRoom(seed: number, hasTree = isTrying('things')): Room {
  const rng = createRng(seed);
  const counter = { kind: 'counter', mount: 'floor', y: 0, z: 40 } as const;
  const window = { kind: 'window', mount: 'wall', y: 180, z: 0 } as const;
  const painting = { kind: 'painting', mount: 'wall', y: 193, z: 0 } as const;

  // One of the window and the painting hangs over the couch; the other gets its own stretch of wall.
  const windowOverCouch = rng.chance(0.5);
  const columns: Column[] = [
    [
      { kind: 'couch', mount: 'floor', y: 0, z: 180 },
      windowOverCouch ? window : painting,
    ],
    [windowOverCouch ? painting : window],
    [{ kind: 'door', mount: 'floor', y: 0, z: 0 }],
    [{ kind: 'bookshelf', mount: 'floor', y: 0, z: 10 }],
    [
      counter,
      {
        ...counter,
        kind: 'lamp',
        y: sizeOf(counter).height,
        dx: 48 * (rng.chance(0.5) ? 1 : -1),
      },
    ],
  ];
  const post: Column = [
    { kind: 'scratching post', mount: 'floor', y: 0, z: 560 },
  ];

  const order = rng.shuffle(columns);
  const layoutsOf = (columns: Column[]) =>
    Array.from({ length: columns.length + 1 }, (_, i) =>
      pack([...columns.slice(0, i), post, ...columns.slice(i)], hasTree)
    ).filter((layout) => !hidesPost(layout));
  if (hasTree) return { seed, ...withTree(order, layoutsOf, rng) };
  const furniture = rng.pick(layoutsOf(order));
  return {
    seed,
    furniture: [...furniture, RUG],
  };
}

/**
 * Where bought things go, by shop id. They stand in front of the furniture, on either side of the
 * cat, so they fit every room and stay in view on a phone.
 */
export const BOUGHT_FURNITURE: Record<string, PlacedFurniture> = {
  heated_bed: {
    kind: 'cat bed',
    mount: 'floor',
    x: BED_X,
    y: 0,
    z: 880,
  },
};

/** World-space box of a placed piece; y is height above the skirting. */
function boxOf(item: PlacedFurniture, floorDepth: number) {
  const { width, height } = sizeOf(item);
  const foot = item.mount === 'wall' ? 0 : (-item.z / 1200) * floorDepth;
  const bottom = foot + item.y - (item.mount === 'rug' ? height / 2 : 0);
  return {
    left: item.x - width / 2,
    right: item.x + width / 2,
    bottom,
    top: bottom + height,
  };
}

/**
 * Everything wrong with a room, in words. Tests require none, for thousands of seeds. The visible
 * floor depth varies with the window's shape, so callers can pass it.
 */
export function roomProblems(room: Room, floorDepth = 320): string[] {
  const problems = hidesPost(room.furniture)
    ? ['the cat or the bed hides the scratching post']
    : [];
  const boxes = room.furniture.map((item) => ({
    ...item,
    ...boxOf(item, floorDepth),
  }));
  for (const { kind, left, right, top } of boxes) {
    if (left < 0 || right > ROOM_WIDTH)
      problems.push(`${kind} is past the end of the room`);
    if (top > WALL_HEIGHT) problems.push(`${kind} is taller than the wall`);
  }
  const solid = boxes.filter(({ mount }) => mount !== 'rug');
  solid.forEach((a, i) => {
    for (const b of solid.slice(i + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const up = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
      if (across > 0.01 && up > 0.01)
        problems.push(`${a.kind} overlaps ${b.kind}`);
    }
  });
  return problems;
}
