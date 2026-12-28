/** The pieces of the picture: who stands where, one floor cell, and the signs over heads. */
import { CARPETS, type Sprites } from './art';
import { cellAt, type Pos, propOn } from './floor';
import { type Game, type Problem, sees, type Want } from './game';

/** Whether someone or something is standing here. */
export const taken = (game: Game, p: Pos) =>
  [
    game.player,
    game.kevin.pos,
    ...game.problems.map((it) => it.pos),
    ...game.approvers.map((it) => it.pos),
  ].some((it) => it.x === p.x && it.y === p.y);
export const DARK = '#0b0d17';
export type Actor = {
  key: string;
  sprite: string;
  pos: Pos;
  faded?: boolean;
  still?: boolean;
  flip?: boolean;
  mark?: Mark;
  /** How far through a job, from 0 to 1. */
  busy?: number;
  /** About to hit you. */
  danger?: boolean;
};
type Mark = 'ask' | 'done' | Bubble;
/** What an approver is waiting for, shown over them once you have asked. */
type Bubble = 'noBugs' | 'meeting' | 'doc' | 'noFire';
const BUBBLE: Record<Want, Bubble> = {
  clean: 'noBugs',
  meeting: 'meeting',
  doc: 'doc',
  prod: 'noFire',
};
const BUBBLE_SPRITE: Record<Bubble, string> = {
  noBugs: 'bug',
  meeting: 'sync',
  doc: 'doc',
  noFire: 'outage',
};

const problemSprite = ({ kind, size }: Problem) =>
  kind === 'bug' ? ['bug', 'p1', 'outage'][size - 1] : kind;

export function actors(game: Game): Actor[] {
  const list: Actor[] = [];
  for (const it of game.items)
    list.push({
      key: `i${it.id}`,
      sprite: it.kind === 'coffee' ? 'coffee_cup' : 'doc',
      pos: it.pos,
      still: true,
    });
  for (const it of game.approvers)
    list.push({
      key: it.kind,
      sprite: it.kind,
      pos: it.pos,
      mark: it.approved
        ? 'done'
        : it.met && it.wants[0]
          ? BUBBLE[it.wants[0]]
          : 'ask',
    });
  for (const it of game.problems)
    list.push({
      key: `p${it.id}`,
      sprite: problemSprite(it),
      pos: it.pos,
      faded: !it.awake || it.stunned > 0,
      danger: it.ready,
    });
  const { kevin } = game;
  if (kevin.status !== 'leave')
    list.push({
      key: 'kevin',
      sprite: kevin.status === 'manager' ? 'manager' : 'kevin',
      pos: kevin.pos,
      busy: kevin.load > 0 ? kevin.clock / kevin.needs : undefined,
    });
  return list.filter((it) => sees(game, it.pos));
}

const noise = (x: number, y: number) =>
  (((x * 73856093) ^ (y * 19349663)) >>> 0) % 97;

