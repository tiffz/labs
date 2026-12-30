import { describe, expect, it } from 'vitest';
import { ROOM_PIECES } from './pieces';
import { BOUGHT_FURNITURE, createRoom, roomProblems, type Room } from './room';

const rooms = Array.from({ length: 5000 }, (_, seed) => createRoom(seed));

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

  it('have space for everything you can buy', () => {
    const bought = Object.values(BOUGHT_FURNITURE);
    const failures = rooms.flatMap((room) =>
      [300, 320, 480, 670].flatMap((depth) =>
        roomProblems(
          { ...room, furniture: [...room.furniture, ...bought] },
          depth
        ).map((problem) => `seed ${room.seed}, depth ${depth}: ${problem}`)
      )
    );
    expect(failures).toEqual([]);
  });

  it('are the same every time for the same seed', () => {
    expect(createRoom(42)).toEqual(createRoom(42));
    expect(createRoom(42)).not.toEqual(createRoom(43));
  });

  it('hold one of everything', () => {
    for (const { furniture } of rooms) {
      expect(furniture).toHaveLength(Object.keys(ROOM_PIECES).length);
      expect(new Set(furniture.map(({ kind }) => kind)).size).toBe(
        furniture.length
      );
    }
  });
});

describe('roomProblems', () => {
  const room = createRoom(1);
  const xOf = (kind: string) =>
    room.furniture.find((item) => item.kind === kind)!.x;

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
    const onShelf = { x: xOf('bookshelf') - xOf('door') };
    expect(roomProblems(nudge(room, 'door', onShelf)).join()).toMatch(
      /overlaps/
    );
  });

  it('catches a scratching post behind the cat', () => {
    const toMiddle = { x: 700 - xOf('scratching post') };
    expect(roomProblems(nudge(room, 'scratching post', toMiddle))).toContain(
      'the cat or the bed hides the scratching post'
    );
  });

  it('catches a lamp that sinks into the counter', () => {
    expect(roomProblems(nudge(room, 'lamp', { y: -20 }))).toContain(
      'counter overlaps lamp'
    );
  });
});
