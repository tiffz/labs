/** Starts a run, and fills each new floor. */
import * as copy from './copy';
import {
  at,
  buildFloor,
  distances,
  type Floor,
  HEIGHT,
  isOpen,
  type Pos,
  propOn,
  type Room,
  roomCells,
  WIDTH,
} from './floor';
import { pick, shuffle } from './random';
import {
  type ApproverKind,
  type Want,
  type Game,
  has,
  APPROVALS_NEEDED,
  addProblem,
  roomOf,
  freeIn,
  newTitle,
  free,
  type ProblemKind,
  type Item,
  look,
  MAX_ENERGY,
  type PerkKind,
  clone,
  rest,
  LIFT_ENERGY,
} from './state';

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
