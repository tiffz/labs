/** What a run is made of, the numbers that tune it, and the small helpers every rule uses. */
import * as copy from './copy';
import {
  at,
  type Floor,
  isOpen,
  type Pos,
  type Room,
  roomCells,
  sight,
  STEPS,
} from './floor';
import { pick } from './random';

export const MAX_ENERGY = 14;
export const APPROVALS_NEEDED = 3;
/** Floors in a run. Every one of them is Floor 1. */
export const FLOORS = 5;
export const COFFEE = 4;
export const APPROVAL_ENERGY = 1;
export const LIFT_ENERGY = 5;
export const GROW_EVERY = 20;
/** Turns out of sight before a problem forgets you. */
export const GIVES_UP_AFTER = 5;
/** A head start on forgetting, for problems that already know your name. */
export const DETERMINED = -60;
export const RETURNS_AFTER = 28;
export const THREAD_DIES_AFTER = 7;
export const MAX_THREADS = 8;
export const SPAWN_EVERY = 40;
export const LEAVE_LENGTH = 12;
/** Turns between new pieces of feedback on the way to the elevator. */
export const FEEDBACK_EVERY = 26;
/** Turns Kevin needs for a bug, a P1, and an outage. */
export const KEVIN_NEEDS = [6, 14, 26];
export const MANAGER_SYNC_EVERY = 20;
export const MAX_PROBLEMS = 11;
export const NOTICE = 7;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type ProblemKind = 'bug' | 'sync' | 'thread';
export type Problem = {
  id: number;
  kind: ProblemKind;
  pos: Pos;
  /** Bug: 1 bug, 2 P1, 3 outage. Sync: 2 quick sync, 1 follow-up. Thread: 1. */
  size: number;
  title: string;
  /** Turns awake since it last grew (bug), or since you saw or touched it (thread). */
  age: number;
  /** Turns it will sit out. */
  stunned: number;
  awake: boolean;
  /** It ended its last turn beside you, so it hits next turn unless you move or shove it. */
  ready: boolean;
  /** Turns since it last saw you. */
  lost: number;
  /** What to say when you next see it. */
  news: 'new' | 'back' | null;
  /** The turn it comes back for you, if you pushed it out of sight. */
  due: number | null;
};
export type Kevin = {
  pos: Pos;
  status: 'peer' | 'leave' | 'manager';
  load: number;
  clock: number;
  /** How long the thing he is on will take. */
  needs: number;
  /** He has handed one back, and will not do it twice. */
  warned: boolean;
};
export type ApproverKind = 'design' | 'legal' | 'data' | 'oncall' | 'dave';
export type Approver = {
  kind: ApproverKind;
  pos: Pos;
  approved: boolean;
  met: boolean;
  /** Has taken a problem off your hands, which they do once, after approving. */
  busy: boolean;
  /** What stands between you and a yes, in order. Empty means they only need to be asked. */
  wants: Want[];
};
export type Want = 'clean' | 'meeting' | 'doc' | 'prod';
/** One word for what just happened, stamped where it happened. The scene and the sounds both read these. */
export type Stamp =
  | 'reassigned'
  | 'wontfix'
  | 'later'
  | 'duplicate'
  | 'fixed'
  | 'launched'
  | 'attended'
  | 'replied'
  | 'approved'
  | 'more'
  | 'muted'
  | 'returned'
  | 'bounced'
  | 'left'
  | 'grew'
  | 'hit'
  | 'energy'
  | 'found'
  | 'wall';
export type GameEvent = { stamp: Stamp; pos: Pos; amount?: number };

/** What you can take from the elevator. Each one bends a rule you already know. */
export const PERKS = [
  'desk',
  'coldbrew',
  'headphones',
  'keyboard',
  'filters',
  'delegation',
  'pto',
  'cousin',
  'roadmap',
  'ai',
] as const;
export type PerkKind = (typeof PERKS)[number];

export type Item = { id: number; kind: 'coffee' | 'doc'; pos: Pos };

export type Game = {
  rng: number;
  nextId: number;
  floor: Floor;
  /** How many times you have taken the elevator. */
  reorgs: number;
  turn: number;
  energy: number;
  player: Pos;
  facing: 1 | -1;
  kevin: Kevin;
  approvers: Approver[];
  problems: Problem[];
  items: Item[];
  /** The documents you are carrying, by title. */
  docs: string[];
  /** 1 where you can see now, and where you have ever seen. */
  visible: Uint8Array;
  seen: Uint8Array;
  /** Rooms you have entered, by index. */
  entered: number[];
  stats: {
    passedOn: number;
    fixed: number;
    attended: number;
    reassigned: number;
    coffees: number;
  };
  news: copy.Line[];
  newsTurn: number;
  cost: number;
  costBy: string;
  hits: number;
  slides: number;
  /** Counts what you have bumped into and said, so nothing repeats straight away. */
  bumps: number;
  chats: number;
  /** The turn of the last approval, so a second press does not talk over it. */
  approvedTurn: number;
  taught: string[];
  titles: string[];
  /** Something new is close enough to matter, so walking by itself should stop. */
  alarm: boolean;
  phase: 'floor' | 'lift' | 'home' | 'shipped';
  events: GameEvent[];
  perks: PerkKind[];
  /** The perks on offer in the elevator. */
  offer: PerkKind[];
  /** Time off is only good once. */
  usedPto: boolean;
};

