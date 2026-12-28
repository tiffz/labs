/** Where to go next, and how to walk there. */
import {
  at,
  cellAt,
  distances,
  inside,
  type Pos,
  propOn,
  type Room,
  roomAt,
  STEPS,
  WIDTH,
} from './floor';
import {
  type Game,
  approved,
  APPROVALS_NEEDED,
  roomOf,
  distance,
  same,
  add,
  type Dir,
  STEP,
  approverAt,
  problemAt,
} from './state';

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
