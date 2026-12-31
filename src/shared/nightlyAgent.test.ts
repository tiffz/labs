import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as judge from '../../scripts/nightly/judge.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import * as limits from '../../scripts/nightly/limits.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { freshUrl, summarize } from '../../scripts/nightly/measure.mjs';

const { chooseProblems, findWorse, groupContrastFaults, mergeBlockers, nextStep, rankProblems, readLog, settleLog, uncheckedMerge, whyNotFixed } = judge;
const { limitProblems, parsePatch, undoneBy, usedToSave } = limits;

const edit = (path: string, over = {}) => ({ path, status: 'M', added: ['a'], removed: ['b'], ...over });
const contains = (text: string) => [expect.stringContaining(text)];

describe('what the nightly agent may change', () => {
  it('allows a small change to app code, its test and a lower baseline', () => {
    expect(
      limitProblems([
        edit('src/words/main.tsx', { source: "import App from './App';" }),
        edit('src/words/App.test.tsx', { added: ["import { a, b } from './a';", 'expect(b).toBe(1);'], removed: ["import { a } from './a';"] }),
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
    // The line that saves is not the line that changed.
    for (const source of ["localStorage.setItem('k', v);", 'onBlur={() => saveSong(draft)}'])
      expect(limitProblems([edit('src/a/Panel.tsx', { source })])).toEqual(contains('saves something'));
    expect(limitProblems([edit('src/a/types.ts', { savedBy: 'src/a/songStore.ts' })])).toEqual(contains('used when saving, by src/a/songStore.ts'));
  });

  it('follows what saving code uses, and stops at components', () => {
    const reached = usedToSave({
      'src/a/songStore.ts': "import { tidy } from './tidy';",
      'src/a/tidy.ts': "import type { Song } from '@/a/types';",
      'src/a/types.ts': '',
      'src/a/SaveButton.tsx': "import { Glow } from './Glow'; localStorage.getItem('x');",
      'src/a/Glow.tsx': '',
      'src/a/songStore.test.ts': "import { fake } from './fake';",
      'src/a/fake.ts': '',
    });
    expect(Object.fromEntries(reached)).toEqual({
      'src/a/songStore.ts': 'src/a/songStore.ts',
      'src/a/tidy.ts': 'src/a/songStore.ts',
      'src/a/types.ts': 'src/a/songStore.ts',
    });
  });

  describe('in this repo', () => {
    const paths = execFileSync('git', ['ls-files', 'src'], { encoding: 'utf8' })
      .split('\n')
      .filter((path) => /\.tsx?$/.test(path) && existsSync(path));
    const sources = Object.fromEntries(paths.map((path) => [path, readFileSync(path, 'utf8')]));
    const saving = usedToSave(sources);
    const isOpen = (path: string) =>
      limitProblems([edit(path, { source: sources[path], savedBy: saving.get(path) })]).length === 0;

    // Practice history, songwriting, scripts and sign-in, under names that sound harmless.
    it.each([
      'src/scales/progress/store.ts',
      'src/scales/store.tsx',
      'src/encore/originals/types.ts',
      'src/encore/originals/components/OriginalsSongWorkspace.tsx',
      'src/encore/originals/components/OriginalsWriteLyricsEditor.tsx',
      'src/encore/components/SongPage.tsx',
      'src/encore/spotify/pkce.ts',
      'src/lyrefly/script/useScriptAutosave.ts',
      'src/lyrefly/script/ScriptRichTextEditor.tsx',
      'src/melodia/storage.ts',
      'src/midi/store.tsx',
      'src/count/hooks/useSongProfiles.ts',
    ])('keeps %s closed', (path) => {
      expect(sources[path], 'moved? name its new home here').toBeDefined();
      expect(isOpen(path)).toBe(false);
    });

    it('leaves enough open to be worth running', () => {
      const code = paths.filter((path) => !/\.(?:test|spec)\./.test(path));
      expect(code.filter(isOpen).length / code.length).toBeGreaterThan(0.3);
    });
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
    'e2e/helpers/axeAudit.ts',
    'e2e/smoke/responsive-all-apps.spec.ts',
    'scripts/css-important-baseline.json',
    '.husky/pre-push',
  ])('leaves %s to a person', (path) => {
    expect(limitProblems([edit(path)])).toEqual(contains('outside the app code'));
  });

  it.each([
    ['it.skip(', "it.skip('plays', () => {})"],
    ['it.skipIf(', "it.skipIf(true)('plays', () => {})"],
    ['eslint-disable', '// eslint-disable-next-line no-console'],
    ['@ts-ignore', '// @ts-ignore'],
    ['!important', 'color: red !important;'],
  ])('refuses %s, which quiets a check', (_name, line) => {
    expect(limitProblems([edit('src/words/App.tsx', { added: [line] })])).toEqual(contains('works around a check'));
  });

  it.each(['page-load', 'bundle-size'])('refuses to raise the %s baseline, or to add to it', (name) => {
    const change = (after: object) =>
      limitProblems([edit(`docs/${name}-baseline.json`, { before: { '/words/': 600 }, after })]);
    expect(change({ '/words/': 601 })).toEqual(contains('/words/: 600 to 601'));
    expect(change({ '/words/': 600, '/new/': 5 })).toEqual(contains('/new/: 0 to 5'));
    expect(change({ '/words/': 599 })).toEqual([]);
  });

  it('refuses to delete a test or change what an old one says', () => {
    expect(limitProblems([edit('src/words/App.test.tsx', { status: 'D' })])).toEqual(contains('deletes a test'));
    const rewrite = (added: string[], removed: string[]) => limitProblems([edit('e2e/smoke/a.spec.ts', { added, removed })]);
    expect(rewrite(['expect(a).toEqual({});'], ['expect(a).toHaveLength(3);'])).toEqual(contains('rewrites an existing test'));
    expect(rewrite(['    old();', 'more();'], ['  old();'])).toEqual([]);
  });

  it('knows an undo branch by the commit it names', () => {
    expect(undoneBy('nightly/revert-c303703b')).toBe('c303703b');
    expect(undoneBy('nightly/revert-words-paint')).toBe('');
    expect(undoneBy('nightly/words-paint')).toBeNull();
    expect(limits.judgeBranch('nightly/revert-words-paint')).toEqual(contains('names no commit'));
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
    Array.from({ length: loads }, (_, i) => ({ paint: paint + i * 20, painted: 'h1.', shift: 0, kb: 500, elements: 100, errors: [], ...over })),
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

  it('skips every sibling page covered by a single needs-person log entry (`also`)', () => {
    const problem = (id: string, app: string) => ({ id, app, cost: 1, says: '' });
    const { open, skipped } = chooseProblems({
      problems: [
        problem('/zines/ a11y:color-contrast', 'zines'),
        problem('/scales/ a11y:color-contrast', 'scales'),
        problem('/lyrefly/ a11y:color-contrast', 'lyrefly'),
        problem('/chords/ paint', 'chords'),
      ],
      held: [],
      log: [
        {
          problem: '/zines/ a11y:color-contrast',
          also: ['/scales/ a11y:color-contrast', '/lyrefly/ a11y:color-contrast'],
          outcome: 'needs-person',
        },
      ],
      busy: {},
    });
    expect(open.map((p: { id: string }) => p.id)).toEqual(['/chords/ paint']);
    expect(skipped.map((p: { id: string }) => p.id)).toEqual([
      '/zines/ a11y:color-contrast',
      '/scales/ a11y:color-contrast',
      '/lyrefly/ a11y:color-contrast',
    ]);
  });

  it('groups contrast faults by normalized colour pair so one cause produces one log entry', () => {
    const grouped = groupContrastFaults([
      { id: '/zines/ a11y:color-contrast', fg: '#FFFFFF', bg: '#7c3aed' },
      { id: '/scales/ a11y:color-contrast', fg: ' #ffffff ', bg: '#7C3AED' },
      { id: '/lyrefly/ a11y:color-contrast', fg: '#ffffff', bg: '#7c3aed' },
      { id: '/drums/ a11y:color-contrast', fg: '#6b7280', bg: '#f9fafb' },
      // Duplicate page on the same pair does not duplicate `also`.
      { id: '/scales/ a11y:color-contrast', fg: '#ffffff', bg: '#7c3aed' },
    ]);
    expect(grouped).toEqual([
      {
        pair: '#ffffff on #7c3aed',
        problem: '/zines/ a11y:color-contrast',
        also: ['/scales/ a11y:color-contrast', '/lyrefly/ a11y:color-contrast'],
      },
      {
        pair: '#6b7280 on #f9fafb',
        problem: '/drums/ a11y:color-contrast',
        also: [],
      },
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

  it('needs the fault to be there before the change', () => {
    const healthy = page(3000);
    const jumpy = page(3000, { shift: 0.3 });
    const throwing = page(3000, { errors: ['TypeError: x'] });
    for (const measure of ['opens', 'errors', 'shift']) expect(whyNotFixed(`/a/ ${measure}`, ...both(healthy, healthy))).not.toBeNull();
    expect(whyNotFixed('/a/ opens', ...both({ failed: 'timeout' }, healthy))).toBeNull();
    expect(whyNotFixed('/a/ shift', ...both(jumpy, healthy))).toBeNull();
    expect(whyNotFixed('/a/ shift', ...both(jumpy, jumpy))).toContain('still jumps');
    expect(whyNotFixed('/a/ errors', ...both(throwing, healthy))).toBeNull();
    expect(whyNotFixed('/a/ errors', ...both(throwing, throwing))).toContain('still throws');
    expect(whyNotFixed('/a/ errors', ...both({ ...throwing, threw: 1 }, healthy))).toContain('too few to prove');
    expect(whyNotFixed('/a/ paint', ...both({ failed: 'timeout' }, healthy))).toContain('did not open before');
  });

  it('counts accessibility faults from the recorded baseline', () => {
    const phone = (count: number) => ({ phone: { '/a/': { a11y: { label: count } } }, pages: {} });
    expect(whyNotFixed('/a/ a11y:label', phone(2), { phone: {}, pages: {} })).toBeNull();
    expect(whyNotFixed('/a/ a11y:label', phone(2), phone(2))).toContain('still 2 fault(s)');
  });

  it('names every way another page got worse', () => {
    const worse = (over: Record<string, unknown>, paint = 3000) => findWorse({ '/b/': page(3000) }, { '/b/': page(paint, over) });
    expect(worse({})).toEqual([]);
    expect(worse({}, 3060)).toEqual([]);
    // A little slower on every load, then a lot slower.
    expect(worse({}, 3200)).toEqual(contains('main content went from'));
    expect(worse({}, 4000)).toEqual(contains('main content went from'));
    expect(worse({ shift: 0.2 })).toEqual(contains('jumps 0.2'));
    expect(worse({ kb: 700 })).toEqual(contains('downloads 700 KB'));
    expect(worse({ errors: ['TypeError: x'] })).toEqual(contains('now throws'));
    expect(worse({ elements: 12 })).toEqual(contains('shows 12 elements'));
    expect(findWorse({ '/b/': page(3000) }, { '/b/': { failed: 'timeout' } })).toEqual(contains('no longer opens'));
  });
});

it('is not blinded by one slow load', () => {
  const before = { '/b/': { ...page(3000), paint: [3000, 3040, 9000] } };
  expect(findWorse(before, { '/b/': { ...page(5000), paint: [5000, 5100, 5200] } })).toEqual(contains('main content went from'));
  expect(findWorse(before, { '/b/': { ...page(3000), paint: [3000, 3200, 9000] } })).toEqual([]);
});

it('asks the live site for a page it has never been asked for', () => {
  expect(freshUrl('https://x', '/a/', 7)).toBe('https://x/a/?liveCheck=7');
  expect(freshUrl('https://x', '/a/?b=1#/c?d', 7)).toBe('https://x/a/?b=1&liveCheck=7#/c?d');
});

describe('what the agent remembers and does next', () => {
  const comment = (entry: object, author_association = 'OWNER') => ({
    author_association,
    body: `Fixed it.\n\n<!-- nightly ${JSON.stringify(entry)} -->`,
  });
  const issue = { state: 'OPEN' };
  const green = { conclusion: 'success', databaseId: 1 };
  const red = { conclusion: 'failure', databaseId: 2 };
  const pull = (headRefName: string, number = 7) => ({ number, headRefName });
  const step = (over = {}) => nextStep({ issue, log: [], pulls: [], mainRun: green, ...over }).do;

  it('ignores what strangers write in the log', () => {
    const entry = { problem: '/a/ paint', outcome: 'gave-up' };
    expect(readLog([comment(entry), comment(entry, 'NONE'), comment(entry, 'CONTRIBUTOR')])).toEqual([entry]);
    expect(readLog([{ author_association: 'OWNER', body: 'Nice work' }, comment({ outcome: 'made-up' })])).toEqual([]);
  });

  it('can say that a night had nothing to do, and the next night starts as usual', () => {
    const quiet = { problem: 'none', outcome: 'quiet' };
    expect(readLog([comment(quiet)])).toEqual([quiet]);
    expect(step({ log: [quiet] })).toBe('pick');
  });

  it('stops when the log issue is closed or missing', () => {
    expect(step({ issue: { state: 'CLOSED' }, mainRun: red })).toBe('stop');
    expect(step({ issue: null })).toBe('stop');
  });

  it('stops when agent-loops refuses start (budget, master switch, or stop state)', () => {
    const result = nextStep({
      issue,
      log: [],
      pulls: [],
      mainRun: red,
      loopBlockers: ["the week's plan usage is 65% (limit 60%)"],
    });
    expect(result.do).toBe('stop');
    expect(result.why).toContain('65%');
  });

  it('deals with trouble before new work', () => {
    const merged = [{ outcome: 'merged', sha: 'abc', problem: '/a/ paint', pr: 5 }];
    expect(step()).toBe('pick');
    expect(step({ log: merged })).toBe('check-live');
    expect(step({ log: [...merged, { outcome: 'kept', problem: '/a/ paint' }] })).toBe('pick');
    expect(step({ pulls: [pull('nightly/words-paint')] })).toBe('finish-pr');
    expect(step({ mainRun: red, log: merged, pulls: [pull('nightly/words-paint')] })).toBe('fix-main');
    expect(step({ mainRun: red, log: merged, pulls: [pull('nightly/revert-abc1234')] })).toBe('finish-pr');
    expect(step({ mainRun: { ...red, newerIsRunning: true } })).toBe('wait');
  });

  it('does not forget a live check because something else was logged since', () => {
    const merged = { outcome: 'merged', sha: 'abc', problem: '/a/ paint', pr: 5 };
    for (const outcome of ['needs-person', 'gave-up', 'fixed-main', 'kept', 'quiet'])
      expect(step({ log: [merged, { outcome, problem: 'main ci' }] }), outcome).toBe('check-live');
    for (const outcome of ['needs-person', 'reverted', 'kept'])
      expect(uncheckedMerge([merged, { outcome, problem: '/a/ paint' }]), outcome).toBeUndefined();
  });

  it('leaves a pull request that waits for a person, and starts something else', () => {
    const log = [{ outcome: 'needs-person', problem: '/a/ paint', pr: 7 }];
    expect(step({ log, pulls: [pull('nightly/a-paint')] })).toBe('pick');
    expect(step({ log, pulls: [pull('nightly/a-paint'), pull('nightly/b-paint', 8)] })).toBe('finish-pr');
  });

  it('believes a merge only when GitHub does, and takes the commit from there', () => {
    const line = (pr: number, outcome: string) => ({ problem: '/a/ paint', pr, outcome });
    const log = [line(1, 'merged'), line(2, 'merged'), line(2, 'merged'), line(3, 'gave-up')];
    expect(settleLog(log, { 2: 'abc' })).toEqual([{ ...line(2, 'merged'), sha: 'abc' }, line(3, 'gave-up')]);
  });
});

describe('what stands between a pull request and main', () => {
  const now = 10_000_000;
  const evidence = (paint: number, from = 'build') => ({ from, at: now - 60_000, dirty: false, phone: {}, pages: { '/words/': page(paint) } });
  const ready = {
    issue: { state: 'OPEN' },
    pull: { headRefName: 'nightly/words-paint', headRefOid: 'abc', baseRefName: 'main', state: 'OPEN', isDraft: false, isCrossRepository: false },
    problem: '/words/ paint',
    undo: null,
    log: [{ outcome: 'merged', sha: 'abc1234def', problem: '/words/ paint' }],
    now,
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
    ['"live" numbers are not from live', { evidence: { ...ready.evidence, live: evidence(9500) } }],
    ['"before" numbers are not from build', { evidence: { ...ready.evidence, before: evidence(9000, 'live') } }],
    ['"live" numbers are over an hour old', { now: now + 60 * 60 * 1000 }],
    ['"live" could not open /words/', { evidence: { ...ready.evidence, live: { ...evidence(1, 'live'), pages: { '/words/': { failed: 'timeout' } } } } }],
    ['not fixed', { evidence: { ...ready.evidence, after: evidence(8900) } }],
    ['check "e2e" has not passed', { checks: ready.checks.filter(({ name }) => name !== 'e2e') }],
    ['"CodeQL": fail', { checks: [...ready.checks.slice(0, 4), { name: 'CodeQL', bucket: 'fail' }] }],
    ['CI is not known to be red', { problem: 'main ci', evidence: null }],
    ['CI is not known to be red', { problem: 'main ci', evidence: null, mainRun: { conclusion: 'failure', newerIsRunning: true } }],
  ])('refuses when: %s', (reason, over) => {
    expect(why(over)).toEqual(contains(reason));
  });

  it('asks for every app when shared code changed', () => {
    const missing = ['before', 'after', 'live'].map((side) => `"${side}" did not measure /drums/`);
    for (const path of ['src/shared/ui/fonts.css', 'src/index.html', 'src/somewhereNew/x.ts'])
      expect(why({ changed: [path] }), path).toEqual(missing);
    expect(why({ changed: ['src/labsHome/Home.tsx'], allPages: ['/words/', '/drums/', '/'] })).toEqual(
      ['before', 'after', 'live'].map((side) => `"${side}" did not measure /`),
    );
  });

  it('refuses to clear another page on one load', () => {
    const pages = { '/words/': page(3000), '/drums/': page(3000, {}, 1) };
    const gaps = why({ changed: ['src/drums/App.tsx'], evidence: { ...ready.evidence, after: { ...evidence(3000), pages } } });
    expect(gaps).toContain('"after" loaded /drums/ fewer than 3 times');
  });

  it('lets the repaired page be down until the repair, and no other', () => {
    const down = { failed: 'timeout' };
    const over = (after: object) => ({
      problem: '/words/ opens',
      evidence: {
        before: { ...evidence(1), pages: { '/words/': down } },
        after: { ...evidence(1), pages: { '/words/': after } },
        live: { ...evidence(1, 'live'), pages: { '/words/': down } },
      },
    });
    expect(why(over(page(3000)))).toEqual([]);
    expect(why(over(down)).join()).toContain('"after" could not open /words/');
  });

  it('lets an exact undo through without numbers, but never without the checks', () => {
    const undo = { undo: 'abc1234', evidence: null, mainRun: { conclusion: 'failure' } };
    expect(why(undo)).toEqual([]);
    expect(why({ ...undo, limits: ['is not an exact undo'] })).toEqual(contains('exact undo'));
    expect(why({ ...undo, checks: [] })).toHaveLength(4);
    for (const undone of ['', 'def5678']) expect(why({ ...undo, undo: undone })).toEqual(contains('does not list as our merge'));
  });
});

describe('the weekly plan usage it is given', () => {
  /** The real command, with a stand-in for `gh` that finds nothing on GitHub. */
  const next = (...args: string[]) => {
    const bin = mkdtempSync(join(tmpdir(), 'nightly-gh-'));
    try {
      const gh = `#!/bin/sh\nif [ "$1" = repo ]; then echo '{"nameWithOwner":"a/b"}'; else echo '[]'; fi\n`;
      writeFileSync(join(bin, 'gh'), gh, { mode: 0o755 });
      const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
      return JSON.parse(execFileSync('node', ['scripts/nightly.mjs', 'next', ...args], { env, encoding: 'utf8' })) as { do: string; why: string };
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  };

  it.each([
    ['no number', []],
    ['an empty one', ['--usage', '']],
    ['a blank', ['--usage', ' ']],
    ['a minus', ['--usage=-5']],
    ['a share, not a percent', ['--usage', '0.85']],
  ])('stops on %s', (_name, args) => {
    expect(next(...args)).toEqual({ do: 'stop', why: expect.stringContaining('plan usage is unknown') });
  });

  it('takes a low number, even 0', () => {
    expect(next('--usage', '0').why).not.toContain('usage');
  });
});
