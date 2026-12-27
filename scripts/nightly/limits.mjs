#!/usr/bin/env node
/**
 * What the nightly quality agent may change (skill `labs-nightly-quality`).
 *
 *   npm run check:nightly-limits        Judge this branch against origin/main. Other branches pass.
 *
 * The agent merges its own work with nobody watching, so the limits live here and not in its
 * instructions. CI runs the copy on `main`, so a branch cannot loosen its own limits. This file
 * therefore imports nothing from the repo.
 *
 * Unit tests: src/shared/nightlyAgent.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import process from 'node:process';

export const BRANCH_PREFIX = 'nightly/';
const REVERT_PREFIX = `${BRANCH_PREFIX}revert-`;
const MAX_LINES = 400;
const MAX_FILES = 15;

/** Everything else needs a person: workflows, scripts, dependencies, build config, agent rules. */
const ALLOWED = [
  /^src\/.+\.(?:tsx?|css|html|md)$/,
  // Not e2e/helpers or the phone check itself: those are the ruler.
  /^e2e\/smoke\/(?!responsive-all-apps).+\.spec\.ts$/,
  /^e2e\/smoke\/phoneFloorBaseline\.json$/,
  /^docs\/(?:page-load|bundle-size)-baseline\.json$/,
  /^docs\/ci-failures\/[\w-]+\.json$/,
];

/**
 * Words that mark code for saving, syncing, deleting or signing in, in a file's own path or in one
 * it imports. Whole words, so `asyncQueue.ts` passes while `useStanzaDriveBackup.ts` does not.
 */
const RISKY_WORDS = new Set(
  `auth oauth login signin token credential google spotify pkce
   drive sync backup restore merge conflict tombstone delete deletion remove trash purge
   db dexie schema migration migrate normalize storage store autosave persist persistence
   repository snapshot undo edit editor draft import upload
   debug consent`.split(/\s+/)
);

/** A file that says any of this, on any line, keeps something for its visitor. */
const SAVES =
  /\b(?:localStorage|sessionStorage|indexedDB|useLiveQuery|Dexie)\b|\b(?:save|persist|upsert|flush)[A-Z]\w*\(/;

/** Calls that save, erase or sign in, wherever they are. */
const RISKY_CODE =
  /\b(?:indexedDB|Dexie|deleteDatabase|bulkDelete|bulkPut|tombstone\w*|googleapis|accessToken|access_token|refresh_token)\b|\b(?:localStorage|sessionStorage)\.(?:clear|removeItem|setItem)\b/;

/** Ways to pass a check without fixing anything. */
const DODGES =
  /\.(?:skip|skipIf|runIf|only|fixme|todo|fails)\(|eslint-disable|@ts-(?:ignore|expect-error|nocheck)|!important|istanbul ignore/;

const isTest = (path) => /\.(?:test|spec)\.tsx?$/.test(path);
const isBaseline = (path) => /baseline\.json$/i.test(path);

/** `SignInTombstones` gives signin, tombstone. `tokens` stays whole: those are colours. */
const words = (path) =>
  path
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bsign (in|out)\b/g, 'sign$1')
    .split(/[^a-z\d]+/)
    .map((word) => (word === 'tokens' ? word : word.replace(/s$/, '')));

const riskyWord = (path) => words(path).find((word) => RISKY_WORDS.has(word));

const importsOf = (source) =>
  [...source.matchAll(/(?:\bfrom|\bimport\(?)\s*['"]([^'"]+)['"]/g)].map(
    ([, from]) => from
  );

/**
 * Everything that saving code runs, however far down: a type or a small helper can change what gets
 * stored. Starts from `.ts` files only, since a component that saves would close every button it shows.
 *
 * @param {Record<string, string>} sources  path -> text, for the whole of `src/`
 * @returns {Map<string, string>}           path -> the saving file it is reached from
 */
export function usedToSave(sources) {
  const resolve = (from, wanted) => {
    const path = wanted.startsWith('@/')
      ? `src/${wanted.slice(2)}`
      : posix.join(posix.dirname(from), wanted);
    return ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
      .map((end) => path + end)
      .find((candidate) => candidate in sources);
  };
  const reached = new Map();
  const queue = Object.keys(sources).filter(
    (path) =>
      path.endsWith('.ts') &&
      !isTest(path) &&
      (riskyWord(path) || SAVES.test(sources[path]))
  );
  for (const path of queue) reached.set(path, path);
  while (queue.length > 0) {
    const path = queue.pop();
    for (const wanted of importsOf(sources[path])) {
      if (!/^(?:\.|@\/)/.test(wanted)) continue;
      const found = resolve(path, wanted);
      if (!found || reached.has(found)) continue;
      reached.set(found, reached.get(path));
      queue.push(found);
    }
  }
  return reached;
}

/** Why this file holds something a visitor could lose, or undefined. */
function dataReason({ path, source = '', savedBy }) {
  const word = riskyWord(path);
  if (word) return `is code for saving, syncing or signing in ("${word}")`;
  const from = importsOf(source).find(riskyWord);
  if (from) return `works with saved data or an account (imports ${from})`;
  const [saves] = SAVES.exec(source) ?? [];
  if (saves) return `saves something (${saves})`;
  return savedBy && `is used when saving, by ${savedBy}`;
}

/** Every number in a baseline, by where it sits. */
function numbersIn(value, at = '') {
  if (typeof value === 'number') return { [at]: value };
  if (value === null || typeof value !== 'object') return {};
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, inner]) =>
      numbersIn(inner, at ? `${at} ${key}` : key)
    )
  );
}

