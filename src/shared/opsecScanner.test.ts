import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkEmailAllowed,
  judgeOpsecToolCall,
  loadDenyRules,
  parseDenyTerms,
  scanText,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/agent-hooks/opsecScanner.mjs';
import {
  runOpsecCheck,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/check-opsec.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const HOOK_SCRIPT = path.join(ROOT, 'scripts/agent-hooks/pre-tool-use.mjs');
const CHECK_SCRIPT = path.join(ROOT, 'scripts/check-opsec.mjs');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('opsecScanner rule parsing, redaction, and fail-closed behavior', () => {
  it('matches literal (case-insensitive) and regex rules without echoing the secret', () => {
    const secret = 'ZebraQuartetAlias99';
    const parsed = parseDenyTerms(`# comment\n${secret}\nre:secret-domain\\.[a-z]+\n`);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rules).toHaveLength(2);

    const hit1 = scanText(`hello ${secret.toLowerCase()} world`, parsed.rules);
    expect(hit1).not.toBeNull();
    expect(hit1?.label).toMatch(/^rule#1 \(sha256:[0-9a-f]{8}\)$/);
    expect(hit1?.label).not.toContain(secret);
    expect(hit1?.label).not.toContain(secret.toLowerCase());

    const hit2 = scanText('visit https://secret-domain.org/post', parsed.rules);
    expect(hit2).not.toBeNull();
    expect(hit2?.label).toMatch(/^rule#2 \(sha256:[0-9a-f]{8}\)$/);
    expect(hit2?.label).not.toContain('secret-domain');

    expect(scanText('completely benign public string', parsed.rules)).toBeNull();
  });

  it('supports || delimiter for single-line env values', () => {
    const parsed = parseDenyTerms('AlphaTokenOne||BetaTokenTwo');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rules).toHaveLength(2);
    expect(scanText('contains betatokentwo here', parsed.rules)?.index).toBe(2);
  });

  it('fails closed on invalid regex without leaking the pattern', () => {
    const parsed = parseDenyTerms('re:[unterminated-secret-pattern');
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toContain('opsec-fail-closed');
    expect(parsed.reason).toMatch(/rule#1 \(sha256:[0-9a-f]{8}\)/);
    expect(parsed.reason).not.toContain('unterminated-secret-pattern');
  });

  it('fails closed when OPSEC_REQUIRE_DENYLIST is enabled with no active rules', () => {
    const loaded = loadDenyRules({
      env: {
        OPSEC_DISABLE_DEFAULT_FILE: '1',
        OPSEC_REQUIRE_DENYLIST: '1',
      },
    });
    expect(loaded.ok).toBe(false);
    if (loaded.ok) return;
    expect(loaded.reason).toContain('opsec-fail-closed');
  });

  it('fails closed when explicit OPSEC_DENY_FILE is missing or empty', () => {
    const dir = makeTempDir('opsec-deny-file-');
    const missing = loadDenyRules({
      env: {
        OPSEC_DISABLE_DEFAULT_FILE: '1',
        OPSEC_DENY_FILE: path.join(dir, 'does-not-exist.txt'),
      },
    });
    expect(missing.ok).toBe(false);

    const emptyPath = path.join(dir, 'empty.txt');
    writeFileSync(emptyPath, '# only comments\n\n');
    const empty = loadDenyRules({
      env: {
        OPSEC_DISABLE_DEFAULT_FILE: '1',
        OPSEC_DENY_FILE: emptyPath,
      },
    });
    expect(empty.ok).toBe(false);
  });

  it('enforces email allowlists without echoing raw email on denial', () => {
    expect(checkEmailAllowed('pub@example.com', ['pub@example.com'])).toEqual({ ok: true });
    const bad = checkEmailAllowed('penname-secret@private.test', ['pub@example.com']);
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.reason).toMatch(/sha256:[0-9a-f]{8}/);
    expect(bad.reason).not.toContain('penname-secret@private.test');
  });
});

describe('PreToolUse hook opsec enforcement and fail-closed contract', () => {
  const secretTerm = 'CanaryPenName42';

  it('denies Antigravity write, replace, multi-replace, and command calls with redacted reason', () => {
    const env = {
      OPSEC_DISABLE_DEFAULT_FILE: '1',
      OPSEC_DENY_TERMS: secretTerm,
    };

    const cases = [
      {
        name: 'write_to_file',
        args: { TargetFile: '/tmp/a.ts', CodeContent: `const x = "${secretTerm}";` },
      },
      {
        name: 'replace_file_content',
        args: { TargetFile: '/tmp/a.ts', ReplacementContent: `// ${secretTerm.toLowerCase()}` },
      },
      {
        name: 'multi_replace_file_content',
        args: {
          TargetFile: '/tmp/a.ts',
          ReplacementChunks: [{ ReplacementContent: `bio: ${secretTerm}` }],
        },
      },
      {
        name: 'run_command',
        args: { CommandLine: `git commit -m "mentions ${secretTerm}"` },
      },
    ];

    for (const c of cases) {
      const verdict = judgeOpsecToolCall(c.name, c.args, { env });
      expect(verdict).toMatchObject({ decision: 'deny' });
      expect(verdict?.reason).toMatch(/rule#1 \(sha256:[0-9a-f]{8}\)/);
      expect(verdict?.reason).not.toContain(secretTerm);
      expect(verdict?.reason).not.toContain(secretTerm.toLowerCase());
    }
  });

  it('exits 0 with decision=deny in Antigravity subprocess on secret match or malformed stdin', () => {
    const hitRun = spawnSync('node', [HOOK_SCRIPT], {
      input: JSON.stringify({
        hookEventName: 'PreToolUse',
        cwd: ROOT,
        toolCall: {
          id: 'opsec-1',
          name: 'write_to_file',
          args: {
            TargetFile: path.join(ROOT, 'src/example.ts'),
            CodeContent: `export const tag = '${secretTerm}';`,
          },
        },
      }),
      env: {
        ...process.env,
        OPSEC_DISABLE_DEFAULT_FILE: '1',
        OPSEC_DENY_TERMS: secretTerm,
      },
      encoding: 'utf8',
    });
    expect(hitRun.status).toBe(0);
    const parsedHit = JSON.parse(hitRun.stdout) as { decision: string; reason: string };
    expect(parsedHit.decision).toBe('deny');
    expect(parsedHit.reason).toMatch(/rule#1 \(sha256:[0-9a-f]{8}\)/);
    expect(parsedHit.reason).not.toContain(secretTerm);

    const brokenRun = spawnSync('node', [HOOK_SCRIPT], {
      input: '{not valid json',
      encoding: 'utf8',
    });
    expect(brokenRun.status).toBe(0);
    const parsedBroken = JSON.parse(brokenRun.stdout) as { decision: string; reason: string };
    expect(parsedBroken.decision).toBe('deny');
    expect(parsedBroken.reason).toContain('fail-closed');
  });
});

describe('check-opsec.mjs git and repo scanner', () => {
  function initRepo(email: string): string {
    const dir = makeTempDir('opsec-repo-');
    execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Public User'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', email], { cwd: dir, stdio: 'ignore' });
    writeFileSync(path.join(dir, 'README.md'), '# Clean public repo\n');
    execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'chore: initial'], { cwd: dir, stdio: 'ignore' });
    return dir;
  }

  it('catches staged leaks, commit-msg leaks, bad emails, and tracked repo leaks with redacted output', () => {
    const secret = 'PrivateHandleCanary77';
    const dir = initRepo('public@example.com');
    const env = {
      OPSEC_DISABLE_DEFAULT_FILE: '1',
      OPSEC_DENY_TERMS: secret,
      OPSEC_ALLOWED_EMAILS: 'public@example.com',
      OPSEC_REQUIRE_DENYLIST: '1',
    };

    // Clean baseline passes
    expect(runOpsecCheck({ mode: 'repo', cwd: dir, env }).ok).toBe(true);

    // Staged secret fails redacted
    writeFileSync(path.join(dir, 'notes.txt'), `oops ${secret}\n`);
    execFileSync('git', ['add', 'notes.txt'], { cwd: dir, stdio: 'ignore' });
    const stagedFail = runOpsecCheck({ mode: 'staged', cwd: dir, env });
    expect(stagedFail.ok).toBe(false);
    expect(stagedFail.violations.join('\n')).toMatch(/rule#1 \(sha256:[0-9a-f]{8}\)/);
    expect(stagedFail.violations.join('\n')).not.toContain(secret);

    // Commit message scan fails redacted
    const msgFile = path.join(dir, 'COMMIT_EDITMSG');
    writeFileSync(msgFile, `feat: mention ${secret}\n# comment line\n`);
    const msgFail = runOpsecCheck({ mode: 'commit-msg', commitMsgFile: msgFile, cwd: dir, env });
    expect(msgFail.ok).toBe(false);
    expect(msgFail.violations.join('\n')).not.toContain(secret);

    // Commit with wrong email fails
    execFileSync('git', ['reset', 'HEAD', 'notes.txt'], { cwd: dir, stdio: 'ignore' });
    writeFileSync(path.join(dir, 'notes.txt'), 'clean line\n');
    execFileSync('git', ['add', 'notes.txt'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'leaked-penname@other.test'], {
      cwd: dir,
      stdio: 'ignore',
    });
    const badEmailStaged = runOpsecCheck({ mode: 'staged', cwd: dir, env });
    expect(badEmailStaged.ok).toBe(false);
    expect(badEmailStaged.violations.join('\n')).not.toContain('leaked-penname@other.test');

    // CLI exits non-zero when OPSEC_REQUIRE_DENYLIST=1 and no rules provided
    const cliFail = spawnSync('node', [CHECK_SCRIPT, '--repo'], {
      cwd: dir,
      env: {
        ...process.env,
        OPSEC_DISABLE_DEFAULT_FILE: '1',
        OPSEC_REQUIRE_DENYLIST: '1',
        OPSEC_DENY_TERMS: '',
      },
      encoding: 'utf8',
    });
    expect(cliFail.status).toBe(1);
    expect(cliFail.stderr).toContain('opsec-fail-closed');
  });

  it('says OFF when there is no word list and ok when there is one, and exits 0 for both', () => {
    const dir = initRepo('public@example.com');
    const check = (terms: string) => {
      const run = spawnSync('node', [CHECK_SCRIPT, '--repo'], {
        cwd: dir,
        env: {
          ...process.env,
          OPSEC_DISABLE_DEFAULT_FILE: '1',
          OPSEC_REQUIRE_DENYLIST: '',
          OPSEC_DENY_FILE: '',
          OPSEC_ALLOWED_EMAILS: '',
          OPSEC_DENY_TERMS: terms,
        },
        encoding: 'utf8',
      });
      return { status: run.status, says: run.stdout.trim() };
    };
    expect(check('')).toEqual({ status: 0, says: 'check:opsec (repo): OFF (no word list configured)' });
    expect(check('UnusedCanary88')).toEqual({ status: 0, says: 'check:opsec (repo): ok (1 active rule(s))' });
  });
});
