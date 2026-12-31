#!/usr/bin/env node
/**
 * SessionStart hook for Antigravity (.agents/hooks.json) and Claude Code (.claude/settings.json):
 * bring this folder up to date with main.
 *
 * Antigravity and local Claude sessions open an existing checkout that may lag main, so a fresh
 * conversation can read old rules. A clean `main` moves forward here. Anything else stays as it
 * is, and the agent hears how far behind it is. It must never hold up a conversation: with no
 * network, or on any error, it prints `{}`. Guards: src/shared/agentHooks.test.ts,
 * src/shared/sessionStartHook.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCKF = '/usr/bin/lockf';
const FETCH_MS = 10_000;
const STDIN_MS = 250;

const run = (program, args, options = {}) =>
  execFileSync(program, args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    stdio: ['ignore', 'pipe', 'ignore'],
    ...options,
  }).trim();
const git = (...args) => run('git', args);

function readStdinPayload() {
  if (process.stdin.isTTY) return Promise.resolve(null);
  return new Promise((resolve) => {
    let raw = '';
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.pause();
      try {
        resolve(raw.trim() ? JSON.parse(raw) : null);
      } catch {
        resolve(null);
      }
    };
    const timer = setTimeout(done, STDIN_MS);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      raw += chunk;
    });
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

function isClaudeCodeCaller(payload) {
  if (payload && typeof payload === 'object') {
    if ('hook_event_name' in payload) return true;
    if ('hookEventName' in payload) return false;
    if ('session_id' in payload) return true;
  }
  return Boolean(process.env.CLAUDE_PROJECT_DIR);
}

function formatOutput(message, isClaudeCode) {
  if (!message) return {};
  if (isClaudeCode) {
    return {
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: message,
      },
    };
  }
  return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
}

function moveForward() {
  if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') return false;
  if (git('status', '--porcelain', '--untracked-files=no') !== '') return false;
  // Git replaces an ignored file without a word unless told not to.
  const merge = ['merge', '--ff-only', '--no-overwrite-ignore', '--quiet', 'origin/main'];
  try {
    if (existsSync(LOCKF)) {
      // Under the machine-wide lock (with-gate-lock.mjs), or not now: a check may be reading these files.
      const lock = path.join(git('rev-parse', '--path-format=absolute', '--git-common-dir'), 'labs-gate.lock');
      run(LOCKF, ['-k', '-s', '-t', '0', lock, 'git', ...merge]);
    } else git(...merge);
    return true;
  } catch {
    return false; // a check is running, main has commits of its own, or a file is in the way
  }
}

function catchUp() {
  run('git', ['fetch', '--quiet', 'origin', 'main'], { timeout: FETCH_MS });
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'));
  if (!behind) return null;
  const count = `${behind} commit${behind === 1 ? '' : 's'}`;
  const before = git('rev-parse', 'HEAD');
  if (!moveForward()) {
    return `This folder is ${count} behind origin/main. Start new work from there: git checkout -b <name> origin/main`;
  }
  const newPackages = git('diff', '--name-only', before, 'HEAD', '--', 'package-lock.json') !== '';
  return (
    `This folder just moved forward ${count}, to the latest main. A rule you were given may be older than its file in .agents/rules/.` +
    (newPackages ? ' Packages changed: run `npm ci` before you build or test.' : '')
  );
}

let payload = null;
let message = null;
try {
  payload = await readStdinPayload();
  message = catchUp();
} catch {
  // Say nothing. Old rules are better than no conversation.
}
console.log(JSON.stringify(formatOutput(message, isClaudeCodeCaller(payload))));
