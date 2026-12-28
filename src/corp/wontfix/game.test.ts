import { describe, expect, it } from 'vitest';
import { BUG_TITLES, CHAT_MANAGER } from './copy';
import { describeBoard, describeTurn } from './describe';
import {
  DEADLINE,
  type Dir,
  type Game,
  MAX_ENERGY,
  newGame,
  play,
  type Problem,
  PROD,
  SIZE,
} from './game';
import {
  BAR,
  openPacket,
  type Stretch,
  submitClaim,
  total,
  verdict,
} from './packet';

const bug = (x: number, y: number, extra: Partial<Problem> = {}): Problem => ({
  id: 100 + x * 10 + y,
  kind: 'bug',
  pos: { x, y },
  size: 1,
  title: 'T',
  age: 0,
  stunned: true,
  ...extra,
});
/** A quiet board: past the staged opening, between spawns. */
const board = (problems: Problem[], extra: Partial<Game> = {}): Game => ({
  ...newGame(1),
  turn: 17,
  problems,
  player: { x: 1, y: 3 },
  ...extra,
});
const DIRS: Dir[] = ['up', 'down', 'left', 'right'];

describe('shoving', () => {
  it('hands the first bug to Kevin on the first move, whatever the seed', () => {
    for (let seed = 0; seed < 50; seed++) {
      const g = play(newGame(seed), 'right');
      expect(g.kevin.load).toBe(1);
      expect(g.problems).toHaveLength(0);
      expect(g.news[0].text).toContain('Kevin owns this now');
    }
  });

  it('gives everything back as an outage when Kevin takes one too many, then makes him the manager', () => {
    const start = board([bug(2, 3)]);
    start.kevin = { ...start.kevin, load: 1 };
    let g = play(start, 'right');
    expect(g.kevin.status).toBe('leave');
    expect(g.problems).toEqual([
      expect.objectContaining({ size: 3, pos: { x: 5, y: 3 } }),
    ]);
    g = { ...g, problems: [], energy: MAX_ENERGY };
    for (let i = 0; i < 5; i++) g = play(g, i % 2 ? 'left' : 'right');
    expect(g.kevin.status).toBe('manager');
  });

  it('leads with Kevin leaving, even when something hits you on the same turn', () => {
    const start = board([bug(2, 3), bug(1, 2, { stunned: false })]);
    start.kevin = { ...start.kevin, load: 1 };
    const g = play(start, 'right');
    expect(g.energy).toBeLessThan(MAX_ENERGY);
    expect(g.news[0].text).toContain('Kevin is out of office');
  });

  it('says nothing for Kevin while he is out of office, after his auto-reply', () => {
    const start = board([bug(2, 3), bug(1, 1)]);
    start.kevin = { ...start.kevin, load: 1 };
    let g = play(start, 'right');
    expect(g.news[0].kevin).toContain('auto-reply');
    g = play(g, 'left');
    g = play(g, 'left');
    expect(g.newsTurn).toBe(g.turn);
    expect(g.news.every((line) => line.kevin === undefined)).toBe(true);
  });

  it('cannot give work to a manager', () => {
    const start = board([bug(2, 3)]);
    start.kevin = { ...start.kevin, status: 'manager' };
    const g = play(start, 'right');
    expect(g.problems).toHaveLength(1);
    expect(g.kevin.load).toBe(0);
  });

  it('launches through Prod, and the launch comes back bigger', () => {
    let g = play(
      board([bug(PROD.x, 3)], { player: { x: PROD.x, y: 4 } }),
      'up'
    );
    expect(g.stats.launched).toBe(1);
    expect(g.inProd).toHaveLength(1);
    g = { ...g, turn: g.inProd[0].due - 1 };
    g = play(g, 'down');
    expect(g.problems.some((it) => it.title === 'T' && it.size === 2)).toBe(
      true
    );
  });

  it('slides to the wall first, and only costs energy when it has nowhere left to go', () => {
    let g = play(board([bug(1, 4)]), 'down');
    expect(g.problems[0].pos).toEqual({ x: 1, y: SIZE - 1 });
    expect(g.energy).toBe(MAX_ENERGY);
    g = play(board([bug(1, 6)], { player: { x: 1, y: 5 } }), 'down');
    expect(g.stats.fixed).toBe(1);
    expect(g.energy).toBe(MAX_ENERGY - 1);
  });

  it('merges bugs into a bigger bug', () => {
    const g = play(board([bug(1, 4), bug(1, 6)]), 'down');
    expect(g.problems).toEqual([expect.objectContaining({ size: 2 })]);
  });
});

