#!/usr/bin/env node
/**
 * Run a heavy gate while holding one lock shared by every checkout on this machine.
 *
 *     node scripts/with-gate-lock.mjs <command> [args...]
 *
 * Why: several worktrees share one laptop, and each used to run its whole gate whenever it liked.
 * A presubmit that began at load 2 reached load 83 because three other worktrees started
 * `tsc` and ESLint beside it, and it failed three unrelated specs. "One at a time" was a rule
 * people had to remember; this makes it a lock (root cause class `gate-overload`).
 *
 * - The lock file sits in the git common dir, which all worktrees of a clone share.
 * - `lockf` holds a kernel lock, so a crashed or killed gate releases it. No stale-lock cleanup.
 * - Nested calls (pre-push -> presubmit -> test:e2e:smoke) run straight through.
 * - While held, `caffeinate` stops idle sleep. A closed lid still sleeps the Mac, so a failure that
 *   spans a sleep says so. It stays a failure: the gate never turns red into green.
 * - CI has one job per machine, and Linux has no `lockf`: both run the command directly.
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const LOCKF = '/usr/bin/lockf';
const FLOCK = '/usr/bin/flock';
const LOCK_BIN = existsSync(LOCKF) ? LOCKF : existsSync(FLOCK) ? FLOCK : null;
const CAFFEINATE = '/usr/bin/caffeinate';
const HELD = 'LABS_GATE_LOCK_HELD';
/** sysexits EX_TEMPFAIL: lock tool gave up waiting. */
const LOCK_BUSY = 75;
const REMIND_SECONDS = Number(process.env.LABS_GATE_LOCK_REMIND_SECONDS) || 60;

function say(message) {
  process.stderr.write(`gate-lock: ${message}\n`);
}

/** `pid` and everything it started, children first. */
function processTree(pid) {
  const rows = execFileSync('/bin/ps', ['-Ao', 'pid=,ppid='], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const walk = (parent) => [
    ...rows.filter(([, ppid]) => ppid === parent).flatMap(([p]) => walk(p)),
    parent,
  ];
  return walk(pid);
}

function run(
  command,
  args,
  env = process.env,
  signalTargets = (child) => [child.pid]
) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit', env });
    const forward = (signal) => {
      for (const pid of signalTargets(child)) {
        try {
          process.kill(pid, signal);
        } catch {
          // Already gone.
        }
      }
    };
    process.on('SIGINT', forward);
    process.on('SIGTERM', forward);
    const done = (code) => {
      process.off('SIGINT', forward);
      process.off('SIGTERM', forward);
      resolve(code);
    };
    child.on('error', (error) => {
      say(`could not start ${command}: ${error.message}`);
      done(127);
    });
    child.on('close', (code, signal) =>
      done(code ?? 128 + (os.constants.signals[signal] ?? 0))
    );
  });
}

/**
 * A port nobody is using. Playwright adopts whatever already listens on this checkout's own port, and
 * a dev server left up for hours served stale modules that failed every spec.
 */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Last wake time from the kernel, or null when this machine cannot say. */
function lastWake() {
  if (process.platform !== 'darwin') return null;
  try {
    return execFileSync('/usr/sbin/sysctl', ['-n', 'kern.waketime'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function lockPath() {
  if (process.env.LABS_GATE_LOCK_FILE) return process.env.LABS_GATE_LOCK_FILE;
  const common = execFileSync(
    'git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      encoding: 'utf8',
      // This script's checkout, not the caller's folder: a scratch folder or another repo shares the Mac.
      cwd: path.dirname(SELF),
    }
  ).trim();
  return path.join(common, 'labs-gate.lock');
}

/** Who holds the lock, for the waiting message only. Never used to decide ownership. */
function describeHolder(infoFile) {
  try {
    const { pid, cwd, command, since } = JSON.parse(
      readFileSync(infoFile, 'utf8')
    );
    const minutes = Math.round((Date.now() - since) / 60_000);
    return `${path.basename(cwd)} (pid ${pid}, "${command}", ${minutes} min so far)`;
  } catch {
    return 'another checkout';
  }
}

/** Runs inside `lockf`, so the lock is held for exactly as long as this process lives. */
async function runHolding(marker, infoFile, command, args) {
  writeFileSync(marker, String(process.pid));
  writeFileSync(
    infoFile,
    JSON.stringify({
      pid: process.pid,
      cwd: process.cwd(),
      command: [command, ...args].join(' ').slice(0, 80),
      since: Date.now(),
    })
  );
  if (existsSync(CAFFEINATE)) {
    spawn(CAFFEINATE, ['-i', '-s', '-w', String(process.pid)], {
      stdio: 'ignore',
    }).unref();
  }
  const wakeBefore = lastWake();
  const code = await run(
    command,
    args,
    {
      ...process.env,
      [HELD]: '1',
      LABS_E2E_PORT: process.env.LABS_E2E_PORT || String(await freePort()),
      // Whole tree: a cancelled presubmit left Vitest and browsers running after the lock was free.
    },
    (child) => processTree(child.pid)
  );
  if (code !== 0 && wakeBefore !== null && lastWake() !== wakeBefore) {
    say(
      'the Mac slept during this run, so timeouts above may not be real. ' +
        'Open the lid, plug in, and run it again.'
    );
  }
  rmSync(infoFile, { force: true });
  return code;
}

async function acquireAndRun(command, args) {
  const lock = lockPath();
  const infoFile = `${lock}.json`;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'labs-gate-'));
  const marker = path.join(dir, 'started');
  const inner = [
    process.execPath,
    SELF,
    '--holding',
    marker,
    infoFile,
    command,
    ...args,
  ];
  const lockRun = (nonBlocking) => {
    const lockArgs =
      LOCK_BIN === LOCKF
        ? ['-k', '-s', ...(nonBlocking ? ['-t', '0'] : []), lock, ...inner]
        : [
            '-F',
            ...(nonBlocking ? ['-n', '-E', String(LOCK_BUSY)] : []),
            lock,
            ...inner,
          ];
    return run(
      LOCK_BIN,
      lockArgs,
      process.env,
      // `lockf` swallows SIGTERM, so a cancelled gate kept running. Signal the process inside it.
      (child) =>
        existsSync(marker)
          ? [Number(readFileSync(marker, 'utf8'))]
          : processTree(child.pid)
    );
  };
  const remind = () =>
    existsSync(marker) ||
    say(
      `waiting for ${describeHolder(infoFile)}. One heavy gate runs at a time.`
    );
  try {
    const code = await lockRun(true);
    // The command itself may exit 75, so the marker, not the code, says whether it ran.
    if (existsSync(marker) || code !== LOCK_BUSY) return code;
    remind();
    // One long wait: kernel lock serves in order, and giving up to print a reminder loses the place.
    const reminder = setInterval(remind, REMIND_SECONDS * 1000);
    try {
      return await lockRun(false);
    } finally {
      clearInterval(reminder);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const argv = process.argv.slice(2);
if (argv[0] === '--holding') {
  const [, marker, infoFile, command, ...args] = argv;
  process.exit(await runHolding(marker, infoFile, command, args));
}
if (argv.length === 0) {
  say('usage: with-gate-lock.mjs <command> [args...]');
  process.exit(64);
}
const [command, ...args] = argv;
const direct = process.env[HELD] === '1' || process.env.CI || !LOCK_BIN;
process.exit(
  await (direct
    ? // Marked here too: the pre-commit hook re-runs itself through this script until it sees the mark.
      run(command, args, { ...process.env, [HELD]: '1' })
    : acquireAndRun(command, args))
);
