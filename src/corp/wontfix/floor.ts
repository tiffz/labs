/**
 * Builds one office floor: 7 of 9 grid cells get a room, neighbours are joined by corridors,
 * and furniture goes in only where it cuts nothing off.
 */
import { between, pick, random, type Seeded, shuffle } from './random';

export const WIDTH = 41;
export const HEIGHT = 32;
const COLS = 3;
const ROWS = 3;
const CELL_W = 13;
const CELL_H = 10;

export type Pos = { x: number; y: number };
export type RoomKind =
  'team' | 'meeting' | 'kitchen' | 'platform' | 'prod' | 'lobby' | 'storage';
export type Room = Pos & { kind: RoomKind; w: number; h: number };
export type PropKind =
  | 'desk'
  | 'plant'
  | 'table'
  | 'board'
  | 'fridge'
  | 'coffee'
  | 'counter'
  | 'rack'
  | 'lift'
  | 'box';
/** `line` picks which joke you get for bumping into it. */
export type Prop = Pos & { kind: PropKind; line: number };
export type Floor = {
  /** 0 wall, 1 hallway, 2 doorway, 3 + i for the inside of room i. */
  cells: Uint8Array;
  rooms: Room[];
  props: Prop[];
  /** Prop index + 1 at each cell, 0 for none. */
  propAt: Uint8Array;
  start: Pos;
  /** The kinds of room you reach first from your own. */
  nextDoor: RoomKind[];
};

export const at = (x: number, y: number) => y * WIDTH + x;
export const inside = (x: number, y: number) =>
  x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT;
