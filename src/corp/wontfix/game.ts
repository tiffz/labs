/**
 * Won't Fix: one office floor. Pure rules, no React.
 *
 * One verb: walk into a problem and it slides until something stops it. Get it out of your sight and
 * it is someone else's, for a while. It comes back bigger. Find 3 people to approve you, then leave.
 */
import * as copy from './copy';
import {
  at,
  buildFloor,
  cellAt,
  distances,
  type Floor,
  HEIGHT,
  inside,
  isOpen,
  type Pos,
  propOn,
  type Room,
  roomAt,
  roomCells,
  sight,
  STEPS,
  WIDTH,
} from './floor';
import { pick, shuffle } from './random';

export type { Pos } from './floor';
export const MAX_ENERGY = 14;
export const APPROVALS_NEEDED = 3;
/** Floors in a run. Every one of them is Floor 1. */
export const FLOORS = 5;
const COFFEE = 4;
const APPROVAL_ENERGY = 1;
const LIFT_ENERGY = 5;
const GROW_EVERY = 20;
/** Turns out of sight before a problem forgets you. */
const GIVES_UP_AFTER = 5;
/** A head start on forgetting, for problems that already know your name. */
const DETERMINED = -60;
const RETURNS_AFTER = 28;
const THREAD_DIES_AFTER = 7;
const MAX_THREADS = 8;
const SPAWN_EVERY = 40;
const LEAVE_LENGTH = 12;
/** Turns between new pieces of feedback on the way to the elevator. */
const FEEDBACK_EVERY = 26;
/** Turns Kevin needs for a bug, a P1, and an outage. */
const KEVIN_NEEDS = [6, 14, 26];
const MANAGER_SYNC_EVERY = 20;
const MAX_PROBLEMS = 11;
const NOTICE = 7;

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

const same = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;
export const distance = (a: Pos, b: Pos) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const add = (a: Pos, b: Pos): Pos => ({ x: a.x + b.x, y: a.y + b.y });
export const sees = (g: Game, p: Pos) => g.visible[at(p.x, p.y)] === 1;
const has = (g: Game, perk: PerkKind) => g.perks.includes(perk);
const mark = (g: Game, stamp: Stamp, pos: Pos, amount?: number) => {
  g.events.push({ stamp, pos: { ...pos }, amount });
};
export const maxEnergy = (g: Pick<Game, 'perks'>) =>
  MAX_ENERGY + (g.perks.includes('desk') ? 4 : 0);
export const approved = (g: Game) =>
  g.approvers.filter((it) => it.approved).length;

const problemAt = (g: Game, p: Pos) => g.problems.find((it) => same(it.pos, p));
const approverAt = (g: Game, p: Pos) =>
  g.approvers.find((it) => same(it.pos, p));
const kevinAt = (g: Game, p: Pos) =>
  g.kevin.status !== 'leave' && same(g.kevin.pos, p);
const free = (g: Game, p: Pos) =>
  isOpen(g.floor, p.x, p.y) &&
  !same(p, g.player) &&
  !kevinAt(g, p) &&
  !problemAt(g, p) &&
  !approverAt(g, p);
const roomOf = (g: Game, kind: Room['kind']) =>
  g.floor.rooms.find((r) => r.kind === kind);

