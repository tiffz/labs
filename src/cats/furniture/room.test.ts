import { describe, expect, it } from 'vitest';
import { createPalette, paletteProblems } from './palette';
import { createRng } from './rng';
import { createRoom, roomProblems, type Room } from './room';
import { boundsOf, ellipse, path, place, rect } from './shapes';

const SEEDS = Array.from({ length: 5000 }, (_, i) => i);
const rooms = SEEDS.map(createRoom);

const nudge = (
  room: Room,
  kind: string,
  move: { x?: number; y?: number }
): Room => ({
  ...room,
  furniture: room.furniture.map((item) =>
    item.kind === kind
      ? { ...item, x: item.x + (move.x ?? 0), y: item.y + (move.y ?? 0) }
      : item
  ),
});

describe('generated rooms', () => {
  // Never loosen this to a percentage. The old engine's version allowed 85% of rooms to overlap.
  it('have no problems at any floor depth, for 5,000 seeds', () => {
    const failures = rooms.flatMap((room) =>
      [300, 320, 480, 670].flatMap((depth) =>
        roomProblems(room, depth).map(
          (problem) => `seed ${room.seed}, depth ${depth}: ${problem}`
        )
      )
    );
    expect(failures).toEqual([]);
  });

  it('are the same every time for the same seed', () => {
    expect(createRoom(42)).toEqual(createRoom(42));
    expect(createRoom(42)).not.toEqual(createRoom(43));
  });

  it('always hold the basics, and always a cat tree', () => {
    for (const { furniture } of rooms) {
      const kinds = furniture.map(({ kind }) => kind);
      expect(kinds).toEqual(
        expect.arrayContaining([
          'sofa',
          'lamp',
          'side table',
          'rug',
          'bookshelf',
          'door',
          'cat tree',
        ])
      );
    }
  });

  it('use every kind of furniture', () => {
    const kinds = new Set(
      rooms.flatMap(({ furniture }) => furniture.map(({ kind }) => kind))
    );
    expect(kinds.size).toBe(11);
  });
});

describe('roomProblems', () => {
  const room = rooms.find(({ furniture }) =>
    furniture.some(({ kind }) => kind === 'window')
  )!;

  it('catches a piece past the end of the room', () => {
    expect(roomProblems(nudge(room, 'door', { x: 2000 }))).toContain(
      'door is past the end of the room'
    );
  });

  it('catches a piece above the wall', () => {
    expect(roomProblems(nudge(room, 'window', { y: 400 }))).toContain(
      'window is taller than the wall'
    );
  });

  it('catches an overlap', () => {
    const sofa = room.furniture.find(({ kind }) => kind === 'sofa')!;
    const lamp = room.furniture.find(({ kind }) => kind === 'lamp')!;
    expect(
      roomProblems(nudge(room, 'lamp', { x: sofa.x - lamp.x })).join()
    ).toMatch(/overlaps/);
  });

  it('catches colours that run together', () => {
    const palette = createPalette(createRng(1));
    expect(paletteProblems({ ...palette, main: palette.wall })).toContain(
      'main is too close to wall'
    );
  });
});

describe('boundsOf', () => {
  const c = { l: 0, c: 0, h: 0, css: 'black' };

  it('measures turned shapes', () => {
    const [turned] = place([rect(0, -10, 20, 10, 0, c)], 5, 0, 90);
    const b = boundsOf([turned]);
    expect(
      [b.left, b.right, b.top, b.bottom].map((n) => Math.round(n) + 0)
    ).toEqual([5, 15, 0, 20]);
  });

  it('measures a curve by where it goes, not by its control points', () => {
    const b = boundsOf([
      path(
        [
          ['M', 0, 0],
          ['Q', 10, -20, 20, 0],
        ],
        c
      ),
    ]);
    expect(b.top).toBeCloseTo(-10);
  });

  it('measures ellipses', () => {
    expect(boundsOf([ellipse(10, 10, 5, 3, c)])).toEqual({
      left: 5,
      right: 15,
      top: 7,
      bottom: 13,
    });
  });
});
