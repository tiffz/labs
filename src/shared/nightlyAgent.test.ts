import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as judge from '../../scripts/nightly/judge.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import * as limits from '../../scripts/nightly/limits.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { summarize } from '../../scripts/nightly/measure.mjs';

const { chooseProblems, findWorse, mergeBlockers, nextStep, rankProblems, readLog, whyNotFixed } = judge;
const { limitProblems, parsePatch } = limits;

const edit = (path: string, over = {}) => ({ path, status: 'M', added: ['a'], removed: ['b'], ...over });
const contains = (text: string) => [expect.stringContaining(text)];

describe('what the nightly agent may change', () => {
  it('allows a small change to app code, its test and a lower baseline', () => {
    expect(
      limitProblems([
        edit('src/words/main.tsx', { source: "import App from './App';" }),
        edit('src/words/App.test.tsx'),
        edit('e2e/smoke/phoneFloorBaseline.json', {
          before: { '/words/': { a11y: { label: 2 }, smallText: 9 } },
          after: { '/words/': { smallText: 9 } },
        }),
      ]),
    ).toEqual([]);
  });

  it.each([
    'src/stanza/hooks/useStanzaDriveBackup.ts',
    'src/lyrefly/db/lyreflyDb.ts',
    'src/stanza/utils/stanzaMarkerTombstones.ts',
    'src/encore/components/performance/PerformanceSignInNotice.tsx',
    'src/shared/google/labsGoogleSession.ts',
    'src/shared/debug/labsDebugAccess.ts',
    'src/gesture/components/DeletePackDialog.tsx',
  ])('leaves %s alone, by its name', (path) => {
    expect(limitProblems([edit(path)])).toEqual(contains('saving, syncing or signing in'));
  });

  it('is not fooled by words that only contain a risky one', () => {
    const near = ['src/encore/ui/Synchronizable.tsx', 'src/drums/driverSeat.ts', 'src/words/asyncQueue.ts', 'src/ui/uiTokens.ts'];
    expect(limitProblems(near.map((path) => edit(path)))).toEqual([]);
  });

  it('leaves a harmless-looking file alone when it works with saved data', () => {
    const source = "import { useMemo } from 'react';\nimport { gestureRepository } from '../db/gestureRepository';";
    expect(limitProblems([edit('src/gesture/hooks/useGesturePacks.ts', { source })])).toEqual(
      contains('works with saved data or an account'),
    );
    expect(limitProblems([edit('src/a/b.ts', { source: "const m = import('../drive/upload')" })])).toEqual(
      contains('works with saved data or an account'),
    );
  });

  it.each([
    '.github/workflows/ci.yml',
    'scripts/nightly/limits.mjs',
    'package.json',
    'package-lock.json',
    'vite.config.ts',
    '.agents/skills/labs-nightly-quality/SKILL.md',
    'docs/nightly-quality.json',
    'workers/labs-session-bff/src/index.ts',
    'e2e/visual/visual-regression.spec.ts-snapshots/drums-desktop.png',
    '.husky/pre-push',
  ])('leaves %s to a person', (path) => {
    expect(limitProblems([edit(path)])).toEqual(contains('outside the app code'));
  });

  it.each([
    ['it.skip(', "it.skip('plays', () => {})"],
    ['eslint-disable', '// eslint-disable-next-line no-console'],
    ['@ts-ignore', '// @ts-ignore'],
    ['!important', 'color: red !important;'],
  ])('refuses %s, which quiets a check', (_name, line) => {
    expect(limitProblems([edit('src/words/App.tsx', { added: [line] })])).toEqual(contains('works around a check'));
  });

  it('refuses to raise a baseline, or to add to one', () => {
    const change = (after: object) =>
      limitProblems([edit('docs/page-load-baseline.json', { before: { '/words/': 600 }, after })]);
    expect(change({ '/words/': 601 })).toEqual(contains('/words/: 600 to 601'));
    expect(change({ '/words/': 600, '/new/': 5 })).toEqual(contains('/new/: 0 to 5'));
    expect(change({ '/words/': 599 })).toEqual([]);
  });

  it('refuses to delete a test or thin one out', () => {
    expect(limitProblems([edit('src/words/App.test.tsx', { status: 'D' })])).toEqual(contains('deletes a test'));
    expect(
      limitProblems([edit('e2e/smoke/a.spec.ts', { added: ['a();'], removed: ['await expect(a).toBe(1);'] })]),
    ).toEqual(contains('checks less than before'));
  });

  it('refuses a change too big to trust, and an empty one', () => {
    expect(limitProblems([edit('src/a/b.ts', { added: Array(401).fill('x'), removed: [] })])).toEqual(
      contains('changes 401 lines'),
    );
    expect(limitProblems(Array.from({ length: 16 }, (_, i) => edit(`src/a/b${i}.ts`)))).toEqual(contains('changes 16 files'));
    expect(limitProblems([])).toEqual(['changes nothing']);
  });

  it('reads a patch the way git writes it', () => {
    const patch = [
      'diff --git a/src/a/b.ts b/src/a/b.ts',
      'index 1..2 100644',
      '--- a/src/a/b.ts',
      '+++ b/src/a/b.ts',
      '@@ -1 +1,2 @@ function x() {',
      '-old',
      '+new',
      '+more',
      'diff --git a/src/a/gone.test.ts b/src/a/gone.test.ts',
      'deleted file mode 100644',
      '--- a/src/a/gone.test.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-expect(1)',
      'diff --git a/src/a/pic.html b/src/a/pic.html',
      'Binary files a/src/a/pic.html and b/src/a/pic.html differ',
      '',
    ].join('\n');
    expect(parsePatch(patch)).toMatchObject([
      { path: 'src/a/b.ts', status: 'M', binary: false, added: ['new', 'more'], removed: ['old'] },
      { path: 'src/a/gone.test.ts', status: 'D', removed: ['expect(1)'] },
      { path: 'src/a/pic.html', binary: true },
    ]);
  });
});

