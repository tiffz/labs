import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { MAX_TEST_RUNS, repeatableSpecs, repeatsFor } from '../../scripts/e2eRepeat.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { workflowJobSteps } from '../../scripts/e2eReach.mjs';

describe('repeating new and changed browser tests', () => {
  it('picks browser specs wherever they live, and nothing else', () => {
    const specs = ['e2e/smoke/a.spec.ts', 'e2e/b.spec.ts', 'src/cats/e2e/c.spec.ts'];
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

  it('runs on every PR, in the job the required e2e check waits for', () => {
    const ci = readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const step = workflowJobSteps(ci, 'e2e-legs').find((s: { run: string }) => s.run.includes('run-repeat-e2e.mjs'));
    expect(step.if).toBe("matrix.leg == 'repeat' && github.event_name == 'pull_request'");
    // A leg missing from the matrix never starts, and its step would be skipped in silence.
    expect(ci.match(/leg: \[(.*)\]/)?.[1].split(', ')).toContain('repeat');
  });
});