/** Numbers that went up. One that is new went up from nothing. */
export function raisedNumbers(before, after) {
  const old = numbersIn(before);
  return Object.entries(numbersIn(after))
    .filter(([key, value]) => value > (old[key] ?? 0))
    .map(([key, value]) => `${key}: ${old[key] ?? 0} to ${value}`);
}

/**
 * Why these changes need a person. Empty when they are within the limits.
 *
 * @param {{ path: string, status: string, added: string[], removed: string[], binary?: boolean,
 *           source?: string, savedBy?: string, before?: unknown, after?: unknown }[]} files
 *           `source`: the file before and after, as one text. `savedBy`: from `usedToSave`.
 *           `before`/`after`: parsed baselines.
 */
export function limitProblems(files) {
  if (files.length === 0) return ['changes nothing'];
  const problems = [];
  const code = files.filter(({ path }) => !isTest(path) && !isBaseline(path));
  const lines = code.reduce(
    (sum, { added, removed }) => sum + added.length + removed.length,
    0
  );
  if (lines > MAX_LINES)
    problems.push(`changes ${lines} lines, limit ${MAX_LINES}`);
  if (code.length > MAX_FILES)
    problems.push(`changes ${code.length} files, limit ${MAX_FILES}`);

  for (const file of files) {
    const { path, status, added, removed, binary } = file;
    const say = (what) => problems.push(`${path}: ${what}`);
    if (!ALLOWED.some((pattern) => pattern.test(path))) {
      say('is outside the app code');
      continue;
    }
    const holds = dataReason(isTest(path) ? { path } : file);
    if (holds) say(holds);
    if (binary) say('is not text');
    if (isBaseline(path)) {
      for (const raised of raisedNumbers(file.before, file.after))
        say(`raises a limit (${raised})`);
      continue;
    }
    const riskyLine = [...added, ...removed].find((l) => RISKY_CODE.test(l));
    if (riskyLine) say(`touches saved data or sign-in: ${riskyLine.trim()}`);
    const dodge = added.find((line) => DODGES.test(line));
    if (dodge) say(`works around a check: ${dodge.trim()}`);
    if (isTest(path)) {
      // A new test may be added. An old one is the only witness that nothing broke.
      const kept = new Set(added.map((line) => line.trim()));
      const lost = removed
        .map((line) => line.trim())
        .find((line) => line && !line.startsWith('import ') && !kept.has(line));
      if (status === 'D') say('deletes a test');
      else if (lost) say(`rewrites an existing test: ${lost}`);
    }
  }
  return problems;
}