/** Loads around `paint`, as spread out as real ones. */
const page = (paint: number, over: Record<string, unknown> = {}, loads = 5) => ({
  ...summarize(
    Array.from({ length: loads }, (_, i) => ({ paint: paint + i * 20, painted: 'h1.', shift: 0, kb: 500, errors: [], ...over })),
  ),
});

describe('which problem comes first', () => {
  const tiers = { drums: { tier: 'protected' }, midi: { tier: 'experimental' } };

  it('puts the worst first, and weighs it by how much the app matters', () => {
    const live = { '/drums/': page(4000), '/words/': page(13_000), '/midi/': page(4000), '/ok/': page(1500) };
    expect(rankProblems({ live, phone: {}, tiers }).map((p: { id: string }) => p.id)).toEqual([
      '/words/ paint',
      '/drums/ paint',
      '/midi/ paint',
    ]);
  });

  it('sees a page that jumps, throws, is heavy, will not open, or has accessibility faults', () => {
    const live = {
      '/a/': page(1000, { shift: 0.2 }),
      '/b/': page(1000, { errors: ['TypeError: x'] }),
      '/c/': page(1000, { kb: 5000 }),
      '/d/': { failed: 'timeout' },
    };
    const phone = { '/e/': { a11y: { label: 2 }, smallText: 40 } };
    const ids = rankProblems({ live, phone, tiers }).map((p: { id: string }) => p.id);
    expect(ids).toEqual(['/d/ opens', '/b/ errors', '/e/ a11y:label', '/a/ shift', '/c/ kb']);
  });

  it('skips what is held, tried twice, waiting for a person, or being changed elsewhere', () => {
    const problem = (id: string, app: string) => ({ id, app, cost: 1, says: '' });
    const { open, skipped } = chooseProblems({
      problems: [problem('/p/ x', 'p'), problem('/q/ x', 'q'), problem('/r/ x', 'r'), problem('/s/ x', 's'), problem('/t/ x', 't')],
      held: [{ match: '/p/ x', reason: 'waiting for Tiff' }],
      log: [
        { problem: '/q/ x', outcome: 'gave-up' },
        { problem: '/q/ x', outcome: 'reverted' },
        { problem: '/r/ x', outcome: 'needs-person' },
        { problem: '/t/ x', outcome: 'gave-up' },
      ],
      busy: { s: 'a-branch' },
    });
    expect(open.map((p: { id: string }) => p.id)).toEqual(['/t/ x']);
    expect(skipped.map((p: { why: string }) => p.why)).toEqual([
      'waiting for Tiff',
      'tried 2 times: needs a person',
      'waits for a person: see the log',
      'being changed in a-branch',
    ]);
  });
});

