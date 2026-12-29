import { describe as group, expect, it } from 'vitest';
import {
  at,
  buildFloor,
  cellAt,
  distances,
  HEIGHT,
  isOpen,
  roomAt,
  STEPS,
  WIDTH,
} from './floor';
import { TASKS } from './copy';
import {
  FLOORS,
  type PerkKind,
  goal,
  preview,
  STEP,
  wayTo,
  type Want,
  distance,
  PERKS,
  approved,
  type Dir,
  type Game,
  newGame,
  play,
  type Problem,
  rideLift,
  route,
} from './game';
import { createTestPlayer } from './testPlayer';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** A quiet game in a known room: you, Kevin far away, and only what the test adds. */
function quiet(seed = 1): Game {
  const g = newGame(seed);
  g.problems = [];
  g.kevin.status = 'leave';
  g.kevin.clock = -999;
  g.turn = 1;
  return g;
}
function add(g: Game, over: Partial<Problem>): Problem {
  const problem: Problem = {
    id: g.nextId++,
    kind: 'bug',
    pos: { x: g.player.x + 1, y: g.player.y },
    size: 1,
    title: 'Test',
    age: 0,
    stunned: 0,
    awake: true,
    ready: false,
    lost: 0,
    due: null,
    news: null,
    ...over,
  };
  g.problems.push(problem);
  return problem;
}
/** Plays until the floor ends or the turns run out. */
function finish(start: Game, limit = 900): Game {
  const choose = createTestPlayer();
  let g = start;
  for (let i = 0; i < limit && g.phase === 'floor'; i++) g = play(g, choose(g));
  return g;
}

group('every random floor', () => {
  it('can be crossed: all open floor, every person, item, and the elevator', () => {
    for (const seed of SEEDS) {
      const g = newGame(seed);
      const people = new Set(g.approvers.map(({ pos }) => at(pos.x, pos.y)));
      const map = distances(g.floor, g.player, (i) => people.has(i));
      const near = (p: { x: number; y: number }) =>
        Math.min(...STEPS.map((s) => map[at(p.x + s.x, p.y + s.y)]));
      for (let y = 0; y < HEIGHT; y++)
        for (let x = 0; x < WIDTH; x++)
          if (isOpen(g.floor, x, y) && !people.has(at(x, y)))
            expect(map[at(x, y)], `seed ${seed} at ${x},${y}`).toBeLessThan(
              9999
            );
      for (const who of g.approvers) expect(near(who.pos)).toBeLessThan(9999);
      const lift = g.floor.props.find((it) => it.kind === 'lift');
      expect(lift && near(lift)).toBeLessThan(9999);
    }
  });

  it('has 3 people to find, a document if one is wanted, and your first bug between you and Kevin', () => {
    for (const seed of SEEDS) {
      const g = newGame(seed);
      expect(g.approvers).toHaveLength(3);
      if (g.approvers.some((it) => it.kind === 'data'))
        expect(g.items.some((it) => it.kind === 'doc')).toBe(true);
      const after = play(play(g, 'right'), 'right');
      expect(after.news[0].text).toBe('Kevin owns this now. Thank you, Kevin.');
    }
  });

  it('is walled in at the edges', () => {
    for (const seed of SEEDS) {
      const f = buildFloor({ rng: seed });
      for (let x = 0; x < WIDTH; x++)
        expect(cellAt(f, x, 0) + cellAt(f, x, HEIGHT - 1)).toBe(0);
      for (let y = 0; y < HEIGHT; y++)
        expect(cellAt(f, 0, y) + cellAt(f, WIDTH - 1, y)).toBe(0);
    }
  });

  it('can usually be won by a simple player', () => {
    const ends = SEEDS.slice(0, 20).map((seed) => finish(newGame(seed)).phase);
    expect(
      ends.filter((phase) => phase === 'lift').length
    ).toBeGreaterThanOrEqual(13);
  });
});

