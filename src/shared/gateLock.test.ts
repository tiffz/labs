// @vitest-environment node
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** `scripts/with-gate-lock.mjs`: one heavy gate at a time across every checkout on a machine. */

const root = resolve(__dirname, '../..');
const WRAPPER = join(root, 'scripts/with-gate-lock.mjs');

// macOS only: Linux CI has no `lockf`, and one job per machine. The wiring tests below run everywhere.
describe.skipIf(!existsSync('/usr/bin/lockf'))('with-gate-lock', () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'gate-lock-test-'));
    log = join(dir, 'log');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function start(script: string) {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      LABS_GATE_LOCK_FILE: join(dir, 'lock'),
      LOG: log,
    };
    // This suite itself runs under the lock in presubmit.
    delete env.LABS_GATE_LOCK_HELD;
    delete env.CI;
    const child = spawn(process.execPath, [WRAPPER, 'sh', '-c', script], {
      env,
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const done = new Promise<{ code: number | null; stderr: string }>((r) =>
      child.on('close', (code) => r({ code, stderr }))
    );
    return { child, done };
  }
  const lines = () =>
    existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  const waitForLine = (line: string) =>
    expect.poll(lines, { timeout: 10_000 }).toContain(line);

  it('makes a second gate wait for the first, and says who holds it', async () => {
    const first = start(
      'echo a-start >> "$LOG"; sleep 1; echo a-end >> "$LOG"'
    );
    await waitForLine('a-start');
    const second = start('echo b-start >> "$LOG"');
    expect((await second.done).stderr).toContain('waiting for');
    await first.done;
    expect(lines()).toEqual(['a-start', 'a-end', 'b-start']);
  }, 20_000);

  it('runs a nested gate straight through instead of deadlocking', async () => {
    const outer = start(
      `"${process.execPath}" "${WRAPPER}" sh -c 'echo inner >> "$LOG"'`
    );
    expect((await outer.done).code).toBe(0);
    expect(lines()).toEqual(['inner']);
  }, 20_000);

  it.each([0, 1, 75])(
    'passes exit code %i through and runs once',
    async (code) => {
      expect((await start(`echo ran >> "$LOG"; exit ${code}`).done).code).toBe(
        code
      );
      expect(lines()).toEqual(['ran']);
    },
    20_000
  );

  it('stops the gate and frees the lock when it is terminated', async () => {
    // The survivor is a grandchild, as Vitest is under presubmit.
    const first = start(
      'sh -c \'echo a-start >> "$LOG"; sleep 3; echo a-survived >> "$LOG"\'; true'
    );
    await waitForLine('a-start');
    const killedAt = Date.now();
    first.child.kill('SIGTERM');
    expect((await first.done).code).not.toBe(0);
    expect(Date.now() - killedAt).toBeLessThan(2_000);
    expect((await start('echo b-start >> "$LOG"; sleep 3').done).code).toBe(0);
    // `b` outlasts what was left of `a`, so a survivor would have written its line by now.
    expect(lines()).toEqual(['a-start', 'b-start']);
  }, 20_000);
});

describe('heavy gates go through the lock', () => {
  const { scripts } = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8')
  ) as {
    scripts: Record<string, string>;
  };

  it.each([
    'presubmit',
    'test:fast',
    'test:e2e:smoke',
    'typecheck:full',
    'check:react-hooks-ratchet',
  ])('npm run %s', (name) => {
    expect(scripts[name]).toContain('node scripts/with-gate-lock.mjs ');
  });

  it('the pre-commit hook', () => {
    expect(readFileSync(join(root, '.husky/pre-commit'), 'utf8')).toMatch(
      /^\s*exec node scripts\/with-gate-lock\.mjs sh -e "\$0"$/m
    );
  });
});
