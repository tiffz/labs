import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = 'scripts/agent-hooks/session-start.mjs';

type Hook = { type: string; command: string; args: string[] };
type Settings = {
  permissions: { allow: string[]; deny: string[] };
  hooks: { SessionStart: { hooks: Hook[] }[]; PreToolUse: { matcher: string; hooks: Hook[] }[] };
};

const settings = JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8')) as Settings;

function patternToRegex(rule: string): RegExp {
  const escaped = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

describe('the SessionStart hook in Claude Code (.claude/settings.json)', () => {
  let dir: string;
  let folder: string;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();

  const commit = (cwd: string, file: string) => {
    writeFileSync(path.join(cwd, file), `${Math.random()}`);
    git(cwd, 'add', '.');
    git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file);
  };

  const runHook = (input: string, extraEnv: Record<string, string> = {}) => {
    const out = spawnSync('node', [path.join(folder, SCRIPT)], {
      cwd: folder,
      input,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: dir, ...extraEnv },
    });
    expect(out.status).toBe(0);
    return JSON.parse(out.stdout) as Record<string, unknown>;
  };

  const startAsClaude = () =>
    runHook(
      JSON.stringify({
        session_id: 'test-session',
        hook_event_name: 'SessionStart',
        source: 'startup',
      }),
      { CLAUDE_PROJECT_DIR: folder }
    );

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'claude-session-start-'));
    const origin = path.join(dir, 'origin');
    folder = path.join(dir, 'folder');
    mkdirSync(path.join(origin, path.dirname(SCRIPT)), { recursive: true });
    copyFileSync(path.join(ROOT, SCRIPT), path.join(origin, SCRIPT));
    git(origin, 'init', '-qb', 'main');
    commit(origin, 'README.md');
    git(dir, 'clone', '-q', origin, folder);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('wires SessionStart in .claude/settings.json to session-start.mjs', () => {
    const [entry] = settings.hooks.SessionStart;
    const args = entry.hooks[0].args.map((a) => a.replace('${CLAUDE_PROJECT_DIR}', ROOT));
    expect(entry.hooks[0].command).toBe('node');
    expect(args[0]).toBe(path.join(ROOT, SCRIPT));
    expect(existsSync(args[0])).toBe(true);
  });

  it('emits an empty object when the checkout is current', () => {
    expect(startAsClaude()).toEqual({});
  });

  it('fast-forwards a clean main and emits Claude Code hookSpecificOutput.additionalContext', () => {
    commit(path.join(dir, 'origin'), 'a.txt');
    const parsed = startAsClaude();
    expect(parsed.hookSpecificOutput).toEqual({
      hookEventName: 'SessionStart',
      additionalContext: expect.stringMatching(/moved forward 1 commit,/),
    });
    expect(git(folder, 'rev-parse', 'HEAD')).toBe(git(path.join(dir, 'origin'), 'rev-parse', 'main'));
  });

  it('warns without modifying a feature branch that lags main', () => {
    git(folder, 'checkout', '-qb', 'feat/work');
    const before = git(folder, 'rev-parse', 'HEAD');
    commit(path.join(dir, 'origin'), 'a.txt');
    const parsed = startAsClaude();
    expect(parsed.hookSpecificOutput).toEqual({
      hookEventName: 'SessionStart',
      additionalContext: expect.stringMatching(/is 1 commit behind origin\/main/),
    });
    expect(git(folder, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('keeps Antigravity output format when hookEventName is camelCase, even if CLAUDE_PROJECT_DIR is set', () => {
    commit(path.join(dir, 'origin'), 'a.txt');
    const parsed = runHook(
      JSON.stringify({ hookEventName: 'SessionStart', session_id: 'agy-1' }),
      { CLAUDE_PROJECT_DIR: folder }
    );
    expect(parsed).toHaveProperty('injectSteps');
    expect(parsed).not.toHaveProperty('hookSpecificOutput');
  });

  it('fails open to {} on malformed stdin or unreachable remote', () => {
    rmSync(path.join(dir, 'origin'), { recursive: true });
    expect(runHook('{not json', { CLAUDE_PROJECT_DIR: folder })).toEqual({});
  });

  it('never allowlists any command matching permissions.deny', () => {
    const denyRegexes = settings.permissions.deny.map(patternToRegex);
    for (const allowed of settings.permissions.allow) {
      for (const deny of denyRegexes) {
        expect(deny.test(allowed), `${allowed} matched deny ${deny}`).toBe(false);
      }
    }
  });

  it('rejects non-numeric run IDs in ci-failure-summary.mjs before calling gh', () => {
    const out = spawnSync(
      'node',
      [path.join(ROOT, 'scripts/ci-failure-summary.mjs'), '123; echo pwned'],
      { encoding: 'utf8' }
    );
    expect(out.status).toBe(1);
    expect(out.stderr).toContain('numeric-run-id');
  });
});
