import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { quarantinedTests, quarantineIssue, skipQuarantined } from '../../scripts/e2eQuarantine.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { listedTests, unreachedByLane } from '../../scripts/e2eReach.mjs';

/** One test as `playwright test --list --reporter=json` reports it. */
const listed = (description?: string, { projectName = 'e2e', tags = ['flaky'] } = {}) =>
  listedTests(
    {
      suites: [
        {
          title: 'e2e/smoke/x.spec.ts',
          specs: [
            {
              title: 'beat 1',
              file: 'e2e/smoke/x.spec.ts',
              tags,
              tests: [{ projectName, annotations: description ? [{ type: 'quarantine', description }] : [] }],
            },
          ],
        },
      ],
    },
    '/repo'
  );
const judge = (...args: Parameters<typeof listed>) => quarantinedTests(listed(...args), '2026-12-19')[0];

describe('quarantined browser tests', () => {
  it('reads the date and the reason off the test', () => {
    expect(judge('2026-12-18: early on slow runners')).toEqual({
      name: 'e2e/smoke/x.spec.ts › beat 1',
      since: '2026-12-18',
      reason: 'early on slow runners',
      fixBy: '2026-12-25',
      overdue: false,
    });
    expect(quarantinedTests(listed(undefined, { tags: [] }), '2026-12-19')).toEqual([]);
  });

  it('is overdue the day after the deadline, not on it', () => {
    expect(judge('2026-12-12: x').overdue).toBe(false);
    expect(judge('2026-12-11: x').overdue).toBe(true);
  });

  it.each([
    ['no reason', undefined],
    ['no date', 'flaky on CI'],
    ['a date and nothing else', '2026-12-18: '],
    ['an impossible date', '2026-13-40: x'],
    ['a date in the future, which would move the deadline', '2027-12-18: x'],
  ])('rejects %s', (_, description) => {
    expect(judge(description).problem).toBeTruthy();
  });

  it('rejects a visual test: a screenshot diff needs a verdict, not a week off', () => {
    expect(judge('2026-12-18: x', { projectName: 'visual' }).problem).toContain('no quarantine');
  });

  it('puts overdue tests in the issue title, and has no issue when nothing is quarantined', () => {
    const tests = [...listed('2026-12-18: new'), ...listed('2026-12-01: old')];
    const issue = quarantineIssue(quarantinedTests(tests, '2026-12-19'), 'failure');
    expect(issue.title).toBe('2 browser test(s) in quarantine, 1 overdue');
    expect(issue.body).toContain('Fix by 2026-12-08. old');
    expect(issue.body).toContain('Last nightly run of them: failure');
    expect(quarantineIssue([], 'success')).toBeNull();
  });

  it('may empty a spec, while a spec with none set aside must still run something', () => {
    expect(skipQuarantined("test('x', { tag: '@flaky' })")).toBe('--grep-invert @flaky --pass-with-no-tests');
    expect(skipQuarantined("test('x')")).toBe('--grep-invert @flaky');
  });

  it('may leave CI but not the nightly', () => {
    const smoke = [['--project=e2e', '--grep-invert', '@soak|@flaky']];
    const ci = 'CI full mode (Dependabot, src/shared, workflows, package.json)';
    const lanes = [
      { name: ci, invocations: smoke },
      { name: 'nightly', invocations: smoke },
    ];
    const missed = unreachedByLane(listed('2026-12-18: x'), lanes);
    expect(missed[ci]).toEqual([]);
    expect(missed.nightly).toHaveLength(1);
  });
});
