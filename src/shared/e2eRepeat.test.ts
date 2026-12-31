import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { LATE_MS, MAX_TEST_RUNS, changedSpecs, e2eLegs, fileFilter, lateSpecs, repeatableSpecs, repeatsFor, runsLate } from '../../scripts/e2eRepeat.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowJobSteps } from '../../scripts/e2eReach.mjs';

describe('repeating new and changed browser tests', () => {
  it('picks browser specs wherever they live, and nothing else', () => {
    const specs = ['e2e/smoke/a.spec.ts', 'e2e/b.spec.ts', 'src/cats/e2e/c.spec.ts', 'src/cats/editor/e2e/d.spec.ts'];
    const others = [
      'e2e/visual/apps.visual.spec.ts',
      'e2e/helpers/appReady.ts',
      'e2e/live/liveSite.live.ts',
      'src/cats/App.test.ts',
    ];
    expect(repeatableSpecs([...others, ...specs])).toEqual(specs);
  });

  it('runs a few tests ten times, more tests fewer times, and never just once or twice', () => {
    expect(repeatsFor(1)).toBe(10);
    expect(repeatsFor(15)).toBe(10);
    expect(repeatsFor(30)).toBe(5);
    expect(repeatsFor(50)).toBe(3);
    expect(repeatsFor(51)).toBe(0);
    expect(repeatsFor(0)).toBe(0);
    for (let n = 1; n <= 400; n += 1) expect(n * repeatsFor(n)).toBeLessThanOrEqual(MAX_TEST_RUNS);
  });

  it('runs every PR it can afford once late, even one too big to repeat', () => {
    expect(runsLate(0)).toBe(false);
    expect(runsLate(1)).toBe(true);
    expect(repeatsFor(60)).toBe(0);
    expect(runsLate(60)).toBe(true);
    expect(runsLate(MAX_TEST_RUNS)).toBe(true);
    expect(runsLate(MAX_TEST_RUNS + 1)).toBe(false);
  });

  it('makes a late run late: the variable the runner sets slows the browser and reaches every spec', async () => {
    // Each link can break in silence, and then the late run is a normal run that finds nothing.
    const read = (file: string) => readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
    expect(read('scripts/e2eRepeat.mjs')).toContain('LABS_E2E_LATE_MS: String(LATE_MS)');
    expect(read('scripts/run-repeat-e2e.mjs')).toContain('runLate(specs)');
    expect(read('scripts/run-scoped-e2e.mjs')).toContain('runLate(late)');
    expect(read('e2e/labsTest.ts')).toContain('lagBetweenFindAndUse(page, LATE_MS)');
    expect(LATE_MS).toBeGreaterThanOrEqual(500);

    const e2eSlowMo = async (lateMs?: string) => {
      vi.resetModules();
      vi.stubEnv('LABS_E2E_LATE_MS', lateMs);
      const { default: config } = await import('../../playwright.config');
      return config.projects?.find((p) => p.name === 'e2e')?.use?.launchOptions?.slowMo;
    };
    try {
      expect(await e2eSlowMo(String(LATE_MS))).toBe(LATE_MS);
      expect(await e2eSlowMo(undefined)).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('names a spec so that Playwright matches that file and no other', () => {
    const file = 'e2e/smoke/palette[upload].spec.ts';
    expect(new RegExp(fileFilter(file)).test(`/repo/${file}`)).toBe(true);
    expect(new RegExp(fileFilter('e2e/a.spec.ts')).test('/repo/e2e/a-spec.ts')).toBe(false);
  });

  it('starts only the legs that have work to do', () => {
    expect(e2eLegs([])).toEqual(['smoke-1', 'smoke-2', 'visual']);
    expect(e2eLegs(['e2e/smoke/a.spec.ts'])).toEqual(['smoke-1', 'smoke-2', 'visual', 'repeat']);
    expect(e2eLegs([], 'scoped')).toEqual(['smoke-1', 'visual']);
    expect(e2eLegs(['e2e/smoke/a.spec.ts'], 'scoped')).toEqual(['smoke-1', 'visual', 'repeat']);
    expect(e2eLegs(['e2e/smoke/a.spec.ts'], 'skip')).toEqual([]);
  });

  it('does not read a failed diff as "no specs changed"', () => {
    expect(() => changedSpecs('no-such-ref')).toThrow();
  });

  it('runs in the job the required e2e check waits for', () => {
    const ci = readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const step = (job: string, script: string) =>
      workflowJobSteps(ci, job).find((s: { run: string }) => s.run.includes(script));
    expect(step('e2e-legs', 'run-repeat-e2e.mjs').if).toBe("matrix.leg == 'repeat'");
    // The matrix, the job output and the step id must join up, or the leg never starts.
    expect(ci).toContain('leg: ${{ fromJSON(needs.scope.outputs.e2e_legs) }}');
    expect(ci).toContain('e2e_legs: ${{ steps.e2e-legs.outputs.legs }}');
    expect(ci).toMatch(/id: e2e-legs\n +run: node scripts\/ciE2eLegs\.mjs/);
    const legsRun = step('scope', 'ciE2eLegs.mjs').run;
    expect(legsRun).toContain("github.event_name == 'pull_request' && format('origin/{0}', github.base_ref)");
    expect(legsRun).toContain('steps.e2e-scope.outputs.mode');
  });
});

describe('a local scoped run makes the changed browser specs late, before the push', () => {
  const test = (file: string, tags: string[] = [], project = 'e2e') => ({ project, file, tags, grepTitle: [file, ...tags].join(' ') });
  const changed = ['e2e/smoke/a.spec.ts', 'src/cats/e2e/b.spec.ts', 'e2e/smoke/deleted.spec.ts'];
  const tests = [...changed.slice(0, 2), 'e2e/smoke/other.spec.ts'].map((file) => test(file));
  const plain = () => '';

  it('runs each one late in place of its normal run', () => {
    const files = changed.slice(0, 2);
    expect(lateSpecs(changed, tests, plain)).toEqual({ late: files, replaced: files, tooMany: false });
    expect(lateSpecs([], tests, plain)).toEqual({ late: [], replaced: [], tooMany: false });
  });

  it('keeps the normal run of a spec that a late run covers only in part', () => {
    const [file] = changed;
    const soak = [...tests, test(file, ['@soak'])];
    expect(lateSpecs([file], soak, plain)).toEqual({ late: [file], replaced: [], tooMany: false });
    const skipsItself = () => "test.skip(LATE_MS > 0, 'a double tap')";
    expect(lateSpecs([file], tests, skipsItself)).toEqual({ late: [file], replaced: [], tooMany: false });
  });

  it('keeps the normal run of a spec whose helper drops its check in a late run', () => {
    // The real files: interactionLatency.ts skips every latency budget when LATE_MS is set.
    const read = (file: string) => readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
    const budget = 'e2e/smoke/words-practice-interaction.spec.ts';
    const ordinary = 'e2e/smoke/muscle-boot.spec.ts';
    expect(read(budget)).not.toContain('LATE_MS');
    expect(lateSpecs([budget, ordinary], [test(budget), test(ordinary)], read)).toEqual({
      late: [budget, ordinary],
      replaced: [ordinary],
      tooMany: false,
    });
  });

  it('leaves a quarantined spec, and more tests than it can afford, to the normal run', () => {
    const [file] = changed;
    expect(lateSpecs([file], [test(file, ['@flaky'])], plain)).toEqual({ late: [], replaced: [], tooMany: false });
    const many = Array.from({ length: MAX_TEST_RUNS + 1 }, () => test(file));
    expect(lateSpecs([file], many, plain)).toEqual({ late: [], replaced: [], tooMany: true });
  });
});