describe('whether a change helped', () => {
  const both = (before: object, after: object) => [{ pages: { '/a/': before } }, { pages: { '/a/': after } }];

  it('accepts a clear gain and refuses one inside the noise', () => {
    expect(whyNotFixed('/a/ paint', ...both(page(4000), page(3000)))).toBeNull();
    // 5% better, and the slowest load after is slower than the fastest before.
    expect(whyNotFixed('/a/ paint', ...both(page(3000), page(2940)))).toContain('not a clear gain');
    // Past the noise, but too small to matter.
    expect(whyNotFixed('/a/ paint', ...both(page(3000), page(2900)))).toContain('not a clear gain');
  });

  it('refuses a gain when one load after was as slow as before', () => {
    const after = { ...page(3000), paint: [3000, 3040, 4100] };
    expect(whyNotFixed('/a/ paint', ...both(page(4000), after))).toContain('not a clear gain');
  });

  it('refuses to conclude from one load', () => {
    expect(whyNotFixed('/a/ paint', ...both(page(4000), page(2000, {}, 1)))).toContain('needs 5 loads');
  });

  it('counts accessibility faults from the recorded baseline', () => {
    const phone = (count: number) => ({ phone: { '/a/': { a11y: { label: count } } }, pages: {} });
    expect(whyNotFixed('/a/ a11y:label', phone(2), { phone: {}, pages: {} })).toBeNull();
    expect(whyNotFixed('/a/ a11y:label', phone(2), phone(2))).toContain('still 2 fault(s)');
  });

  it('names every way another page got worse', () => {
    const worse = (over: object, paint = 3000) => findWorse({ '/b/': page(3000) }, { '/b/': page(paint, over) });
    expect(worse({})).toEqual([]);
    expect(worse({}, 3060)).toEqual([]);
    expect(worse({}, 3400)).toEqual(contains('main content went from'));
    expect(worse({ shift: 0.2 })).toEqual(contains('jumps 0.2'));
    expect(worse({ kb: 700 })).toEqual(contains('downloads 700 KB'));
    expect(worse({ errors: ['TypeError: x'] })).toEqual(contains('now throws'));
    expect(findWorse({ '/b/': page(3000) }, { '/b/': { failed: 'timeout' } })).toEqual(contains('no longer opens'));
  });
});

describe('what the agent remembers and does next', () => {
  const comment = (entry: object, author_association = 'OWNER') => ({
    author_association,
    body: `Fixed it.\n\n<!-- nightly ${JSON.stringify(entry)} -->`,
  });
  const issue = { state: 'OPEN' };
  const green = { conclusion: 'success', databaseId: 1 };
  const red = { conclusion: 'failure', databaseId: 2 };
  const pull = (headRefName: string) => ({ number: 7, headRefName });
  const step = (over = {}) => nextStep({ issue, log: [], pulls: [], mainRun: green, ...over }).do;

  it('ignores what strangers write in the log', () => {
    const entry = { problem: '/a/ paint', outcome: 'gave-up' };
    expect(readLog([comment(entry), comment(entry, 'NONE'), comment(entry, 'CONTRIBUTOR')])).toEqual([entry]);
    expect(readLog([{ author_association: 'OWNER', body: 'Nice work' }, comment({ outcome: 'made-up' })])).toEqual([]);
  });

  it('stops when the log issue is closed or missing', () => {
    expect(step({ issue: { state: 'CLOSED' }, mainRun: red })).toBe('stop');
    expect(step({ issue: null })).toBe('stop');
  });

  it('deals with trouble before new work', () => {
    const merged = [{ outcome: 'merged', sha: 'abc' }];
    expect(step()).toBe('pick');
    expect(step({ log: merged })).toBe('check-live');
    expect(step({ log: [...merged, { outcome: 'kept' }] })).toBe('pick');
    expect(step({ pulls: [pull('nightly/words-paint')] })).toBe('finish-pr');
    expect(step({ mainRun: red, log: merged, pulls: [pull('nightly/words-paint')] })).toBe('fix-main');
    expect(step({ mainRun: red, log: merged, pulls: [pull('nightly/revert-abc1234')] })).toBe('finish-pr');
  });
});

