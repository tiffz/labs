import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CAUSES_DIR,
  classesOwed,
  explainRun,
  loadCauses,
  problemsWith,
  readKnownClasses,
  runsToTrust,
  stateOf,
  weeklyTrend,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/lib/ciCauses.mjs';
import {
  failuresInJob,
  ROLL_UP_STEP,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/lib/ciFailureSpecs.mjs';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-20T00:00:00Z');
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

const knownClasses = readKnownClasses();

const step = (level: string, basis = 'measured') => ({
  because: `a ${level}`,
  level,
  basis,
  source: 'a log',
});
const cause = (over: Record<string, unknown> = {}) => ({
  id: 'a-cause',
  title: 'Something broke',
  kind: 'test',
  class: 'test-races-app',
  workflows: ['CI/CD'],
  runs: [1],
  rate: { red: 1, of: 10 },
  match: [{ test: 'a.spec.ts', error: 'late' }],
  whys: { 'Why did it fail?': [step('event'), step('code'), step('system')] },
  siblings: { search: 'every other test in the file', found: [] },
  wrongIf: 'it fails again',
  fix: { prs: [5], scope: 'case', change: 'a fix', guard: 'package.json' },
  ...over,
});
const problems = (c: unknown) => problemsWith(c, { knownClasses }) as string[];
const run = (
  databaseId: number,
  daysAgo: number,
  conclusion: string,
  causes: unknown[] = []
) => ({
  databaseId,
  conclusion,
  causes,
  unexplained: [],
  workflowName: 'CI/CD',
  createdAt: at(daysAgo),
});
const quiet = (count: number, daysAgo: number) =>
  Array.from({ length: count }, (_, i) => run(100 + i, daysAgo, 'success'));

describe('the records in docs/ci-failures', () => {
  const records = loadCauses();

  it('finds them', () => expect(records.length).toBeGreaterThan(5));
  for (const record of records) {
    it(`${record.id} is complete`, () => expect(problems(record)).toEqual([]));
  }

  /** Text any failing test can print. A pattern that matches one claims failures nobody has read. */
  const ANY_FAILURE = [
    'Error: expect(received).toBe(expected) // Object.is equality',
    'Error: expect(received).toBeLessThanOrEqual(expected)',
    'Error: expect(page).toHaveScreenshot(expected) failed',
    'Test timeout of 30000ms exceeded.',
    'Error: page.evaluate: Test timeout of 30000ms exceeded.',
    'Error: locator.click: Timeout 15000ms exceeded.',
    'Error: expect(locator).toBeVisible() failed',
  ];
  const patterns = records.flatMap(
    (r: { id: string; match?: { error: string }[] }) =>
      (r.match ?? []).map((m) => [r.id, m.error])
  );

  it('has patterns to check', () => expect(patterns.length).toBeGreaterThan(5));
  for (const [id, error] of patterns) {
    it(`${id} matches only its own failure: /${error}/`, () => {
      expect(
        ANY_FAILURE.filter((text) => new RegExp(error).test(text))
      ).toEqual([]);
    });
  }
});

