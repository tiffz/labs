/**
 * Which `rm -r` may run without the owner: build output in this checkout and folders under the system
 * temp folder, each spelled out. What cannot be read for certain is refused, so a needless "no" is by
 * design. It judges the disk as it is now. Out of scope: `find -delete`, `rsync --delete`, and code such
 * as `node -e` or a script file. Guard: src/shared/agentHooks.test.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The checkout this hook belongs to, not the one the command stands in. */
const ROOT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const BUILD_OUTPUT = /^(?:dist|coverage|test-results|playwright-report|node_modules\/\.vite|\.cache)(?:\/|$)/;
/** Fixed, because `TMPDIR` can point anywhere. The second is where macOS puts it. */
const TEMP = /^(?:\/private)?(?:\/tmp|\/var\/folders\/[^/]+\/[^/]+\/T)\/[^/]/;
/** No `$`, glob, brace, `~`, quote or redirect. */
const PLAIN = /^[\w@+=:,./ -]+$/;

/** Looks for a checkout this far down, in at most this many folders. */
const MAX_DEPTH = 4;
const MAX_FOLDERS = 2_000;

/**
 * The checkout a file belongs to. Walks up to `.git` instead of matching on the path, because
 * agent worktrees live under `.claude/worktrees/`: a bare `.claude/` match would hit every file.
 *
 * @returns {string | null}
 */
export function checkoutRoot(filePath) {
  for (let dir = path.dirname(filePath); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    if (dir === path.dirname(dir)) return null;
  }
}

/** Follows every link. The part that does not exist yet stays as written. */
function realFolder(dir) {
  try {
    return fs.realpathSync(dir);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return path.join(realFolder(path.dirname(dir)), path.basename(dir));
  }
}

/** Is there a `.git` in this folder or below? Throws when there is too much to look through. */
function holdsCheckout(top) {
  let folders = [top];
  let seen = 0;
  for (let depth = 0; depth <= MAX_DEPTH; depth++) {
    const next = [];
    for (const dir of folders) {
      if (++seen > MAX_FOLDERS) throw new Error('too many folders');
      if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git') return true;
        if (entry.isDirectory() && entry.name !== 'node_modules') next.push(path.join(dir, entry.name));
      }
    }
    folders = next;
  }
  return false;
}

/** @returns {string | null} why this target may not go */
function objection(target, cwd) {
  if (!PLAIN.test(target)) return 'is not a plain path: write it out, with no variable, glob or `$(…)`';
  if (target.split('/').includes('..')) return 'has `..` in it: write the full path';
  const abs = path.resolve(cwd, target);
  let real;
  try {
    real = path.join(realFolder(path.dirname(abs)), path.basename(abs));
    if (fs.lstatSync(real, { throwIfNoEntry: false })?.isSymbolicLink()) return 'is a link: `unlink` removes only the link';
    if (BUILD_OUTPUT.test(path.relative(ROOT, real))) return null;
    if (!TEMP.test(real)) return 'is not build output of this checkout or a folder under the system temp folder';
    const hasCheckout = checkoutRoot(path.join(real, 'x')) || holdsCheckout(real);
    return hasCheckout ? 'is in or holds a git checkout: use `git worktree remove` for a worktree' : null;
  } catch {
    return 'cannot be checked, or is too big to look through for a git checkout';
  }
}

/** `2>/dev/null`, `&>/dev/null` and `2>&1` are not targets. */
const withoutNullRedirects = (args) =>
  args.filter((word, i) => !/^(?:\d*|&)>>?(?:&\d|\/dev\/null)?$/.test(word) && !(word === '/dev/null' && /^\d*>>?$/.test(args[i - 1] ?? '')));

/**
 * @param {string[]} allArgs
 * @param {{ dirs: string[], lost: boolean, swapped: boolean }} state where the shell may stand by now;
 *   `lost` after a `cd` nobody can follow, `swapped` once a path may mean something else
 * @returns {string | null} why this `rm` or `rimraf` is refused
 */
export function judgeRm(program, allArgs, { state, wrapped }) {
  const args = withoutNullRedirects(allArgs);
  const end = args.includes('--') ? args.indexOf('--') : args.length;
  const isFlag = (word, i) => i < end && /^-./.test(word);
  if (program === 'rm' && !args.some((word, i) => isFlag(word, i) && /^(?:-[a-zA-Z]*[rR]|--r)/.test(word))) return null;
  const targets = args.filter((word, i) => !isFlag(word, i) && i !== end);
  let why = null;
  if (wrapped) why = 'behind another program hides what it deletes: run `rm` by itself';
  else if (state.swapped) why = 'after `ln`, `mv`, `mount` or a new checkout can delete something else: run `rm` by itself';
  else if (targets.length === 0) why = 'names no folder';
  for (const target of targets) {
    if (why !== null) break;
    const problem =
      state.lost && !path.isAbsolute(target)
        ? 'depends on a `cd`: write the full path'
        : state.dirs.map((dir) => objection(target, dir)).find(Boolean);
    if (problem) why = `on \`${target}\`: it ${problem}`;
  }
  return why && (
    `\`rm -r\` ${why}. Only dist, coverage, test-results, playwright-report, node_modules/.vite and .cache in this ` +
    'checkout, and folders under the system temp folder, may go without the owner. For tracked files use `git rm -r`. ' +
    'Otherwise leave it and tell the owner the path.'
  );
}
