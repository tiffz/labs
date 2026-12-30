import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  judgeHeavyCommand,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/agent-hooks/heavyCommands.mjs';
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
  permissions: { deny: string[] };
  hooks: { PreToolUse: { matcher: string; hooks: Hook[] }[] };
};

describe('edits to generated files', () => {
  it.each([
    '.claude/rules/ui.md',
    '.claude/skills/labs-e2e-smoke/SKILL.md',
    '.cursor/rules/x.mdc',
    '.claude/agents/labs-review.md',
    '.mcp.json',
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
    '.agents/rules/ui.md',
    'src/shared/agentHooks.test.ts',
    '.agents/agents/labs-review.md',
    '.agents/mcp_config.json',
    '.claude/settings.json',
  ])('has no opinion on %s', (file) =>
    expect(judgeEdit(path.join(ROOT, file))).toBeNull()
  );
});

describe('commands that skip the git gates', () => {
  it.each([
    'LABS_SKIP_PRESUBMIT_PUSH=1 git push -u origin x',
    'HUSKY=0 node scripts/with-gate-lock.mjs npm run build',
    'export LABS_SKIP_PRESUBMIT_PUSH=1 && git push',
    'cd "/a b" && HUSKY=0 git commit -m "fix: thing"',
    'HUSKY="0" git push',
    'git -c core.hooksPath=/dev/null push',
    'git config core.hooksPath /dev/null',
    'git config --get core.hooksPath && HUSKY=0 git push',
    'OUT="$(LABS_SKIP_PRESUBMIT_PUSH=1 git push 2>&1)"',
    "bash -c 'HUSKY=0 git push'",
    "# don't wait for the gate\nLABS_SKIP_PRESUBMIT_PUSH=1 git push origin 'x'",
  ])('asks first: %s', (command) => {
    expect(judgeCommand(command)).toMatchObject({ decision: 'ask' });
  });

  it.each([
    'git commit -n -m "x"',
    'git commit -anm "x"',
    'git commit -am "x" -n',
    'git commit -a -n -m "x"',
    'git commit --message "x" --no-verify',
    'git -C /tmp/x push --no-verify',
    'git push -u origin HEAD \\\n  --no-verify',
    "git commit -F - <<'MSG' && git push --no-verify\nbody\nMSG",
    'git commit --no-veri -m "x"',
    'HUSKY=0 git commit --no-verify -m "x"',
    'node scripts/with-gate-lock.mjs git push --no-verify',
  ])('denies the flag that skips them: %s', (command) => {
    expect(judgeCommand(command)).toMatchObject({ decision: 'deny' });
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

describe('heavy commands outside the machine-wide lock', () => {
  const LOCK = 'node scripts/with-gate-lock.mjs';
  /** `true`: judge as on the owner's Mac, so these also run on Linux CI. */
  const judge = (command: string, cwd = ROOT) =>
    judgeHeavyCommand(command, cwd, true);
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'heavy-commands-'));
    const write = (name: string, text: string) =>
      writeFileSync(path.join(dir, name), text);
    write('play.mjs', "import x from '/x y/node_modules/playwright/index.mjs';\n");
    write('shot.py', 'from playwright.sync_api import x\n');
    write('count.mjs', 'console.log(1)\n');
    write('p.sh', 'for i in 1 2; do node play.mjs $i; done\n');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    'npx vitest run',
    'npx vitest run src/words 2>&1 | tail -5',
    'npx vitest run src/cats/App.test.tsx src/cats/components',
    'npx vitest run a.test.ts b.test.ts c.test.ts d.test.ts',
    'npm test',
    'npm run test:staged',
    'npx eslint .',
    'npx eslint --max-warnings 0 src/words',
    'npx eslint src/drums src/zines/index.ts',
    'npm run lint',
    'node scripts/check-react-hooks-ratchet.mjs',
    'node scripts/fresh-player.mjs serve /tmp/tester-1 http://localhost:5173/ --phone',
    'npx tsc -p tsconfig.app.json --noEmit',
    'npm run build > "$S/build.log" 2>&1',
    'cd /tmp && NODE_ENV=production npx vite build',
    'LABS_E2E_PORT=5979 npx playwright test e2e/smoke/x.spec.ts',
    'timeout 300 ./node_modules/.bin/playwright test',
    'for i in 1 2; do npx playwright test x; done',
    "sh -c 'npx vitest run src/words'",
    `${LOCK} npx eslint . && npx vitest run`,
    'cd /tmp/new && time cp -c -R "/a b/node_modules" ./node_modules',
    "node - <<'E'\nimport { chromium } from 'playwright';\nE",
    "cat > /tmp/new-x.mjs <<'E'\ncreateRequire(here)('playwright');\nE\nnode /tmp/new-x.mjs",
  ])('denies: %s', (command) => {
    expect(judge(command)).toMatchObject({ decision: 'deny' });
  });

  it.each(['node play.mjs 390', 'python3 shot.py', 'sh p.sh', 'npx tsx play.mjs'])(
    'denies a script that opens a browser: %s',
    (command) => {
      const deny = { decision: 'deny' };
      expect(judge(command, dir)).toMatchObject(deny);
      expect(judge(`cd ${dir} && ${command}`)).toMatchObject(deny);
      expect(judge(`D=${dir}; cd $D; ${command}`)).toMatchObject(deny);
    }
  );

  it.each([
    `${LOCK} npx vitest run`,
    `LABS_E2E_PORT=5979 ${LOCK} npx playwright test x.spec.ts 2>&1 | tail`,
    `node "/a b [c]/scripts/with-gate-lock.mjs" sh -c 'npm run build && npm run lint'`,
    'npm run presubmit',
    'npm run test:fast -- src/words',
    'npm run typecheck:full',
    'npm run verify:quick',
    'git push -u origin x',
    'git commit -m "npx vitest run"',
    'npx vitest run src/shared/agentHooks.test.ts < /dev/null 2>&1',
    'npx eslint src/a.tsx src/b.ts --max-warnings 0',
    'npx eslint $FILES',
    'npx playwright test --list',
    'node scripts/fresh-player.mjs /tmp/tester-1 click 40 60',
    'cp -R node_modules/vexflow /tmp/look',
    'npx tsc --version',
    'npx vite --port 5545 --strictPort',
    'npm run dev',
    'ps aux | grep -E "vitest|playwright test|vite build"',
    'grep -rn "npx playwright test" docs',
    "cat > notes.md <<'E'\nnpx vitest run\nE",
  ])('has no opinion on: %s', (command) => {
    expect(judge(command)).toBeNull();
  });

  it('has no opinion on a script that opens no browser', () => {
    expect(judge('node count.mjs', dir)).toBeNull();
  });

  it('names the piece to change and a lock script that exists', () => {
    const { reason } = judge('git status && npx vitest run src/words') as {
      reason: string;
    };
    expect(reason).toContain('`npx vitest run src/words` is heavy');
    expect(existsSync(/node "([^"]+)"/.exec(reason)?.[1] ?? '')).toBe(true);
  });

  it('stays out of the way where there is no lock to take', () => {
    expect(judgeHeavyCommand('npx vitest run', ROOT, false)).toBeNull();
  });

  it('asks before a command claims to hold the lock already', () => {
    expect(judgeCommand('LABS_GATE_LOCK_HELD=1 npx vitest run')).toMatchObject({
      decision: 'ask',
    });
  });
});