function freeIn(g: Game, room: Room | undefined): Pos | undefined {
  const cells = room
    ? roomCells(g.floor, room).filter(
        (p) => free(g, p) && !g.items.some((it) => same(it.pos, p))
      )
    : [];
  return cells.length > 0 ? pick(g, cells) : undefined;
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
function newTitle(g: Game): string {
  if (copy.BUG_TITLES.every((it) => g.titles.includes(it))) g.titles = [];
  const title = pick(
    g,
    copy.BUG_TITLES.filter((it) => !g.titles.includes(it))
  );
  g.titles.push(title);
  return title;
}
const remove = (g: Game, problem: Problem) => {
  g.problems = g.problems.filter((it) => it.id !== problem.id);
};
const say = (g: Game, line: copy.Line) => {
  g.news.push(line);
};
function spend(g: Game, cost: number, by: string) {
  g.energy = Math.max(0, g.energy - cost);
  g.cost += cost;
  g.costBy = by;
}
const rest = (g: Game, energy: number) => {
  const before = g.energy;
  g.energy = Math.min(maxEnergy(g), g.energy + energy);
  if (g.energy > before) mark(g, 'energy', g.player, g.energy - before);
};
function teach(g: Game, hint: string): boolean {
  if (g.taught.includes(hint)) return false;
  g.taught.push(hint);
  return true;
}

function look(g: Game) {
  g.visible = sight(g.floor, g.player);
  g.visible.forEach((v, i) => {
    if (v) g.seen[i] = 1;
  });
}

const FIRST_WANT: Record<ApproverKind, Want[]> = {
  design: ['clean'],
  legal: ['meeting'],
  data: ['doc'],
  oncall: ['prod'],
  dave: [],
};
const APPROVER_ROOM: Record<ApproverKind, Room['kind']> = {
  design: 'platform',
  legal: 'lobby',
  data: 'kitchen',
  oncall: 'meeting',
  dave: 'storage',
};

/** People do not move, so nobody may stand where they would cut part of the floor off. */
function leavesFloorWhole(g: Game, spot: Pos): boolean {
  // The elevator opens onto one spot, and somebody standing on it would shut it for good.
  if (propOn(g.floor, { x: spot.x, y: spot.y - 1 })?.kind === 'lift')
    return false;
  const taken = new Set(
    [...g.approvers.map((it) => it.pos), spot].map((p) => at(p.x, p.y))
  );
  const { floor } = g;
  const map = distances(floor, floor.start, (i) => taken.has(i));
  return map.every(
    (d, i) =>
      d !== 9999 ||
      taken.has(i) ||
      !isOpen(floor, i % WIDTH, Math.floor(i / WIDTH))
  );
}

/** Where to go next: whoever has not approved, what they asked for, or the elevator. */
export function goal(g: Game): Pos | undefined {
  const { floor } = g;
  if (approved(g) >= APPROVALS_NEEDED)
    return floor.props.find((it) => it.kind === 'lift');
  const map = distances(floor, g.player);
  const near = (list: readonly { pos: Pos }[]) =>
    [...list]
      .map((it) => it.pos)
      .sort((a, b) => map[at(a.x, a.y)] - map[at(b.x, b.y)])[0];
  const wants = g.approvers
    .filter((it) => !it.approved)
    .map((who) => {
      const troubleIn = (room: Room | undefined) =>
        near(
          g.problems.filter(
            (it) => it.kind === 'bug' && room && roomAt(floor, it.pos) === room
          )
        );
      if (!who.met) return who.pos;
      const [want] = who.wants;
      if (want === 'clean') return troubleIn(roomAt(floor, who.pos)) ?? who.pos;
      if (want === 'prod') return troubleIn(roomOf(g, 'prod')) ?? who.pos;
      if (want === 'meeting') {
        // Go and get one. Once it is after you, it comes along by itself.
        const syncs = g.problems.filter((it) => it.kind === 'sync');
        const following = syncs.some(
          (it) => it.awake && distance(it.pos, g.player) <= 9
        );
        return following ? who.pos : (near(syncs) ?? who.pos);
      }
      if (want === 'doc' && g.docs.length === 0)
        return near(g.items.filter((it) => it.kind === 'doc')) ?? who.pos;
      return who.pos;
    });
  return near(wants.map((pos) => ({ pos })));
}
/** The cells between you and there, in order. */
export function wayTo(g: Game, to: Pos): Pos[] {
  const map = distances(g.floor, g.player);
  const way: Pos[] = [];
  let spot = to;
  while (!same(spot, g.player)) {
    const next = STEPS.map((s) => add(spot, s)).sort(
      (a, b) => map[at(a.x, a.y)] - map[at(b.x, b.y)]
    )[0];
    if (map[at(next.x, next.y)] === 9999 || way.length > 400) return [];
    way.unshift(next);
    spot = next;
  }
  return way.slice(1);
}

const takesMeeting = (who: Approver, problem: Problem) =>
  !who.approved && who.wants[0] === 'meeting' && problem.kind === 'sync';

/** What a shove would do, without doing it: where the thing stops, and the energy it costs if it cannot move. */
export function preview(
  g: Game,
  problem: Problem,
  dir: Dir
): { to: Pos; cost: number } | null {
  if (problem.kind === 'thread') return null;
  if (!moves(g, problem, dir))
    return { to: problem.pos, cost: fixCost(g, problem) };
  let to = problem.pos;
  for (;;) {
    const next = add(to, STEP[dir]);
    if (takes(g, next, problem)) return { to: next, cost: 0 };
    if (
      !isOpen(g.floor, next.x, next.y) ||
      approverAt(g, next) ||
      problemAt(g, next)
    )
      return { to: same(to, problem.pos) ? next : to, cost: 0 };
    to = next;
  }
}
/** Whether something at this spot would take the problem in: a person, an email, or more of the same. */
const takes = (g: Game, p: Pos, problem: Problem) => {
  const who = approverAt(g, p);
  const other = problemAt(g, p);
  return (
    kevinAt(g, p) ||
    other?.kind === problem.kind ||
    other?.kind === 'thread' ||
    (who !== undefined &&
      ((who.approved && !who.busy) || takesMeeting(who, problem)))
  );
};
/** Whether a shove would budge it, along with everything lined up behind it. */
const moves = (g: Game, problem: Problem, dir: Dir): boolean => {
  const next = add(problem.pos, STEP[dir]);
  if (takes(g, next, problem)) return true;
  if (!isOpen(g.floor, next.x, next.y) || approverAt(g, next)) return false;
  const other = problemAt(g, next);
  return !other || moves(g, other, dir);
};
const fixCost = (g: Game, problem: Problem) => {
  if (problem.kind === 'sync') return 1;
  if (has(g, 'ai')) return 0;
  return Math.max(1, problem.size - (has(g, 'keyboard') ? 1 : 0));
};

/** You pressed the button in the corner. It is a real button. This is not a turn. */
export function pressTheButton(before: Game): Game {
  return {
    ...before,
    news: [copy.pressed(before.chats)],
    newsTurn: before.turn,
    chats: before.chats + 1,
    events: [],
  };
}

/** Fills a new floor. Each trip up the elevator adds a problem. */
function populate(g: Game) {
  const { floor } = g;
  const { start } = floor;
  const steps = distances(floor, start);
  const stepsTo = (r: Room) =>
    Math.min(...roomCells(floor, r).map((p) => steps[at(p.x, p.y)]));
  const lives = floor.rooms.map((r) => r.kind);
  let kinds: ApproverKind[];
  let wants: Want[][];
  if (g.reorgs === 0) {
    // Every way out of your first room leads to somebody who can say yes.
    const inside = { platform: 'design', kitchen: 'data' } as const;
    const sure: ApproverKind[] = floor.rooms
      .filter((r) => r.kind === 'platform' || r.kind === 'kitchen')
      .sort((a, b) => stepsTo(a) - stepsTo(b))
      .filter((r, i) => i === 0 || floor.nextDoor.includes(r.kind))
      .map((r) => inside[r.kind as keyof typeof inside]);
    kinds = [
      ...sure,
      ...(['design', 'legal', 'data'] as const).filter(
        (it) => !sure.includes(it)
      ),
    ].slice(0, APPROVALS_NEEDED - 1);
    kinds.push('dave');
    wants = kinds.map((kind) => FIRST_WANT[kind]);
  } else {
    // After a reorg anybody can want anything.
    kinds = shuffle(g, Object.keys(APPROVER_ROOM) as ApproverKind[])
      .filter((kind) => lives.includes(APPROVER_ROOM[kind]))
      .slice(0, APPROVALS_NEEDED);
    const all: Want[][] = [['clean'], ['meeting'], ['doc']];
    // Somebody still says yes for nothing on the second floor. After that, everyone has notes.
    if (g.reorgs === 1 || !lives.includes('prod')) all.push([]);
    if (lives.includes('prod')) all.push(['prod']);
    wants = shuffle(g, all).slice(0, APPROVALS_NEEDED);
    // Higher up, somebody always has one more thing.
    if (g.reorgs > 1) {
      const first = wants.find((it) => it.length > 0) as Want[];
      first.push(first[0] === 'doc' ? 'meeting' : 'doc');
    }
  }
  if (g.reorgs === 0) {
    // Your first bug sits between you and Kevin, so every run can open on that joke.
    const first = addProblem(
      g,
      'bug',
      { x: start.x + 2, y: start.y },
      1,
      copy.FIRST_BUG
    );
    Object.assign(first, { awake: true, stunned: 0 });
    g.titles.push(copy.FIRST_BUG);
  } else {
    // Later floors start with whatever the reorg left on your desk.
    const team = roomOf(g, 'team');
    g.kevin.pos = freeIn(g, team) ?? g.kevin.pos;
    const mess = shuffle(g, ['bug', 'sync', 'bug'] as const).slice(
      0,
      g.reorgs > 2 ? 2 : 1
    );
    for (const kind of mess) {
      const pos = freeIn(g, team);
      if (pos)
        addProblem(
          g,
          kind,
          pos,
          kind === 'sync' ? 2 : 1,
          kind === 'sync' ? copy.SYNC : newTitle(g)
        );
    }
  }
  for (const [i, kind] of kinds.entries()) {
    const room = roomOf(g, APPROVER_ROOM[kind]);
    const spots = shuffle(
      g,
      room ? roomCells(floor, room).filter((p) => free(g, p)) : []
    );
    const pos = spots.find((p) => leavesFloorWhole(g, p));
    if (!pos) throw new Error(`No space for ${kind}`);
    g.approvers.push({
      kind,
      pos,
      approved: false,
      // By now you know how to read the signs, so you can plan.
      met: g.reorgs > 0,
      busy: false,
      wants: wants[i],
    });
  }
  // It helps to know someone. You still have to go and find them.
  if (has(g, 'cousin')) {
    const most = [...g.approvers].sort(
      (a, b) => b.wants.length - a.wants.length
    )[0];
    most.wants = [];
  }
  const put = (
    room: Room | undefined,
    kind: ProblemKind,
    size: number,
    title: string
  ) => {
    const pos = freeIn(g, room);
    if (pos) addProblem(g, kind, pos, size, title);
  };
  put(roomOf(g, 'meeting'), 'sync', 2, copy.SYNC);
  put(roomOf(g, 'meeting'), 'sync', 2, copy.SYNC);
  put(roomOf(g, 'kitchen'), 'thread', 1, copy.THREAD);
  put(roomOf(g, 'kitchen'), 'thread', 1, copy.THREAD);
  put(roomOf(g, 'prod'), 'bug', 3, newTitle(g));
  put(roomOf(g, 'platform'), 'bug', 1, newTitle(g));
  const away = floor.rooms.filter((r) => r.kind !== 'team');
  for (let i = 0; i < 1 + g.reorgs; i++)
    put(pick(g, away), 'bug', 1, newTitle(g));
  const item = (kind: Item['kind'], room: Room | undefined) => {
    const pos = freeIn(g, room);
    if (pos) g.items.push({ id: g.nextId++, kind, pos });
  };
  item('coffee', roomOf(g, 'kitchen'));
  item('coffee', roomOf(g, 'storage'));
  item('coffee', pick(g, away));
  if (wants.some((it) => it.includes('doc'))) {
    // Lying around your own team, so you have it before anyone asks.
    item(
      'doc',
      roomOf(g, g.reorgs === 0 && kinds[0] === 'data' ? 'team' : 'storage')
    );
    item('doc', roomOf(g, 'prod') ?? roomOf(g, 'lobby'));
  }
}

function enterFloor(g: Game) {
  g.floor = buildFloor(g, g.reorgs < 2 ? 6 : 7);
  g.player = { ...g.floor.start };
  g.facing = 1;
  g.kevin = {
    pos: { x: g.floor.start.x + 4, y: g.floor.start.y },
    status: 'peer',
    load: 0,
    clock: 0,
    warned: false,
    needs: 0,
  };
  g.approvers = [];
  g.problems = [];
  g.items = [];
  g.seen = new Uint8Array(WIDTH * HEIGHT);
  g.entered = [g.floor.rooms.findIndex((r) => r.kind === 'team')];
  g.phase = 'floor';
  populate(g);
  look(g);
}

export function newGame(seed: number): Game {
  const g: Game = {
    rng: seed | 0,
    nextId: 1,
    floor: undefined as unknown as Floor,
    reorgs: 0,
    turn: 0,
    energy: MAX_ENERGY,
    player: { x: 0, y: 0 },
    facing: 1,
    kevin: {
      pos: { x: 0, y: 0 },
      status: 'peer',
      load: 0,
      clock: 0,
      warned: false,
      needs: 0,
    },
    approvers: [],
    problems: [],
    items: [],
    docs: [],
    visible: new Uint8Array(),
    seen: new Uint8Array(),
    entered: [],
    stats: { passedOn: 0, fixed: 0, attended: 0, reassigned: 0, coffees: 0 },
    news: [copy.TASKS[0].line],
    newsTurn: 0,
    cost: 0,
    costBy: '',
    hits: 0,
    slides: 0,
    bumps: 0,
    chats: 0,
    approvedTurn: -9,
    taught: [],
    titles: [],
    alarm: false,
    phase: 'floor',
    events: [],
    perks: [],
    offer: [],
    usedPto: false,
  };
  enterFloor(g);
  return g;
}

/** Up you go. The new floor is the same floor, after a reorg. */
export function rideLift(before: Game, perk?: PerkKind): Game {
  if (before.phase !== 'lift') return before;
  const g = clone(before);
  g.reorgs++;
  if (perk && g.offer.includes(perk)) g.perks.push(perk);
  g.offer = [];
  rest(g, LIFT_ENERGY);
  enterFloor(g);
  g.events = [];
  g.news = [copy.TASKS[g.reorgs].line];
  g.newsTurn = g.turn;
  return g;
}

/** The floor plan never changes during play, so turns share it. */
function clone(before: Game): Game {
  const { floor, ...state } = before;
  return { ...structuredClone(state), floor };
}

function touchThread(g: Game, thread: Problem, line: copy.Line) {
  const threads = g.problems.filter((it) => it.kind === 'thread');
  for (const it of threads) it.age = 0;
  if (has(g, 'filters')) {
    remove(g, thread);
    mark(g, 'muted', thread.pos);
    return say(g, copy.FILTERED);
  }
  mark(g, 'replied', thread.pos);
  const near = shuffle(
    g,
    STEPS.map((s) => add(thread.pos, s)).filter((p) => free(g, p))
  );
  for (const p of near.slice(0, Math.min(2, MAX_THREADS - threads.length)))
    addProblem(g, 'thread', p, 1, copy.THREAD).awake = true;
  say(g, line);
}

/** Returns false if he handed it straight back. */
function giveToKevin(g: Game, problem: Problem): boolean {
  const { kevin } = g;
  if (kevin.status === 'manager') {
    say(g, copy.KEVIN_BOUNCE);
    mark(g, 'bounced', kevin.pos);
    return false;
  }
  if (kevin.load < (has(g, 'delegation') ? 2 : 1)) {
    g.stats.reassigned++;
    remove(g, problem);
    kevin.load++;
    if (kevin.load === 1) kevin.clock = 0;
    kevin.needs = Math.max(
      kevin.load > 1 ? kevin.needs : 0,
      problem.kind === 'sync' ? 8 : KEVIN_NEEDS[problem.size - 1]
    );
    mark(g, 'reassigned', kevin.pos);
    say(
      g,
      problem.kind === 'sync'
        ? copy.KEVIN_ATTENDS
        : copy.reassigned(g.stats.reassigned)
    );
    return true;
  }
  if (!kevin.warned) {
    // He is full, and he tells you so. Once.
    kevin.warned = true;
    mark(g, 'bounced', kevin.pos);
    say(g, copy.KEVIN_FULL);
    return false;
  }
  g.stats.reassigned++;
  remove(g, problem);
  kevin.status = 'leave';
  kevin.clock = 0;
  kevin.load = 0;
  addProblem(g, 'bug', { ...kevin.pos }, 3, copy.MERGED_TITLE).awake = true;
  say(g, copy.KEVIN_LEAVES);
  mark(g, 'left', kevin.pos);
  return true;
}

function fix(g: Game, problem: Problem) {
  remove(g, problem);
  if (problem.kind === 'sync') {
    spend(g, 1, 'a meeting');
    g.stats.attended++;
    mark(g, 'attended', problem.pos);
    if (problem.size === 1) return say(g, copy.FOLLOW_UP_DONE);
    const around = [
      problem.pos,
      ...STEPS.map((s) => add(problem.pos, s)),
    ].filter((p) => free(g, p));
    for (const p of around.slice(0, 2))
      addProblem(g, 'sync', p, 1, copy.FOLLOW_UP).awake = true;
    return say(g, copy.syncSplits(g.stats.attended));
  }
  spend(g, fixCost(g, problem), `fixing "${problem.title}"`);
  g.stats.fixed++;
  mark(g, 'fixed', problem.pos);
  // The AI fixes it for free. Every second time, it also helps.
  if (
    has(g, 'ai') &&
    g.stats.fixed % 2 === 0 &&
    g.problems.length < MAX_PROBLEMS
  ) {
    addProblem(
      g,
      'bug',
      problem.pos,
      Math.min(3, problem.size),
      newTitle(g)
    ).awake = true;
    return say(g, copy.AI_HELPED);
  }
  say(g, copy.fixed(problem.size));
}

function approve(g: Game, who: Approver, had?: Want) {
  who.approved = true;
  who.met = true;
  g.approvedTurn = g.turn;
  rest(g, APPROVAL_ENERGY);
  mark(g, 'approved', who.pos);
  say(g, copy.approvedBy(who.kind, approved(g), g.reorgs, had));
  if (approved(g) < APPROVALS_NEEDED) return;
  // Word gets out. The way to the elevator lights up, and everyone has feedback.
  for (const it of g.problems) {
    if (it.kind === 'thread') continue;
    Object.assign(it, { awake: true, lost: DETERMINED, due: null });
    it.stunned = Math.max(it.stunned, 2);
  }
  const { cells } = g.floor;
  const lift = goal(g);
  const way = lift ? wayTo(g, lift) : [];
  for (const p of way)
    for (let y = p.y - 1; y <= p.y + 1; y++)
      for (let x = p.x - 1; x <= p.x + 1; x++)
        if (at(x, y) in cells) g.seen[at(x, y)] = 1;
  // It arrives ahead of you, not behind you. Never within 4 steps, so you see it coming.
  const count = Math.min(5, 1 + g.reorgs);
  for (let i = 0; i < count; i++) {
    const p = way[Math.floor(5 + ((way.length - 7) * (i + 1)) / (count + 1))];
    if (!p || !free(g, p)) continue;
    const bug = i % 3 === 2;
    Object.assign(
      addProblem(
        g,
        bug ? 'bug' : 'sync',
        p,
        // Small, so attending one never fills a narrow hall with two more.
        bug ? 2 : 1,
        bug ? newTitle(g) : copy.FEEDBACK
      ),
      { awake: true, lost: DETERMINED }
    );
  }
}

function shove(g: Game, problem: Problem, dir: Dir) {
  // You never pay for something you did not touch, so only the first one in line can cost you.
  if (!moves(g, problem, dir)) return fix(g, problem);
  const from = problem.pos;
  let spot = from;
  problem.stunned = 2;
  problem.ready = false;
  problem.awake = true;
  problem.lost = 0;
  if (has(g, 'roadmap')) problem.stunned = 5;
  for (;;) {
    const next = add(spot, STEP[dir]);
    if (kevinAt(g, next)) {
      if (!giveToKevin(g, problem)) problem.pos = spot;
      return;
    }
    const other = problemAt(g, next);
    if (other?.kind === 'thread') {
      problem.pos = spot;
      touchThread(g, other, copy.THREAD_HIT);
      return;
    }
    if (other && other.kind === problem.kind) {
      merge(g, problem, other);
      mark(g, 'duplicate', other.pos);
      say(g, problem.kind === 'sync' ? copy.SYNCS_MERGE : copy.DUPLICATE);
      return;
    }
    const who = approverAt(g, next);
    if (who && takesMeeting(who, problem)) {
      remove(g, problem);
      return satisfy(g, who);
    }
    if (other) {
      // It stops, and knocks the other one along.
      problem.pos = spot;
      if (moves(g, other, dir)) return shove(g, other, dir);
      return say(g, copy.slid(g.slides++));
    }
    if (who?.approved && !who.busy) {
      who.busy = true;
      remove(g, problem);
      g.stats.reassigned++;
      mark(g, 'reassigned', who.pos);
      return say(g, copy.takenBy(who.kind));
    }
    const wall = !isOpen(g.floor, next.x, next.y);
    if (wall || who) {
      problem.pos = spot;
      if (!sees(g, spot)) {
        problem.awake = false;
        problem.due = g.turn + RETURNS_AFTER;
        g.stats.passedOn++;
        // Stamped at the edge of what you can see, because it is past that now.
        let edge = from;
        while (sees(g, add(edge, STEP[dir]))) edge = add(edge, STEP[dir]);
        mark(
          g,
          roomAt(g.floor, spot)?.kind === 'prod' ? 'launched' : 'wontfix',
          edge
        );
        say(g, copy.passedOn(roomAt(g.floor, spot)?.kind, g.stats.passedOn));
        return;
      }
      mark(g, wall ? 'wall' : 'later', spot);
      if (wall && teach(g, `wall-${problem.kind}`))
        say(g, problem.kind === 'sync' ? copy.WALL_SYNC : copy.WALL_BUG);
      else say(g, copy.slid(g.slides++));
      return;
    }
    spot = next;
  }
}

/** Each approver wants one thing, and it is always something a shove or a walk can get. */
function talk(g: Game, who: Approver) {
  if (who.approved) {
    if (g.turn - g.approvedTurn > 3)
      say(g, copy.alreadyApproved(who.kind, g.chats++));
    return;
  }
  const [want] = who.wants;
  const room = roomAt(g.floor, who.pos);
  // Emails are not broken, they are just there.
  const troubleIn = (r: Room | undefined, kind?: ProblemKind) =>
    g.problems.some(
      (it) =>
        r &&
        roomAt(g.floor, it.pos) === r &&
        (kind ? it.kind === kind : it.kind === 'bug')
    );
  if (!want) return approve(g, who);
  if (want === 'clean' && !troubleIn(room)) return satisfy(g, who);
  if (want === 'prod' && !troubleIn(roomOf(g, 'prod'))) return satisfy(g, who);
  // Bring a meeting into the room with you. Or shove it at them.
  if (want === 'meeting' && troubleIn(room, 'sync')) return satisfy(g, who);
  if (want === 'doc' && g.docs.length > 0) {
    g.docs.pop();
    return satisfy(g, who);
  }
  if (want === 'meeting' && !g.problems.some((it) => it.kind === 'sync')) {
    const pos = freeIn(g, room);
    if (pos) addProblem(g, 'sync', pos, 2, copy.SYNC).awake = true;
  }
  if (want === 'doc' && !g.items.some((it) => it.kind === 'doc')) {
    const pos = freeIn(g, roomOf(g, 'storage'));
    if (pos) g.items.push({ id: g.nextId++, kind: 'doc', pos });
  }
  who.met = true;
  say(g, copy.asks(who.kind, want));
}

/** They got what they asked for. Now, one more thing. */
function satisfy(g: Game, who: Approver) {
  const [had] = who.wants;
  who.wants = who.wants.slice(1);
  if (who.wants.length === 0) return approve(g, who, had);
  who.met = true;
  mark(g, 'more', who.pos);
  say(g, copy.oneMoreThing(who.kind, who.wants[0]));
}

function stepToward(g: Game, from: Pos, map: Uint16Array): Pos {
  const here = map[at(from.x, from.y)];
  const next = STEPS.map((s) => add(from, s)).filter(
    (p) => map[at(p.x, p.y)] < here && free(g, p)
  );
  return next.length > 0 ? next[0] : from;
}

function kevinTurn(g: Game, map: Uint16Array) {
  const { kevin } = g;
  kevin.clock++;
  if (kevin.status === 'leave') {
    if (kevin.clock < LEAVE_LENGTH) return;
    const near = [...map.keys()].filter(
      (i) =>
        map[i] >= 2 &&
        map[i] <= 6 &&
        free(g, { x: i % WIDTH, y: Math.floor(i / WIDTH) })
    );
    if (near.length === 0) return;
    const i = pick(g, near);
    g.kevin = {
      pos: { x: i % WIDTH, y: Math.floor(i / WIDTH) },
      status: 'manager',
      load: 0,
      clock: 0,
      warned: false,
      needs: 0,
    };
    return say(g, copy.KEVIN_PROMOTED);
  }
  if (
    kevin.status === 'manager' &&
    kevin.clock % MANAGER_SYNC_EVERY === 0 &&
    g.problems.length < MAX_PROBLEMS
  ) {
    const spots = STEPS.map((s) => add(kevin.pos, s)).filter((p) => free(g, p));
    if (spots.length > 0) {
      addProblem(g, 'sync', pick(g, spots), 2, copy.SYNC).awake = true;
      say(g, copy.KEVIN_SYNC);
    }
  }
  if (kevin.load > 0) {
    // He works where he stands. Then he comes to find you.
    if (kevin.clock >= kevin.needs) {
      kevin.load--;
      kevin.clock = 0;
      kevin.warned = false;
      rest(g, 1);
      say(g, copy.kevinClosed(g.chats++));
      if (sees(g, kevin.pos)) mark(g, 'fixed', kevin.pos);
    }
  } else if (map[at(kevin.pos.x, kevin.pos.y)] > 2)
    kevin.pos = stepToward(g, kevin.pos, map);
}

function meet(g: Game, problem: Problem) {
  if (problem.kind === 'thread' && teach(g, 'thread')) say(g, copy.NEW_THREAD);
  if (problem.kind === 'sync' && teach(g, 'sync')) say(g, copy.NEW_SYNC);
  if (problem.kind === 'bug' && problem.size === 3 && teach(g, 'outage'))
    say(g, copy.NEW_OUTAGE);
}

/** Two of a kind that run into each other become one, so they never queue in a hallway. */
function merge(g: Game, from: Problem, into: Problem) {
  remove(g, from);
  into.size = Math.min(into.kind === 'sync' ? 2 : 3, into.size + from.size);
  Object.assign(into, { age: 0, stunned: 2, awake: true, ready: false });
}

function chase(g: Game, problem: Problem, map: Uint16Array) {
  const next = stepToward(g, problem.pos, map);
  if (!same(next, problem.pos)) {
    problem.pos = next;
    return;
  }
  const here = map[at(problem.pos.x, problem.pos.y)];
  const ahead = g.problems.find(
    (it) =>
      it.kind === problem.kind &&
      distance(it.pos, problem.pos) === 1 &&
      map[at(it.pos.x, it.pos.y)] < here
  );
  if (ahead) return merge(g, problem, ahead);
  // A meeting does not wait behind a bug. It gets moved up.
  const bug =
    problem.kind === 'sync' &&
    g.problems.find(
      (it) =>
        it.kind === 'bug' &&
        distance(it.pos, problem.pos) === 1 &&
        map[at(it.pos.x, it.pos.y)] < here
    );
  if (bug) [bug.pos, problem.pos] = [problem.pos, bug.pos];
  // Kevin has no conflicts at that time, so he steps aside for it.
  else if (
    problem.kind === 'sync' &&
    distance(g.kevin.pos, problem.pos) === 1 &&
    kevinAt(g, g.kevin.pos) &&
    map[at(g.kevin.pos.x, g.kevin.pos.y)] < here
  )
    [g.kevin.pos, problem.pos] = [problem.pos, g.kevin.pos];
}

function problemsTurn(g: Game, map: Uint16Array) {
  for (const problem of [...g.problems]) {
    if (!g.problems.includes(problem)) continue;
    const near = sees(g, problem.pos);
    if (problem.due !== null && g.turn >= problem.due) {
      problem.due = null;
      problem.awake = true;
      problem.lost = DETERMINED;
      if (problem.kind === 'bug') problem.size = Math.min(3, problem.size + 1);
      problem.news = 'back';
    }
    if (
      !problem.awake &&
      near &&
      map[at(problem.pos.x, problem.pos.y)] <=
        (problem.kind === 'sync' && has(g, 'headphones') ? 2 : NOTICE)
    ) {
      problem.awake = true;
      problem.due = null;
      problem.stunned = Math.max(1, problem.stunned);
      g.alarm = true;
      meet(g, problem);
    }
    if (near && problem.news) {
      if (problem.news === 'back') mark(g, 'returned', problem.pos);
      say(
        g,
        problem.news === 'back'
          ? copy.comesBack(problem)
          : {
              ...copy.newBug(problem.title),
              ...(teach(g, 'merge') ? { kevin: copy.MERGE_HINT, rank: 3 } : {}),
            }
      );
      problem.news = null;
      g.alarm = true;
    }
    if (!problem.awake) continue;
    problem.lost = near ? 0 : problem.lost + 1;
    // Bugs lose you. A meeting that knows about you is on your calendar.
    if (problem.kind === 'bug' && problem.lost > GIVES_UP_AFTER) {
      problem.awake = false;
      continue;
    }
    // Bugs grow while you watch them do it. The ones you pushed away grow once, on the way back.
    if (near || problem.kind === 'thread') problem.age++;
    if (problem.kind === 'thread') {
      if (problem.age >= THREAD_DIES_AFTER) {
        remove(g, problem);
        mark(g, 'muted', problem.pos);
        if (!g.problems.some((it) => it.kind === 'thread'))
          say(g, copy.THREAD_DIED);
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
      if (near) {
        say(g, copy.grew(problem.size));
        mark(g, 'grew', problem.pos);
      }
    }
    if (problem.stunned > 0) {
      problem.stunned--;
      problem.ready =
        problem.stunned === 0 && distance(problem.pos, g.player) === 1;
      continue;
    }
    const beside = distance(problem.pos, g.player) === 1;
    if (beside && !problem.ready) {
      problem.ready = true;
      g.alarm = true;
      continue;
    }
    problem.ready = false;
    if (beside) {
      spend(
        g,
        problem.kind === 'bug' ? problem.size : 1,
        problem.kind === 'sync' ? 'a meeting' : `"${problem.title}"`
      );
      problem.stunned = 1;
      mark(g, 'hit', g.player, problem.kind === 'bug' ? problem.size : 1);
      say(g, copy.hit(problem, g.hits++));
      continue;
    }
    // Meetings keep up with you. Bugs take their time.
    if ((g.turn + problem.id) % (problem.kind === 'sync' ? 3 : 2) !== 0)
      chase(g, problem, map);
    if (!g.problems.includes(problem)) continue;
    problem.ready = distance(problem.pos, g.player) === 1;
    if (problem.ready) g.alarm = true;
  }
}

function arrivals(g: Game) {
  if (g.problems.length >= MAX_PROBLEMS) return;
  if (approved(g) >= APPROVALS_NEEDED) {
    // The feedback keeps coming, and it comes from the front. Hurry.
    const lift = goal(g);
    const spot = lift && wayTo(g, lift)[6];
    if (
      (g.turn - g.approvedTurn) %
        Math.max(12, FEEDBACK_EVERY - 4 * g.reorgs) !==
        0 ||
      !spot
    )
      return;
    if (free(g, spot))
      Object.assign(addProblem(g, 'sync', spot, 1, copy.FEEDBACK), {
        awake: true,
        stunned: 1,
      });
    return;
  }
  const every = Math.max(20, SPAWN_EVERY - 5 * g.reorgs);
  if (g.turn % every !== 0) return;
  const rooms = g.floor.rooms.filter((r) => !sees(g, { x: r.x, y: r.y }));
  const pos = freeIn(g, pick(g, rooms));
  if (!pos) return;
  const title = newTitle(g);
  Object.assign(addProblem(g, 'bug', pos, 1, title), {
    awake: true,
    lost: DETERMINED,
    news: 'new',
  });
}

function arriveAt(g: Game, pos: Pos) {
  g.player = pos;
  const item = g.items.find((it) => same(it.pos, pos));
  const spare =
    item &&
    (item.kind === 'coffee' ? g.energy >= maxEnergy(g) : g.docs.length > 0);
  if (item && spare) {
    // Nothing is wasted. It is still there when you need it.
    if (teach(g, `spare-${item.kind}`))
      say(g, item.kind === 'coffee' ? copy.SPARE_COFFEE : copy.SPARE_DOC);
  } else if (item) {
    g.items = g.items.filter((it) => it !== item);
    if (item.kind === 'coffee') {
      rest(g, has(g, 'coldbrew') ? COFFEE + 4 : COFFEE);
      say(g, copy.coffee(g.stats.coffees++));
    } else {
      const title =
        copy.DOCUMENTS[(item.id + g.reorgs) % copy.DOCUMENTS.length];
      g.docs.push(title);
      mark(g, 'found', pos);
      say(g, copy.foundDocument(title));
    }
  }
  const index = cellAt(g.floor, pos.x, pos.y) - 3;
  if (index >= 0 && !g.entered.includes(index)) {
    g.entered.push(index);
    {
      const { kind } = g.floor.rooms[index];
      say(g, copy.enter(kind, g.reorgs, approved(g)));
    }
  }
}

/** Plays one turn. Walking into a wall waits. Returns the same object once the floor is over. */
export function play(before: Game, dir: Dir): Game {
  if (before.phase !== 'floor') return before;
  const g = clone(before);
  const target = add(g.player, STEP[dir]);
  g.news = [];
  g.cost = 0;
  g.alarm = false;
  g.events = [];
  g.turn++;
  if (STEP[dir].x !== 0) g.facing = STEP[dir].x as 1 | -1;

  const problem = problemAt(g, target);
  const who = approverAt(g, target);
  const prop = propOn(g.floor, target);
  if (prop?.kind === 'lift') {
    if (approved(g) >= APPROVALS_NEEDED) {
      if (g.reorgs === FLOORS - 1) {
        g.phase = 'shipped';
        g.news = [copy.SHIPPED];
      } else {
        g.phase = 'lift';
        g.news = [copy.LIFT_OPENS];
        g.offer = shuffle(
          g,
          PERKS.filter(
            (it) =>
              !has(g, it) &&
              // Free fixes make cheaper fixes pointless.
              !(it === 'keyboard' && has(g, 'ai')) &&
              !(it === 'ai' && has(g, 'keyboard'))
          )
        ).slice(0, 3);
      }
      g.newsTurn = g.turn;
      return g;
    }
    say(g, copy.liftNeeds(approved(g)));
  } else if (prop) say(g, copy.bump(prop, g.bumps++));
  else if (problem?.kind === 'thread')
    touchThread(g, problem, copy.REPLIED_ALL);
  else if (problem) shove(g, problem, dir);
  else if (who) talk(g, who);
  else if (cellAt(g.floor, target.x, target.y) === 0) {
    // Funny once. After that, waiting is just waiting.
    if (teach(g, 'pause')) say(g, copy.PAUSED);
    else if (g.bumps++ % 4 === 3) say(g, copy.wall(g.bumps));
  } else if (kevinAt(g, target)) {
    // He swaps places with you, so he can never be what traps you.
    g.kevin.pos = g.player;
    arriveAt(g, target);
    say(g, copy.chat(g.kevin, g.chats++));
  } else arriveAt(g, target);

  look(g);
  const map = distances(
    g.floor,
    g.player,
    // Problems walk around people who have a job to do.
    (i) => g.approvers.some((it) => at(it.pos.x, it.pos.y) === i)
  );
  if (g.energy > 0) problemsTurn(g, map);
  if (g.energy === 0 && has(g, 'pto') && !g.usedPto) {
    g.usedPto = true;
    rest(g, 7);
    for (const it of g.problems) it.stunned = Math.max(it.stunned, 3);
    say(g, copy.PTO_USED);
  }
  if (g.energy > 0) {
    kevinTurn(g, map);
    arrivals(g);
  } else {
    g.phase = 'home';
    g.news = [copy.WENT_HOME];
    g.newsTurn = g.turn;
    return g;
  }

  if (
    g.reorgs === 0 &&
    g.news.length === 0 &&
    g.turn >= 4 &&
    approved(g) === 0 &&
    teach(g, 'ask')
  )
    say(g, copy.FIND_PEOPLE);
  if (g.news.length === 0) {
    // Nothing happened. Keep the old lines, still dated, so nobody reads them as new.
    g.news = before.news;
    return g;
  }
  g.newsTurn = g.turn;
  g.news.sort((a, b) => (b.rank ?? 1) - (a.rank ?? 1));
  // Out of office, he sends one auto-reply and then nothing.
  if (before.kevin.status === 'leave' && g.kevin.status === 'leave')
    g.news = g.news.map(({ text, rank }) => ({ text, rank }));
  return g;
}

/** The first steps of a walk to a cell, going around whatever you can see in the way. A place you have not
 * seen, or cannot stand, gets you as near as you can get. */
export function route(g: Game, goalCell: Pos): Dir[] {
  const dirs = Object.keys(STEP) as Dir[];
  const known = (p: Pos) =>
    inside(p.x, p.y) &&
    g.seen[at(p.x, p.y)] === 1 &&
    (cellAt(g.floor, p.x, p.y) > 0 || propOn(g.floor, p) !== undefined);
  const isTarget = known(goalCell);
  const target = isTarget ? at(goalCell.x, goalCell.y) : -1;
  const map = distances(g.floor, g.player, (i) => {
    if (!g.seen[i]) return true;
    const p = { x: i % WIDTH, y: Math.floor(i / WIDTH) };
    return (
      i !== target &&
      (approverAt(g, p) !== undefined ||
        (g.visible[i] === 1 && problemAt(g, p) !== undefined))
    );
  });
  let spot = goalCell;
  const path: Dir[] = [];
  // Tapping the arrow means "take me that way", even where the floor is still dark.
  const aim = isTarget ? undefined : goal(g);
  const way = aim ? wayTo(g, aim) : [];
  const lit = way.findIndex((p) => !g.seen[at(p.x, p.y)]);
  const last = way[lit - 1];
  if (
    last &&
    way.some((p) => distance(p, goalCell) <= 1) &&
    map[at(last.x, last.y)] < 9999
  ) {
    spot = last;
  } else if (!isTarget) {
    let best = distance(g.player, goalCell);
    spot = g.player;
    map.forEach((d, i) => {
      const p = { x: i % WIDTH, y: Math.floor(i / WIDTH) };
      if (d === 9999 || distance(p, goalCell) >= best) return;
      best = distance(p, goalCell);
      spot = p;
    });
  } else if (map[target] === 9999) {
    // Furniture is not walkable, so walk up to it and take the last step into it.
    const [near] = dirs
      .map((dir) => ({
        dir,
        p: { x: goalCell.x - STEP[dir].x, y: goalCell.y - STEP[dir].y },
      }))
      .sort((a, b) => map[at(a.p.x, a.p.y)] - map[at(b.p.x, b.p.y)]);
    if (map[at(near.p.x, near.p.y)] === 9999) return [];
    path.push(near.dir);
    spot = near.p;
  }
  while (!same(spot, g.player)) {
    const here = map[at(spot.x, spot.y)];
    const dir = dirs.find(
      (d) => map[at(spot.x - STEP[d].x, spot.y - STEP[d].y)] === here - 1
    );
    if (!dir) return [];
    path.unshift(dir);
    spot = { x: spot.x - STEP[dir].x, y: spot.y - STEP[dir].y };
  }
  return path;
}
