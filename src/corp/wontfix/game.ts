/**
 * Won't Fix, the one-floor prototype. Pure rules, no React.
 *
 * One verb: walk into a problem and it slides until something stops it.
 * What stops it decides the move: Kevin (reassign), Prod (launch), or,
 * when it is already against a wall, you (fix).
 */
import * as copy from './copy';

export const SIZE = 7;
export const DEADLINE = 40;
export const MAX_ENERGY = 14;
const KEVIN_CAPACITY = 1;
export const PROD: Pos = { x: 3, y: 0 };
const GROW_EVERY = 9;
const LAUNCH_RETURNS_AFTER = 8;
const THREAD_DIES_AFTER = 7;
const MAX_THREADS = 6;
const LEAVE_LENGTH = 5;
const KEVIN_WORKS_EVERY = 14;
const MANAGER_SYNC_EVERY = 8;

export type Pos = { x: number; y: number };
export type Dir = 'up' | 'down' | 'left' | 'right';
export type ProblemKind = 'bug' | 'sync' | 'thread';

export type Problem = {
  id: number;
  kind: ProblemKind;
  pos: Pos;
  /** Bug: 1 bug, 2 P1, 3 outage. Sync: 2 quick sync, 1 follow-up. Thread: 1. */
  size: number;
  title: string;
  /** Turns since it last grew (bug) or was last touched (thread). */
  age: number;
  stunned: boolean;
};

export type Kevin = {
  pos: Pos;
  status: 'peer' | 'leave' | 'manager';
  load: number;
  /** Turns spent in the current status, or on the current piece of work. */
  clock: number;
  says: string;
};

export type Stats = {
  launched: number;
  launchedSize: number;
  reassigned: number;
  fixed: number;
  merged: number;
  attended: number;
  replied: number;
  quiet: number;
  kevinLeft: number;
};

export type Game = {
  rng: number;
  nextId: number;
  turn: number;
  energy: number;
  player: Pos;
  kevin: Kevin;
  problems: Problem[];
  /** Problems that left the board this turn, kept one turn so the slide can be seen. */
  leaving: Problem[];
  inProd: { due: number; problem: Problem }[];
  stats: Stats;
  /** The latest lines, most important first, and the turn they are from. */
  news: copy.Line[];
  newsTurn: number;
  /** Energy lost this turn, and what took it. */
  cost: number;
  costBy: string;
  hits: number;
  slides: number;
  /** Hints already given, so each is said once. */
  taught: string[];
  /** Bug titles already seen, so none repeats until they all have. */
  titles: string[];
  phase: 'floor' | 'packet';
  burnedOut: boolean;
};

const STEP: Record<Dir, Pos> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/** Staged arrivals. The first bug starts between you and Kevin, so any seed can open on that joke. */
const OPENING: Record<number, ProblemKind> = {
  2: 'bug',
  3: 'bug',
  9: 'sync',
  16: 'thread',
};
const SPAWN_EVERY = 5;

const add = (a: Pos, b: Pos): Pos => ({ x: a.x + b.x, y: a.y + b.y });
const same = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;
const distance = (a: Pos, b: Pos) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const inside = (p: Pos) => p.x >= 0 && p.y >= 0 && p.x < SIZE && p.y < SIZE;