group('the rules', () => {
  it('replays exactly from a seed, and never changes the game it was given', () => {
    const before = newGame(5);
    const copy = structuredClone(before);
    const dirs: Dir[] = ['right', 'down', 'left', 'left', 'up'];
    const run = () => dirs.reduce(play, newGame(5));
    expect(run()).toEqual(run());
    play(before, 'right');
    expect(before).toEqual(copy);
  });

  it('gives you one turn to react before anything hits', () => {
    let g = quiet();
    add(g, { size: 3 });
    const { energy } = g;
    g = play(g, 'up');
    g.player.y++;
    expect(g.energy).toBe(energy);
    g = quiet();
    add(g, { size: 3, ready: true });
    g.player = { ...g.player };
    // Bump the wall behind you, which waits a turn.
    g.floor.cells[at(g.player.x - 1, g.player.y)] = 0;
    g = play(g, 'left');
    expect(g.energy).toBe(energy - 3);
    expect(g.costBy).toBe('"Test"');
  });

  it('fixes what has nowhere to go, for its size', () => {
    const g = quiet();
    add(g, { size: 2 });
    g.floor.cells[at(g.player.x + 2, g.player.y)] = 0;
    const after = play(g, 'right');
    expect(after.problems).toHaveLength(0);
    expect(after.cost).toBe(2);
    expect(after.stats.fixed).toBe(1);
    expect(after.events.map((it) => it.stamp)).toEqual(['fixed']);
  });

  it('makes one of two problems of a kind, and knocks along one of another kind', () => {
    let g = quiet();
    add(g, {});
    add(g, { pos: { x: g.player.x + 3, y: g.player.y } });
    g = play(g, 'right');
    expect(g.problems.map((it) => it.size)).toEqual([2]);
    g = quiet();
    const bug = add(g, {});
    const sync = add(g, {
      kind: 'sync',
      size: 2,
      pos: { x: g.player.x + 2, y: g.player.y },
    });
    g = play(g, 'right');
    expect(g.problems.find((it) => it.id === bug.id)?.pos).toEqual(bug.pos);
    expect(g.problems.find((it) => it.id === sync.id)?.pos.x).toBeGreaterThan(
      sync.pos.x
    );
  });

  it('sends a problem back bigger after you shove it out of sight', () => {
    let g = quiet();
    const bug = add(g, { awake: false, due: 3 });
    bug.pos = { ...g.approvers[2].pos };
    bug.pos =
      [1, -1]
        .map((d) => ({ x: bug.pos.x + d, y: bug.pos.y }))
        .find((p) => isOpen(g.floor, p.x, p.y)) ?? bug.pos;
    g = play(play(g, 'left'), 'left');
    expect(g.problems[0]).toMatchObject({ awake: true, due: null, size: 2 });
    expect(g.problems[0].news).toBe('back');
    // You hear about it when you see it, not before.
    g.problems[0].pos = { x: g.player.x + 3, y: g.player.y };
    g = play(g, 'left');
    expect(g.news.some((line) => line.text.includes('on its way back'))).toBe(
      true
    );
    expect(g.events.some((it) => it.stamp === 'returned')).toBe(true);
  });

  it('keeps the elevator shut until 3 approvals, then deals a new floor', () => {
    let g = quiet();
    const lift = g.floor.props.find((it) => it.kind === 'lift')!;
    g.player = { x: lift.x, y: lift.y + 1 };
    g = play(g, 'up');
    expect(g.phase).toBe('floor');
    expect(g.news[0].text).toBe('The elevator needs 3 approvals. You have 0.');
    g.approvers.forEach((it) => (it.approved = true));
    g.player = { x: lift.x, y: lift.y + 1 };
    g = play(g, 'up');
    expect(g.phase).toBe('lift');
    expect(play(g, 'down')).toBe(g);
    const next = rideLift(g);
    expect(next.phase).toBe('floor');
    expect(next.reorgs).toBe(1);
    expect(approved(next)).toBe(0);
    expect([...next.floor.cells]).not.toEqual([...g.floor.cells]);
  });

  it('sends you home when your energy runs out, and says what did it', () => {
    const g = quiet();
    g.energy = 1;
    add(g, { ready: true });
    g.floor.cells[at(g.player.x - 1, g.player.y)] = 0;
    const after = play(g, 'left');
    expect(after.phase).toBe('home');
    expect(after.costBy).toBe('"Test"');
  });

  it('lets each person approve for what they asked', () => {
    const talk = (
      kind: Game['approvers'][number]['kind'],
      setup: (g: Game) => void
    ) => {
      const g = quiet();
      g.approvers = [
        {
          kind,
          pos: { x: g.player.x + 1, y: g.player.y },
          approved: false,
          met: false,
          busy: false,
          wants: {
            dave: [],
            design: ['clean'],
            data: ['doc'],
            legal: ['meeting'],
            oncall: ['prod'],
          }[kind] as Want[],
        },
      ];
      setup(g);
      return approved(play(g, 'right'));
    };
    const here = { kind: 'sync', size: 2 } as const;
    const below = (g: Game) => ({ x: g.player.x + 3, y: g.player.y });
    expect(talk('dave', () => {})).toBe(1);
    expect(talk('design', () => {})).toBe(1);
    expect(talk('design', (g) => void add(g, { pos: below(g) }))).toBe(0);
    expect(talk('data', () => {})).toBe(0);
    expect(talk('data', (g) => void (g.docs = ['x']))).toBe(1);
    expect(talk('legal', () => {})).toBe(0);
    expect(talk('legal', (g) => void add(g, { ...here, pos: below(g) }))).toBe(
      1
    );
    expect(talk('oncall', () => {})).toBe(1);
  });
});