describe('problemsWith', () => {
  it('accepts a complete record', () => expect(problems(cause())).toEqual([]));

  it.each<[string, Record<string, unknown>, string]>([
    [
      'a chain that stops early',
      { whys: { 'Why?': [step('event'), step('system')] } },
      'ask why at least 3 times',
    ],
    [
      'a chain that stops at the code',
      { whys: { 'Why?': [step('event'), step('code'), step('code')] } },
      'must end at level "system"',
    ],
    [
      'a measurement with no source',
      {
        whys: {
          'Why?': [
            step('event'),
            { ...step('code'), source: '' },
            step('system'),
          ],
        },
      },
      'say where you measured it',
    ],
    ['no look at what else could break', { siblings: '' }, '`siblings`'],
    ['siblings in one line of any text', { siblings: 'none found' }, '`search`'],
    ['a search with no findings, not even an empty list', { siblings: { search: 'all of e2e/' } }, '`found`'],
    ...['Drums was not checked.', 'Not checked', 'Nobody has looked at Drums', "We didn't check Drums", 'Drums has yet to be checked', 'none', 'n/a', 'None found in e2e/'].map((search): [string, Record<string, unknown>, string] => [
      `a search nobody did: ${search}`,
      { siblings: { search, found: [] } },
      'Look now',
    ]),
    [
      'a finding nobody checked',
      { siblings: { search: 'all apps', found: [{ where: 'Drums', issue: 'was not checked here' }] } },
      'Look now',
    ],
    ...[{ where: 'Drums' }, { where: 'Drums', fixed: false }, { fixed: true }, { where: 'Drums', fixed: true, issue: 'x' }].map(
      (found): [string, Record<string, unknown>, string] => [`the finding ${JSON.stringify(found)}`, { siblings: { search: 'all apps', found: [found] } }, '`siblings.found`']
    ),
    ['nothing that could prove it wrong', { wrongIf: '' }, '`wrongIf`'],
    ['a class nobody defined', { class: 'bad-luck' }, '`class`'],
    ['a file name as a class', { class: 'PROCESS_BACKLOG.md' }, '`class`'],
    [
      'a fix with no guard and no reason',
      { fix: { prs: [5], scope: 'case', change: 'x' } },
      '`fix.guard`',
    ],
    [
      'a guard that is not there',
      {
        fix: {
          prs: [5],
          scope: 'case',
          change: 'x',
          guard: 'e2e/gone.spec.ts',
        },
      },
      'does not exist',
    ],
    [
      'a pattern that is not one',
      { match: [{ test: 'a', error: '(' }] },
      'not a valid pattern',
    ],
    ['a draft', { title: 'TODO what went wrong' }, '`title`'],
    ['no failure rate', { rate: undefined }, '`rate`'],
  ])('rejects %s', (_name, over, message) => {
    expect(problems(cause(over)).join('\n')).toContain(message);
  });

  it.each(['The test does not check the second beat.', 'Every test that did look. The value is not checked by the page.'])(
    'takes a true sentence about a test: %s',
    (search) => expect(problems(cause({ siblings: { search, found: [] } }))).toEqual([]),
  );

  it('takes a finding that is fixed, or that says what is still wrong', () => {
    const found = [{ where: 'Drums', fixed: true }, { where: 'Words', issue: 'the same wait; read, not measured' }];
    expect(problems(cause({ siblings: { search: 'all apps', found } }))).toEqual([]);
  });

  it('lets an inference stand without a source, since it says what it is', () => {
    const whys = {
      'Why?': [
        step('event'),
        step('code'),
        { because: 'a guess', level: 'system', basis: 'inferred' },
      ],
    };
    expect(problems(cause({ whys }))).toEqual([]);
  });

  it('lets an open record stop short of the system, since nobody has found it yet', () => {
    const whys = {
      'Why?': [step('event'), step('code'), step('code', 'inferred')],
    };
    expect(
      problems(
        cause({
          whys,
          fix: {
            prs: [],
            scope: 'case',
            change: 'find out what lets the page stall',
          },
        })
      )
    ).toEqual([]);
  });

  it('takes a list of ideas that were tested and disproved', () => {
    expect(
      problems(
        cause({ ruledOut: ['the 3D page: no such page ran in that browser'] })
      )
    ).toEqual([]);
    expect(problems(cause({ ruledOut: 'the 3D page' })).join('\n')).toContain(
      '`ruledOut`'
    );
  });

  it('asks for no whys when CI caught the change’s own fault', () => {
    expect(
      problems({ id: 'x', title: 'Caught', kind: 'caught', runs: [1] })
    ).toEqual([]);
  });
});

describe('loadCauses', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('also reads the records on another branch, so an old checkout sees causes found since', () => {
    root = mkdtempSync(join(tmpdir(), 'ci-causes-'));
    mkdirSync(join(root, CAUSES_DIR), { recursive: true });
    // A git hook sets GIT_DIR and GIT_INDEX_FILE. Inherited, they point every command here at the
    // real repository: on 2026-12-20 this test's `git init`, run by pre-commit, marked the whole
    // checkout bare. So name the temp repository outright and drop the rest.
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
      ),
      GIT_DIR: join(root, '.git'),
      GIT_WORK_TREE: root,
    };
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
        { cwd: root, env, stdio: 'pipe' }
      );
    expect(
      () => git('rev-parse', '--git-dir'),
      'a repository already exists here'
    ).toThrow();
    git('init', '-q', '-b', 'main');
    expect(git('rev-parse', '--absolute-git-dir').toString().trim()).toBe(
      realpathSync(join(root, '.git'))
    );
    writeFileSync(
      join(root, CAUSES_DIR, 'found-later.json'),
      JSON.stringify({ title: 'on main' })
    );
    writeFileSync(
      join(root, CAUSES_DIR, 'mine.json'),
      JSON.stringify({ title: 'on main' })
    );
    git('add', '.');
    git('commit', '-q', '-m', 'records');
    rmSync(join(root, CAUSES_DIR, 'found-later.json'));
    writeFileSync(
      join(root, CAUSES_DIR, 'mine.json'),
      JSON.stringify({ title: 'being edited' })
    );
    expect(loadCauses(root).map((c: { id: string }) => c.id)).toEqual(['mine']);
    expect(loadCauses(root, { ref: 'main' })).toEqual([
      { id: 'found-later', title: 'on main' },
      { id: 'mine', title: 'being edited' },
    ]);
    expect(() => loadCauses(root, { ref: 'no-such-branch' })).toThrow(
      'no-such-branch'
    );
  });

  it('names the file that does not parse, instead of skipping it', () => {
    root = mkdtempSync(join(tmpdir(), 'ci-causes-'));
    mkdirSync(join(root, CAUSES_DIR), { recursive: true });
    writeFileSync(join(root, CAUSES_DIR, 'broken.json'), '{');
    expect(() => loadCauses(root)).toThrow('broken.json');
  });
});

