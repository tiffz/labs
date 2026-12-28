/** The one verb, and what it would do if you tried it. */
import * as copy from './copy';
import { isOpen, type Pos, roomAt, STEPS } from './floor';
import { shuffle } from './random';
import {
  type Game,
  type Problem,
  type Dir,
  add,
  STEP,
  approverAt,
  problemAt,
  same,
  kevinAt,
  has,
  remove,
  mark,
  say,
  free,
  MAX_THREADS,
  addProblem,
  spend,
  MAX_PROBLEMS,
  newTitle,
  sees,
  RETURNS_AFTER,
  teach,
} from './state';
import { takesMeeting, giveToKevin, satisfy } from './people';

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

export function touchThread(g: Game, thread: Problem, line: copy.Line) {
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

export function shove(g: Game, problem: Problem, dir: Dir) {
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

/** Two of a kind that run into each other become one, so they never queue in a hallway. */
export function merge(g: Game, from: Problem, into: Problem) {
  remove(g, from);
  into.size = Math.min(into.kind === 'sync' ? 2 : 3, into.size + from.size);
  Object.assign(into, { age: 0, stunned: 2, awake: true, ready: false });
}