export const STEP: Record<Dir, Pos> = {
  up: STEPS[0],
  down: STEPS[1],
  left: STEPS[2],
  right: STEPS[3],
};

export const same = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;
export const distance = (a: Pos, b: Pos) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const add = (a: Pos, b: Pos): Pos => ({ x: a.x + b.x, y: a.y + b.y });
export const sees = (g: Game, p: Pos) => g.visible[at(p.x, p.y)] === 1;
export const has = (g: Game, perk: PerkKind) => g.perks.includes(perk);
export const mark = (g: Game, stamp: Stamp, pos: Pos, amount?: number) => {
  g.events.push({ stamp, pos: { ...pos }, amount });
};
export const maxEnergy = (g: Pick<Game, 'perks'>) =>
  MAX_ENERGY + (g.perks.includes('desk') ? 4 : 0);
export const approved = (g: Game) =>
  g.approvers.filter((it) => it.approved).length;

export const problemAt = (g: Game, p: Pos) =>
  g.problems.find((it) => same(it.pos, p));
export const approverAt = (g: Game, p: Pos) =>
  g.approvers.find((it) => same(it.pos, p));
export const kevinAt = (g: Game, p: Pos) =>
  g.kevin.status !== 'leave' && same(g.kevin.pos, p);
export const free = (g: Game, p: Pos) =>
  isOpen(g.floor, p.x, p.y) &&
  !same(p, g.player) &&
  !kevinAt(g, p) &&
  !problemAt(g, p) &&
  !approverAt(g, p);
export const roomOf = (g: Game, kind: Room['kind']) =>
  g.floor.rooms.find((r) => r.kind === kind);

export function freeIn(g: Game, room: Room | undefined): Pos | undefined {
  const cells = room
    ? roomCells(g.floor, room).filter(
        (p) => free(g, p) && !g.items.some((it) => same(it.pos, p))
      )
    : [];
  return cells.length > 0 ? pick(g, cells) : undefined;
}

export function addProblem(
  g: Game,
  kind: ProblemKind,
  pos: Pos,
  size: number,
  title: string
): Problem {
  const problem: Problem = {
    id: g.nextId++,
    kind,
    pos,
    size,
    title,
    age: 0,
    stunned: 1,
    awake: false,
    ready: false,
    lost: 0,
    due: null,
    news: null,
  };
  g.problems.push(problem);
  return problem;
}
export function newTitle(g: Game): string {
  if (copy.BUG_TITLES.every((it) => g.titles.includes(it))) g.titles = [];
  const title = pick(
    g,
    copy.BUG_TITLES.filter((it) => !g.titles.includes(it))
  );
  g.titles.push(title);
  return title;
}
export const remove = (g: Game, problem: Problem) => {
  g.problems = g.problems.filter((it) => it.id !== problem.id);
};
export const say = (g: Game, line: copy.Line) => {
  g.news.push(line);
};
export function spend(g: Game, cost: number, by: string) {
  g.energy = Math.max(0, g.energy - cost);
  g.cost += cost;
  g.costBy = by;
}
export const rest = (g: Game, energy: number) => {
  const before = g.energy;
  g.energy = Math.min(maxEnergy(g), g.energy + energy);
  if (g.energy > before) mark(g, 'energy', g.player, g.energy - before);
};
export function teach(g: Game, hint: string): boolean {
  if (g.taught.includes(hint)) return false;
  g.taught.push(hint);
  return true;
}

export function look(g: Game) {
  g.visible = sight(g.floor, g.player);
  g.visible.forEach((v, i) => {
    if (v) g.seen[i] = 1;
  });
}

/** The floor plan never changes during play, so turns share it. */
export function clone(before: Game): Game {
  const { floor, ...state } = before;
  return { ...structuredClone(state), floor };
}

export function stepToward(g: Game, from: Pos, map: Uint16Array): Pos {
  const here = map[at(from.x, from.y)];
  const next = STEPS.map((s) => add(from, s)).filter(
    (p) => map[at(p.x, p.y)] < here && free(g, p)
  );
  return next.length > 0 ? next[0] : from;
}