describe('explainRun', () => {
  const failure = (test: string, error: string) => ({ test, error });

  it('needs both the test and the error to match: one test can fail for two reasons', () => {
    const run9 = {
      databaseId: 9,
      failures: [failure('e2e/a.spec.ts › x', 'too early')],
    };
    expect(explainRun(run9, [cause()]).unexplained).toHaveLength(1);
    expect(
      explainRun(
        { databaseId: 9, failures: [failure('e2e/a.spec.ts › x', 'too late')] },
        [cause()]
      ).unexplained
    ).toEqual([]);
  });

  it('keeps the failure nobody explained when the run also has a known one', () => {
    const both = {
      databaseId: 9,
      failures: [
        failure('e2e/a.spec.ts', 'late'),
        failure('e2e/b.spec.ts', 'gone'),
      ],
    };
    const result = explainRun(both, [cause()]);
    expect(result.causes).toHaveLength(1);
    expect(result.unexplained).toEqual([failure('e2e/b.spec.ts', 'gone')]);
  });

  it('takes a run listed by hand as explained', () => {
    expect(
      explainRun({ databaseId: 1, failures: [failure('anything', 'at all')] }, [
        cause(),
      ]).unexplained
    ).toEqual([]);
  });
});

describe('stateOf', () => {
  const c = cause({ rate: { red: 1, of: 10 } });
  const state = (
    runs: unknown[],
    fixedAt: number | null,
    since = NOW - 365 * DAY
  ) => stateOf(c, { fixedAt, runs, now: NOW, since });

  it('is open until a fix reaches main', () => {
    expect(state([run(1, 3, 'failure', [c])], null).state).toBe('open');
  });

  it('comes back when a run after the fix matches, however many were clean', () => {
    const runs = [...quiet(500, 2), run(7, 1, 'failure', [c])];
    expect(state(runs, NOW - 30 * DAY)).toMatchObject({
      state: 'came back',
      back: [7],
    });
  });

  it('does not blame the fix for a failure from before it', () => {
    expect(
      state([run(7, 12, 'failure', [c]), ...quiet(40, 5)], NOW - 10 * DAY).state
    ).toBe('held');
  });

  it('holds only after enough days and enough runs', () => {
    expect(state(quiet(500, 1), NOW - 2 * DAY).state).toBe('watching');
    expect(state(quiet(29, 5), NOW - 10 * DAY).state).toBe('watching');
    expect(state(quiet(30, 5), NOW - 10 * DAY).state).toBe('held');
  });

  it('does not count clean runs of a workflow the failure cannot reach', () => {
    const elsewhere = quiet(500, 5).map((r) => ({
      ...r,
      workflowName: 'CodeQL',
    }));
    expect(state(elsewhere, NOW - 10 * DAY)).toMatchObject({
      state: 'watching',
      clean: 0,
    });
  });

  it('counts only green runs as clean: a red one may have died first, or hidden the failure in a log nobody read', () => {
    const red = Array.from({ length: 200 }, (_, i) => ({
      ...run(300 + i, 5, 'failure'),
      unreadable: i % 2 === 0,
    }));
    expect(state(red, NOW - 10 * DAY)).toMatchObject({
      state: 'watching',
      clean: 0,
    });
  });

  it('counts quiet days only inside the window it read', () => {
    expect(state(quiet(30, 5), NOW - 41 * DAY, NOW - 30 * DAY)).toMatchObject({
      state: 'held',
      days: 30,
    });
    expect(state(quiet(30, 5), NOW - 91 * DAY, NOW - 30 * DAY).retire).toBe(
      false
    );
  });

  it('asks a rare failure to stay away for longer', () => {
    expect(runsToTrust({ red: 1, of: 4 })).toBe(20);
    expect(runsToTrust({ red: 3, of: 196 })).toBe(196);
  });

  it('suggests deleting the record after three quiet months', () => {
    expect(state(quiet(30, 5), NOW - 91 * DAY).retire).toBe(true);
    expect(state(quiet(30, 5), NOW - 30 * DAY).retire).toBe(false);
  });
});