/** mulberry32, with its state in the game so a seed replays exactly. */
export function random(g: { rng: number }): number {
  g.rng = (g.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(g.rng ^ (g.rng >>> 15), 1 | g.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(g: Game, list: readonly T[]): T =>
  list[Math.floor(random(g) * list.length)];

const problemAt = (g: Game, p: Pos) => g.problems.find((it) => same(it.pos, p));
const kevinAt = (g: Game, p: Pos) =>
  g.kevin.status !== 'leave' && same(g.kevin.pos, p);
const free = (g: Game, p: Pos) =>
  inside(p) &&
  !same(p, PROD) &&
  !same(p, g.player) &&
  !kevinAt(g, p) &&
  !problemAt(g, p);

function freeCells(g: Game): Pos[] {
  const cells: Pos[] = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) if (free(g, { x, y })) cells.push({ x, y });
  return cells;
}

function addProblem(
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
    stunned: true,
  };
  g.problems.push(problem);
  return problem;
}

function remove(g: Game, problem: Problem, lastSeenAt = problem.pos) {
  g.problems = g.problems.filter((it) => it.id !== problem.id);
  g.leaving.push({ ...problem, pos: lastSeenAt });
}

function spend(g: Game, cost: number, by: string) {
  g.energy -= cost;
  g.cost += cost;
  g.costBy = by;
}

/** True the first time it is asked about a hint. */
function teach(g: Game, hint: string): boolean {
  if (g.taught.includes(hint)) return false;
  g.taught.push(hint);
  return true;
}

function arrive(g: Game, kind: ProblemKind, line?: copy.Line) {
  if (kind === 'thread' && g.problems.some((it) => it.kind === 'thread'))
    kind = 'bug';
  const cells = freeCells(g).filter((p) => distance(p, g.player) >= 3);
  if (cells.length === 0) return;
  const pos = pick(g, cells);
  if (kind === 'bug') {
    if (copy.BUG_TITLES.every((it) => g.titles.includes(it))) g.titles = [];
    const title = pick(
      g,
      copy.BUG_TITLES.filter((it) => !g.titles.includes(it))
    );
    g.titles.push(title);
    addProblem(g, 'bug', pos, 1, title);
    const news = line ?? copy.newBug(title);
    const another = g.problems.filter((it) => it.kind === 'bug').length > 1;
    if (another && g.stats.merged === 0 && teach(g, 'merge')) {
      g.news.push({ ...news, kevin: copy.MERGE_HINT, rank: 3 });
    } else g.news.push(news);
  } else if (kind === 'sync') {
    addProblem(g, 'sync', pos, 2, copy.SYNC);
    g.news.push(line ?? copy.NEW_SYNC);
  } else {
    addProblem(g, 'thread', pos, 1, copy.THREAD);
    g.news.push(line ?? copy.NEW_THREAD);
  }
}

export function newGame(seed: number): Game {
  const g: Game = {
    rng: seed | 0,
    nextId: 1,
    turn: 0,
    energy: MAX_ENERGY,
    player: { x: 1, y: 3 },
    kevin: { pos: { x: 5, y: 3 }, status: 'peer', load: 0, clock: 0, says: '' },
    problems: [],
    leaving: [],
    inProd: [],
    stats: {
      launched: 0,
      launchedSize: 0,
      reassigned: 0,
      fixed: 0,
      merged: 0,
      attended: 0,
      replied: 0,
      quiet: 0,
      kevinLeft: 0,
    },
    news: [copy.WELCOME, copy.FIRST_HINT],
    newsTurn: 0,
    cost: 0,
    costBy: '',
    hits: 0,
    slides: 0,
    taught: [],
    titles: [copy.FIRST_BUG],
    phase: 'floor',
    burnedOut: false,
  };
  addProblem(g, 'bug', { x: 2, y: 3 }, 1, copy.FIRST_BUG);
  return g;
}

/** Touching a thread in any way makes it longer. Only silence kills it. */
function touchThread(g: Game, thread: Problem, line: copy.Line) {
  const threads = g.problems.filter((it) => it.kind === 'thread');
  for (const it of threads) it.age = 0;
  if (threads.length < MAX_THREADS) {
    const near = (Object.values(STEP) as Pos[])
      .map((d) => add(thread.pos, d))
      .filter((p) => free(g, p));
    if (near.length > 0) addProblem(g, 'thread', pick(g, near), 1, copy.THREAD);
  }
  g.news.push(line);
}

function giveToKevin(g: Game, problem: Problem, from: Pos) {
  const { kevin } = g;
  if (kevin.status === 'manager') {
    problem.pos = from;
    kevin.says = copy.KEVIN_BOUNCE_SAYS;
    g.news.push(copy.KEVIN_BOUNCE);
    return;
  }
  remove(g, problem, kevin.pos);
  g.stats.reassigned++;
  if (kevin.load === 0) kevin.clock = 0;
  kevin.load++;
  if (kevin.load <= KEVIN_CAPACITY) {
    kevin.says = copy.KEVIN_LOADED;
    g.news.push(problem.kind === 'sync' ? copy.KEVIN_ATTENDS : copy.REASSIGNED);
    return;
  }
  // One too many. Everything he was holding comes back as one thing.
  g.stats.kevinLeft++;
  kevin.status = 'leave';
  kevin.clock = 0;
  kevin.load = 0;
  kevin.says = '';
  addProblem(g, 'bug', { ...kevin.pos }, 3, copy.MERGED_TITLE);
  g.news.push(copy.KEVIN_LEAVES);
}

function fix(g: Game, problem: Problem) {
  if (problem.kind === 'sync') {
    spend(g, 1, 'a meeting');
    g.stats.attended++;
    remove(g, problem);
    if (problem.size === 1) {
      g.news.push(copy.FOLLOW_UP_DONE);
      return;
    }
    const near = freeCells(g).sort(
      (a, b) => distance(a, problem.pos) - distance(b, problem.pos)
    );
    for (const pos of near.slice(0, 2))
      addProblem(g, 'sync', pos, 1, copy.FOLLOW_UP);
    g.news.push(copy.SYNC_SPLITS);
    return;
  }
  spend(g, problem.size, `fixing "${problem.title}"`);
  g.stats.fixed++;
  remove(g, problem);
  g.news.push(copy.fixed(problem.size));
}

function shove(g: Game, problem: Problem, dir: Dir) {
  const step = STEP[dir];
  const from = problem.pos;
  let at = from;
  problem.stunned = true;
  for (;;) {
    const next = add(at, step);
    if (same(next, PROD)) {
      remove(g, problem, PROD);
      g.stats.launched++;
      g.stats.launchedSize += problem.size;
      g.inProd.push({ due: g.turn + LAUNCH_RETURNS_AFTER, problem });
      g.news.push(
        problem.kind === 'sync'
          ? copy.SYNC_LAUNCHED
          : copy.launched(g.stats.launched)
      );
      return;
    }
    if (kevinAt(g, next)) {
      giveToKevin(g, problem, from);
      return;
    }
    const other = problemAt(g, next);
    if (other?.kind === 'thread') {
      problem.pos = at;
      touchThread(g, other, copy.THREAD_HIT);
      return;
    }
    if (other?.kind === 'bug' && problem.kind === 'bug') {
      remove(g, problem, next);
      other.size = Math.min(3, other.size + problem.size);
      other.age = 0;
      other.stunned = true;
      g.stats.merged++;
      g.news.push(copy.DUPLICATE);
      return;
    }
    if (other || !inside(next)) {
      if (same(at, from) && !other) fix(g, problem);
      else {
        problem.pos = at;
        const wall = problem.kind === 'sync' ? copy.WALL_SYNC : copy.WALL_BUG;
        if (same(at, from)) g.news.push(copy.BLOCKED);
        else if (!other && teach(g, `wall-${problem.kind}`)) g.news.push(wall);
        else g.news.push(copy.slid(g.slides++));
      }
      return;
    }
    at = next;
  }
}

function moveToward(g: Game, from: Pos, target: Pos): Pos {
  const dx = Math.sign(target.x - from.x);
  const dy = Math.sign(target.y - from.y);
  const alongX = { x: from.x + dx, y: from.y };
  const alongY = { x: from.x, y: from.y + dy };
  const wide = Math.abs(target.x - from.x) >= Math.abs(target.y - from.y);
  const tries = wide ? [alongX, alongY] : [alongY, alongX];
  return tries.find((p) => !same(p, from) && free(g, p)) ?? from;
}

function kevinTurn(g: Game) {
  const { kevin } = g;
  kevin.clock++;
  if (kevin.status === 'leave') {
    if (kevin.clock < LEAVE_LENGTH) return;
    const cells = freeCells(g).filter((p) => distance(p, g.player) >= 2);
    if (cells.length === 0) return;
    kevin.pos = pick(g, cells);
    kevin.status = 'manager';
    kevin.clock = 0;
    kevin.says = copy.KEVIN_MANAGER_SAYS;
    g.news.push(copy.KEVIN_PROMOTED);
    return;
  }
  if (kevin.status === 'manager') {
    if (kevin.clock % MANAGER_SYNC_EVERY === 0)
      arrive(g, 'sync', copy.KEVIN_SYNC);
    // He checks in, which mostly means standing where you were about to go.
    if (kevin.clock % 2 === 0 && distance(kevin.pos, g.player) > 1) {
      kevin.pos = moveToward(g, kevin.pos, g.player);
    }
    return;
  }
  if (kevin.load > 0) {
    if (kevin.clock >= KEVIN_WORKS_EVERY) {
      kevin.clock = 0;
      kevin.load--;
      kevin.says = '';
      g.news.push(copy.KEVIN_CLOSED_ONE);
    }
  } else if (
    g.turn > 6 &&
    kevin.clock % 2 === 0 &&
    distance(kevin.pos, g.player) > 2
  ) {
    // With nothing to do, he drifts over to see if you need anything.
    kevin.pos = moveToward(g, kevin.pos, g.player);
  }
}

function problemsTurn(g: Game) {
  for (const problem of [...g.problems]) {
    problem.age++;
    if (problem.kind === 'thread') {
      if (problem.age >= THREAD_DIES_AFTER) {
        remove(g, problem);
        if (!g.problems.some((it) => it.kind === 'thread'))
          g.news.push(copy.THREAD_DIED);
      }
      continue;
    }
    if (
      problem.kind === 'bug' &&
      problem.size < 3 &&
      problem.age >= GROW_EVERY
    ) {
      problem.age = 0;
      problem.size++;
      g.news.push(copy.grew(problem.size));
    }
    if (problem.stunned) {
      problem.stunned = false;
      continue;
    }
    if (distance(problem.pos, g.player) === 1) {
      const cost = problem.kind === 'bug' ? problem.size : 1;
      spend(
        g,
        cost,
        problem.kind === 'sync' ? 'a meeting' : `"${problem.title}"`
      );
      problem.stunned = true;
      g.news.push(copy.hit(problem, g.hits++));
    } else {
      problem.pos = moveToward(g, problem.pos, g.player);
    }
  }
}

function returnsFromProd(g: Game) {
  for (const launch of g.inProd.filter((it) => it.due <= g.turn)) {
    const door = freeCells(g).sort(
      (a, b) => distance(a, PROD) - distance(b, PROD)
    )[0];
    if (!door) continue;
    g.inProd = g.inProd.filter((it) => it !== launch);
    const { kind, size, title } = launch.problem;
    if (kind === 'sync') {
      addProblem(g, 'sync', door, 2, copy.SYNC);
      g.news.push(copy.SYNC_RECURS);
    } else {
      addProblem(g, 'bug', door, Math.min(3, size + 1), title);
      g.news.push(copy.LAUNCH_RETURNS);
    }
  }
}

/** Plays one turn. Walking into a wall or Prod waits. Returns the same object once the floor is over. */
export function play(before: Game, dir: Dir): Game {
  if (before.phase !== 'floor') return before;
  const target = add(before.player, STEP[dir]);

  const g = structuredClone(before);
  g.news = [];
  g.leaving = [];
  g.cost = 0;
  g.kevin.says = '';
  g.turn++;

  const problem = problemAt(g, target);
  if (!inside(target) || same(target, PROD)) {
    g.stats.quiet++;
    g.news.push(copy.PAUSED);
  } else if (problem?.kind === 'thread') {
    g.stats.replied++;
    touchThread(g, problem, copy.REPLIED_ALL);
  } else if (problem) {
    shove(g, problem, dir);
  } else {
    g.stats.quiet++;
    if (!kevinAt(g, target)) g.player = target;
    else if (g.kevin.status === 'manager') g.news.push(copy.CHAT_MANAGER);
    else {
      // A peer swaps places with you, so he can never be what traps you.
      g.kevin.pos = g.player;
      g.player = target;
      g.news.push(copy.CHAT_PEER);
    }
  }

  if (g.energy > 0) problemsTurn(g);
  if (g.energy > 0) {
    kevinTurn(g);
    returnsFromProd(g);
    const staged = OPENING[g.turn];
    if (staged) arrive(g, staged);
    else if (g.turn > 16 && g.turn % SPAWN_EVERY === 0 && g.turn < DEADLINE) {
      arrive(g, pick(g, ['bug', 'bug', 'sync', 'thread'] as const));
    }
  }

  if (g.energy <= 0) {
    g.energy = 0;
    g.burnedOut = true;
    g.phase = 'packet';
  } else if (g.turn >= DEADLINE) {
    g.phase = 'packet';
  }
  if (g.turn === 1) g.news.push(copy.GOAL);
  if (g.news.length === 0) {
    // Nothing happened. Keep the old lines, still dated, so nobody reads them as new.
    g.news = before.news;
    return g;
  }
  g.newsTurn = g.turn;
  g.news.sort((a, b) => (b.rank ?? 1) - (a.rank ?? 1));
  // Out of office, he sends one auto-reply and then nothing.
  if (before.kevin.status === 'leave' && g.kevin.status === 'leave') {
    g.news = g.news.map(({ text, rank }) => ({ text, rank }));
  }
  return g;
}
