/**
 * Heavy commands must hold the machine-wide lock (scripts/with-gate-lock.mjs).
 *
 * The git hooks and some npm scripts take it themselves. Sessions mostly started the tools
 * directly, so on 2026-12-28 the laptop sat at load 15 with one unlocked ESLint at 450% CPU beside
 * two sessions' browsers (root cause class `gate-overload`). This names the unlocked piece and the
 * command that fixes it. Guard: src/shared/agentHooks.test.ts.
 *
 * Quick checks stay free: ESLint on named files, and Vitest on a few named test files. Making a
 * ten-second check wait for someone's five-minute gate costs more than it saves.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSIGNMENT, SHELLS, simpleCommands } from './shellCommands.mjs';

const LOCK_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../with-gate-lock.mjs');
/** macOS only: several sessions share the owner's laptop. A Linux box or CI runner has one job. */
const HAS_LOCK = fs.existsSync('/usr/bin/lockf');

const MAX_QUICK_TEST_FILES = 3;
const MAX_DEPTH = 6;
const MAX_SCRIPT_BYTES = 1_000_000;

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?(?::\d+)?$/;
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const GLOB = /[*]/;
/** Words that can stand before the program without changing what runs. */
const PREFIXES = new Set(
  'env export command time nohup exec nice caffeinate if then else elif do while until ! {'.split(' '),
);
const INFO_FLAGS = new Set(['--version', '-v', '-V', '--help', '-h', '--list', '--print-config', '--showConfig']);

