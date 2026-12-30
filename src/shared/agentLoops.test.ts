import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as rules from '../../scripts/lib/agentLoops.mjs';

const { judgeLoop, readEntry, revertedIn, whyNotPropose, whyNotStart } = rules;

/** Agents nobody watches (docs/AGENT_LOOPS.md). The audit fixer failed for 79 days and reported success. */
const NOW = Date.parse('2026-12-26T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const loop = { id: 'fixer', on: true, watchFrom: ago(100), maxQuietDays: 14, branch: 'fix-bot/' };
const REPO = { full_name: 'tiffz/labs' };

let sha = 0;
function pull(days: number, over: object = {}) {
  sha += 1;
  return {
    created_at: ago(days), closed_at: ago(days), merged_at: ago(days), state: 'closed',
    merge_commit_sha: String(sha), head: { ref: 'fix-bot/x', repo: REPO }, base: { repo: REPO }, ...over,
  };
}
const thrownAway = (days: number) => pull(days, { merged_at: null });
const waiting = (days: number) => pull(days, { merged_at: null, closed_at: null, state: 'open' });
const comment = (days: number, body: string, login = 'tiffz') => ({ created_at: ago(days), body, user: { login } });
const beat = (id: string) => `Nothing to fix.\n\n<!-- loop {"id":"${id}"} -->`;
const judge = (facts: object, over: object = {}) =>
  judgeLoop({ ...loop, ...over }, { pulls: [], comments: [], revertedShas: new Set(), ...facts }, NOW);

describe('judging a loop by what it left on GitHub', () => {
  it('calls a loop broken when it has left nothing', () => {
    expect(judge({})).toMatchObject({ state: 'broken', why: [expect.stringContaining('100 days')] });
  });

  it('gives a new loop time before judging it', () => {
    expect(judge({}, { watchFrom: ago(3) }).state).toBe('ok');
  });

  it('accepts a quiet run that logged itself, or a recent pull request', () => {
    expect(judge({ comments: [comment(2, beat('fixer'))] }).state).toBe('ok');
    expect(judge({ pulls: [pull(2)] }).state).toBe('ok');
  });

  it('ignores another loop, a stranger, and a pull request from a fork', () => {
    const fork = pull(1, { head: { ref: 'fix-bot/x', repo: { full_name: 'someone/labs' } } });
    expect(judge({ comments: [comment(1, beat('other'))] }).state).toBe('broken');
    expect(judge({ comments: [comment(1, beat('fixer'), 'stranger')] }).state).toBe('broken');
    expect(judge({ pulls: [fork] }).state).toBe('broken');
  });

  it("reads a loop's own log format", () => {
    const comments = [comment(1, 'Merged.\n\n<!-- nightly {"outcome":"merged"} -->')];
    expect(judge({ comments }, { marker: 'nightly' }).state).toBe('ok');
  });

  it('stops a loop at two undone merges, not one, and forgets old ones', () => {
    const pulls = [pull(1), pull(2), pull(40)];
    const undone = (...which: number[]) => new Set(which.map((i) => pulls[i].merge_commit_sha));
    expect(judge({ pulls, revertedShas: undone(0) }).state).toBe('ok');
    expect(judge({ pulls, revertedShas: undone(0, 2) }).state).toBe('ok');
    expect(judge({ pulls, revertedShas: undone(0, 1) }).state).toBe('stop');
  });

  it('stops a loop whose last three pull requests were thrown away', () => {
    expect(judge({ pulls: [thrownAway(1), thrownAway(2), thrownAway(3)] }).state).toBe('stop');
    expect(judge({ pulls: [pull(1), thrownAway(2), thrownAway(3), thrownAway(4)] }).state).toBe('ok');
  });

  it('stops a loop that piles up open pull requests', () => {
    expect(judge({ pulls: [waiting(1), waiting(2)] }).state).toBe('ok');
    expect(judge({ pulls: [waiting(1), waiting(2), waiting(60)] }).state).toBe('stop');
  });

  it('does not judge a loop that is off', () => {
    expect(judge({}, { on: false }).state).toBe('off');
  });

  it('finds the commits a revert names', () => {
    const undone = 'a'.repeat(40);
    expect(revertedIn([`Revert "x" (#9)\n\nThis reverts commit ${undone}.`, 'feat: y'])).toEqual(new Set([undone]));
  });

  it('survives a damaged data line', () => {
    expect(readEntry(comment(1, '<!-- loop {bad} -->'), 'loop')).toBeNull();
  });
});

describe('starting a run', () => {
  const ready = { loop, switchState: 'open', health: { state: 'ok', why: [] }, usagePercent: 10, maxUsage: 60 };
  const why = (over: object) => whyNotStart({ ...ready, ...over }).join();

  it('goes when everything allows it, even if the loop has been quiet', () => {
    expect(why({})).toBe('');
    expect(why({ health: { state: 'broken', why: ['quiet'] } })).toBe('');
  });

  it.each([
    ['unknown loop', { loop: undefined }, 'not in'],
    ['loop off', { loop: { ...loop, on: false } }, 'off in'],
    ['switch issue closed', { switchState: 'closed' }, 'switches every loop off'],
    ['switch issue missing', { switchState: undefined }, 'switches every loop off'],
    ['health says stop', { health: { state: 'stop', why: ['two undone'] } }, 'two undone'],
    ['budget spent', { usagePercent: 60 }, 'limit 60%'],
    ['usage unknown', { usagePercent: NaN }, 'unknown'],
  ])('refuses: %s', (_name, over, expected) => {
    expect(why(over)).toContain(expected);
  });
});

describe('product proposals', () => {
  const limits = { minDaysApart: 28, maxOpen: 2, pauseAfterNos: 3, pauseDays: 42 };
  const idea = (days: number, over: object = {}) => ({
    created_at: ago(days), closed_at: ago(days), state: 'closed', state_reason: 'completed', user: { login: 'tiffz' }, ...over,
  });
  const no = (days: number) => idea(days, { state_reason: 'not_planned' });
  const open = (days: number) => idea(days, { state: 'open', closed_at: null });
  const why = (...issues: object[]) => whyNotPropose(issues, limits, NOW).join();

  it('allows the first one', () => expect(why()).toBe(''));
  it('keeps them apart', () => {
    expect(why(idea(27))).toContain('28 days');
    expect(why(idea(29))).toBe('');
  });
  it('caps how many wait', () => {
    expect(why(open(30), open(60))).toContain('already wait');
    expect(why(open(30))).toBe('');
  });
  it('pauses after three noes in a row, for a while', () => {
    expect(why(no(30), no(60), no(90))).toContain('said no');
    expect(why(no(30), idea(60), no(90))).toBe('');
    expect(why(no(43), no(60), no(90))).toBe('');
  });
  it('ignores issues strangers open', () => {
    expect(why({ ...open(1), user: { login: 'stranger' } })).toBe('');
  });
});

it('every loop in the roster can be judged', () => {
  const { loops, maxWeeklyUsagePercent } = JSON.parse(readFileSync('docs/agent-loops.json', 'utf8'));
  expect(maxWeeklyUsagePercent).toBeLessThan(100);
  for (const each of loops) {
    expect(each.branch, each.id).toMatch(/^(claude\/)?[\w-]+\/$/);
    expect(Date.parse(each.watchFrom), each.id).not.toBeNaN();
    expect(each.maxQuietDays, each.id).toBeGreaterThan(0);
    expect(typeof each.on, each.id).toBe('boolean');
  }
});
