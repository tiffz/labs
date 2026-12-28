/** Kevin, and the people who can say yes. */
import * as copy from './copy';
import { at, type Room, roomAt } from './floor';
import {
  type Approver,
  type Problem,
  approved,
  type Game,
  say,
  mark,
  has,
  remove,
  KEVIN_NEEDS,
  addProblem,
  type Want,
  rest,
  APPROVAL_ENERGY,
  APPROVALS_NEEDED,
  DETERMINED,
  free,
  newTitle,
  type ProblemKind,
  roomOf,
  freeIn,
} from './state';
import { goal, wayTo } from './guide';

export const takesMeeting = (who: Approver, problem: Problem) =>
  !who.approved && who.wants[0] === 'meeting' && problem.kind === 'sync';

/** Returns false if he handed it straight back. */
export function giveToKevin(g: Game, problem: Problem): boolean {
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

/** Each approver wants one thing, and it is always something a shove or a walk can get. */
export function talk(g: Game, who: Approver) {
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
export function satisfy(g: Game, who: Approver) {
  const [had] = who.wants;
  who.wants = who.wants.slice(1);
  if (who.wants.length === 0) return approve(g, who, had);
  who.met = true;
  mark(g, 'more', who.pos);
  say(g, copy.oneMoreThing(who.kind, who.wants[0]));
}
