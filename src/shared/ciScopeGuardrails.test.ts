import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CI_YML = path.join(REPO_ROOT, '.github/workflows/ci.yml');

describe('CI scoped check parity', () => {
  const ciYaml = fs.readFileSync(CI_YML, 'utf8');

  // A push to main never runs scoped browser tests (ciCost.test.ts), so there is one call to check.
  it('passes PR base ref to scoped e2e, and never calls it bare', () => {
    expect(ciYaml.match(/run-scoped-(e2e|visual)\.\w+ "origin\//g)).toHaveLength(2);
    expect(ciYaml.match(/run-scoped-(e2e|visual)\.\w+/g)).toHaveLength(2);
    expect(ciYaml).toMatch(
      /run-scoped-e2e\.mjs "origin\/\$\{\{ github\.base_ref \}\}"/,
    );
  });

  // Nor scoped Vitest: the commit before a push may never have passed (scripts/ciTestedTree.mjs).
  it('mirrors the same base-ref pattern for scoped Vitest', () => {
    expect(ciYaml.match(/run-changed-app-tests\.mjs "/g)).toHaveLength(1);
    expect(ciYaml).toMatch(
      /run-changed-app-tests\.mjs "origin\/\$\{\{ github\.base_ref \}\}"/,
    );
  });
});

/**
 * An app-only PR runs Vitest for that app alone — in CI's scoped mode and in `test:changed-apps`,
 * which share `run-changed-app-tests.mjs`. Shared tests that scan app code must still run, or the
 * PR that breaks them merges green (#287: an unguarded Lyrefly Drive downloader slipped past
 * `sidecarBatchTolerance.test.ts`, which was not on the old hand-written list of three).
 */
describe('scoped Vitest always runs the repo-wide guards', () => {
  const SCRIPTS = path.join(REPO_ROOT, 'scripts');

  it('the runner takes its guard set from the derivation, not a list', () => {
    const runner = fs.readFileSync(path.join(SCRIPTS, 'run-changed-app-tests.mjs'), 'utf8');
    expect(runner).toMatch(/import \{ listRepoWideGuardTests \} from '\.\/repoWideGuardTests\.mjs'/);
    expect(runner).toMatch(/npx vitest run \$\{repoWideGuards\.join\(' '\)\}/);
  });

  it.each([
    ['a browser spec and an app doc', ['e2e/smoke/encore-new.spec.ts', 'src/encore/CUJs.md']],
    ['an app doc alone', ['src/encore/CUJs.md']],
  ])('runs them, and no app tests, for %s', (_what, changed) => {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'labs-guards-'));
    const write = (file: string, text: string, mode?: number) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text, { mode });
    };
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' });
    git('init', '-q', '-b', 'main');
    write('src/shared/guard.test.ts', "import fs from 'node:fs';");
    write('bin/npx', '#!/bin/sh\necho "$@" >> npx.log\n', 0o755); // stands in for Vitest
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'pr');
    for (const file of changed) write(file, 'x');
    git('add', '.');
    git('commit', '-q', '-m', 'change');
    execFileSync('node', [path.join(SCRIPTS, 'run-changed-app-tests.mjs'), 'main', '--', '--retry=1'], {
      cwd: dir,
      env: { ...process.env, CI: 'true', PATH: `${path.join(dir, 'bin')}:${process.env.PATH}` },
      stdio: 'ignore',
    });
    expect(fs.readFileSync(path.join(dir, 'npx.log'), 'utf8')).toBe('vitest run src/shared/guard.test.ts --passWithNoTests --retry=1\n');
  });

  it('enrols every shared test that reads source off disk', async () => {
    const { listRepoWideGuardTests } = await import('../../scripts/repoWideGuardTests.mjs');
    const guards = listRepoWideGuardTests(REPO_ROOT);

    // Named anchors: the guard that #287 slipped past, and the three the old list held.
    expect(guards).toEqual(
      expect.arrayContaining([
        'src/shared/drive/sidecarBatchTolerance.test.ts',
        'src/shared/componentSizeGuardrails.test.ts',
        'src/shared/sharedModuleCycles.test.ts',
        'src/shared/importBoundaries.test.ts',
      ]),
    );

    // Independent of the derivation's own regex: any shared test that calls a file-reading API.
    const readers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.test\.tsx?$/.test(entry.name)) {
          const rel = path.relative(REPO_ROOT, full).split(path.sep).join('/');
          if (/(regression|audit|stress|benchmark|integration)/i.test(entry.name)) continue;
          if (/\b(readdirSync|readFileSync|globSync|readdir|readFile)\(|import\.meta\.glob/.test(fs.readFileSync(full, 'utf8'))) {
            readers.push(rel);
          }
        }
      }
    };
    walk(path.join(REPO_ROOT, 'src/shared'));
    expect(readers.length).toBeGreaterThan(10);
    expect(readers.filter((rel) => !guards.includes(rel))).toEqual([]);
  });
});

describe('local presubmit scoping (scripts/lib/changedFiles.mjs)', () => {
  it('excludes src/shared unit tests and visual PNG baselines from local smoke fan-out while keeping runtime & helper code', async () => {
    const { classifyCiE2eScope, needsFullE2eSmoke } = await import(
      // @ts-expect-error -- plain .mjs script module, no types
      '../../scripts/lib/changedFiles.mjs'
    );
    expect(
      needsFullE2eSmoke(['src/shared/agentHooks.test.ts', 'scripts/with-gate-lock.mjs']),
    ).toBe(false);
    expect(
      needsFullE2eSmoke(['e2e/visual/apps.visual.spec.ts-snapshots/lyrefly-draw-mobile.png']),
    ).toBe(false);
    expect(
      classifyCiE2eScope(['e2e/visual/apps.visual.spec.ts-snapshots/lyrefly-draw-mobile.png']).mode,
    ).toBe('full');
    expect(needsFullE2eSmoke(['e2e/visual/apps.visual.spec.ts'])).toBe(true);
    expect(needsFullE2eSmoke(['src/shared/audio/clickService.ts'])).toBe(true);
    expect(needsFullE2eSmoke(['src/shared/test/contrastAuditCore.ts'])).toBe(true);
    expect(needsFullE2eSmoke(['e2e/smoke/app-shells.spec.ts'])).toBe(true);
  });

  it('sees uncommitted local changes when ci=false so pre-commit presubmit scopes accurately', async () => {
    const { listChangedFiles } = await import(
      // @ts-expect-error -- plain .mjs script module, no types
      '../../scripts/lib/changedFiles.mjs'
    );
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'labs-changed-files-'));
    try {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
      git('init', '-b', 'main');
      git('config', 'user.email', 'test@example.com');
      git('config', 'user.name', 'Test');
      fs.writeFileSync(path.join(dir, 'README.md'), 'init\n');
      git('add', 'README.md');
      git('commit', '-m', 'init');
      fs.writeFileSync(path.join(dir, 'docs-note.md'), 'untracked\n');

      expect(listChangedFiles('main', { cwd: dir, ci: true })).toEqual([]);
      expect(listChangedFiles('main', { cwd: dir, ci: false })).toEqual(['docs-note.md']);

      // A move is a change at both ends: a file that left src/shared can break every app.
      git('mv', 'README.md', 'MOVED.md');
      expect(listChangedFiles('main', { cwd: dir, ci: false })).toEqual(['MOVED.md', 'README.md', 'docs-note.md']);
      git('commit', '-m', 'move');
      expect(listChangedFiles('HEAD~1', { cwd: dir, ci: true })).toEqual(['MOVED.md', 'README.md']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