group('what you are shown', () => {
  it('previews every shove exactly: where it stops, and what it costs', () => {
    let checked = 0;
    for (const seed of SEEDS.slice(0, 30)) {
      const choose = createTestPlayer();
      let g = newGame(seed);
      while (g.phase === 'floor' && g.turn < 260) {
        const dir = choose(g);
        const spot = {
          x: g.player.x + STEP[dir].x,
          y: g.player.y + STEP[dir].y,
        };
        const target = g.problems.find(
          (it) => it.pos.x === spot.x && it.pos.y === spot.y
        );
        const shown = target && preview(g, target, dir);
        const after = play(g, dir);
        if (target && shown) {
          checked++;
          const fixed =
            after.stats.fixed +
            after.stats.attended -
            g.stats.fixed -
            g.stats.attended;
          expect(fixed, `seed ${seed} turn ${g.turn}`).toBe(
            shown.cost > 0 ? 1 : 0
          );
          if (shown.cost > 0)
            expect(after.cost).toBeGreaterThanOrEqual(shown.cost);
        }
        g = after;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('always points somewhere you can walk to', () => {
    for (const seed of SEEDS) {
      const g = newGame(seed);
      const to = goal(g);
      expect(to && wayTo(g, to).length, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});

group('the people', () => {
  it('never lets a meeting forget you', () => {
    let g = quiet();
    add(g, {
      kind: 'sync',
      size: 2,
      pos: { x: g.player.x + 3, y: g.player.y },
      stunned: 3,
    });
    g.visible.fill(0);
    for (let i = 0; i < 40; i++) g = play(g, i % 2 ? 'left' : 'right');
    expect(g.problems.every((it) => it.kind !== 'sync' || it.awake)).toBe(true);
  });

  it('leaves coffee where it is until you need it', () => {
    let g = quiet();
    g.items = [
      { id: 900, kind: 'coffee', pos: { x: g.player.x + 1, y: g.player.y } },
    ];
    g = play(g, 'right');
    expect(g.items).toHaveLength(1);
    g = play(g, 'left');
    g.energy = 5;
    g = play(g, 'right');
    expect(g.items).toHaveLength(0);
    expect(g.energy).toBe(9);
  });

  it('has Kevin hand one back before he goes on leave', () => {
    let g = newGame(1);
    g.problems = [];
    g.turn = 1;
    const give = () => {
      g.problems = [];
      g.player = { x: g.kevin.pos.x - 2, y: g.kevin.pos.y };
      add(g, {});
      g = play(g, 'right');
    };
    give();
    expect(g.kevin).toMatchObject({ status: 'peer', load: 1 });
    give();
    expect(g.kevin).toMatchObject({ status: 'peer', load: 1, warned: true });
    expect(g.problems).toHaveLength(1);
    give();
    expect(g.kevin.status).toBe('leave');
  });

  it('never charges you for something you did not touch', () => {
    const g = quiet();
    const { x, y } = g.player;
    add(g, { pos: { x: x + 1, y } });
    add(g, { kind: 'sync', size: 2, pos: { x: x + 2, y } });
    add(g, { pos: { x: x + 3, y } });
    g.approvers[0] = {
      kind: 'dave',
      pos: { x: x + 4, y },
      approved: false,
      met: false,
      busy: false,
      wants: [],
    };
    // The whole line is jammed, so you deal with the one you shoved, and only that one.
    const after = play(g, 'right');
    expect(after.stats).toMatchObject({ fixed: 1, attended: 0 });
    expect(after.problems).toHaveLength(2);
  });

  it('asks for one more thing before saying yes', () => {
    let g = quiet();
    g.docs = ['x'];
    g.approvers[0] = {
      kind: 'dave',
      pos: { x: g.player.x + 1, y: g.player.y },
      approved: false,
      met: false,
      busy: false,
      wants: ['doc', 'clean'],
    };
    g = play(g, 'right');
    expect(g.approvers[0].approved).toBe(false);
    expect(g.events.some((it) => it.stamp === 'more')).toBe(true);
    g = play(g, 'right');
    expect(g.approvers[0].approved).toBe(true);
  });

  it('lets someone who approved take one problem, once', () => {
    let g = quiet();
    g.approvers[0] = {
      kind: 'design',
      pos: { x: g.player.x + 3, y: g.player.y },
      approved: true,
      met: true,
      busy: false,
      wants: [],
    };
    add(g, {});
    g = play(g, 'right');
    expect(g.problems).toHaveLength(0);
    expect(g.approvers[0].busy).toBe(true);
    add(g, {});
    expect(play(g, 'right').problems).toHaveLength(1);
  });
});

group('a run', () => {
  const atLift = (perks: PerkKind[] = []): Game => {
    const g = quiet();
    g.perks = perks;
    g.approvers.forEach((it) => (it.approved = true));
    const lift = g.floor.props.find((it) => it.kind === 'lift')!;
    g.player = { x: lift.x, y: lift.y + 1 };
    return g;
  };
  it('offers 3 perks you do not have, and keeps the one you take', () => {
    const g = play(atLift(['desk']), 'up');
    expect(new Set(g.offer).size).toBe(3);
    expect(g.offer).not.toContain('desk');
    expect(rideLift(g, g.offer[1]).perks).toEqual(['desk', g.offer[1]]);
    const refused = PERKS.find((it) => it !== 'desk' && !g.offer.includes(it));
    expect(rideLift(g, refused).perks).toEqual(['desk']);
  });
  it('ships the button at the top of the last floor', () => {
    const g = atLift();
    g.reorgs = FLOORS - 1;
    expect(play(g, 'up').phase).toBe('shipped');
  });
  it('has a round of feedback for every floor', () => {
    expect(TASKS).toHaveLength(FLOORS);
  });
  it('gives you one day off if you have unlimited days off', () => {
    let g = quiet();
    g.perks = ['pto'];
    g.energy = 1;
    add(g, { ready: true });
    g.floor.cells[at(g.player.x - 1, g.player.y)] = 0;
    g = play(g, 'left');
    expect(g).toMatchObject({ phase: 'floor', energy: 7, usedPto: true });
    g.energy = 1;
    Object.assign(g.problems[0], { ready: true, stunned: 0 });
    expect(play(g, 'left').phase).toBe('home');
  });
  it('lets somebody approve within a minute or so of starting', () => {
    const turns = SEEDS.slice(0, 40).map((seed) => {
      const choose = createTestPlayer();
      let g = newGame(seed);
      while (g.phase === 'floor' && approved(g) === 0 && g.turn < 300)
        g = play(g, choose(g));
      return g.turn;
    });
    turns.sort((a, b) => a - b);
    expect(turns[20]).toBeLessThan(75);
  });
});

group('walking to a place you tapped', () => {
  it('goes there, and only through floor you have seen', () => {
    const g = newGame(1);
    const room = roomAt(g.floor, g.player)!;
    const to = { x: g.player.x, y: room.y };
    const end = route(g, to).reduce(
      (p, dir) => ({
        x: p.x + { left: -1, right: 1, up: 0, down: 0 }[dir],
        y: p.y + { up: -1, down: 1, left: 0, right: 0 }[dir],
      }),
      g.player
    );
    if (isOpen(g.floor, to.x, to.y)) expect(end).toEqual(to);
    // Somewhere dark gets you nearer, on floor you know.
    const far = g.approvers[2].pos;
    const steps = route(g, far);
    expect(steps.length).toBeGreaterThan(0);
    let p: { x: number; y: number } = g.player;
    for (const dir of steps) {
      p = { x: p.x + STEP[dir].x, y: p.y + STEP[dir].y };
      expect(g.seen[at(p.x, p.y)]).toBe(1);
    }
    expect(distance(p, far)).toBeLessThan(distance(g.player, far));
  });
});