/** A script that opens a browser or starts one of the heavy tools. */
const LAUNCHES = [
  /['"`](?:[^'"`\n]*\/)?@?playwright(?:-core)?(?:\/[^'"`\n]*)?['"`]/,
  /^\s*(?:from|import)\s+playwright\b/m, // Python
  /\w\(\s*['"`]npx (?:eslint|vitest|tsc|playwright test|vite build)\b/,
  /^(?=[\s\S]*['"`]npx['"`])[\s\S]*\[\s*['"`](?:eslint|vitest|tsc)['"`],/, // execFileSync('npx', ['eslint', …])
  /node_modules\/(?:\.bin\/)?(?:eslint|vitest|typescript)\b/,
];

/** Browser use in a command that writes its script inline. Narrower: the rest may be a search. */
const INLINE_BROWSER = [
  /(?:\bfrom|\bimport|\()\s*['"`][^'"`\n]*playwright[^'"`\n]*['"`]/,
  /^\s*(?:from|import)\s+playwright\b/m,
];

/** Scripts that could load the machine, but not when run this way. */
const LIGHT_RUNS = [
  /^icon-font\.mjs$/, // opens a browser only when given an option
  /^check-react-hooks-ratchet\.mjs --changed$/, // lints only the files this branch touched
  /^fresh-player\.mjs (?!serve\b)/, // one step in the browser that `serve` already opened
];

/** `< /dev/null` and `2> log` are files the shell opens, not arguments. */
function withoutRedirects(words) {
  const kept = [];
  for (let i = 0; i < words.length; i++) {
    const redirect = /^\d*[<>]+(.*)$/.exec(words[i]);
    if (!redirect) kept.push(words[i]);
    else if (redirect[1] === '') i += 1; // its file is the next word
  }
  return kept;
}

const operands = (args) => args.filter((word) => !word.startsWith('-'));

/** A folder, a glob or `.`: more than the files someone named. Skips JSON and config values. */
const isBroad = (word) => GLOB.test(word) || word === '.' || (word.includes('/') && !/\.\w+(?::\d+)?$/.test(word));

/** Does this tool, with these arguments, load the machine? */
function toolIsHeavy(tool, args) {
  if (args.some((word) => INFO_FLAGS.has(word))) return false;
  const files = operands(args);
  switch (tool) {
    case 'vitest': {
      if (files[0] === 'list') return false;
      const named = files.filter((word) => TEST_FILE.test(word));
      return files.some(isBroad) || named.length === 0 || named.length > MAX_QUICK_TEST_FILES;
    }
    case 'eslint':
      // An unexpanded `$FILES` is a list somebody picked.
      return files.some(isBroad) || !files.some((word) => SOURCE_FILE.test(word) || word.startsWith('$'));
    case 'playwright':
      return files[0] === 'test';
    case 'vite':
    case 'gatsby':
      return files[0] === 'build';
    case 'tsc':
      return true;
    case 'cp':
    case 'rsync':
    case 'ditto':
      // Tens of thousands of files. On 2026-12-30 one copy froze the test run it was copying from.
      return files.some((word) => /(?:^|\/)node_modules\/?$/.test(word));
    default:
      return false;
  }
}

function readText(file) {
  try {
    return fs.statSync(file).size > MAX_SCRIPT_BYTES ? null : fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function packageScript(name, dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    const text = readText(path.join(at, 'package.json'));
    if (text !== null) {
      try {
        return JSON.parse(text).scripts?.[name] ?? null;
      } catch {
        return null;
      }
    }
    if (at === path.dirname(at)) return null;
  }
}

/** Quoted for a shell, so arguments passed after `--` survive being joined to the script's text. */
const quote = (word) => `'${word.replaceAll("'", `'\\''`)}'`;

function npmIsHeavy(args, context) {
  let dir = context.cwd;
  const words = [];
  const end = args.indexOf('--');
  const own = end < 0 ? args : args.slice(0, end);
  for (let i = 0; i < own.length; i++) {
    if (own[i] === '--prefix' || own[i] === '-C') dir = path.resolve(dir, own[++i] ?? '');
    else if (!own[i].startsWith('-')) words.push(own[i]);
  }
  const [verb, ...rest] = words;
  if (verb === 'exec') return commandIsHeavy([...rest, ...(end < 0 ? [] : args.slice(end + 1))], context);
  const isTest = verb === 'test' || verb === 't';
  if (!isTest && verb !== 'run' && verb !== 'run-script') return false;
  const script = packageScript(isTest ? 'test' : rest[0], dir);
  if (script === null) return false;
  const extra = [...(isTest ? rest : rest.slice(1)), ...(end < 0 ? [] : args.slice(end + 1))];
  return findHeavy([script, ...extra.map(quote)].join(' '), { ...context, cwd: dir }) !== null;
}

/** `node x.mjs`, `tsx x.mts`, `python3 x.py`, or a script fed on stdin or with `-e`. */
function scriptIsHeavy(args, { cwd, source }) {
  const file = args.find((word) => /\.(?:[cm]?[jt]s|py)$/.test(word) && !word.startsWith('-'));
  const run = [path.basename(args[0] ?? ''), ...args.slice(1)].join(' ');
  if (LIGHT_RUNS.some((re) => re.test(run))) return false;
  const text = file ? readText(path.resolve(cwd, file)) : null;
  if (text !== null) return !text.includes('with-gate-lock') && LAUNCHES.some((re) => re.test(text));
  // Fed inline, or written by this same command and not there yet: read the command instead.
  return INLINE_BROWSER.some((re) => re.test(source));
}

/** @param {string[]} allWords one simple command */
function commandIsHeavy(allWords, context) {
  const words = withoutRedirects(allWords);
  let i = 0;
  while (i < words.length && (ASSIGNMENT.test(words[i]) || PREFIXES.has(words[i]))) i += 1;
  if (words[i] === 'timeout' || words[i] === 'gtimeout') {
    i += 1;
    while (words[i]?.startsWith('-')) i += 1;
    i += 1; // the duration
  }
  if (i >= words.length) return false;
  let [program, ...args] = words.slice(i);
  program = path.basename(program);

  if (program === 'npx') {
    while (args[0]?.startsWith('-')) args = args.slice(1);
    return args.length > 0 && commandIsHeavy(args, context);
  }
  if (program === 'npm') return npmIsHeavy(args, context);
  if (SHELLS.has(program) || program === 'eval') {
    const inline = program === 'eval' ? 0 : args.findIndex((word) => /^-[a-z]*c$/.test(word)) + 1;
    if (program === 'eval') return findHeavy(args.join(' '), context) !== null;
    if (inline > 0) return findHeavy(args[inline] ?? '', context) !== null;
    const file = operands(args)[0];
    const text = file ? readText(path.resolve(context.cwd, file)) : null;
    return text !== null && !text.includes('with-gate-lock') && findHeavy(text, context) !== null;
  }
  if (/^(?:node|tsx|python[\d.]*)$/.test(program)) {
    if (args.some((word) => path.basename(word) === 'with-gate-lock.mjs')) return false;
    const at = args.findIndex((word) => word.includes('node_modules/'));
    if (at >= 0) return commandIsHeavy(args.slice(at), context);
    return scriptIsHeavy(args, context);
  }
  return toolIsHeavy(program.replace(/\.[cm]?js$/, ''), args);
}

/** @returns {string | null} the first heavy command that does not hold the lock */
function findHeavy(command, { cwd, depth = 0, source = command }) {
  if (depth > MAX_DEPTH) return null;
  let dir = cwd;
  const variables = {};
  const expand = (word) => word.replace(/\$\{?(\w+)\}?/g, (whole, name) => variables[name] ?? whole);
  for (const raw of simpleCommands(command)) {
    const words = raw.map(expand);
    for (const word of words) {
      if (!ASSIGNMENT.test(word)) break;
      const at = word.indexOf('=');
      variables[word.slice(0, at)] = word.slice(at + 1);
    }
    if (words[0] === 'cd' && words[1]) dir = path.resolve(dir, words[1]);
    else if (commandIsHeavy(words, { cwd: dir, depth: depth + 1, source })) return words.join(' ');
  }
  return null;
}

/** @returns {{decision: 'deny', reason: string} | null} */
export function judgeHeavyCommand(command, cwd = process.cwd(), hasLock = HAS_LOCK) {
  if (!hasLock) return null;
  const hit = findHeavy(command, { cwd });
  if (!hit) return null;
  const browserTests = /\bplaywright\b|e2e|visual/.test(hit)
    ? 'If your own dev server is up for this checkout, stop it or set LABS_E2E_PORT to its port. '
    : '';
  const shown = hit.length > 120 ? `${hit.slice(0, 119)}…` : hit;
  return {
    decision: 'deny',
    reason:
      `\`${shown}\` is heavy, and one heavy job runs at a time on this Mac. Run it again with ` +
      `\`node "${LOCK_SCRIPT}"\` in front of the program, after any VAR=value; use \`sh -c '…'\` for a pipeline. ` +
      'It may wait its turn, so run it in the background or with a long timeout. ' +
      browserTests +
      `Quick checks need no lock: ESLint on named files, Vitest on up to ${MAX_QUICK_TEST_FILES} named test files.`,
  };
}
