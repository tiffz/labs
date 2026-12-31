/**
 * What an agent may not do without a person, decided before the tool runs.
 *
 * Only rules that prose already stated and sessions still broke belong here. Pure functions; the
 * hook entry point is pre-tool-use.mjs. Guard: src/shared/agentHooks.test.ts.
 *
 * The command check is a reminder at the moment of temptation, not a security boundary: a script
 * file that skips the hooks still gets through, and so do `find -delete`, `rsync --delete` and `node -e`. CI is the gate that cannot be skipped this way.
 */
import fs from 'node:fs';
import path from 'node:path';
import { judgeHeavyCommand } from './heavyCommands.mjs';
import { judgeOpsecToolCall } from './opsecScanner.mjs';
import { ASSIGNMENT, PREFIXES, SHELLS, shellInputs, simpleCommands } from './shellCommands.mjs';

/** Files a generator overwrites. A hand edit is lost at the next commit. */
const GENERATED = [
  { re: /^\.(?:claude|cursor)\/(?:rules|skills|agents)\//, source: '.agents/', command: 'npm run generate:agent-guidance' },
  { re: /^\.mcp\.json$/, source: '.agents/mcp_config.json', command: 'npm run generate:agent-guidance' },
  {
    re: /^src\/ui\/generatedSharedCatalog\.ts$/,
    source: 'the shared components it lists',
    command: 'npm run generate:shared-catalog',
  },
];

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

export function judgeEdit(filePath, cwd = process.cwd()) {
  const abs = path.resolve(cwd, filePath);
  const root = checkoutRoot(abs);
  if (!root) return null;
  const rel = path.relative(root, abs).split(path.sep).join('/');
  const hit = GENERATED.find(({ re }) => re.test(rel));
  if (!hit) return null;
  return {
    decision: 'deny',
    reason: `${rel} is not edited by hand. Edit ${hit.source} and run \`${hit.command}\`, which writes every copy in use.`,
  };
}

/** Global git options that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

const SKIP_VARIABLES = {
  'LABS_SKIP_PRESUBMIT_PUSH=1': 'LABS_SKIP_PRESUBMIT_PUSH=1 skips the pre-push gate',
  'HUSKY=0': 'HUSKY=0 turns off every git hook',
  'LABS_GATE_LOCK_HELD=1': 'LABS_GATE_LOCK_HELD=1 skips the lock that keeps heavy jobs to one at a time',
};

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

/** Is `letter` inside a cluster such as `-anm`? Letters after one that takes a value are that value. */
function clusterHas(word, letter, valueLetters) {
  if (!/^-[a-zA-Z]/.test(word)) return false;
  for (const at of word.slice(1)) {
    if (at === letter) return true;
    if (valueLetters.includes(at)) return false;
  }
  return false;
}

/** `git commit` options whose value is the next word, such as `-m`, `-am` or `--message`. */
const COMMIT_VALUE_OPTION = /^(?:-[^-mFCctuS]*[mFCct]|--(?:message|file|author|date|template|trailer))$/;

/** Reads options only: a message or a path that looks like a flag is not one. Git accepts `--no-veri` too. */
function skipsHooks(subcommand, args) {
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    if (/^--no-veri(?:f|fy)?$/.test(args[i])) return true;
    if (subcommand !== 'commit') continue;
    if (clusterHas(args[i], 'n', 'mFCctuS')) return true;
    if (COMMIT_VALUE_OPTION.test(args[i])) i += 1;
  }
  return false;
}

/** `git push` options whose value is the next word. */
const PUSH_VALUE_OPTION = /^(?:--(?:repo|receive-pack|exec|push-option)|-[a-zA-Z]*o)$/;