/** Files of a `git diff --no-renames --unified=0` patch. */
export function parsePatch(patch) {
  return patch
    .split(/^diff --git /m)
    .slice(1)
    .map((block) => {
      const [head, ...hunks] = block.split(/^@@ .*$/m);
      const lines = hunks.join('').split('\n');
      return {
        path: /^a\/.* b\/(.*)$/m.exec(head)[1],
        status: /^deleted file/m.test(head)
          ? 'D'
          : /^new file/m.test(head)
            ? 'A'
            : 'M',
        binary: /^Binary files/m.test(head),
        added: lines.filter((l) => l[0] === '+').map((l) => l.slice(1)),
        removed: lines.filter((l) => l[0] === '-').map((l) => l.slice(1)),
      };
    });
}

const git = (args, input) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'ignore'],
  });

/**
 * The commit an undo branch names. Null for any other branch, and '' for a name that says "undo"
 * without saying of what.
 */
export function undoneBy(branch) {
  if (!branch.startsWith(REVERT_PREFIX)) return null;
  const sha = branch.slice(REVERT_PREFIX.length);
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha : '';
}

/** The app code in this checkout, to see what saving code uses. */
const readSources = () =>
  Object.fromEntries(
    git(['ls-files', 'src'])
      .split('\n')
      .filter((path) => /\.tsx?$/.test(path) && existsSync(path))
      .map((path) => [path, readFileSync(path, 'utf8')])
  );

/**
 * Reads the branch and judges it. An undo has to be exact, and of a change that was itself within
 * the limits: undoing somebody's sync fix is as risky as writing one.
 */
export function judgeBranch(branch, base = 'origin/main') {
  const undone = undoneBy(branch);
  if (undone === '') return ['is an undo branch that names no commit'];
  if (undone === null)
    return judgeChange(git(['merge-base', base, 'HEAD']).trim(), 'HEAD');
  const fingerprint = (args) =>
    git(['patch-id', '--stable'], git(['diff', ...args])).split(' ')[0];
  if (fingerprint([`${base}...HEAD`]) !== fingerprint([undone, `${undone}^`]))
    return [`is not an exact undo of ${undone}`];
  return judgeChange(`${undone}^`, undone).map(
    (problem) => `undoes a change that was never the agent's: ${problem}`
  );
}

function judgeChange(from, to) {
  /** Empty when the file is not there. */
  const contents = (ref, path) => {
    try {
      return git(['show', `${ref}:${path}`]);
    } catch {
      return '';
    }
  };
  const saving = usedToSave(readSources());
  const files = parsePatch(
    git(['diff', '--no-renames', '--unified=0', from, to])
  ).map((file) => {
    const before = contents(from, file.path);
    const after = contents(to, file.path);
    return isBaseline(file.path)
      ? {
          ...file,
          before: JSON.parse(before || '{}'),
          after: JSON.parse(after || '{}'),
        }
      : {
          ...file,
          source: `${before}\n${after}`,
          savedBy: saving.get(file.path),
        };
  });
  return limitProblems(files);
}

/** Not `import.meta.url`: CI runs a copy of this file from a temporary folder. */
if (process.argv[1]?.endsWith('limits.mjs')) {
  const branch =
    process.env.GITHUB_HEAD_REF ||
    git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  if (!branch.startsWith(BRANCH_PREFIX)) {
    console.log(`Not a nightly branch (${branch}): nothing to check.`);
  } else {
    const problems = judgeBranch(branch);
    for (const problem of problems)
      console.log(`::error title=Nightly limits::${problem}`);
    if (problems.length > 0) process.exitCode = 1;
    else console.log('Within the nightly limits.');
  }
}