describe('what a turn tells you', () => {
  it('passes the turn when you walk into a wall', () => {
    const g = play(board([], { player: { x: 0, y: 3 } }), 'left');
    expect(g.turn).toBe(18);
    expect(g.player).toEqual({ x: 0, y: 3 });
  });

  it('keeps old news dated, so a quiet turn does not replay a hit', () => {
    const g = play(
      board([bug(3, 3, { stunned: false })], { player: { x: 1, y: 3 } }),
      'right'
    );
    expect(g.cost).toBe(1);
    const quiet = play({ ...g, problems: [] }, 'left');
    expect(quiet.news).toEqual(g.news);
    expect(quiet.newsTurn).toBe(g.newsTurn);
    expect(quiet.cost).toBe(0);
  });

  it('puts a new thread, which has a rule to learn, above the shove you just made', () => {
    const g = play(board([bug(1, 4)], { turn: 15 }), 'down');
    expect(g.news[0].kevin).toContain("don't touch it");
  });

  it('says how to fix something the first time it hits a wall, then stops saying it', () => {
    const first = play(board([bug(1, 4)]), 'down');
    expect(first.news[0].text).toContain('Shove it again');
    const second = play(
      { ...first, player: { x: 3, y: 3 }, problems: [bug(3, 4)] },
      'down'
    );
    expect(second.news.map((line) => line.text).join()).not.toContain(
      'Shove it again'
    );
  });

  it('gives a rested turn after Kevin the manager hands something back', () => {
    const start = board([bug(2, 3)]);
    start.kevin = { ...start.kevin, status: 'manager' };
    const g = play(start, 'right');
    expect(g.energy).toBe(MAX_ENERGY);
    expect(g.news[0].text).toContain('great opportunity');
  });

  it('swaps places with Kevin the peer, so he never traps you', () => {
    const start = board([], { player: { x: 4, y: 3 } });
    const g = play(start, 'right');
    expect(g.player).toEqual(start.kevin.pos);
    expect(g.kevin.pos).not.toEqual(g.player);
  });

  it('says when Kevin the manager is in the way, even on a turn that hurts', () => {
    const start = board([bug(4, 2, { stunned: false })], {
      player: { x: 4, y: 3 },
    });
    start.kevin = { ...start.kevin, status: 'manager' };
    const g = play(start, 'right');
    expect(g.player).toEqual({ x: 4, y: 3 });
    expect(g.cost).toBe(1);
    expect(g.news[0]).toEqual(CHAT_MANAGER);
  });

  it('does not repeat a bug title until it has used them all', () => {
    for (let seed = 0; seed < 30; seed++) {
      let g = newGame(seed);
      const seen = new Map<number, string>();
      for (let i = 0; i < 40 && g.phase === 'floor'; i++) {
        g = play(
          { ...g, energy: MAX_ENERGY },
          (['up', 'right', 'down', 'left'] as const)[(i + seed) % 4]
        );
        for (const it of g.problems)
          if (it.kind === 'bug' && it.size === 1) seen.set(it.id, it.title);
      }
      const titles = [...seen.values()];
      if (titles.length <= BUG_TITLES.length)
        expect(new Set(titles).size).toBe(titles.length);
    }
  });

  it('describes the board and what is beside you', () => {
    const g = board([bug(1, 2)]);
    expect(describeBoard(g)).toContain('Bug: row 3, column 2');
    expect(describeTurn(g)).toBe(`Bug above. ${MAX_ENERGY} energy.`);
  });
});