export const STEPS: readonly Pos[] = [
  { x: 0, y: -1 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
];

export const cellAt = (f: Floor, x: number, y: number) =>
  inside(x, y) ? f.cells[at(x, y)] : 0;
export const roomAt = (f: Floor, p: Pos): Room | undefined =>
  f.rooms[cellAt(f, p.x, p.y) - 3];
export const propOn = (f: Floor, p: Pos): Prop | undefined =>
  inside(p.x, p.y) ? f.props[f.propAt[at(p.x, p.y)] - 1] : undefined;
/** Floor with no furniture on it. */
export const isOpen = (f: Floor, x: number, y: number) =>
  cellAt(f, x, y) > 0 && f.propAt[at(x, y)] === 0;

/** Steps to every cell from `from`, walking around whatever `blocked` names. 9999 is unreachable. */
export function distances(
  f: Floor,
  from: Pos,
  blocked?: (i: number) => boolean
): Uint16Array {
  const out = new Uint16Array(WIDTH * HEIGHT).fill(9999);
  const queue = [at(from.x, from.y)];
  out[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % WIDTH;
    const y = (i - x) / WIDTH;
    for (const s of STEPS) {
      const n = at(x + s.x, y + s.y);
      if (out[n] !== 9999 || !isOpen(f, x + s.x, y + s.y) || blocked?.(n))
        continue;
      out[n] = out[i] + 1;
      queue.push(n);
    }
  }
  return out;
}

type Cell = { col: number; row: number };
const nextTo = (a: Cell, b: Cell) =>
  Math.abs(a.col - b.col) + Math.abs(a.row - b.row) === 1;

/** Grows a connected patch of cells, so every room can be reached through its neighbours. */
function chooseCells(g: Seeded, count: number): Cell[] {
  const all = Array.from({ length: COLS * ROWS }, (_, i) => ({
    col: i % COLS,
    row: Math.floor(i / COLS),
  }));
  const chosen = [pick(g, all)];
  while (chosen.length < count) {
    chosen.push(
      pick(
        g,
        all.filter(
          (c) => !chosen.includes(c) && chosen.some((it) => nextTo(it, c))
        )
      )
    );
  }
  return chosen;
}

/** A spanning tree of neighbours, plus up to 2 loops so there is usually another way round. */
function chooseLinks(g: Seeded, cells: Cell[]): [number, number][] {
  const all: [number, number][] = [];
  cells.forEach((a, i) =>
    cells.forEach((b, j) => i < j && nextTo(a, b) && all.push([i, j]))
  );
  const group = cells.map((_, i) => i);
  const links: [number, number][] = [];
  const spare: [number, number][] = [];
  for (const [a, b] of shuffle(g, all)) {
    if (group[a] === group[b]) spare.push([a, b]);
    else {
      links.push([a, b]);
      const old = group[b];
      group.forEach((it, i) => {
        if (it === old) group[i] = group[a];
      });
    }
  }
  return [...links, ...spare.slice(0, 2)];
}

function dig(f: Floor, x0: number, y0: number, x1: number, y1: number) {
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      if (f.cells[at(x, y)] === 0) f.cells[at(x, y)] = 1;
}

function joinRooms(g: Seeded, f: Floor, a: Room, b: Room, sideways: boolean) {
  if (sideways) {
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    const from = { x: l.x + l.w, y: between(g, l.y + 1, l.y + l.h - 2) };
    const to = { x: r.x - 1, y: between(g, r.y + 1, r.y + r.h - 2) };
    const mid = Math.floor((from.x + to.x) / 2);
    dig(f, from.x, from.y, mid, from.y);
    dig(f, mid, from.y, mid, to.y);
    dig(f, mid, to.y, to.x, to.y);
    f.cells[at(from.x, from.y)] = 2;
    f.cells[at(to.x, to.y)] = 2;
    return;
  }
  const [t, u] = a.y < b.y ? [a, b] : [b, a];
  const from = { x: between(g, t.x + 1, t.x + t.w - 2), y: t.y + t.h };
  const to = { x: between(g, u.x + 1, u.x + u.w - 2), y: u.y - 1 };
  const mid = Math.floor((from.y + to.y) / 2);
  dig(f, from.x, from.y, from.x, mid);
  dig(f, from.x, mid, to.x, mid);
  dig(f, to.x, mid, to.x, to.y);
  f.cells[at(from.x, from.y)] = 2;
  f.cells[at(to.x, to.y)] = 2;
}

const beside = (f: Floor, p: Pos, cell: number) =>
  STEPS.some((s) => cellAt(f, p.x + s.x, p.y + s.y) === cell);

/** Puts furniture down unless it would block a doorway or cut the floor in two. */
function place(
  f: Floor,
  open: { count: number },
  kind: PropKind,
  p: Pos,
  line: number
): boolean {
  if (cellAt(f, p.x, p.y) < 3 || !isOpen(f, p.x, p.y) || beside(f, p, 2))
    return false;
  f.props.push({ ...p, kind, line });
  f.propAt[at(p.x, p.y)] = f.props.length;
  const reached = distances(f, f.start).reduce(
    (n, d) => n + (d === 9999 ? 0 : 1),
    0
  );
  if (reached === open.count - 1) {
    open.count--;
    return true;
  }
  f.props.pop();
  f.propAt[at(p.x, p.y)] = 0;
  return false;
}

function furnish(g: Seeded, f: Floor) {
  const open = { count: f.cells.reduce((n, c) => n + (c > 0 ? 1 : 0), 0) };
  const line = () => between(g, 0, 999);
  for (const room of f.rooms) {
    const { x, y, w, h, kind } = room;
    const put = (what: PropKind, px: number, py: number) =>
      place(f, open, what, { x: px, y: py }, line());
    const middle = y + Math.floor(h / 2);
    if (kind === 'team' || kind === 'platform') {
      // The middle row stays clear: the first bug starts there, between you and Kevin.
      for (let px = x + 1; px < x + w - 1; px += between(g, 2, 3))
        for (const py of [middle - 2, middle + 2])
          if (random(g) < 0.85) put('desk', px, py);
    } else if (kind === 'meeting') {
      for (let px = x + 2; px < x + w - 2; px++) put('table', px, middle);
    } else if (kind === 'kitchen') {
      const wall = x + between(g, 0, Math.max(0, w - 5));
      (['fridge', 'counter', 'coffee', 'counter'] as const).forEach((it, i) =>
        put(it, wall + i, y)
      );
      put('table', x + Math.floor(w / 2), middle + 1);
    } else if (kind === 'prod') {
      for (let px = x + 1; px < x + w - 1; px += 2) put('rack', px, y + 1);
      for (let px = x + 2; px < x + w - 1; px += 3) put('rack', px, y + h - 2);
    } else if (kind === 'storage') {
      for (let i = 0; i < 7; i++) {
        // Against the walls, so they read as storage and not as something to shove.
        const across = random(g) < 0.6;
        put(
          'box',
          across ? between(g, x, x + w - 1) : pick(g, [x, x + w - 1]),
          across ? pick(g, [y, y + h - 1]) : between(g, y, y + h - 1)
        );
      }
    }
    if (kind !== 'storage' && kind !== 'prod')
      for (const [px, py] of [
        [x, y],
        [x + w - 1, y],
        [x, y + h - 1],
        [x + w - 1, y + h - 1],
      ])
        if (random(g) < 0.45) put('plant', px, py);
  }
}

/** The elevator is set into the lobby's back wall, away from any doorway there. */
function placeLift(g: Seeded, f: Floor): boolean {
  const lobby = f.rooms.find((r) => r.kind === 'lobby');
  if (!lobby) return false;
  const y = lobby.y - 1;
  const spots = Array.from(
    { length: lobby.w - 2 },
    (_, i) => lobby.x + 1 + i
  ).filter((x) => [-1, 0, 1].every((d) => f.cells[at(x + d, y)] === 0));
  if (spots.length === 0) return false;
  const x = pick(g, spots);
  f.props.push({ x, y, kind: 'lift', line: 0 });
  f.propAt[at(x, y)] = f.props.length;
  const meeting = f.rooms.find((r) => r.kind === 'meeting');
  if (meeting) {
    const by = meeting.y - 1;
    for (let bx = meeting.x + 1; bx < meeting.x + meeting.w - 1; bx++) {
      if (f.cells[at(bx, by)] !== 0 || f.cells[at(bx + 1, by)] !== 0) continue;
      f.props.push({ x: bx, y: by, kind: 'board', line: 0 });
      f.propAt[at(bx, by)] = f.props.length;
      break;
    }
  }
  return true;
}

/** `count` is 6 or 7. A floor of 6 leaves out either the meeting room or Prod. */
export function buildFloor(g: Seeded, count = 7): Floor {
  for (;;) {
    const cells = chooseCells(g, count);
    const links = chooseLinks(g, cells);
    // You start as far from the elevator as the floor allows, and Storage is a dead end if there is one.
    const steps = cells.map((_, i) => {
      const seen = cells.map(() => 99);
      seen[i] = 0;
      for (const queue = [i]; queue.length > 0;) {
        const from = queue.shift() as number;
        for (const [a, b] of links) {
          const to = a === from ? b : b === from ? a : -1;
          if (to >= 0 && seen[to] === 99) {
            seen[to] = seen[from] + 1;
            queue.push(to);
          }
        }
      }
      return seen;
    });
    let team = 0;
    let lobby = 1;
    steps.forEach((row, i) =>
      row.forEach((d, j) => {
        if (d > steps[team][lobby]) [team, lobby] = [i, j];
      })
    );
    const ways = (i: number) => links.filter((l) => l.includes(i)).length;
    const rest = shuffle(
      g,
      cells.map((_, i) => i).filter((i) => i !== team && i !== lobby)
    ).sort((a, b) => ways(a) - ways(b));
    const kinds: RoomKind[] = [];
    kinds[team] = 'team';
    kinds[lobby] = 'lobby';
    const extra = shuffle(g, ['meeting', 'prod'] as const).slice(0, count - 5);
    const others = shuffle(g, ['kitchen', 'platform', ...extra] as const);
    const [dead, ...open] = rest;
    kinds[dead] = 'storage';
    open.forEach((i, n) => {
      kinds[i] = others[n];
    });
    // The first room you reach has someone who can say yes on the spot, and never an outage.
    const nextDoor = kinds.filter((_, i) => steps[team][i] === 1);
    if (!nextDoor.every((kind) => kind === 'platform' || kind === 'kitchen'))
      continue;

    const rooms = cells.map(({ col, row }, i): Room => {
      const wide = kinds[i] === 'team' || kinds[i] === 'platform';
      const w = between(g, wide ? 9 : 7, wide ? 10 : 9);
      const h = between(g, wide ? 7 : 5, 7);
      return {
        kind: kinds[i],
        w,
        h,
        x: 1 + col * CELL_W + between(g, 1, CELL_W - w - 2),
        y: 1 + row * CELL_H + between(g, 1, CELL_H - h - 2),
      };
    });
    const f: Floor = {
      cells: new Uint8Array(WIDTH * HEIGHT),
      rooms,
      props: [],
      nextDoor,
      propAt: new Uint8Array(WIDTH * HEIGHT),
      start: {
        x: rooms[team].x + 2,
        y: rooms[team].y + Math.floor(rooms[team].h / 2),
      },
    };
    rooms.forEach((r, i) => {
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) f.cells[at(x, y)] = 3 + i;
    });
    for (const [a, b] of links)
      joinRooms(g, f, rooms[a], rooms[b], cells[a].row === cells[b].row);
    if (!placeLift(g, f)) continue;
    furnish(g, f);
    return f;
  }
}

