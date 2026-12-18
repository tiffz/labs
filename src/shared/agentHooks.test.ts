import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  judgeCommand,
  judgeEdit,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/agent-hooks/preToolUsePolicy.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);

type Hook = { type: string; command: string; args: string[] };
const settings = JSON.parse(
  readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8')
) as {
  hooks: { PreToolUse: { matcher: string; hooks: Hook[] }[] };
};

describe('edits to generated files', () => {
  it.each([
    '.claude/rules/react-a11y.md',
    '.claude/skills/labs-e2e-smoke/SKILL.md',
    '.cursor/rules/x.mdc',
    'src/ui/generatedSharedCatalog.ts',
  ])('denies %s', (file) => {
    expect(judgeEdit(path.join(ROOT, file))).toMatchObject({
      decision: 'deny',
    });
    expect(judgeEdit(file, ROOT)).toMatchObject({ decision: 'deny' });
  });

  // An agent worktree sits under `.claude/worktrees/`, so a path match that ignores the checkout
  // root would deny every edit there. The last two are hand-written files in the same directory.
  it.each([
    '.agents/rules/react-a11y.md',
    'src/shared/agentHooks.test.ts',
    '.claude/agents/labs-review-code.md',
    '.claude/settings.json',
  ])('has no opinion on %s', (file) =>
    expect(judgeEdit(path.join(ROOT, file))).toBeNull()
  );
});

describe('commands that skip the git gates', () => {
  it.each([
    'LABS_SKIP_PRESUBMIT_PUSH=1 git push -u origin x',
    'export LABS_SKIP_PRESUBMIT_PUSH=1 && git push',
    'cd "/a b" && HUSKY=0 git commit -m "fix: thing"',
    'HUSKY="0" git push',
    'git commit -n -m "x"',
    'git commit -anm "x"',
    'git commit -am "x" -n',
    'git commit -a -n -m "x"',
    'git commit --message "x" --no-verify',
    'git -C /tmp/x push --no-verify',
    'git -c core.hooksPath=/dev/null push',
    'git config core.hooksPath /dev/null',
    'git push -u origin HEAD \\\n  --no-verify',
    'git config --get core.hooksPath && HUSKY=0 git push',
    'OUT="$(LABS_SKIP_PRESUBMIT_PUSH=1 git push 2>&1)"',
    "bash -c 'HUSKY=0 git push'",
    "# don't wait for the gate\nLABS_SKIP_PRESUBMIT_PUSH=1 git push origin 'x'",
    "git commit -F - <<'MSG' && git push --no-verify\nbody\nMSG",
  ])('asks first: %s', (command) => {
    expect(judgeCommand(command)).toMatchObject({ decision: 'ask' });
  });

  it.each([
    'git push -u origin HEAD',
    'git commit -am "docs: LABS_SKIP_PRESUBMIT_PUSH=1 is the owner\'s call"',
    "git commit -F - <<'EOF_MSG'\nexplain why HUSKY=0 is bad\nEOF_MSG",
    'git commit -m "docs: never pass --no-verify or -n here"',
    'git log --no-merges -n 5',
    'git commit --amend --no-edit',
    'git log -n 3 && git commit -m "x"',
    'grep -rn "HUSKY=0" docs',
    'git config --get core.hooksPath',
    'git config core.hooksPath',
    'git log --oneline origin/claude/pre-commit-speed -n 5',
    'git log --oneline -- .husky/pre-commit -n 5',
    'git commit -uno -m x',
    'git commit -mno-verify',
    'git commit -m "-n: fix docs"',
    'git commit -am "-n"',
    'git commit --message "--no-verify"',
    'git commit -m "x" -- -n',
    'git status && grep -rn "HUSKY=0" docs',
    'HUSKY=0 npm ci',
    "git commit -m \"$(cat <<'MSG'\ndocs: HUSKY=0 git push is the owner's call\nMSG\n)\"",
    'npm run presubmit',
  ])('has no opinion: %s', (command) => {
    expect(judgeCommand(command)).toBeNull();
  });
});

describe('the hook as Claude Code runs it', () => {
  const [{ matcher, hooks }] = settings.hooks.PreToolUse;
  const run = (call: object) => {
    const args = hooks[0].args.map((a) =>
      a.replace('${CLAUDE_PROJECT_DIR}', ROOT)
    );
    expect(existsSync(args[0])).toBe(true);
    return spawnSync(hooks[0].command, args, {
      input: JSON.stringify(call),
      encoding: 'utf8',
    });
  };

  it('is wired to the tools the policy judges', () => {
    expect(matcher.split('|').sort()).toEqual(['Bash', 'Edit', 'Write']);
  });

  it('prints a decision Claude Code reads', () => {
    const out = run({
      tool_name: 'Bash',
      tool_input: { command: 'HUSKY=0 git push' },
      cwd: ROOT,
    });
    expect(out.status).toBe(0);
    expect(JSON.parse(out.stdout).hookSpecificOutput).toMatchObject({
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: expect.stringContaining('HUSKY=0'),
    });
  });

  it('stays silent, rather than approving, when it has no opinion', () => {
    const out = run({
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      cwd: ROOT,
    });
    expect(out).toMatchObject({ status: 0, stdout: '' });
  });
});
