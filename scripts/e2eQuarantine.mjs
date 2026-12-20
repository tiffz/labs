/**
 * Browser tests set aside for a week because they fail without a cause in the change under test.
 *
 * The tag and its reason sit on the test, so there is no second list to fall out of step:
 *
 *   test('title', { tag: '@flaky', annotation: { type: 'quarantine', description: '2026-12-19: why, or a link' } }, …)
 *
 * PRs and pushes skip it, the nightly runs it, and one GitHub issue names it until it is fixed or
 * deleted. Removing the tag changes the spec, so CI runs it ten times before it blocks anyone again
 * (e2eRepeat.mjs). Pure part; guard: src/shared/e2eQuarantine.test.ts.
 */

export const QUARANTINE_TAG = '@flaky';
export const QUARANTINE_DAYS = 7;

/**
 * Playwright flags that leave quarantined tests out of a run of one spec. When they are all it holds,
 * running nothing is right. For any other spec Playwright still fails on "no tests found", so a wrong
 * path or an outdated --grep stays loud.
 *
 * @param {string} specSource
 */
export function skipQuarantined(specSource) {
  return `--grep-invert ${QUARANTINE_TAG}${specSource.includes(QUARANTINE_TAG) ? ' --pass-with-no-tests' : ''}`;
}

const addDays = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * @param {ReturnType<typeof import('./e2eReach.mjs').listedTests>} tests
 * @param {string} today YYYY-MM-DD
 */
export function quarantinedTests(tests, today) {
  return tests
    .filter((t) => t.tags.includes(QUARANTINE_TAG))
    .map((t) => {
      const name = `${t.file} › ${t.title}`;
      const note = t.annotations.find((a) => a.type === 'quarantine')?.description ?? '';
      const [, since, reason] = /^(\d{4}-\d{2}-\d{2}): (\S.*)$/.exec(note) ?? [];
      if (t.project !== 'e2e') {
        return { name, problem: `is in the ${t.project} project, which has no quarantine. Judge the diff instead.` };
      }
      // Date.parse turns 2026-02-30 into March 2, which would move the deadline.
      if (!since || Number.isNaN(Date.parse(since)) || addDays(since, 0) !== since) {
        return { name, problem: `needs annotation: { type: 'quarantine', description: 'YYYY-MM-DD: why' }.` };
      }
      if (since > today) return { name, problem: `is quarantined from ${since}, which is in the future.` };
      const fixBy = addDays(since, QUARANTINE_DAYS);
      return { name, since, reason, fixBy, overdue: today > fixBy };
    });
}

/**
 * Quarantined tests that are not on the base branch. Without this, tagging a new test `@flaky` would
 * merge it with no run at all. `unknown` holds titles built at run time, which no source text shows.
 *
 * @param {ReturnType<typeof import('./e2eReach.mjs').listedTests>} tests
 * @param {(file: string) => string | null} baseSource null when the base branch has no such file
 * @param {(file: string) => string} headSource
 */
export function newQuarantines(tests, baseSource, headSource) {
  const added = [];
  const unknown = [];
  for (const t of tests.filter((t) => t.tags.includes(QUARANTINE_TAG))) {
    const name = `${t.file} › ${t.title}`;
    const shows = (source) => ["'", '"', '`'].some((q) => source.includes(`${q}${t.ownTitle}${q}`));
    const base = baseSource(t.file);
    if (base === null) added.push(name);
    else if (shows(base)) continue;
    else if (shows(headSource(t.file))) added.push(name);
    else unknown.push(name);
  }
  return { added, unknown };
}

/**
 * The tracking issue, or null when nothing is quarantined.
 *
 * @param {ReturnType<typeof quarantinedTests>} quarantined
 * @param {string} nightly how last night's run of them ended
 */
export function quarantineIssue(quarantined, nightly) {
  if (quarantined.length === 0) return null;
  const overdue = quarantined.filter((q) => q.overdue).length;
  const line = (q) =>
    q.problem ? `- \`${q.name}\` ${q.problem}` : `- ${q.overdue ? '**Overdue.** ' : ''}\`${q.name}\`\n  Fix by ${q.fixBy}. ${q.reason}`;
  return {
    title: `${quarantined.length} browser test(s) in quarantine${overdue ? `, ${overdue} overdue` : ''}`,
    body: [
      'No PR runs these tests, so what they cover is unguarded. Fix each one and remove its tag, or delete it.',
      '',
      ...quarantined.map(line),
      '',
      `Last nightly run of them: ${nightly}. Rules: docs/FLAKY_TESTS.md § Quarantine policy.`,
    ].join('\n'),
  };
}
