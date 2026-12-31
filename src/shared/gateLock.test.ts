// @vitest-environment node
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** `scripts/with-gate-lock.mjs`: one heavy gate at a time across every checkout on a machine. */

const root = resolve(__dirname, '../..');
const WRAPPER = join(root, 'scripts/with-gate-lock.mjs');

/** On Linux a dead process stays listed (state Z) until its parent collects it. That one is gone. */
function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    if (process.platform !== 'linux') return true;
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return !stat.slice(stat.lastIndexOf(')')).startsWith(') Z');
  } catch {
    return false;
  }
}

// Runs on macOS (`lockf`) and Linux (`flock`), including CI.
const hasLockTool =
  existsSync('/usr/bin/lockf') || existsSync('/usr/bin/flock');
describe.skipIf(!hasLockTool)('with-gate-lock', () => {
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
      LABS_GATE_LOCK_REMIND_SECONDS: '1',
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
    return { child, done, stderr: () => stderr };
  }
  const lines = () =>
    existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  const waitForLine = (line: string) =>
    expect.poll(lines, { timeout: 10_000 }).toContain(line);

  it('makes a second gate wait for the first, and says who holds it', async () => {
    const first = start(
      'echo a-start >> "$LOG"; until [ -f "$LOG.go" ]; do sleep 0.05; done; echo a-end >> "$LOG"'
    );
    await waitForLine('a-start');
    const second = start('echo b-start >> "$LOG"');
    await expect
      .poll(second.stderr, { timeout: 10_000 })
      .toContain('waiting for');
    writeFileSync(`${log}.go`, '');
    await Promise.all([first.done, second.done]);
    expect(lines()).toEqual(['a-start', 'a-end', 'b-start']);
  }, 20_000);

  it('serves gates in the order they came, however long they wait', async () => {
    const holder = start(
      'echo holder >> "$LOG"; until [ -f "$LOG.go" ]; do sleep 0.05; done'
    );
    await waitForLine('holder');
    const waiting = (gate: typeof holder, times: number) =>
      expect
        .poll(() => gate.stderr().split('waiting for').length - 1, {
          timeout: 10_000,
          interval: 5,
        })
        .toBeGreaterThanOrEqual(times);
    const early = start('echo early >> "$LOG"');
    await waiting(early, 1);
    const late = start('echo late >> "$LOG"');
    await waiting(late, 1);
    // A reminder used to give up the place in the queue, so whoever was reminded last went last.
    await waiting(early, 3);
    writeFileSync(`${log}.go`, '');
    await Promise.all([holder.done, early.done, late.done]);
    expect(lines()).toEqual(['holder', 'early', 'late']);
  }, 30_000);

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

  it('stops everything the gate started and frees the lock when terminated', async () => {
    // The survivor would be a grandchild, as Vitest is under presubmit.
    const first = start(`sh -c 'echo $$ >> "$LOG"; exec sleep 60'; true`);
    await expect.poll(lines, { timeout: 10_000 }).toHaveLength(1);
    const grandchild = Number(lines()[0]);
    expect(isRunning(grandchild)).toBe(true);
    // `done` also waits for the survivor to close its output, so a late death would pass.
    const exited = once(first.child, 'exit');
    first.child.kill('SIGTERM');
    await exited;
    expect(isRunning(grandchild)).toBe(false);
    expect((await start('echo b-start >> "$LOG"').done).code).toBe(0);
  }, 20_000);
});

it('marks the command as covered even where there is no lock, so the pre-commit hook runs once', () => {
  // CI and Linux take this path. Unmarked, the hook re-ran itself forever.
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.LABS_GATE_LOCK_HELD;
  const out = execFileSync(
    process.execPath,
    [WRAPPER, 'sh', '-c', 'echo "held=$LABS_GATE_LOCK_HELD"'],
    {
      env,
      encoding: 'utf8',
    }
  );
  expect(out.trim()).toBe('held=1');
});

it.skipIf(!existsSync('/usr/bin/lockf'))(
  'uses its own checkout’s lock when run from a folder outside any repo',
  () => {
    const outside = mkdtempSync(join(tmpdir(), 'gate-lock-outside-'));
    const repo = join(outside, 'repo');
    // Git sets `GIT_*` inside a hook, where `git init` would then rewrite the shared `.git/config`
    // instead of making this repo. It set `core.bare`, and git stopped working in every worktree.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) =>
          !/^(CI|LABS_GATE_LOCK_FILE|LABS_GATE_LOCK_HELD|GIT_.*)$/.test(name)
      )
    );
    try {
      execFileSync('git', ['init', '-q', repo], { env });
      writeFileSync(join(repo, 'lock.mjs'), readFileSync(WRAPPER));
      execFileSync(process.execPath, [join(repo, 'lock.mjs'), 'true'], {
        cwd: outside,
        env,
      });
      expect(existsSync(join(repo, '.git/labs-gate.lock'))).toBe(true);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }
);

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