/** Open cells of a room, away from its doorways. */
export function roomCells(f: Floor, room: Room): Pos[] {
  const out: Pos[] = [];
  for (let y = room.y; y < room.y + room.h; y++)
    for (let x = room.x; x < room.x + room.w; x++)
      if (isOpen(f, x, y) && !beside(f, { x, y }, 2)) out.push({ x, y });
  return out;
}

/** What you can see: the whole room you are in, and straight lines from there. Doorways hide the next room. */
export function sight(f: Floor, from: Pos): Uint8Array {
  const out = new Uint8Array(WIDTH * HEIGHT);
  for (let a = 0; a < 240; a++) {
    const dx = Math.cos((a * Math.PI) / 120) * 0.2;
    const dy = Math.sin((a * Math.PI) / 120) * 0.2;
    let x = from.x + 0.5;
    let y = from.y + 0.5;
    for (let i = 0; i < 42; i++) {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (!inside(cx, cy)) break;
      out[at(cx, cy)] = 1;
      const cell = f.cells[at(cx, cy)];
      if (cell === 0 || (cell === 2 && (cx !== from.x || cy !== from.y))) break;
      x += dx;
      y += dy;
    }
  }
  const room = roomAt(f, from);
  if (room)
    for (let y = room.y - 1; y <= room.y + room.h; y++)
      for (let x = room.x - 1; x <= room.x + room.w; x++) out[at(x, y)] = 1;
  return out;
}