describe('the other two problems', () => {
  it('splits a sync you attend into 2 follow-ups, and a follow-up into nothing', () => {
    const sync = bug(1, 6, { kind: 'sync', size: 2 });
    const g = play(board([sync], { player: { x: 1, y: 5 } }), 'down');
    expect(g.problems.map((it) => [it.kind, it.size])).toEqual([
      ['sync', 1],
      ['sync', 1],
    ]);
    const done = play(
      board([{ ...sync, size: 1 }], { player: { x: 1, y: 5 } }),
      'down'
    );
    expect(done.problems).toHaveLength(0);
  });

  it('grows the thread when touched and kills it when ignored', () => {
    const start = board([bug(1, 2, { kind: 'thread' })]);
    expect(play(start, 'up').problems).toHaveLength(2);
    let g = start;
    for (let i = 0; i < 7; i++)
      g = play({ ...g, turn: 17 }, i % 2 ? 'left' : 'right');
    expect(g.problems).toHaveLength(0);
  });
});

describe('a whole floor', () => {
  it('always reaches the packet, with one thing per square and a verdict', () => {
    for (let seed = 1; seed <= 300; seed++) {
      let g = newGame(seed);
      for (let i = 0; g.phase === 'floor'; i++) {
        expect(i).toBeLessThan(1000);
        g = play(g, DIRS[(seed * 7 + i * i * 13 + (i >> 2)) % 4]);
        const taken = [g.player, PROD, ...g.problems.map((it) => it.pos)];
        if (g.kevin.status !== 'leave') taken.push(g.kevin.pos);
        expect(new Set(taken.map((p) => `${p.x},${p.y}`)).size).toBe(
          taken.length
        );
      }
      expect(g.turn).toBeLessThanOrEqual(DEADLINE);
      let packet = openPacket(g);
      expect(packet.claims).toHaveLength(3);
      for (let i = 0; i < 3; i++)
        packet = submitClaim(packet, (seed % 3) as Stretch);
      expect(verdict(g, packet).title).toBeTruthy();
    }
  });

  it('does not change the game it was given', () => {
    const g = newGame(3);
    const before = structuredClone(g);
    play(g, 'right');
    expect(g).toEqual(before);
  });
});

describe('the packet', () => {
  const played = (stats: Partial<Game['stats']>): Game => {
    const g = newGame(1);
    return { ...g, phase: 'packet', stats: { ...g.stats, ...stats } };
  };

  it('voids a claim that goes past what Kevin will vouch for', () => {
    let packet = openPacket(played({ reassigned: 6, kevinLeft: 1 }));
    packet = submitClaim(packet, 2);
    packet = submitClaim(packet, 2);
    expect(packet.reviews.at(-1)).toMatchObject({ accepted: false, points: 0 });
    packet = submitClaim(packet, 0);
    expect(packet.reviews.at(-1)?.accepted).toBe(true);
  });

  it('never lets a single claim clear the bar', () => {
    const busy = {
      launched: 9,
      launchedSize: 27,
      reassigned: 9,
      fixed: 9,
      merged: 9,
      attended: 9,
      replied: 9,
    };
    for (const claim of openPacket(played(busy)).claims)
      expect(claim.worth * 3).toBeLessThan(BAR);
  });

  it('does not promote someone who went home early', () => {
    const g = {
      ...played({ launched: 4, launchedSize: 8, fixed: 4, merged: 3 }),
      burnedOut: true,
    };
    let packet = openPacket(g);
    for (const s of [2, 1, 1] as const) packet = submitClaim(packet, s);
    expect(total(packet)).toBeGreaterThanOrEqual(BAR);
    expect(verdict(g, packet).promoted).toBe(false);
  });
});
