import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatRepeatFailures,
  groupRepeatFailures,
  parseFailedSpecs,
  readJobLog,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/lib/ciFailureSpecs.mjs';

const WORDS =
  'e2e/visual/apps.visual.spec.ts › Visual regression baselines for app routes › [words] desktop baseline';

/** Lines copied from real job logs (jobs 150965548061 and 150993822664), timestamps included. */
const visualLog = (pixels: number) => `
2026-12-13T06:42:55.8418151Z   1) [visual] › e2e/visual/apps.visual.spec.ts:95:7 › Visual regression baselines for app routes › [words] desktop baseline 
2026-12-13T06:42:55.8419652Z       ${pixels} pixels (ratio 0.02 of all image pixels) are different.
2026-12-13T06:42:55.8424048Z       - ${pixels} pixels (ratio 0.02 of all image pixels) are different.`;

const audioLog = (line: number) =>
  `2026-12-13T08:30:11.3757392Z   1) \u001b[31m[e2e] › e2e/smoke/stanza-metronome-drums-grid.spec.ts:${line}:3 › Stanza metronome and drums › drums land on the grid ─────────\u001b[39m
2026-12-13T08:30:11.3757999Z     Error: dum.wav at 0.000, 1.000, 1.500`;

const run = (runId: number, branch: string, log: string) => ({
  runId,
  branch,
  specs: parseFailedSpecs(log),
});

describe('parseFailedSpecs', () => {
  it('reads the test and its pixel diff from a real visual failure', () => {
    expect(parseFailedSpecs(visualLog(24210))).toEqual([
      expect.objectContaining({ key: WORDS, project: 'visual', pixels: 24210 }),
    ]);
  });

  it('strips colour and the trailing rule, and has no pixel count for a non-visual failure', () => {
    const [spec] = parseFailedSpecs(audioLog(103));
    expect(spec.title).toBe(
      'Stanza metronome and drums › drums land on the grid'
    );
    expect(spec.pixels).toBeNull();
  });

  it('keeps a later error past the line limit: the frame-stall report prints after the test’s own', () => {
    const callLog = Array.from(
      { length: 60 },
      (_, i) =>
        `2026-12-13T08:30:11.0000000Z       - waiting for locator, attempt ${i}`
    ).join('\n');
    const log = `${audioLog(103)}\n${callLog}\n2026-12-13T08:30:12.0000000Z     Error: The browser drew no frame for 3 s after this failure`;
    const [spec] = parseFailedSpecs(log);
    expect(spec.error).toContain('Error: The browser drew no frame');
    expect(spec.error).not.toContain('attempt 59');
  });

  it('finds nothing in a log with no Playwright failure', () => {
    expect(
      parseFailedSpecs('2026-12-13T08:30:11.0000000Z   177 passed (9.7m)')
    ).toEqual([]);
  });
});

describe('groupRepeatFailures', () => {
  it('calls one diff repeated across branches a change to judge, not a flake', () => {
    const [group] = groupRepeatFailures([
      run(1, 'dependabot/a', visualLog(24210)),
      run(2, 'dependabot/b', visualLog(24214)),
    ]);
    expect(group).toMatchObject({
      key: WORDS,
      runIds: [1, 2],
      verdict: 'same-diff',
    });
  });

  it('does not call different diffs of the same baseline the same change', () => {
    const [group] = groupRepeatFailures([
      run(1, 'a', visualLog(24210)),
      run(2, 'b', visualLog(900)),
    ]);
    expect(group.verdict).toBe('many-branches');
    // The same test can fail for two reasons, so the count alone must not clear a PR.
    expect(group.advice).toContain('Compare the errors');
  });

  it('matches a test across edits that moved its line', () => {
    const groups = groupRepeatFailures([
      run(1, 'main', audioLog(83)),
      run(2, 'feature', audioLog(103)),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].verdict).toBe('many-branches');
  });

  it('points at the branch when only that branch fails', () => {
    const [group] = groupRepeatFailures([
      run(1, 'mine', audioLog(83)),
      run(2, 'mine', audioLog(83)),
    ]);
    expect(group.verdict).toBe('one-branch');
  });

  it('puts the most frequent failure first and leaves single failures out of the report', () => {
    const report = formatRepeatFailures([
      run(1, 'a', audioLog(83)),
      run(2, 'a', visualLog(5000)),
      run(3, 'b', visualLog(5000)),
    ]);
    expect(report).toContain('[words] desktop baseline');
    expect(report).not.toContain('stanza-metronome');
    expect(formatRepeatFailures([run(1, 'a', audioLog(83))])).toBe(
      'No Playwright test failed in more than one of the 1 run(s) read.'
    );
  });

  it('does not report "nothing repeats" when it saw nothing, or saw failures it cannot rank', () => {
    expect(formatRepeatFailures([])).toContain('No verdict');
    const installFailure = 'npm error ERESOLVE could not resolve';
    const report = formatRepeatFailures([
      run(7, 'a', installFailure),
      run(8, 'b', installFailure),
    ]);
    expect(report).toContain(
      '2 run(s) failed on something other than a Playwright test'
    );
    expect(report).toContain('7, 8');
  });
});

describe('readJobLog', () => {
  afterEach(() => vi.unstubAllEnvs());

  /** Puts a stand-in `gh` first on PATH. */
  function useGh(script: string) {
    const dir = mkdtempSync(path.join(tmpdir(), 'fake-gh-'));
    writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(dir, 'gh'), 0o755);
    vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
  }

  it('asks again when a newer gh refuses to print colour codes', async () => {
    useGh(`case "$*" in
      *--allow-escape-sequences) echo "the log" ;;
      *) echo "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway" >&2; exit 1 ;;
    esac`);
    expect(await readJobLog(7)).toBe('the log\n');
  });

  it('never sends the flag to a gh that did not ask for it', async () => {
    useGh('echo "$*"');
    expect(await readJobLog(7)).not.toContain('--allow-escape-sequences');
    useGh('echo "HTTP 410: expired" >&2; exit 1');
    await expect(readJobLog(7)).rejects.toMatchObject({ stderr: 'HTTP 410: expired\n' });
  });
});