describe('classesOwed', () => {
  const three = (last: object) =>
    ['a', 'b', 'c'].map((id, i) => cause({ id, ...(i === 2 ? last : {}) }));

  it('asks for a wider fix at the third cause of a class', () => {
    expect(classesOwed(three({})).map((o: { name: string }) => o.name)).toEqual(
      ['test-races-app']
    );
    expect(classesOwed(three({}).slice(1))).toEqual([]);
  });

  it('stops asking once a fix covers the class', () => {
    expect(
      classesOwed(
        three({
          fix: { prs: [5], scope: 'class', change: 'x', guard: 'package.json' },
        })
      )
    ).toEqual([]);
  });

  it('keeps asking while the wider fix is only planned', () => {
    expect(
      classesOwed(three({ fix: { prs: [], scope: 'class', change: 'x' } }))
    ).toHaveLength(1);
  });
});

describe('weeklyTrend', () => {
  const caught = cause({ kind: 'caught' });

  it('separates a change’s own fault from everything else', () => {
    const runs = [
      run(1, 1, 'success'),
      run(2, 1, 'failure', [caught]),
      run(3, 1, 'failure', [cause()]),
      { ...run(4, 1, 'failure'), unexplained: [{ test: 'x', error: 'y' }] },
      { ...run(5, 1, 'failure'), unreadable: true },
      run(6, 10, 'failure', [cause()]),
    ];
    expect(weeklyTrend(runs, NOW, 2)).toEqual([
      {
        end: '2026-12-13',
        runs: 1,
        red: 1,
        caught: 0,
        unread: 0,
        unexplained: 0,
        notTheChange: 1,
      },
      {
        end: '2026-12-20',
        runs: 5,
        red: 4,
        caught: 1,
        unread: 1,
        unexplained: 1,
        notTheChange: 2,
      },
    ]);
  });
});

describe('failuresInJob', () => {
  const job = (name: string, step: string) => ({
    name,
    steps: [
      { name: 'ok', conclusion: 'success' },
      { name: step, conclusion: 'failure' },
    ],
  });

  it('names the step and the lines before the error when no browser test is to blame', () => {
    const log =
      '2026-12-13T08:30:11.0000000Z npm error ERESOLVE\n2026-12-13T08:30:11.0000000Z ##[error]Process completed with exit code 1.\nafter';
    const [failure] = failuresInJob(job('build', 'Install'), log);
    expect(failure.test).toBe('build › Install');
    expect(failure.error).toContain('npm error ERESOLVE');
    expect(failure.error).not.toContain('after');
  });

  it('reads a test from the live-site report, which names no project', () => {
    const log =
      '  1) e2e/live/liveSite.live.ts:74:3 › /drums/ boots clean ───\n\n    Error: boom\n      status of 503';
    expect(failuresInJob(job('live-site', 'Load'), log)).toEqual([
      {
        test: 'e2e/live/liveSite.live.ts › /drums/ boots clean',
        error: 'Error: boom\nstatus of 503\n',
      },
    ]);
  });

  it('skips the roll-up job, which still exists under that name', () => {
    expect(failuresInJob(job('e2e', ROLL_UP_STEP), '##[error]exit 1')).toEqual(
      []
    );
    expect(readFileSync('.github/workflows/ci.yml', 'utf8')).toContain(
      `name: ${ROLL_UP_STEP}`
    );
  });
});

describe('the command', () => {
  it('names workflows that exist', () => {
    const source = readFileSync('scripts/ci-causes.mjs', 'utf8');
    const list = /TREND_WORKFLOWS = \[([^\]]+)\]/
      .exec(source)![1]
      .matchAll(/'([^']+)'/g);
    const named = [...list]
      .map((m) => m[1])
      .concat(/REPORTS_ON_CI = '([^']+)'/.exec(source)![1]);
    const files = [
      'ci',
      'e2e-prod-build',
      'live-site',
      'nightly-portfolio-audit',
      'weekly-engineering-health',
    ];
    const names = files.map(
      (f) =>
        /^name:\s*(.+?)\s*$/m.exec(
          readFileSync(`.github/workflows/${f}.yml`, 'utf8')
        )![1]
    );
    expect(named.sort()).toEqual(names.sort());
  });

  it('gives no report while a record here says nobody looked', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-causes-'));
    try {
      for (const dir of [CAUSES_DIR, '.github/workflows']) mkdirSync(join(root, dir), { recursive: true });
      const classes = 'docs/CONTINUOUS_PROCESS_IMPROVEMENT.md';
      writeFileSync(join(root, classes), readFileSync(classes));
      const thin = cause({ id: undefined, fix: { prs: [], scope: 'case', change: 'x' }, siblings: { search: 'Drums was not checked', found: [] } });
      writeFileSync(join(root, CAUSES_DIR, 'thin.json'), JSON.stringify(thin));
      const { status, stdout } = spawnSync('node', [resolve('scripts/ci-causes.mjs')], { cwd: root, encoding: 'utf8' });
      expect(stdout).toContain('thin.json `siblings`: "not checked" is not an answer');
      expect(status).toBe(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