describe('what stands between a pull request and main', () => {
  const evidence = (paint: number, from = 'build') => ({ from, dirty: false, phone: {}, pages: { '/words/': page(paint) } });
  const ready = {
    issue: { state: 'OPEN' },
    pull: { headRefName: 'nightly/words-paint', headRefOid: 'abc', baseRefName: 'main', state: 'OPEN', isDraft: false, isCrossRepository: false },
    problem: '/words/ paint',
    undo: false,
    evidence: { before: evidence(9000), after: evidence(3000), live: evidence(9500, 'live') },
    changed: ['src/words/main.tsx'],
    allPages: ['/words/', '/drums/'],
    measuredThisCode: true,
    measuredOldCode: true,
    head: 'abc',
    clean: true,
    limits: [],
    merges: true,
    checks: ['checks', 'build', 'vitest', 'e2e', 'CodeQL'].map((name) => ({ name, bucket: 'pass' })),
    mainRun: { conclusion: 'success' },
  };
  const why = (over: object) => mergeBlockers({ ...ready, ...over });

  it('lets a proven change through', () => {
    expect(why({})).toEqual([]);
  });

  it.each([
    ['is switched off', { issue: { state: 'CLOSED' } }],
    ['not a nightly branch', { pull: { ...ready.pull, headRefName: 'claude/words' } }],
    ['not a nightly branch', { pull: { ...ready.pull, isCrossRepository: true } }],
    ['not the code in the pull request', { head: 'def' }],
    ['not the code in the pull request', { clean: false }],
    ['limits: x', { limits: ['x'] }],
    ['conflicts with main', { merges: false }],
    ['CI is red on main', { mainRun: { conclusion: 'failure' } }],
    ['"after" numbers are from other code', { measuredThisCode: false }],
    ['"before" numbers are not from main', { measuredOldCode: false }],
    ['"live" numbers are from a build', { evidence: { ...ready.evidence, live: evidence(9500) } }],
    ['not fixed', { evidence: { ...ready.evidence, after: evidence(8900) } }],
    ['check "e2e" has not passed', { checks: ready.checks.filter(({ name }) => name !== 'e2e') }],
    ['"CodeQL": fail', { checks: [...ready.checks.slice(0, 4), { name: 'CodeQL', bucket: 'fail' }] }],
    ['CI is not red on main', { problem: 'main ci', evidence: null }],
  ])('refuses when: %s', (reason, over) => {
    expect(why(over)).toEqual(contains(reason));
  });

  it('asks for every app when shared code changed', () => {
    const gaps = why({ changed: ['src/shared/ui/fonts.css'] });
    expect(gaps).toEqual(['before', 'after', 'live'].map((side) => `"${side}" did not measure /drums/`));
  });

  it('lets an exact undo through without numbers, but never without the checks', () => {
    const undo = { undo: true, evidence: null, mainRun: { conclusion: 'failure' } };
    expect(why(undo)).toEqual([]);
    expect(why({ ...undo, limits: ['is not an exact undo'] })).toEqual(contains('exact undo'));
    expect(why({ ...undo, checks: [] })).toHaveLength(4);
  });
});
