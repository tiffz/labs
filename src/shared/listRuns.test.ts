import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { listRuns } from '../../scripts/lib/listRuns.mjs';

/** GitHub's runs query stops at 1,000 results without a word, so reports undercounted busy weeks. */
type Run = { id: number; created_at: string };
type Page = { total_count: number; workflow_runs: Run[] };

const run = (id: number, created_at: string): Run => ({ id, created_at });
const many = (count: number, at = '2026-12-29T12:00:00Z') =>
  Array.from({ length: count }, (_, i) => run(i + 1, at));

/** Answers like GitHub: whole-second ranges that include both ends, and 100 runs to a page. */
function github(all: Run[], change: (body: Page, page: number) => Page = (body) => body) {
  return async (path: string) => {
    const [, from, to, page] = /created=(\S+?)\.\.(\S+?)&per_page=100&page=(\d+)$/.exec(path)!;
    const hits = all.filter((r) => r.created_at >= from && r.created_at <= to);
    const n = Number(page);
    return change({ total_count: hits.length, workflow_runs: hits.slice((n - 1) * 100, n * 100) }, n);
  };
}

const list = async (since: string, until: string, get: unknown): Promise<number[]> =>
  (await listRuns(new Date(since), new Date(until), { get })).map((r: { databaseId: number }) => r.databaseId);
const DAY = ['2026-12-29T00:00:00Z', '2026-12-30T00:00:00Z'] as const;

describe('listRuns', () => {
  it('reads every page of a day', async () => {
    expect(await list(...DAY, github(many(250)))).toHaveLength(250);
  });

  it('counts a run on a day boundary once, newest first', async () => {
    const runs = [
      run(1, '2026-12-27T23:59:59Z'),
      run(2, '2026-12-28T00:00:00Z'),
      run(3, '2026-12-28T23:59:59Z'),
      run(4, '2026-12-29T00:00:00Z'),
    ];
    expect(await list('2026-12-27T10:00:00Z', '2026-12-29T10:00:00Z', github(runs))).toEqual([4, 3, 2, 1]);
  });

  it('includes its start and not its end, so two windows side by side share no run', async () => {
    const runs = [run(1, '2026-12-28T10:00:00Z'), run(2, '2026-12-28T10:00:01Z')];
    const noon = '2026-12-28T10:00:00.400Z';
    expect(await list('2026-12-28T10:00:00Z', noon, github(runs))).toEqual([1]);
    expect(await list(noon, '2026-12-28T12:00:00Z', github(runs))).toEqual([2]);
  });

  it.each([
    ['a date that is not one', 'abc', '2026-12-30T00:00:00Z'],
    ['an end that is not a date', '2026-12-29T00:00:00Z', 'abc'],
    ['an empty window', DAY[0], DAY[0]],
    ['a window that ends before it starts', DAY[1], DAY[0]],
  ])('throws on %s, which would read as no runs', async (_what, since, until) => {
    await expect(list(since, until, github(many(3)))).rejects.toThrow('must be a date before its end');
  });

  it('throws on a day at the 1,000 cap', async () => {
    await expect(list(...DAY, github(many(1000)))).rejects.toThrow('1000 results');
  });

  it('throws on a short page', async () => {
    const short = github(many(250), (body, page) =>
      page === 2 ? { ...body, workflow_runs: body.workflow_runs.slice(1) } : body,
    );
    await expect(list(...DAY, short)).rejects.toThrow('249 of 250');
  });

  it('throws when a later page is empty and claims there was nothing, as GitHub does', async () => {
    const cutOff = github(many(250), (body, page) => (page === 3 ? { total_count: 0, workflow_runs: [] } : body));
    await expect(list(...DAY, cutOff)).rejects.toThrow('200 of 250');
  });

  it('counts once a run that moved to the next page while it read', async () => {
    const runs = many(150);
    const moved = github(runs, (body, page) => (page === 2 ? { ...body, workflow_runs: runs.slice(99) } : body));
    expect(await list(...DAY, moved)).toHaveLength(150);
  });
});