/** Any force push, except `--force-with-lease` on a branch it names that is not main. */
function isRefusedForcePush(args) {
  const end = args.includes('--') ? args.indexOf('--') : args.length;
  const flags = [];
  const positionals = args.slice(end + 1);
  for (let i = end - 1; i >= 0; i--) {
    if (PUSH_VALUE_OPTION.test(args[i - 1] ?? '')) continue;
    if (args[i].startsWith('-')) flags.push(args[i]);
    else positionals.unshift(args[i]);
  }
  const refs = flags.some((flag) => /^--repo(?:=|$)/.test(flag)) ? positionals : positionals.slice(1);
  if (flags.some((flag) => flag === '--force' || flag === '--mirror' || clusterHas(flag, 'f', 'o'))) return true;
  if (refs.some((ref) => ref.startsWith('+'))) return true;
  if (!flags.some((flag) => flag.startsWith('--force-w'))) return false;
  const targets = refs.map((ref) => ref.slice(ref.lastIndexOf(':') + 1).replace(/^refs\/heads\//, ''));
  return targets.length === 0 || targets.some((name) => /^(?:main|master|HEAD|@|)$|\$/.test(name));
}

/** What follows `--` is a path, whatever it looks like. */
const optionsOf = (args) => (args.includes('--') ? args.slice(0, args.indexOf('--')) : args);

function judgeGit(words) {
  let g = 0;
  let cleansFreely = false;
  for (; g < words.length && words[g].startsWith('-'); g++) {
    if (!GIT_VALUE_OPTIONS.has(words[g])) continue;
    const value = words[g + 1] ?? '';
    if (/^core\.hooksPath=/i.test(value)) return ask('core.hooksPath redirects the git hooks');
    cleansFreely ||= /^clean\.requireForce=/i.test(value);
    g += 1;
  }
  const subcommand = words[g];
  const args = words.slice(g + 1);
  const options = optionsOf(args);
  if (subcommand === 'submodule' && args.includes('foreach')) {
    return findViolation(args.slice(args.indexOf('foreach') + 1).join(' '));
  }
  if (subcommand === 'config') {
    const at = args.findIndex((w) => /^core\.hooksPath$/i.test(w));
    const reads = args.some((w) => /^--(get|list|show)/.test(w)) || args[at + 1] === undefined;
    return at >= 0 && !reads ? ask('core.hooksPath redirects the git hooks') : null;
  }
  if (subcommand === 'reset' && options.some((w) => /^--har?d?$/.test(w))) {
    return deny('`git reset --hard` throws away work nobody can get back. Commit it to a branch first, then use `git reset --keep`, which stops rather than lose an edit.');
  }
  const isDryRun = options.some((w) => /^--d/.test(w) || clusterHas(w, 'n', 'e'));
  if (subcommand === 'clean' && !isDryRun && (cleansFreely || options.some((w) => /^--f/.test(w) || clusterHas(w, 'f', 'e')))) {
    return deny('`git clean -f` deletes files git cannot bring back. List them with `git clean -n`, then `rm` the ones you made by name, or move them out of the checkout.');
  }
  if (subcommand === 'push' && isRefusedForcePush(args)) {
    return deny('A force push rewrites what is on GitHub. Merge `origin/main` into your branch and push normally: the pull request is squashed anyway. Never do it to main.');
  }
  if ((subcommand === 'commit' || subcommand === 'push') && skipsHooks(subcommand, args)) {
    return deny(`\`git ${subcommand}\` with ${subcommand === 'commit' ? '`--no-verify` or `-n`' : '`--no-verify`'} skips the git hooks. Read the failure and fix it, or rerun once if the machine was busy. If the hook itself is broken, tell the owner.`);
  }
  return null;
}

/** A method it cannot read, such as `$METHOD`, counts as a delete. */
function judgeGh(args) {
  const [first, second] = args.filter((w, i) => !w.startsWith('-') && !/^(?:-R|--repo)$/.test(args[i - 1] ?? ''));
  if (first === 'repo' && second === 'delete') return deny('`gh repo delete` cannot be undone. Leave it to the owner, in GitHub settings.');
  if (first !== 'api') return null;
  const deletes = args.some((word, i) => {
    const [, value] = /^(?:-i*X=?|--method(?:=|$))(.*)$/.exec(word) ?? [];
    return value !== undefined && !/^(?:GET|HEAD|POST|PUT|PATCH)$/i.test(value || (args[i + 1] ?? ''));
  });
  return deletes ? deny('`gh api` with DELETE removes something on GitHub for good. Close, disable or edit it instead, or give the owner the exact command.') : null;
}

/** A recursive forced `rm`, wherever it points. `rm -r` and `rm -f` alone are fine. */
function judgeRm(program, args) {
  const has = (letters, long) => optionsOf(args).some((w) => long.test(w) || [...letters].some((letter) => clusterHas(w, letter, '')));
  if (program === 'rm' && !(has('rR', /^--r/) && has('f', /^--f/))) return null;
  return deny(`\`${program === 'rm' ? 'rm -rf' : program}\` deletes a whole folder for good. For a worktree use \`git worktree remove\`. For build output run the build script, which cleans its own. For anything else use \`rm -r\` on one named folder you created.`);
}

/** Programs that run the rest of their words as a command. */
const WRAPPERS = new Set(
  'sudo doas xargs find fd fdfind timeout gtimeout parallel setsid stdbuf flock chronic builtin docker function'.split(' '),
);
const JUDGED = new Set(['git', 'gh', 'rm', 'rimraf', 'eval', 'trap', ...SHELLS]);
/** The program without its folder, or the version in `npx rimraf@6`. */
const nameOf = (word) => path.basename(word).replace(/^rimraf@.*/, 'rimraf');

/** @returns {{ decision: 'deny' | 'ask', reason: string } | null} how this one command violates policy */
function violationIn(words) {
  let i = 0;
  while (i < words.length && (ASSIGNMENT.test(words[i]) || PREFIXES.has(words[i]) || words[i] === 'npx')) i += 1;
  const program = nameOf(words[i] ?? '');
  const rest = words.slice(i + 1);
  // `env -u X rm …`: the option ended the prefixes early.
  if (WRAPPERS.has(program) || program.startsWith('-') || (program === 'node' && /with-gate-lock\.mjs$/.test(rest[0]))) {
    const hits = rest.flatMap((word, at) =>
      JUDGED.has(nameOf(word)) ? [violationIn([...words.slice(0, i), ...rest.slice(at)])] : [],
    );
    if (hits.length > 0) return hits.find((hit) => hit?.decision === 'deny') ?? hits.find(Boolean) ?? null;
  }
  const hit = judgeProgram(program, rest);
  const installs = program === 'npm' && /^(ci|i|install)$/.test(rest[0] ?? '');
  const variable = !installs && words.slice(0, i).find((w) => w in SKIP_VARIABLES);
  return hit?.decision !== 'deny' && variable ? ask(SKIP_VARIABLES[variable]) : hit;
}

function judgeProgram(program, args) {
  if (program === 'eval') return findViolation(args.join(' '));
  if (program === 'trap') return findViolation(args[0] ?? '');
  if (SHELLS.has(program)) {
    const at = args.findIndex((w) => /^-[a-z]*c[a-z]*$/.test(w)) + 1;
    return findViolation([at === 0 ? '' : (args[at] ?? ''), ...shellInputs(args)].join('\n'));
  }
  if (program === 'rm' || program === 'rimraf') return judgeRm(program, args);
  if (program === 'gh') return judgeGh(args);
  return program === 'git' ? judgeGit(args) : null;
}

function findViolation(command) {
  let askHit = null;
  for (const words of simpleCommands(command)) {
    const hit = violationIn(words);
    if (hit?.decision === 'deny') return hit;
    askHit ??= hit;
  }
  return askHit;
}

export function judgeCommand(command) {
  const hit = findViolation(command);
  if (hit?.decision !== 'ask') return hit;
  return ask(
    `${hit.reason}. The owner decides that each time. If the gate failed, read the failure first: ` +
      'a busy or sleeping machine can break a run, but so can the code. Fix it or rerun it rather than skip.',
  );
}

/** @returns {{decision: 'deny' | 'ask', reason: string} | null} null means this policy has no opinion. */
export function judgeToolCall({ tool_name: tool, tool_input: input, cwd }, options = {}) {
  const opsec = judgeOpsecToolCall(tool, input, options);
  if (opsec) return opsec;
  if (tool === 'Bash' && typeof input?.command === 'string') {
    return judgeCommand(input.command) ?? judgeHeavyCommand(input.command, cwd);
  }
  if ((tool === 'Edit' || tool === 'Write') && typeof input?.file_path === 'string') {
    return judgeEdit(input.file_path, cwd);
  }
  return null;
}

/** Edit tools and the argument that names the file. The last three are the names before 2.43. */
const ANTIGRAVITY_EDIT_TOOLS = new Map([
  ['write_file', 'Path'],
  ['edit_file', 'Path'],
  ['write_to_file', 'TargetFile'],
  ['replace_file_content', 'TargetFile'],
  ['multi_replace_file_content', 'TargetFile'],
]);

/** Antigravity PreToolUse payload adapter (camelCase protojson). */
export function judgeAntigravityToolCall({ toolCall, cwd }, options = {}) {
  const name = toolCall?.name;
  const args = toolCall?.args;
  const opsec = judgeOpsecToolCall(name, args, options);
  if (opsec) return opsec;
  if (name === 'run_command' && typeof args?.CommandLine === 'string') {
    return judgeCommand(args.CommandLine) ?? judgeHeavyCommand(args.CommandLine, cwd);
  }
  const file = args?.[ANTIGRAVITY_EDIT_TOOLS.get(name)];
  return typeof file === 'string' ? judgeEdit(file, cwd) : null;
}
