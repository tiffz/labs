/** A simple player for tests: follows the arrow, and shoves whatever is about to hit it. */
import { at, distances, HEIGHT, isOpen, type Pos, WIDTH } from './floor';
import {
  type Dir,
  distance,
  type Game,
  goal,
  route,
  sees,
  STEP,
  wayTo,
} from './game';

const DIRS = Object.keys(STEP) as Dir[];
const beside = (p: Pos, dir: Dir): Pos => ({
  x: p.x + STEP[dir].x,
  y: p.y + STEP[dir].y,
});
const known = (g: Game, p: Pos) => g.seen[at(p.x, p.y)] === 1;

/** The nearest seen floor that touches somewhere unseen. */
function unexplored(g: Game): Pos | undefined {
  const map = distances(g.floor, g.player);
  const cells = [...map.keys()]
    .filter((i) => g.seen[i] && map[i] < 9999)
    .map((i) => ({ x: i % WIDTH, y: Math.floor(i / WIDTH) }))
    .filter((p) =>
      DIRS.some((dir) => {
        const n = beside(p, dir);
        return (
          n.x >= 0 && n.y >= 0 && n.x < WIDTH && n.y < HEIGHT && !known(g, n)
        );
      })
    )
    .sort((a, b) => map[at(a.x, a.y)] - map[at(b.x, b.y)]);
  return cells.find((p) => route(g, p).length > 0);
}

export function createTestPlayer() {
  const trail: string[] = [];
  let floor: Game['floor'] | null = null;
  let clearing = 0;
  let turn = 0;

  return function choose(g: Game): Dir {
    const toward = (p: Pos | undefined) => (p ? route(g, p)[0] : undefined);
    if (floor !== g.floor) {
      floor = g.floor;
      trail.length = 0;
      clearing = 0;
    }
    const here = `${g.player.x},${g.player.y}`;
    trail.push(here);

    // Leaving is free, so if the way on is clear of whatever is about to hit, take it.
    const on = goal(g);
    const aboutToHit = g.problems.some(
      (it) => it.ready && distance(it.pos, g.player) === 1
    );
    if (on && aboutToHit && clearing === 0) {
      const lit = wayTo(g, on).filter((p) => known(g, p));
      const step = toward(lit[lit.length - 1]);
      const p = step && beside(g.player, step);
      if (
        p &&
        !g.problems.some((it) => distance(it.pos, p) <= (it.ready ? 1 : 0))
      )
        return step;
    }
    for (const dir of DIRS) {
      const p = beside(g.player, dir);
      const it = g.problems.find((o) => distance(o.pos, p) === 0 && o.ready);
      if (!it) continue;
      const behind = beside(p, dir);
      const cost = it.kind === 'bug' ? it.size : 1;
      if (isOpen(g.floor, behind.x, behind.y) || g.energy > cost + 1)
        return dir;
      const away = DIRS.find((d) => {
        const n = beside(g.player, d);
        return (
          isOpen(g.floor, n.x, n.y) &&
          !g.problems.some((o) => distance(o.pos, n) <= 1) &&
          !g.approvers.some((o) => distance(o.pos, n) === 0)
        );
      });
      if (away) return away;
    }

    // Going back and forth means something is in the way, so go and deal with it.
    if (trail.slice(-24).filter((it) => it === here).length > 6) clearing = 14;
    if (clearing > 0) {
      clearing--;
      const near = g.problems
        .filter((it) => it.kind !== 'thread' && sees(g, it.pos))
        .sort((a, b) => distance(a.pos, g.player) - distance(b.pos, g.player));
      for (const it of near) {
        const dir = toward(it.pos);
        if (dir) return dir;
      }
    }

    // Each is worked out only when the one before it leads nowhere: looking for unseen floor is slow.
    const wants: (() => Pos | undefined)[] = [];
    if (g.energy <= 8)
      wants.push(
        () =>
          g.items.find((it) => it.kind === 'coffee' && known(g, it.pos))?.pos
      );
    // The yellow arrow. Following it should always get you there.
    wants.push(() => on && (wayTo(g, on).find((p) => !known(g, p)) ?? on));
    // Once in a while explore anyway, in case what it wants is not where it is looking.
    if (turn++ % 160 > 120) wants.unshift(() => unexplored(g));
    wants.push(() => unexplored(g));
    for (const want of wants) {
      const dir = toward(want());
      if (dir) return dir;
    }
    return DIRS[turn % 4];
  };
}
