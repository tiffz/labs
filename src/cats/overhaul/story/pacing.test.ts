// @vitest-environment jsdom
import { appendFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYERS, lengthOf, play, type Report } from '../test/players';

// The rules read the address as they load, so it comes before every import.
vi.hoisted(() => window.history.replaceState(null, '', process.env.TRY ? `?try=${process.env.TRY}` : '/'));

/**
 * Longest waits in seconds: the worst of five lucks in today's game, plus a tenth. **These numbers may
 * only go down. They are not good, and the target is lower**: testers called this pace boring.
 *
 * `early`: nothing new, in the first ten minutes, when testers would quit. `dull`: nothing new, in the
 * whole story. `goal`: one goal, except the last. `end`: the whole story.
 */
const CEILINGS: Record<string, { early: number; dull: number; goal: number; end: number }> = {
  'fast tapper': { early: 74, dull: 205, goal: 58, end: 1850 },
  'slow explorer': { early: 75, dull: 277, goal: 638, end: 2960 },
  'comes and goes': { early: 75, dull: 211, goal: 251, end: 1107 },
  'best deal': { early: 125, dull: 125, goal: 77, end: 1294 },
  'first-timer': { early: 205, dull: 307, goal: 490, end: 2220 },
};

const EARLY = 10 * 60;
const longest = (stretches: { from: number; to: number }[]) => Math.max(0, ...stretches.map(lengthOf));
const measure = ({ dull, goals, end }: Report) => ({
  early: longest(dull.map(({ from, to }) => ({ from, to: Math.min(to, EARLY) }))),
  dull: longest(dull),
  goal: longest(goals.filter(({ kind }) => kind !== 'treats')),
  end: end ?? Infinity,
});

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, '0')}`;
const span = ({ from, to }: { from: number; to: number }) => `${clock(to - from)} (${clock(from)} to ${clock(to)})`;

/** The report, for a person to read. */
function describeReport({ name, firsts, dull, idle, goals, end }: Report): string {
  const last = goals.find(({ kind }) => kind === 'treats');
  const chosen = goals.slice(1);
  return [
    `## ${name}`,
    `last goal came: ${last ? clock(last.from) : 'never'}. story ended: ${end === null ? 'NEVER, STUCK' : clock(end)}.`,
    `nothing new for: ${dull.filter((stretch) => lengthOf(stretch) >= 60).map(span).join(', ') || 'never a minute'}`,
    `nothing to do for: ${clock(idle.total)} in all, at most ${span(idle.longest)}`,
    `two goals worth taking: ${chosen.filter(({ realChoice }) => realChoice).length} of ${chosen.length} reviews`,
    `goals: ${goals.map((goal) => `${goal.kind} ${span(goal)}${goal.isDone ? '' : ' UNFINISHED'}`).join(', ')}`,
    ...Object.entries(firsts).map(([what, at]) => `  ${clock(at).padStart(5)}  ${what}`),
    '',
    '',
  ].join('\n');
}

/** Repeatable luck. */
function seedLuck(seed: number) {
  let state = seed;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  });
}

/**
 * SHOW_PACING=<file> writes down what everybody met, and when. TRY=<name> opens the game at
 * `?try=<name>`, for rules that look there.
 */
describe('five people play to the end', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The longest step the game loop takes, so the cat keeps its pace on fewer frames.
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => setTimeout(() => draw(performance.now()), 25));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    seedLuck(Number(process.env.SEED ?? 1));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(PLAYERS)('$name', { timeout: 60_000 }, (player) => {
    const report = play(player, 60);
    if (process.env.SHOW_PACING) appendFileSync(process.env.SHOW_PACING, describeReport(report));

    const { firsts, goals, end } = report;
    expect(end, `not finished in an hour, and still on ${JSON.stringify(goals[goals.length - 1])}`).not.toBeNull();
    const now = measure(report);
    // A proposal is measured, not held to today's numbers.
    for (const [what, most] of process.env.TRY ? [] : Object.entries(CEILINGS[player.name]))
      expect.soft(now[what as keyof typeof now], what).toBeLessThanOrEqual(most);

    // The owner got stuck: "the game is too slow to start the automation loop".
    expect(firsts['title: box_factory 1']).toBeLessThan(30);
    const firstThing = Math.min(...Object.entries(firsts).flatMap(([what, at]) => (what.startsWith('thing:') ? [at] : [])));
    // The one who works out the best deal saves up instead.
    if (player.name !== 'best deal') expect(firstThing).toBeLessThan(75);
    // Love that feeds on itself once reached 10^260 in twenty minutes.
    if (!process.env.TRY) expect(end).toBeGreaterThan(12 * 60);
  });
});
