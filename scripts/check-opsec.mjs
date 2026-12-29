#!/usr/bin/env node
/**
 * Redacted opsec gate for public repos (pre-commit, commit-msg, pre-push, presubmit, CI).
 *
 * Modes:
 *   --repo               Scan tracked text files + recent/PR commit metadata (default).
 *   --staged             Scan staged filenames, added diff lines, and configured git user.email.
 *   --commit-msg <file>  Scan a git commit message file.
 *   --push               Scan outgoing commits (diff, messages, author/committer emails) and remote.
 *
 * Environment variables:
 *   OPSEC_DENY_TERMS           Newline- or `||`-separated forbidden strings or `re:<pattern>` rules.
 *   OPSEC_DENY_FILE            Explicit denylist file path (fails closed if missing/unreadable/empty).
 *   OPSEC_REQUIRE_DENYLIST     When `1`/`true`, fail closed if zero active deny rules are loaded.
 *   OPSEC_ALLOWED_EMAILS       Comma/newline-separated allowed git emails for commits in this repo.
 *   OPSEC_REQUIRE_EMAIL_ALLOWLIST When `1`/`true`, fail closed if email allowlist is empty.
 *   OPSEC_ALLOWED_REMOTES      Optional comma/newline-separated allowed git remote URL prefixes.
 *   OPSEC_BASE_REF             Optional git base ref for commit-range checks in `--repo` mode.
 *
 * Redaction guarantee: never prints matched forbidden terms, line contents, or commit text.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkEmailAllowed,
  loadAllowedEmails,
  loadDenyRules,
  scanText,
} from './agent-hooks/opsecScanner.mjs';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function tryGit(args, cwd) {
  try {
    return runGit(args, cwd);
  } catch {
    return null;
  }
}

function isBinaryBuffer(buf) {
  const limit = Math.min(buf.length, 8192);
  for (let i = 0; i < limit; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function findFirstMatchingLine(text, rules) {
  const wholeHit = scanText(text, rules);
  if (!wholeHit) return null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const hit = scanText(lines[i], rules);
    if (hit) return { line: i + 1, hit };
  }
  return { line: 1, hit: wholeHit };
}

function scanDiffText(diffText, rules, labelPrefix, violations) {
  if (!diffText || rules.length === 0) return;
  let currentFile = '(diff)';
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6);
      const nameHit = scanText(currentFile, rules);
      if (nameHit) {
        violations.push(`${labelPrefix}${currentFile}: filename matched ${nameHit.label}`);
      }
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    const hit = scanText(line.slice(1), rules);
    if (hit) {
      violations.push(`${labelPrefix}${currentFile}: added content matched ${hit.label}`);
    }
  }
}

function resolveCommitRange(cwd, env) {
  const rawBase = env.OPSEC_BASE_REF?.trim();
  if (rawBase && !/^0+$/.test(rawBase)) {
    const ok = tryGit(['rev-parse', '--verify', `${rawBase}^{commit}`], cwd);
    if (ok !== null) return `${rawBase}..HEAD`;
  }
  if (tryGit(['rev-parse', '--verify', 'HEAD'], cwd) === null) return null;
  if (tryGit(['rev-parse', '--verify', 'HEAD~1'], cwd) !== null) return 'HEAD~1..HEAD';
  return 'HEAD';
}

function resolvePushRange(cwd) {
  if (tryGit(['rev-parse', '--verify', '@{u}'], cwd) !== null) return '@{u}..HEAD';
  if (tryGit(['rev-parse', '--verify', 'origin/main'], cwd) !== null) return 'origin/main..HEAD';
  if (tryGit(['rev-parse', '--verify', 'HEAD'], cwd) !== null) return 'HEAD';
  return null;
}

function checkCommitsInRange(range, cwd, rules, allowedEmails, violations) {
  if (!range) return;
  const rawLog = tryGit(
    ['log', range, '--format=%H%x1f%ae%x1f%ce%x1f%B%x1e'],
    cwd,
  );
  if (!rawLog) return;

  for (const record of rawLog.split('\x1e')) {
    const trimmed = record.trim();
    if (!trimmed) continue;
    const [sha, authorEmail, committerEmail, body = ''] = trimmed.split('\x1f');
    const shortSha = (sha || 'unknown').slice(0, 8);

    if (allowedEmails.length > 0) {
      const authorCheck = checkEmailAllowed(authorEmail, allowedEmails);
      if (!authorCheck.ok) {
        violations.push(`commit ${shortSha} (author): ${authorCheck.reason}`);
      }
      const committerCheck = checkEmailAllowed(committerEmail, allowedEmails);
      if (!committerCheck.ok) {
        violations.push(`commit ${shortSha} (committer): ${committerCheck.reason}`);
      }
    }

    if (rules.length > 0) {
      const msgHit = scanText(body, rules);
      if (msgHit) {
        violations.push(`commit ${shortSha}: commit message matched ${msgHit.label}`);
      }
    }
  }
}

function checkRemoteAllowlist(cwd, env, violations) {
  const rawRemotes = env.OPSEC_ALLOWED_REMOTES?.trim();
  if (!rawRemotes) return;
  const allowed = rawRemotes
    .split(/[,\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length === 0) return;

  const remoteUrl = (tryGit(['remote', 'get-url', 'origin'], cwd) || '').trim();
  if (!remoteUrl) {
    violations.push('opsec-deny: unable to resolve origin remote URL for allowlist check');
    return;
  }
  const ok = allowed.some((prefix) => remoteUrl === prefix || remoteUrl.startsWith(prefix));
  if (!ok) {
    violations.push('opsec-deny: git origin remote URL is not in OPSEC_ALLOWED_REMOTES');
  }
}

export function runOpsecCheck({ mode = 'repo', commitMsgFile = null, cwd = process.cwd(), env = process.env } = {}) {
  const loadedRules = loadDenyRules({ env });
  if (!loadedRules.ok) {
    return { ok: false, violations: [loadedRules.reason], rulesCount: 0 };
  }
  const loadedEmails = loadAllowedEmails({ env });
  if (!loadedEmails.ok) {
    return { ok: false, violations: [loadedEmails.reason], rulesCount: loadedRules.rules.length };
  }

  const { rules } = loadedRules;
  const { emails: allowedEmails } = loadedEmails;
  const violations = [];

  if (mode === 'commit-msg') {
    if (!commitMsgFile) {
      return {
        ok: false,
        violations: ['opsec-fail-closed: --commit-msg requires a file path'],
        rulesCount: rules.length,
      };
    }
    let msgText;
    try {
      msgText = fs.readFileSync(path.resolve(cwd, commitMsgFile), 'utf8');
    } catch {
      return {
        ok: false,
        violations: ['opsec-fail-closed: unable to read commit message file'],
        rulesCount: rules.length,
      };
    }
    const effective = msgText
      .split(/\r?\n/)
      .filter((line) => !line.startsWith('#'))
      .join('\n');
    const hit = scanText(effective, rules);
    if (hit) {
      violations.push(`commit-msg: matched ${hit.label}`);
    }
  } else if (mode === 'staged') {
    if (allowedEmails.length > 0) {
      const configuredEmail = (tryGit(['config', 'user.email'], cwd) || '').trim();
      const emailCheck = checkEmailAllowed(configuredEmail, allowedEmails);
      if (!emailCheck.ok) violations.push(`git config user.email: ${emailCheck.reason}`);
    }
    if (rules.length > 0) {
      const stagedNames = (tryGit(['diff', '--cached', '--name-only'], cwd) || '')
        .split(/\r?\n/)
        .filter(Boolean);
      for (const name of stagedNames) {
        const hit = scanText(name, rules);
        if (hit) violations.push(`staged ${name}: filename matched ${hit.label}`);
      }
      const stagedDiff = tryGit(['diff', '--cached', '-U0', '--no-color'], cwd) || '';
      scanDiffText(stagedDiff, rules, 'staged ', violations);
    }
  } else if (mode === 'push') {
    checkRemoteAllowlist(cwd, env, violations);
    const range = resolvePushRange(cwd);
    checkCommitsInRange(range, cwd, rules, allowedEmails, violations);
    if (range && rules.length > 0 && range.includes('..')) {
      const diff = tryGit(['diff', '-U0', '--no-color', range], cwd) || '';
      scanDiffText(diff, rules, 'push ', violations);
    }
  } else {
    // mode === 'repo'
    if (rules.length > 0) {
      const trackedRaw = tryGit(['ls-files', '-z'], cwd) || '';
      const files = trackedRaw.split('\0').filter(Boolean);
      for (const relPath of files) {
        const nameHit = scanText(relPath, rules);
        if (nameHit) {
          violations.push(`${relPath}: filename matched ${nameHit.label}`);
        }
        const absPath = path.join(cwd, relPath);
        let stat;
        try {
          stat = fs.statSync(absPath);
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_BYTES) continue;
        let buf;
        try {
          buf = fs.readFileSync(absPath);
        } catch {
          continue;
        }
        if (isBinaryBuffer(buf)) continue;
        const found = findFirstMatchingLine(buf.toString('utf8'), rules);
        if (found) {
          violations.push(`${relPath}:${found.line}: opsec violation ${found.hit.label}`);
        }
      }
    }
    const range = resolveCommitRange(cwd, env);
    checkCommitsInRange(range, cwd, rules, allowedEmails, violations);
  }

  return { ok: violations.length === 0, violations, rulesCount: rules.length };
}

function parseCliArgs(argv) {
  let mode = 'repo';
  let commitMsgFile = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--repo') mode = 'repo';
    else if (arg === '--staged') mode = 'staged';
    else if (arg === '--push') mode = 'push';
    else if (arg === '--commit-msg') {
      mode = 'commit-msg';
      commitMsgFile = argv[i + 1] ?? null;
      i += 1;
    }
  }
  return { mode, commitMsgFile };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { mode, commitMsgFile } = parseCliArgs(process.argv.slice(2));
  const result = runOpsecCheck({ mode, commitMsgFile });
  if (!result.ok) {
    console.error(`check:opsec (${mode}): FAILED (${result.violations.length} violation(s)):`);
    for (const v of result.violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  const suffix =
    result.rulesCount > 0
      ? `${result.rulesCount} active rule(s)`
      : 'no local denylist configured (set OPSEC_DENY_TERMS / OPSEC_REQUIRE_DENYLIST=1 to enforce)';
  console.log(`check:opsec (${mode}): ok (${suffix})`);
}
