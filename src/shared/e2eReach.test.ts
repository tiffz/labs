import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CI_LANES,
  invocationSelects,
  mergeShards,
  parsePlaywrightArgs,
  playwrightInvocations,
  shellCommands,
  shellWords,
  unreachedByLane,
  workflowJobSteps,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/e2eReach.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Unit tests for the parsing behind `npm run check:e2e-reach`. The check itself asks Playwright for
 * the real test list; these pin the pieces that turn workflow YAML and npm scripts into Playwright
 * filters, on fixtures shaped like the bug it exists for.
 */

type Test = { project: string; file: string; absFile: string; title: string; grepTitle: string };
const test = (project: string, file: string, title: string): Test => ({
  project,
  file,
  absFile: `/repo [second checkout]/${file}`,
  title,
  grepTitle: `${project} ${file} ${title}`,
});

const TESTS = [
  test('e2e', 'e2e/smoke/app-shells.spec.ts', 'boots /encore/'),
  test('e2e', 'src/forms/e2e/forms-init.spec.ts', 'loads the app'),
  test('e2e', 'e2e/stanza-viewer-layout.spec.ts', 'keeps the rail'),
  test('e2e', 'e2e/smoke/stanza-playback-soak.spec.ts', '50 loops @soak'),
  test('visual', 'e2e/visual/apps.visual.spec.ts', 'forms screenshot'),
];

const lanesFor = (scripts: Record<string, string>) => [
  {
    name: CI_LANES[0].name,
    invocations: playwrightInvocations('npm run test:e2e:smoke\nnpm run test:e2e:visual', scripts),
  },
  {
    name: 'nightly',
    invocations: playwrightInvocations(
      'npm run test:e2e:smoke -- --output=a\nnpm run test:e2e:soak -- --output=b\nnpm run test:e2e:visual',
      scripts,
    ),
  },
];

const VISUAL = 'playwright test --project=visual e2e/visual/apps.visual.spec.ts';

describe('e2e reach', () => {
  it('fails the old smoke selection: app-owned and root specs were never run', () => {
    const before = {
      'test:e2e:smoke': 'playwright test "e2e/smoke/.*\\.spec\\.ts$" --grep-invert @soak',
      'test:e2e:soak': 'playwright test "e2e/smoke/.*\\.spec\\.ts$" --grep @soak --workers=1',
      'test:e2e:visual': VISUAL,
    };
    const missed = unreachedByLane(TESTS, lanesFor(before));
    expect(missed[CI_LANES[0].name].map((t: Test) => t.file)).toEqual([
      'src/forms/e2e/forms-init.spec.ts',
      'e2e/stanza-viewer-layout.spec.ts',
    ]);
  });

  it('passes the project-wide selection, and lets only CI full mode skip @soak', () => {
    const after = {
      'test:e2e:smoke': 'playwright test --project=e2e --grep-invert @soak',
      'test:e2e:soak': 'playwright test --project=e2e --grep @soak --workers=1',
      'test:e2e:visual': VISUAL,
    };
    expect(unreachedByLane(TESTS, lanesFor(after))).toEqual({ [CI_LANES[0].name]: [], nightly: [] });

    const noSoakLane = { ...after, 'test:e2e:soak': 'echo skipped' };
    expect(unreachedByLane(TESTS, lanesFor(noSoakLane)).nightly.map((t: Test) => t.title)).toEqual(['50 loops @soak']);
  });

  it('matches file filters against the absolute path, as Playwright does', () => {
    const p = parsePlaywrightArgs(['src/forms/e2e/forms-init.spec.ts']);
    expect(invocationSelects(p, TESTS[1])).toBe(true);
    expect(invocationSelects(p, TESTS[0])).toBe(false);
    // A grep runs against project, file and title together.
    expect(invocationSelects(parsePlaywrightArgs(['--grep', '/encore/']), TESTS[0])).toBe(true);
  });

  it('counts a sharded run only when every shard of it runs', () => {
    const smoke = ['--project=e2e', '--grep-invert', '@soak'];
    const both = mergeShards([parsePlaywrightArgs([...smoke, '--shard=1/2']), parsePlaywrightArgs([...smoke, '--shard=2/2'])]);
    expect(both.incomplete).toEqual([]);
    expect(both.complete).toHaveLength(1);
    expect(invocationSelects(both.complete[0], TESTS[1])).toBe(true);

    const half = mergeShards([parsePlaywrightArgs([...smoke, '--shard=1/2'])]);
    expect(half.incomplete).toEqual(['--project e2e --grep-invert @soak: shard 2/2 never runs']);
    expect(half.complete).toEqual([]);
  });

  it('reads package.json double-quoting the way sh does', () => {
    expect(shellWords('playwright test "e2e/smoke/.*\\\\.spec\\\\.ts$" --grep-invert @soak')).toEqual([
      'playwright',
      'test',
      'e2e/smoke/.*\\.spec\\.ts$',
      '--grep-invert',
      '@soak',
    ]);
  });

  it('splits commands only at separators outside quotes, and rejects an unmatched quote', () => {
    expect(shellCommands("npm run a -- --grep 'foo;bar' && echo hi")).toEqual([
      ['npm', 'run', 'a', '--', '--grep', 'foo;bar'],
      ['echo', 'hi'],
    ]);
    // Used to loop forever: indexOf returned -1 and the scan restarted at 0.
    expect(() => shellCommands("echo 'oops")).toThrow(/unmatched '/);
    expect(() => shellCommands('echo "oops')).toThrow(/unmatched "/);
  });

  it('follows npm scripts through && chains and appends args after --', () => {
    const scripts = { a: 'npm run b && echo hi', b: 'playwright test --project=e2e' };
    expect(playwrightInvocations('npm run a -- --output=x', scripts)).toEqual([['--project=e2e', '--output=x']]);
    expect(() => playwrightInvocations('npm run nope', scripts)).toThrow(/no such script/);
  });

  it('finds the full-mode e2e steps in the real ci.yml, and fails loudly on a missing job', () => {
    const ci = read('.github/workflows/ci.yml');
    const steps = workflowJobSteps(ci, CI_LANES[0].job);
    const full = steps.filter((s: { if: string }) => CI_LANES[0].stepIf.test(s.if)).map((s: { run: string }) => s.run);
    expect(full).toEqual(
      expect.arrayContaining(['npm run test:e2e:smoke -- --shard=1/2', 'npm run test:e2e:smoke -- --shard=2/2']),
    );
    expect(workflowJobSteps(ci, 'no-such-job')).toBeNull();

    const nightly = workflowJobSteps(read(CI_LANES[1].workflow), CI_LANES[1].job).map((s: { run: string }) => s.run);
    expect(nightly.some((run: string) => run.startsWith('npm run test:e2e:soak'))).toBe(true);
  });
});