export function drawCell(
  g: CanvasRenderingContext2D,
  game: Game,
  x: number,
  y: number,
  X: number,
  Y: number
) {
  const { floor } = game;
  const open = (dx: number, dy: number) => cellAt(floor, x + dx, y + dy) > 0;
  const fill = (
    color: string,
    dx: number,
    dy: number,
    w: number,
    h: number
  ) => {
    g.fillStyle = color;
    g.fillRect(X + dx, Y + dy, w, h);
  };
  const cell = cellAt(floor, x, y);
  if (cell > 0) {
    const kind: keyof typeof CARPETS =
      cell < 3 ? 'hall' : floor.rooms[cell - 3].kind;
    const [base, light, dark] = CARPETS[kind];
    fill(base, 0, 0, 16, 16);
    if (kind === 'kitchen') {
      if ((x + y) % 2) fill(light, 0, 0, 16, 16);
      fill(dark, 0, 15, 16, 1);
      fill(dark, 15, 0, 1, 16);
    } else if (kind === 'hall') {
      fill(dark, 0, 7, 16, 1);
      fill(dark, 0, 15, 16, 1);
      fill(dark, y % 2 ? 4 : 11, 0, 1, 7);
      fill(dark, y % 2 ? 11 : 4, 8, 1, 7);
    } else {
      for (let i = 0; i < 5; i++)
        fill(
          light,
          noise(x * 5 + i, y * 3 + i) % 15,
          (noise(x * 5 + i, y * 3 + i) * 7) % 15,
          2,
          1
        );
      for (let i = 0; i < 4; i++)
        fill(
          dark,
          (noise(x + i * 9, y * 7 + i) * 3) % 15,
          noise(x + i * 9, y * 7 + i) % 15,
          1,
          1
        );
    }
    if (!open(0, -1)) fill('rgba(8,10,22,.38)', 0, 0, 16, 4);
    if (!open(-1, 0)) fill('rgba(8,10,22,.22)', 0, 0, 2, 16);
    if (cell === 2) {
      if (open(0, -1)) {
        fill('#c79a5b', 0, 6, 16, 4);
        fill('#8a6335', 0, 9, 16, 1);
      } else {
        fill('#c79a5b', 6, 0, 4, 16);
        fill('#8a6335', 9, 0, 1, 16);
      }
    }
  } else if (open(0, 1)) {
    // A wall you can see the front of.
    fill('#262d49', 0, -4, 16, 6);
    fill('#3d4770', 0, 1, 16, 1);
    fill('#b9b2a0', 0, 2, 16, 10);
    fill('#cfc8b4', 0, 2, 16, 2);
    fill('#7d7768', 0, 12, 16, 4);
    fill('#a19a88', 15, 4, 1, 8);
    if (noise(x, y) % 5 === 0 && !propOn(floor, { x, y })) {
      fill('#5b6fa8', 3, 4, 9, 6);
      fill('#e9e4d4', 5, 6, 5, 1);
    }
  } else {
    fill('#262d49', 0, 0, 16, 16);
    if (open(1, 0)) fill('#2e3658', 13, 0, 3, 16);
    if (open(-1, 0)) fill('#2e3658', 0, 0, 3, 16);
    if (open(0, -1)) fill('#2e3658', 0, 0, 16, 3);
  }
}

export function drawMark(
  g: CanvasRenderingContext2D,
  sheet: Sprites,
  mark: Mark,
  X: number,
  Y: number
) {
  const fill = (
    color: string,
    dx: number,
    dy: number,
    w: number,
    h: number
  ) => {
    g.fillStyle = color;
    g.fillRect(X + dx, Y + dy, w, h);
  };
  if (mark in BUBBLE_SPRITE) {
    fill('#f4f1e6', 0, -13, 16, 15);
    fill('#f4f1e6', 6, 2, 4, 2);
    g.drawImage(
      sheet[BUBBLE_SPRITE[mark as Bubble]],
      0,
      5,
      16,
      18,
      X + 2,
      Y - 13,
      12,
      14
    );
    if (mark === 'noBugs' || mark === 'noFire')
      for (let i = 0; i < 12; i++) fill('#d1332a', 2 + i, -12 + i, 2, 2);
  } else if (mark === 'ask') {
    fill(DARK, 5, -5, 6, 9);
    fill('#ffd35c', 6, -4, 4, 1);
    fill('#ffd35c', 9, -3, 1, 2);
    fill('#ffd35c', 7, -1, 2, 1);
    fill('#ffd35c', 7, 0, 1, 1);
    fill('#ffd35c', 7, 2, 1, 1);
  } else {
    fill(DARK, 4, -4, 8, 7);
    fill('#6ee08a', 5, -1, 1, 1);
    fill('#6ee08a', 6, 0, 1, 1);
    fill('#6ee08a', 7, 1, 1, 1);
    fill('#6ee08a', 8, 0, 1, 1);
    fill('#6ee08a', 9, -1, 1, 1);
    fill('#6ee08a', 10, -2, 1, 1);
  }
}
