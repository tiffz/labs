// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { NO_PAGE_WORKFLOWS, needsFullE2eSmoke } from '../../scripts/lib/changedFiles.mjs';

/** What the commit hook and presubmit run, watched with stand-ins for `npm` and `npx`. */
describe('local checks', () => {
  let dir: string;
  let env: NodeJS.ProcessEnv;
  const log = () => (existsSync(join(dir, 'log')) ? readFileSync(join(dir, 'log'), 'utf8').trim().split('\n') : []);
  const run = (script: string, over: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, [resolve('scripts', script)], { cwd: dir, env: { ...env, ...over }, encoding: 'utf8' });
  const stage = (...files: string[]) => {
    for (const file of files) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), '');
    }
    execFileSync('git', ['add', ...files], { cwd: dir, env });
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'local-checks-'));
    mkdirSync(join(dir, 'bin'));
    for (const tool of ['npm', 'npx']) {
      writeFileSync(join(dir, 'bin', tool), `#!/bin/sh\necho "fast=$FAST_TESTS ${tool} $*" >> "${dir}/log"\n`, { mode: 0o755 });
    }
    env = {
      // A git hook sets GIT_*, which would point `git add` at the real repository.
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
      PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`,
    };
    execFileSync('git', ['init', '-q'], { cwd: dir, env });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const GUARD = 'src/shared/guard.test.ts';
  const addGuard = () => {
    mkdirSync(join(dir, 'src/shared'), { recursive: true });
    writeFileSync(join(dir, GUARD), "import fs from 'node:fs';\n");
  };

  it.each(['cats', 'drums'])('a commit in src/%s runs all the tests of that app and the repo-wide guards', (app) => {
    addGuard();
    stage(`src/${app}/x.ts`);
    expect(run('run-staged-tests.mjs').status).toBe(0);
    // FAST_TESTS would leave out the files with "regression" in the name.
    expect(log()).toEqual([`fast= npx vitest run --passWithNoTests src/${app}/ ${GUARD}`]);
  });

  it.each([
    ['shared code', ['src/shared/x.ts']],
    ['package.json', ['package.json']],
    ['a script', ['scripts/x.mjs']],
    ['three more apps', ['src/drums/x.ts', 'src/words/x.ts', 'src/count/x.ts']],
  ])('a commit in Cats and %s runs the fast suite, then the slow-named Cats tests', (_name, files) => {
    stage('src/cats/x.ts', ...files);
    run('run-staged-tests.mjs');
    expect(log()).toEqual(['fast=true npm run test:fast:once', 'fast= npx vitest run --passWithNoTests src/cats']);
  });

  it('a commit in shared code alone runs the fast suite', () => {
    stage('src/shared/x.ts');
    run('run-staged-tests.mjs');
    expect(log()).toEqual(['fast=true npm run test:fast:once']);
  });

  it('the commit hook leaves the choice of tests to that script', () => {
    const hook = readFileSync('.husky/pre-commit', 'utf8');
    expect(hook).toMatch(/^ {2}npm run test:staged$/m);
    expect(hook).not.toMatch(/\bnpm test\b|vitest run|src\/cats/);
  });

  it('presubmit stops before its first check when the browser is missing, and says how to get it', () => {
    const { status, stderr } = run('presubmit-parallel.mjs', { PLAYWRIGHT_BROWSERS_PATH: join(dir, 'none') });
    expect(status).toBe(1);
    expect(stderr).toContain('Run: npx playwright install chromium');
    expect(log()).toEqual([expect.stringContaining('npm run --silent check:node-modules-sync')]);
  });
});

describe('is the browser installed', () => {
  let dir: string;
  const SCRIPT = resolve('scripts/require-browser.mjs');
  const check = () =>
    spawnSync(process.execPath, [SCRIPT], {
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: dir, LABS_E2E_SOFTWARE_GL: '1' },
      encoding: 'utf8',
    });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'browsers-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('wants the program itself, and only the headless one', () => {
    const [, program] = /not installed \((.+)\)/.exec(check().stderr) ?? [];
    expect(program.startsWith(dir)).toBe(true);
    // An interrupted download leaves the folder.
    mkdirSync(dirname(program), { recursive: true });
    expect(check().status).toBe(1);
    writeFileSync(program, '');
    expect(check()).toMatchObject({ status: 0, stderr: '' });
  });
});

describe('which workflow edits need the whole browser suite', () => {
  const file = (name: string) => `.github/workflows/${name}.yml`;

  it('not one that opens no page', () => {
    expect(NO_PAGE_WORKFLOWS).toContain(file('deploy-session-bff'));
    for (const name of NO_PAGE_WORKFLOWS) expect(needsFullE2eSmoke([name]), name).toBe(false);
  });

  it.each(['ci', 'rollback', 'live-site', 'nightly-portfolio-audit', 'no-such-workflow', 'deploy-stale-main'])(
    'every other one, whatever is in it: %s',
    (name) => expect(needsFullE2eSmoke([file(name)])).toBe(true),
  );

  it('any of them, when the same change edits the list', () => {
    expect(needsFullE2eSmoke([file('deploy-session-bff'), 'scripts/lib/changedFiles.mjs'])).toBe(true);
    expect(needsFullE2eSmoke(['scripts/lib/changedFiles.mjs'])).toBe(false);
  });

  it('the shared setup action, which ci.yml uses', () => {
    expect(needsFullE2eSmoke(['.github/actions/setup-project/action.yml'])).toBe(true);
  });

  /** YAML that starts nothing. */
  const PLAIN =
    /^(?:- )?(?:(?:name|id|if|needs|runs-on|timeout-minutes|contents|security-events|fetch-depth|sparse-checkout|node-version-file|languages|config-file|category|github-token|[A-Z][A-Z_]+): \S.*|(?:steps|with|env|permissions):|working-directory: workers\/[\w-]+)$/;
  const USES =
    /^(?:- )?uses: (?:(?:actions\/checkout|actions\/setup-node|github\/codeql-action\/(?:init|analyze)|dependabot\/fetch-metadata)@v\d+|\.\/\.github\/actions\/setup-project)$/;
  /** Every other line, whole. The second half is what pull request 522 adds to deploy-session-bff.yml. */
  const KNOWN = new Set([
    'analyze:', 'sync:', 'auto-merge:', 'deploy:', 'verify:',
    'run: node scripts/crashIssueSync.mjs',
    'run: gh pr merge --auto --squash "$PR_URL"',
    'run: npx --yes wrangler@4 deploy',
    'run: |',
    'if [ -z "$CF_TOKEN" ]; then',
    'echo "skip=true" >> "$GITHUB_OUTPUT"',
    'echo "::warning::CLOUDFLARE_API_TOKEN not set; skipping worker deploy. Add it under Settings > Secrets and variables > Actions (see workers/labs-session-bff/README.md § Autodeploy)."',
    'else',
    'echo "skip=false" >> "$GITHUB_OUTPUT"',
    'fi',
    'run: npm ci --no-audit --no-fund',
    'run: npm run test:session-bff',
    'run: npm run typecheck:session-bff',
    'run: npm run deploy',
    'url=https://labs-session-bff.tiffz.workers.dev/health',
    'for attempt in 1 2 3 4 5 6; do',
    'sleep 10',
    'if curl -fsS --max-time 10 "$url"; then echo; exit 0; fi',
    'done',
    'echo "::error title=Session worker is not answering::$url failed 6 times after the deploy. To undo it: workers/labs-session-bff/README.md § Rollback."',
    'exit 1',
  ]);
  const unknownLines = (workflow: string) => {
    const [head, jobs] = workflow.split(/^jobs:$/m);
    const lines = (jobs ?? 'no jobs').split('\n').map((line) => line.trim());
    return [
      ...(/^defaults/m.test(head) ? ['defaults'] : []),
      ...lines.filter((line) => line && !line.startsWith('#') && !PLAIN.test(line) && !USES.test(line) && !KNOWN.has(line)),
    ];
  };

  it.each(NO_PAGE_WORKFLOWS as string[])('%s still has only lines known to open no page', (path) => {
    expect(unknownLines(readFileSync(path, 'utf8')), 'opens a page? take it off NO_PAGE_WORKFLOWS. If not, add the line here').toEqual([]);
  });

  it.each([
    'run: npm run build',
    'run: npx --yes wrangler@4 deploy && npm run build',
    'run: tsx scripts/build.ts',
    'run: scripts/build.sh',
    'run: git push origin HEAD:gh-pages',
    'run: gh workflow run ci.yml',
    'uses : actions/deploy-pages@v5',
    'uses: actions/deploy-pages@v5',
    '{ uses: actions/deploy-pages@v5 }',
    'run: >-\n          npx\n          vite build',
    'run: |\n          npm \\\n          run build',
    'working-directory: .',
  ])('that check notices a new step: %s', (step) => {
    const workflow = readFileSync(file('deploy-session-bff'), 'utf8');
    expect(unknownLines(`${workflow}\n      - ${step}\n`)).not.toEqual([]);
  });
});
