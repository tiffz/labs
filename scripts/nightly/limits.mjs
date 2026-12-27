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
import process from 'node:process';

export const BRANCH_PREFIX = 'nightly/';
const REVERT_BRANCH = /^nightly\/revert-([0-9a-f]{7,40})$/;
const MAX_LINES = 400;
const MAX_FILES = 15;

/** Everything else needs a person: workflows, scripts, dependencies, build config, agent rules. */
const ALLOWED = [
  /^src\/.+\.(?:tsx?|css|html|md)$/,
  /^index\.html$/,
  /^e2e\/.+\.(?:ts|json)$/,
  /^docs\/[\w-]+-baseline\.json$/,
  /^docs\/ci-failures\/[\w-]+\.json$/,
];

/**
 * Words in a path that mark code for saving, syncing, deleting or signing in. Whole words, so
 * `asyncQueue.ts` and `driverSeat.ts` pass while `useStanzaDriveBackup.ts` does not.
 */
const RISKY_WORDS = new Set(
  `auth oauth login signin token credential google drive sync backup restore merge conflict
   tombstone delete deletion remove trash purge db dexie schema migration migrate storage
   persist persistence repository snapshot undo
   debug consent`.split(/\s+/)
);
/** A file that imports from one of these reads or writes what people saved, whatever its name. */
const DATA_WORDS = new Set(
  'db dexie drive google repository sync auth oauth'.split(' ')
);

/** Calls that save, erase or sign in, wherever they are. */
const RISKY_CODE =
  /\b(?:indexedDB|Dexie|deleteDatabase|bulkDelete|bulkPut|tombstone\w*|googleapis|accessToken|access_token|refresh_token)\b|\b(?:localStorage|sessionStorage)\.(?:clear|removeItem|setItem)\b/;

/** Ways to pass a check without fixing anything. */
const DODGES =
  /\.(?:skip|only|fixme|todo|fails)\(|eslint-disable|@ts-(?:ignore|expect-error|nocheck)|!important|istanbul ignore/;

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

/** The first import that reaches saved data or an account. */
const dataImport = (source) =>
  [...source.matchAll(/(?:\bfrom|\bimport\(?)\s*['"]([^'"]+)['"]/g)]
    .map(([, from]) => from)
    .find((from) => words(from).some((word) => DATA_WORDS.has(word)));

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
 *           source?: string, before?: unknown, after?: unknown }[]} files
 *           `source`: the file before and after, as one text. `before`/`after`: parsed baselines.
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
    const risky = words(path).find((word) => RISKY_WORDS.has(word));
    if (risky) say(`is code for saving, syncing or signing in ("${risky}")`);
    const from = isTest(path) ? undefined : dataImport(file.source ?? '');
    if (from) say(`works with saved data or an account (imports ${from})`);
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
      const count = (text) => text.join('\n').split(/\bexpect\b/).length;
      if (status === 'D') say('deletes a test');
      else if (count(added) < count(removed)) say('checks less than before');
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

/** Reads the branch and judges it. A revert may do one thing: exactly undo the commit it names. */
export function judgeBranch(branch, base = 'origin/main') {
  const range = `${base}...HEAD`;
  const [, undone] = REVERT_BRANCH.exec(branch) ?? [];
  if (undone) {
    const fingerprint = (args) =>
      git(['patch-id', '--stable'], git(['diff', ...args])).split(' ')[0];
    return fingerprint([range]) === fingerprint([undone, `${undone}^`])
      ? []
      : [`is not an exact undo of ${undone}`];
  }
  /** Empty when the file is not there. */
  const contents = (ref, path) => {
    try {
      return git(['show', `${ref}:${path}`]);
    } catch {
      return '';
    }
  };
  const files = parsePatch(
    git(['diff', '--no-renames', '--unified=0', range])
  ).map((file) => {
    const before = contents(base, file.path);
    const after = contents('HEAD', file.path);
    return isBaseline(file.path)
      ? {
          ...file,
          before: JSON.parse(before || '{}'),
          after: JSON.parse(after || '{}'),
        }
      : { ...file, source: `${before}\n${after}` };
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
