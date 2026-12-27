import { perspectiveScale } from '../services/CatCoordinateSystem';
import { createPalette, paletteProblems, type Palette } from './palette';
import { PIECES, createRug, type FurnitureKind } from './pieces';
import { createRng } from './rng';
import type { Piece } from './shapes';

export const ROOM_WIDTH = 1400;
/** Turns drawing units into world units, before perspective. */
export const ART_SCALE = 2;
/** The wall is at least this tall, in world units, at every window size. */
const WALL_HEIGHT = 450;
const GAP = 30;
const GROUP_GAP = 14;

export interface PlacedFurniture {
  kind: FurnitureKind;
  mount: 'floor' | 'wall' | 'rug';
  piece: Piece;
  /** World position of the piece's origin. `y` is height above the skirting, for wall pieces. */
  x: number;
  y: number;
  z: number;
}

export interface Room {
  seed: number;
  palette: Palette;
  furniture: PlacedFurniture[];
}

const sizeAt = (z: number) => ART_SCALE * perspectiveScale(z);
const widthAt = ({ bounds }: Piece, z: number) =>
  (bounds.right - bounds.left) * sizeAt(z);
const heightAt = ({ bounds }: Piece, z: number) =>
  (bounds.bottom - bounds.top) * sizeAt(z);

/** Things that belong together, placed as one block with its left edge at `x`. */
interface Group {
  width: number;
  place(x: number): PlacedFurniture[];
}

type Draft = Pick<PlacedFurniture, 'kind' | 'piece' | 'z'>;

function row(items: Draft[], gap: number): Group {
  const widths = items.map(({ piece, z }) => widthAt(piece, z));
  return {
    width: widths.reduce((sum, w) => sum + w, 0) + gap * (items.length - 1),
    place(x) {
      let left = x;
      return items.map((item, i) => {
        const placed: PlacedFurniture = {
          ...item,
          mount: 'floor',
          x: left - item.piece.bounds.left * sizeAt(item.z),
          y: 0,
        };
        left += widths[i] + gap;
        return placed;
      });
    },
  };
}

/**
 * Builds a room from groups packed by their drawn width. Overlap is not checked for and retried:
 * the packing cannot produce it.
 */
export function createRoom(seed: number): Room {
  const rng = createRng(seed);
  const palette = createPalette(rng);
  const make = (kind: keyof typeof PIECES, z: number): Draft => ({
    kind,
    z,
    piece: PIECES[kind](rng, palette),
  });

  const sofa = make('sofa', 90);
  const sofaW = widthAt(sofa.piece, sofa.z);
  const seating = row(
    rng.chance(0.5)
      ? [make('lamp', 70), sofa, make('side table', 70)]
      : [make('side table', 70), sofa, make('lamp', 70)],
    GROUP_GAP
  );

  const aboveSofa = (sofaX: number): PlacedFurniture[] => {
    const base = heightAt(sofa.piece, sofa.z);
    const hang = (
      piece: Piece,
      kind: FurnitureKind,
      x: number,
      y: number
    ): PlacedFurniture => ({
      kind,
      piece,
      x,
      y,
      z: 0,
      mount: 'wall',
    });
    if (rng.chance(0.5))
      return [hang(PIECES.window(rng, palette), 'window', sofaX, base + 25)];
    const pictures = Array.from({ length: rng.int(1, 2) }, () =>
      PIECES.painting(rng, palette)
    );
    const spanOf = () =>
      pictures.reduce((sum, p) => sum + widthAt(p, 0) + GROUP_GAP, -GROUP_GAP);
    if (spanOf() > sofaW) pictures.pop();
    const middle =
      base + 35 + Math.max(...pictures.map((p) => heightAt(p, 0))) / 2;
    let left = sofaX - spanOf() / 2;
    return pictures.map((piece) => {
      const x = left - piece.bounds.left * sizeAt(0);
      left += widthAt(piece, 0) + GROUP_GAP;
      return hang(piece, 'painting', x, middle - heightAt(piece, 0) / 2);
    });
  };

  const RUG_Z = 470;
  const seatingWithRug: Group = {
    width: seating.width,
    place(x) {
      const placed = seating.place(x);
      const sofaX = placed.find((item) => item.kind === 'sofa')!.x;
      const rug = createRug(rng, palette, (sofaW * 1.2) / sizeAt(RUG_Z));
      return [
        ...placed,
        ...aboveSofa(sofaX),
        { kind: 'rug', mount: 'rug', piece: rug, x: sofaX, y: 0, z: RUG_Z },
      ];
    },
  };

  const groups: Group[] = [
    seatingWithRug,
    row([make('bookshelf', 5)], 0),
    row([make('door', 0)], 0),
  ];
  const spare = () =>
    ROOM_WIDTH -
    groups.reduce((sum, g) => sum + g.width, 0) -
    GAP * (groups.length + 1);
  // The cat tree goes in first: it is the cat's room.
  const extras = [
    make('cat tree', 80),
    ...rng.shuffle([make('counter', 5), make('plant', 60)]),
  ];
  for (const extra of extras) {
    const group = row([extra], 0);
    if (group.width + GAP <= spare()) groups.push(group);
  }

  const gap = GAP + spare() / (groups.length + 1);
  let x = gap;
  const furniture = rng.shuffle(groups).flatMap((group) => {
    const placed = group.place(x);
    x += group.width + gap;
    return placed;
  });
  return { seed, palette, furniture };
}

/** World-space box of a placed piece; y is height above the skirting. */
function boxOf({ piece, mount, x, y, z }: PlacedFurniture, floorDepth: number) {
  const s = sizeAt(z);
  const bottom = mount === 'wall' ? y : (-z / 1200) * floorDepth;
  return {
    left: x + piece.bounds.left * s,
    right: x + piece.bounds.right * s,
    bottom,
    top: bottom + heightAt(piece, z),
  };
}

/**
 * Everything wrong with a room, in words. Tests require none, for thousands of seeds. The visible
 * floor depth varies with the window's shape, so callers can pass it.
 */
export function roomProblems(room: Room, floorDepth = 320): string[] {
  const problems = paletteProblems(room.palette);
  const solid = room.furniture
    .filter(({ mount }) => mount !== 'rug')
    .map((item) => ({ kind: item.kind, ...boxOf(item, floorDepth) }));
  for (const item of room.furniture) {
    const box = boxOf(item, floorDepth);
    if (box.left < 0 || box.right > ROOM_WIDTH)
      problems.push(`${item.kind} is past the end of the room`);
    if (box.top > WALL_HEIGHT)
      problems.push(`${item.kind} is taller than the wall`);
  }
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
