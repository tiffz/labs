/**
 * Won't Fix: one office floor. Pure rules, no React. This file plays a turn.
 *
 * One verb: walk into a problem and it slides until something stops it. Get it out of your sight and
 * it is someone else's, for a while. It comes back bigger. Find 3 people to approve you, then leave.
 */
import * as copy from './copy';
import { at, cellAt, distances, type Pos, propOn, STEPS, WIDTH } from './floor';
import { pick, shuffle } from './random';
import {
  type Game,
  LEAVE_LENGTH,
  free,
  say,
  MANAGER_SYNC_EVERY,
  MAX_PROBLEMS,
  add,
  addProblem,
  rest,
  sees,
  mark,
  stepToward,
  type Problem,
  teach,
  same,
  distance,
  kevinAt,
  DETERMINED,
  has,
  NOTICE,
  GIVES_UP_AFTER,
  THREAD_DIES_AFTER,
  remove,
  GROW_EVERY,
  spend,
  approved,
  APPROVALS_NEEDED,
  FEEDBACK_EVERY,
  SPAWN_EVERY,
  freeIn,
  newTitle,
  maxEnergy,
  COFFEE,
  type Dir,
  clone,
  STEP,
  problemAt,
  approverAt,
  FLOORS,
  PERKS,
  look,
} from './state';
import { merge, touchThread, shove } from './shove';
import { goal, wayTo } from './guide';
import { talk } from './people';
export {
  APPROVALS_NEEDED,
  FLOORS,
  type Dir,
  type Problem,
  type ApproverKind,
  type Want,
  type Stamp,
  type GameEvent,
  PERKS,
  type PerkKind,
  type Game,
  STEP,
  distance,
  sees,
  maxEnergy,
  approved,
} from './state';
export { goal, wayTo, route } from './guide';
export { preview } from './shove';
export { newGame, rideLift } from './setup';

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