describe('the hook as Claude Code runs it', () => {
  const [{ matcher, hooks }] = settings.hooks.PreToolUse;
  const run = (call: object, cloud = 'false') => {
    const args = hooks[0].args.map((a) =>
      a.replace('${CLAUDE_PROJECT_DIR}', ROOT)
    );
    expect(existsSync(args[0])).toBe(true);
    return spawnSync(hooks[0].command, args, {
      input: JSON.stringify(call),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_CODE_REMOTE: cloud },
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

  it('refuses instead of asking in the cloud, where nobody answers', () => {
    const skip = { tool_name: 'Bash', tool_input: { command: 'HUSKY=0 npx vite build' }, cwd: ROOT };
    expect(JSON.parse(run(skip, 'true').stdout).hookSpecificOutput).toMatchObject({
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringMatching(/HUSKY=0.*Nobody can answer here/s),
    });
    expect(run({ ...skip, tool_input: { command: 'ls' } }, 'true').stdout).toBe('');
  });

  it.skipIf(!existsSync('/usr/bin/lockf'))('denies an unlocked heavy command', () => {
    const out = run({
      tool_name: 'Bash',
      tool_input: { command: 'npx vitest run' },
      cwd: ROOT,
    });
    expect(JSON.parse(out.stdout).hookSpecificOutput).toMatchObject({
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('with-gate-lock.mjs'),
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

describe('commands only the owner may run', () => {
  // `Bash(git push * --force*)`: Antigravity never sees that list, so the hook has to cover it.
  it.each(settings.permissions.deny)('covers the Claude Code deny rule %s', (rule) => {
    const command = rule.replace(/^Bash\((.*)\)$/, '$1').replaceAll('*', ' ');
    expect(judgeCommand(command)).toMatchObject({ decision: 'deny' });
  });

  it.each([
    'git push --force origin main',
    'git push -f origin main',
    'cd /tmp/repo && git push --force origin main',
    'git -C /tmp/repo push -uf origin HEAD:main',
    'git push origin +HEAD:main',
    'git push --force-with-lease origin master',
    'git push --repo=origin --force refs/heads/main',
    'git push -f origin feat/my-branch',
    'git push origin feat/my-branch --force',
    'git push -o ci.skip origin +feat/my-branch',
    'git push --mirror',
    'git push --force-with-lease',
    'git push --force-with-lease=main:abc origin HEAD',
    'git reset --hard',
    'git reset HEAD~1 --hard',
    'git -C /tmp/x reset -q --har',
    'GIT_PAGER=cat git --no-pager reset --hard origin/main',
    'git clean -f',
    'git clean -xdf',
    'git clean -d --force',
    'git -c clean.requireForce=false clean -d',
    'gh api -X DELETE repos/a/b/git/refs/heads/x',
    'gh api repos/a/b/labels/x --method DELETE',
    'gh api repos/a/b/labels/x --method=delete',
    'gh api repos/a/b/labels/x -iXDELETE',
    'gh api -X "$METHOD" repos/a/b',
    'gh repo delete a/b --yes',
    'gh -R a/b repo delete',
    "sh -c 'git reset --hard'",
    "/bin/bash -lc 'git status; git clean -fd'",
    'eval "git reset --hard"',
    'if true; then git reset --hard; fi',
    'echo "$(git reset --hard)"',
    'timeout 5 git clean -fd',
    'env -u GIT_DIR git reset --hard',
    'ls | xargs -n1 git push -f origin',
    'HUSKY=0 /usr/bin/git reset --hard',
    "bash <<'EOF'\ngit reset --hard\nEOF",
    'bash <<< "git reset --hard"',
    'git submodule foreach git reset --hard',
    "git submodule foreach --recursive 'git clean -fd'",
    "trap 'git reset --hard' EXIT",
    'flock /tmp/l git push --force',
    'find . -name git -exec git clean -f {} +',
  ])('denies %s', (command) => {
    const verdict = judgeCommand(command);
    expect(verdict).toMatchObject({ decision: 'deny' });
    // Each says what to do instead.
    expect(verdict.reason).toMatch(/\. (?:Commit|List|Merge|Leave|Close)/);
  });

  it.each([
    'git push origin main',
    'git push --force-with-lease origin feat/my-branch',
    'git push --follow-tags -o force origin feat/x',
    'git commit -m "never git push --force origin main"',
    'git reset --soft HEAD~1',
    'git reset -- --hard',
    'git clean -nd',
    'git clean -n -e foo',
    'git clean -nfdx',
    'git clean --dry-run -fd',
    "cat > a.md <<'EOF'\ngit reset --hard\nEOF",
    "cat > a.md <<\\EOF\ngit reset --hard\nEOF",
    "cat > a.md <<'END-DOC'\ngit reset --hard\nEND-DOC",
    `git commit -m "$(cat <<'EOF'\n1) it's git reset --hard\nEOF\n)"`,
    'gh api repos/a/b/pulls -X POST -f title="DELETE me"',
    'gh api --method PATCH repos/a/b/issues/1',
    'gh repo view a/b',
    'grep -rn "git reset --hard" docs',
    'find . -name git',
  ])('has no opinion: %s', (command) => {
    expect(judgeCommand(command)).toBeNull();
  });
});

describe('rm -r', () => {
  let temp = '';
  const at = (command: string) => command.replaceAll('TEMP', temp).replaceAll('ROOT', ROOT);
  beforeAll(() => {
    temp = mkdtempSync('/tmp/rm-policy-');
    symlinkSync(ROOT, path.join(temp, 'link'));
    symlinkSync('/usr', path.join(temp, 'usr'));
    mkdirSync(path.join(temp, 'clone/.git'), { recursive: true });
    mkdirSync(path.join(temp, 'plain/a'), { recursive: true });
    mkdirSync(path.join(temp, 'big'));
    for (let i = 0; i < 2100; i++) mkdirSync(path.join(temp, 'big', String(i)));
  });
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it.each([
    'rm -rf dist',
    'rm -rf ./dist/ "coverage" test-results playwright-report',
    'rm -fr node_modules/.vite .cache/nightly 2>/dev/null',
    'rm dist -r -f 2>&1 | tail -1',
    'rm --recursive --force -- ROOT/dist',
    'cd /elsewhere && rm -rf ROOT/dist',
    "sh -c 'rm -rf dist && npm run build'",
    'cd ROOT && rm -rf dist',
    'rm -rf dist && cd src && ls',
    'git worktree list && rm -rf dist &>/dev/null',
    'rm -rf dist && mv build dist',
    'rm -rf TEMP/plain && git commit -m "mv files"',
    'npx rimraf dist',
    'rm -rf TEMP/plain',
    'rm -rf "TEMP/a b" TEMP/not/there',
    'rm -f src/a.ts',
    'git rm -r src/words',
    'git commit -m "rm -rf /"',
  ])('allows %s', (command) => {
    expect(judgeCommand(at(command), ROOT)).toBeNull();
  });

  it.each([
    'rm -rf /',
    'rm -rf .',
    'rm -rf ~',
    'rm -rf',
    'rm -rf ""',
    'rm -r src',
    'rm -Rf src',
    'rm src --recursive',
    'rm -rf node_modules',
    'rm -rf distant',
    'rm -rf src/dist',
    'rm -rf dist src',
    'rm -rf dist /',
    'rm -rf dist 2>/dev/null src',
    'rm -rf dist > src',
    'rm -rf dist &>/dev/null src',
    'rm -rf dist 2>&1 src',
    `${Array.from({ length: 40 }, (_, i) => `cd a${i}; `).join('')}rm -rf dist`,
    'rm -rf dist/../src',
    'rm -rf TEMP/../../home',
    'rm -rf /tmp',
    'rm -rf /tmp/',
    'rm -rf //tmp/.',
    'rm -rf /tmp/*',
    'rm -rf *',
    'rm -rf dist*',
    'rm -rf dist/*',
    'rm -rf {dist,src}',
    'rm -rf $DIR',
    'rm -rf "$DIR/dist"',
    'rm -rf dist/${X}',
    'rm -rf TEMP$(echo /../../home)',
    'rm -rf TEMP`echo /../../home`',
    'rm -rf "$(mktemp -d)"',
    'rm -rf TEMP/link',
    'rm -rf TEMP/link/',
    'rm -rf TEMP/link/src',
    'rm -rf TEMP/usr/',
    'rm -rf TEMP/link/../x',
    'rm -rf TEMP',
    'rm -rf TEMP/big',
    'rm -rf TEMP/clone',
    'git clone . TEMP/new && rm -rf TEMP/new',
    'git mv src TEMP/x && rm -rf TEMP/x',
    "bash <<'EOF'\nrm -rf src\nEOF",
    'sh -e << EOF\ncd /elsewhere\nrm -rf dist\nEOF',
    'npx rimraf src',
    'npx -y rimraf@6 src',
    'rimraf dist src',
    "trap 'rm -rf src' EXIT",
    "trap 'rm -rf dist' EXIT; cd /elsewhere",
    'setsid rm -rf src',
    'stdbuf -oL rm -rf src',
    'doas rm -rf src',
    'fd dist -x rm -rf',
    'function f { rm -rf src; }; f',
    'f() { rm -rf dist; }; cd /elsewhere; f',
    'cd "$X"; rm -rf dist',
    '. ./x.sh; rm -rf dist',
    'find . -name git -exec rm -rf {} +',
    'rm -rf TEMP/clone/src',
    'cd /elsewhere && rm -rf dist',
    '(cd /elsewhere); rm -rf dist',
    'for i in 1 2; do rm -rf dist; cd ..; done',
    'ln -s / TEMP/x; rm -rf TEMP/x/home',
    'mv src TEMP/x && rm -rf TEMP/x',
    'echo src | xargs rm -rf dist',
    'find . -name x -exec rm -rf {} +',
    'sudo rm -rf dist',
    'env -C /elsewhere rm -rf dist',
    'for d in a b; do rm -rf "$d"; done',
    'X=1 /bin/rm -rf src',
    '\\rm -rf src',
    "bash -c 'rm -rf src'",
    'true && eval "rm -rf src"',
  ])('denies %s', (command) => {
    const verdict = judgeCommand(at(command), ROOT);
    expect(verdict).toMatchObject({ decision: 'deny' });
    expect(verdict.reason).toContain('tell the owner the path');
  });

  it('knows this checkout, not whichever one the command stands in', () => {
    expect(judgeCommand('rm -rf dist', path.join(temp, 'clone'))).toMatchObject({ decision: 'deny' });
    expect(judgeCommand('rm -rf dist', path.join(ROOT, 'src'))).toMatchObject({ decision: 'deny' });
  });
});

describe('the start-of-conversation hook (.agents/hooks.json)', () => {
  const SCRIPT = 'scripts/agent-hooks/session-start.mjs';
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
  const start = () => {
    const out = spawnSync('node', [`../${SCRIPT}`], {
      cwd: path.join(folder, '.agents'),
      input: JSON.stringify({ hookEventName: 'SessionStart' }),
      encoding: 'utf8',
      // A git hook that runs this test sets GIT_DIR, which would point at the real repo.
      env: { PATH: process.env.PATH, HOME: dir },
    });
    expect(out.status).toBe(0);
    const parsed = JSON.parse(out.stdout);
    return parsed.injectSteps?.[0].systemMessage.systemMessage as string | undefined;
  };
  const isLatest = () =>
    git(folder, 'rev-parse', 'HEAD') === git(path.join(dir, 'origin'), 'rev-parse', 'main');

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'session-start-'));
    const origin = path.join(dir, 'origin');
    folder = path.join(dir, 'folder');
    mkdirSync(path.join(origin, path.dirname(SCRIPT)), { recursive: true });
    mkdirSync(path.join(origin, '.agents'));
    copyFileSync(path.join(ROOT, SCRIPT), path.join(origin, SCRIPT));
    git(origin, 'init', '-qb', 'main');
    commit(origin, '.agents/hooks.json');
    git(dir, 'clone', '-q', origin, folder);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is wired to the script', () => {
    const wired = JSON.parse(readFileSync(path.join(ROOT, '.agents/hooks.json'), 'utf8'));
    expect(wired['labs-session-start'].SessionStart[0].command).toBe(`node ../${SCRIPT}`);
  });

  it('says nothing when the folder is current', () => {
    expect(start()).toBeUndefined();
  });

  it('moves a clean main forward, and says when packages changed', () => {
    commit(path.join(dir, 'origin'), 'a.txt');
    expect(start()).toMatch(/moved forward 1 commit,/);
    expect(isLatest()).toBe(true);
    commit(path.join(dir, 'origin'), 'package-lock.json');
    expect(start()).toContain('npm ci');
  });

  it.each([
    ['edited files', () => writeFileSync(path.join(folder, '.agents/hooks.json'), 'mine')],
    ['another branch', () => git(folder, 'checkout', '-qb', 'work')],
    ['commits of its own', () => commit(folder, 'mine.txt')],
    ['a new file in the way', () => writeFileSync(path.join(folder, 'a.txt'), 'mine')],
    [
      'an ignored file in the way',
      () => {
        writeFileSync(path.join(folder, '.git/info/exclude'), 'a.txt\n');
        writeFileSync(path.join(folder, 'a.txt'), 'mine');
      },
    ],
  ])('leaves a folder with %s alone', (_, change) => {
    change();
    const before = [git(folder, 'rev-parse', 'HEAD'), git(folder, 'status', '--porcelain')];
    commit(path.join(dir, 'origin'), 'a.txt');
    expect(start()).toMatch(/is 1 commit behind/);
    expect([git(folder, 'rev-parse', 'HEAD'), git(folder, 'status', '--porcelain')]).toEqual(before);
  });

  it.skipIf(!existsSync('/usr/bin/lockf'))('leaves the folder alone while a check runs', async () => {
    const lock = path.join(folder, '.git/labs-gate.lock');
    const isBusy = () =>
      spawnSync('/usr/bin/lockf', ['-k', '-s', '-t', '0', lock, 'true']).status === 75;
    commit(path.join(dir, 'origin'), 'a.txt');
    // `cat` holds the lock until its input closes.
    const check = spawn('/usr/bin/lockf', ['-k', lock, 'cat'], { stdio: ['pipe', 'ignore', 'ignore'] });
    for (let i = 0; i < 500 && !isBusy(); i++);
    const during = start();
    check.stdin.end();
    await once(check, 'close');
    expect(during).toMatch(/is 1 commit behind/);
    expect(start()).toMatch(/moved forward 1 commit,/);
  });

  it('says nothing when main cannot be reached', () => {
    rmSync(path.join(dir, 'origin'), { recursive: true });
    expect(start()).toBeUndefined();
  });
});

describe('the hook as Antigravity runs it (.agents/hooks.json)', () => {
  const agyHooks = JSON.parse(
    readFileSync(path.join(ROOT, '.agents/hooks.json'), 'utf8')
  ) as Record<
    string,
    { PreToolUse: { matcher: string; hooks: { type: string; command: string }[] }[] }
  >;
  const [{ matcher, hooks }] = agyHooks['labs-pre-tool-use'].PreToolUse;
  const run = (call: object) => {
    const [cmd, ...args] = hooks[0].command.split(/\s+/);
    return spawnSync(cmd, args, {
      cwd: path.join(ROOT, '.agents'),
      input: JSON.stringify(call),
      encoding: 'utf8',
    });
  };

  it('matches Antigravity command and file-editing tools', () => {
    expect(matcher.split('|').sort()).toEqual([
      'edit_file',
      'multi_replace_file_content',
      'replace_file_content',
      'run_command',
      'write_file',
      'write_to_file',
    ]);
  });

  // Antigravity matches the tool's current name only, and renamed both the tools and the argument.
  it.each([
    ['write_file', 'Path'],
    ['edit_file', 'Path'],
    ['replace_file_content', 'TargetFile'],
  ])('denies generated file edits by %s with strict output', (name, arg) => {
    const out = run({
      hookEventName: 'PreToolUse',
      cwd: ROOT,
      toolCall: {
        id: 't1',
        name,
        args: { [arg]: path.join(ROOT, '.claude/rules/ui.md') },
      },
    });
    expect(out.status).toBe(0);
    const parsed = JSON.parse(out.stdout);
    expect(Object.keys(parsed).sort()).toEqual(['decision', 'reason']);
    expect(parsed.decision).toBe('deny');
  });

  it('asks before git hook bypasses and denies force-push to main', () => {
    const bypass = run({
      hookEventName: 'PreToolUse',
      cwd: ROOT,
      toolCall: {
        id: 't2',
        name: 'run_command',
        args: { CommandLine: 'HUSKY=0 git push' },
      },
    });
    expect(bypass.status).toBe(0);
    expect(JSON.parse(bypass.stdout)).toMatchObject({ decision: 'ask' });

    const forceMain = run({
      hookEventName: 'PreToolUse',
      cwd: ROOT,
      toolCall: {
        id: 't3',
        name: 'run_command',
        args: { CommandLine: 'cd /tmp && git push --force origin main' },
      },
    });
    expect(forceMain.status).toBe(0);
    expect(JSON.parse(forceMain.stdout)).toMatchObject({ decision: 'deny' });

    const rm = (Cwd: string) =>
      JSON.parse(
        run({ cwd: ROOT, toolCall: { name: 'run_command', args: { CommandLine: 'rm -rf dist', Cwd } } }).stdout
      );
    expect(rm(ROOT)).toEqual({});
    expect(rm('/')).toMatchObject({ decision: 'deny' });
  });

  it('emits an empty JSON object when it has no opinion', () => {
    const out = run({
      hookEventName: 'PreToolUse',
      cwd: ROOT,
      toolCall: {
        id: 't4',
        name: 'run_command',
        args: { CommandLine: 'ls' },
      },
    });
    expect(out.status).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({});
  });
});

describe('the guidance generator', () => {
  let dir = '';
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  const reviewer = (extra: string) =>
    `---\nname: x\ndescription: X\ntools:\n  - read_file\n${extra}---\n\nReview.\n`;
  const GOOD = '  - send_message\nsubagent: true\nmainAgent: false\n';
  const generate = () =>
    spawnSync('node', ['scripts/generate-agent-guidance.mjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: dir },
    });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'guidance-'));
    spawnSync('git', ['init', '-q', dir], { env: { PATH: process.env.PATH, HOME: dir } });
    const script = 'scripts/generate-agent-guidance.mjs';
    write(script, readFileSync(path.join(ROOT, script), 'utf8'));
    write('.agents/rules/README.md', '');
    write('.agents/skills/README.md', '');
    write('.agents/mcp_config.json', '{"mcpServers":{}}');
    write('.agents/agents/x.md', reviewer(GOOD));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.each(['  - send_message\n', 'subagent: true\n', 'mainAgent: false\n'])('needs a reviewer to have %j', (line) => {
    expect(generate().status).toBe(0);
    write('.agents/agents/x.md', reviewer(GOOD.replace(line, '')));
    expect(generate()).toMatchObject({ status: 1, stderr: expect.stringContaining('.agents/agents/x.md') });
  });

  it.each(['.claude/agents/mine.md', '.claude/skills/mine/SKILL.md', '.cursor/rules/mine.mdc'])(
    'stops at %s, which nobody else has, instead of deleting it',
    (file) => {
      write(file, 'my work');
      const out = generate();
      expect(readFileSync(path.join(dir, file), 'utf8')).toBe('my work');
      expect(out).toMatchObject({ status: 1, stderr: expect.stringContaining(file) });
      expect(out.stderr).toContain('.agents/');
    }
  );

  it('still removes a copy it made itself', () => {
    generate();
    rmSync(path.join(dir, '.agents/agents/x.md'));
    expect(generate().status).toBe(0);
    expect(existsSync(path.join(dir, '.claude/agents/x.md'))).toBe(false);
  });
});
