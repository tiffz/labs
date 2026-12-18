/**
 * What an agent may not do without a person, decided before the tool runs.
 *
 * Only rules that prose already stated and sessions still broke belong here. Pure functions; the
 * hook entry point is pre-tool-use.mjs. Guard: src/shared/agentHooks.test.ts.
 *
 * The command check is a reminder at the moment of temptation, not a security boundary: a script
 * file that skips the hooks still gets through. CI is the gate that cannot be skipped this way.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Files a generator overwrites. A hand edit is lost at the next commit. */
const GENERATED = [
  { re: /^\.(?:claude|cursor)\/(?:rules|skills)\//, source: '.agents/', command: 'npm run generate:agent-guidance' },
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
    reason: `${rel} is generated, so this edit would be overwritten. Edit ${hit.source} and run \`${hit.command}\`.`,
  };
}

/** Index just past the `)` that closes a `$(` whose body starts at `from`. */
function endOfSubstitution(text, from) {
  let depth = 1;
  let i = from;
  for (; i < text.length && depth > 0; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
  }
  return i;
}

/**
 * Split a shell command line into simple commands, each a list of unquoted words. Quoted text stays
 * one word, so a commit message that mentions a flag is not mistaken for the flag; text the shell
 * would run (`$(...)`, backticks) is split out as commands of its own.
 *
 * @returns {string[][]}
 */
export function simpleCommands(source) {
  const text = source
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2\b/g, '$3\n') // heredoc bodies are data
    .replace(/\\\r?\n/g, ' ');
  const commands = [];
  let words = [];
  let word = null;
  let quoted = false;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '$' && text[i + 1] === '(') {
      const end = endOfSubstitution(text, i + 2);
      commands.push(...simpleCommands(text.slice(i + 2, end - 1)));
      word = word ?? '';
      i = end;
    } else if (c === '`') {
      const close = text.indexOf('`', i + 1);
      const end = close < 0 ? text.length : close;
      commands.push(...simpleCommands(text.slice(i + 1, end)));
      word = word ?? '';
      i = end + 1;
    } else if (c === '"') {
      quoted = !quoted;
      word = word ?? '';
      i += 1;
    } else if (c === '\\') {
      word = (word ?? '') + (text[i + 1] ?? '');
      i += 2;
    } else if (quoted) {
      word += c;
      i += 1;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close < 0 ? text.length : close;
      word = (word ?? '') + text.slice(i + 1, end);
      i = end + 1;
    } else if (c === '#' && word === null) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (/[;&|\n()]/.test(c)) {
      endCommand();
      i += 1;
    } else if (/\s/.test(c)) {
      endWord();
      i += 1;
    } else {
      word = (word ?? '') + c;
      i += 1;
    }
  }
  endCommand();
  return commands;
}

const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const SHELLS = new Set(['sh', 'bash', 'zsh']);
/** Global git options that take the next word as their value. */
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

const SKIP_VARIABLES = {
  'LABS_SKIP_PRESUBMIT_PUSH=1': 'LABS_SKIP_PRESUBMIT_PUSH=1 skips the pre-push gate',
  'HUSKY=0': 'HUSKY=0 turns off every git hook',
};

/** `-n` inside a cluster such as `-anm`. Letters after one that takes a value are that value. */
function clusterHasN(word) {
  if (!/^-[a-zA-Z]/.test(word)) return false;
  for (const letter of word.slice(1)) {
    if (letter === 'n') return true;
    if ('mFCctuS'.includes(letter)) return false;
  }
  return false;
}

/** `git commit` options whose value is the next word, such as `-m`, `-am` or `--message`. */
const COMMIT_VALUE_OPTION = /^(?:-[^-mFCctuS]*[mFCct]|--(?:message|file|author|date|template|trailer))$/;

/** Reads options only: a message or a path that looks like a flag is not one. */
function skipFlag(subcommand, args) {
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    if (args[i] === '--no-verify') return '--no-verify skips the git hooks';
    if (subcommand !== 'commit') continue;
    if (clusterHasN(args[i])) return 'git commit -n skips the git hooks';
    if (COMMIT_VALUE_OPTION.test(args[i])) i += 1;
  }
  return null;
}

/** @returns {string | null} how this one command skips the git hooks */
function bypassIn(words) {
  let i = 0;
  while (i < words.length && (ASSIGNMENT.test(words[i]) || ['env', 'export', 'command', 'time', 'nohup'].includes(words[i]))) i += 1;
  const [program, ...rest] = words.slice(i);
  const installs = program === 'npm' && /^(ci|i|install)$/.test(rest[0] ?? '');
  if (!installs) {
    const variable = words.slice(0, i).find((w) => w in SKIP_VARIABLES);
    if (variable) return SKIP_VARIABLES[variable];
  }
  if (SHELLS.has(program) || program === 'eval') {
    const at = program === 'eval' ? 0 : rest.findIndex((w) => /^-[a-z]*c$/.test(w)) + 1;
    if (program !== 'eval' && at === 0) return null;
    return findBypass(program === 'eval' ? rest.join(' ') : (rest[at] ?? ''));
  }
  if (program !== 'git') return null;

  let g = 0;
  for (; g < rest.length && rest[g].startsWith('-'); g++) {
    if (!GIT_VALUE_OPTIONS.has(rest[g])) continue;
    if (/^core\.hooksPath=/i.test(rest[g + 1] ?? '')) return 'core.hooksPath redirects the git hooks';
    g += 1;
  }
  const subcommand = rest[g];
  const args = rest.slice(g + 1);
  if (subcommand === 'config') {
    const at = args.findIndex((w) => /^core\.hooksPath$/i.test(w));
    const reads = args.some((w) => /^--(get|list|show)/.test(w)) || args[at + 1] === undefined;
    return at >= 0 && !reads ? 'core.hooksPath redirects the git hooks' : null;
  }
  if (subcommand !== 'commit' && subcommand !== 'push') return null;
  return skipFlag(subcommand, args);
}

function findBypass(command) {
  for (const words of simpleCommands(command)) {
    const hit = bypassIn(words);
    if (hit) return hit;
  }
  return null;
}

export function judgeCommand(command) {
  const hit = findBypass(command);
  if (!hit) return null;
  return {
    decision: 'ask',
    reason:
      `${hit}. The owner decides that each time. If the gate failed, read the failure first: ` +
      'a busy or sleeping machine can break a run, but so can the code. Fix it or rerun it rather than skip.',
  };
}

/** @returns {{decision: 'deny' | 'ask', reason: string} | null} null means this policy has no opinion. */
export function judgeToolCall({ tool_name: tool, tool_input: input, cwd }) {
  if (tool === 'Bash' && typeof input?.command === 'string') return judgeCommand(input.command);
  if ((tool === 'Edit' || tool === 'Write') && typeof input?.file_path === 'string') {
    return judgeEdit(input.file_path, cwd);
  }
  return null;
}
