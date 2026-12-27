#!/usr/bin/env node
/**
 * Run a command, unless it already passed on exactly this code.
 *
 *     node scripts/once-per-tree.mjs npm run test:fast
 *
 * A change to shared code ran the full fast suite when it was committed and again when it was
 * pushed, minutes later, on the same files: up to four minutes each time. Git's tree hash names the
 * exact contents of every file, so a pass can be remembered by it. CI does the same between a pull
 * request and `main` (scripts/ciTestedTree.mjs).
 *
 * - The hash covers the files as they are on disk, new ones included, not only what is staged.
 * - Passes are kept in the git common dir, so another checkout with the same code counts too.
 * - Only a pass is remembered, only for a day (some tests read the clock), and only if no file
 *   changed while the command ran.
 * - CI always runs the command.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

const KEEP_MS = 24 * 60 * 60 * 1000;
/** Settings that change which tests run. */
const MODES = ['FAST_TESTS', 'INCLUDE_BEAT_BENCHMARK', 'RUN_INTEGRATION_TESTS'];

const git = (args, env = {}) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim();

/** The hash of every file on disk that git does not ignore. Leaves the real index alone. */
function treeOnDisk() {
  const folder = mkdtempSync(join(tmpdir(), 'labs-tree-'));
  const index = join(folder, 'index');
  try {
    // A copy, so git can skip the files it already knows.
    const real = git(['rev-parse', '--git-path', 'index']);
    if (existsSync(real)) {
      // The copy keeps the index's own time. Git compares a file's contents when the file is as new as
      // the index; with a newer index it trusts size and time, and misses a same-length edit made in
      // the second the file was indexed.
      const second = Math.floor(statSync(real).mtimeMs / 1000);
      copyFileSync(real, index);
      utimesSync(index, second, second);
    }
    git(['add', '--all', ':/'], { GIT_INDEX_FILE: index });
    return git(['write-tree'], { GIT_INDEX_FILE: index });
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const command = process.argv.slice(2);
if (command.length === 0) throw new Error('Name a command to run.');

const runIt = () => {
  const { status } = spawnSync(command[0], command.slice(1), {
    stdio: 'inherit',
  });
  return status ?? 1;
};

if (process.env.CI) process.exit(runIt());

const passes = join(
  resolve(git(['rev-parse', '--git-common-dir'])),
  'labs-passed'
);
mkdirSync(passes, { recursive: true });
for (const name of readdirSync(passes))
  if (Date.now() - statSync(join(passes, name)).mtimeMs > KEEP_MS)
    rmSync(join(passes, name));

const tree = treeOnDisk();
const key = [
  tree,
  process.version,
  ...MODES.map((name) => process.env[name]),
  ...command,
];
const pass = join(
  passes,
  createHash('sha256').update(JSON.stringify(key)).digest('hex')
);
const shown = command.join(' ');

if (existsSync(pass)) {
  const at = statSync(pass).mtime.toLocaleTimeString();
  console.log(
    `once-per-tree: "${shown}" passed on exactly this code at ${at}. Not running it again.`
  );
  process.exit(0);
}
const status = runIt();
if (status === 0 && treeOnDisk() === tree) writeFileSync(pass, `${shown}\n`);
process.exit(status);
