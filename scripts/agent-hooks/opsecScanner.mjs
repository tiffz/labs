/**
 * Redacted opsec content and identity scanner for public repos (PreToolUse, git hooks, CI).
 *
 * Security invariants:
 * - Never echo matched forbidden terms, regex patterns, or offending line snippets into output.
 *   Every denial reports only `rule#N (sha256:<8-hex>)`.
 * - Fail closed whenever an explicit denylist file is missing/unreadable/empty, a regex rule
 *   is malformed, config JSON is corrupt, or `OPSEC_REQUIRE_DENYLIST` is set with zero active rules.
 * - Zero external dependencies (Node 22+ built-ins only).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PUBLIC_DENY_FILE = path.join(
  os.homedir(),
  '.config',
  'agy-opsec',
  'deny-in-public.txt',
);
export const DEFAULT_OPSEC_CONFIG_FILE = path.join(
  os.homedir(),
  '.config',
  'agy-opsec',
  'config.json',
);

function shortHash(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8);
}

/**
 * Parse raw denylist text into compiled rules.
 * Supports newline-separated entries, optional `||`-separated single-line env values,
 * `#` comments, and `re:<pattern>` regex entries.
 *
 * @returns {{ ok: true, rules: Array<{ index: number, hash: string, match: (text: string) => boolean }> }
 *         | { ok: false, reason: string }}
 */
export function parseDenyTerms(rawText, startIndex = 1) {
  if (typeof rawText !== 'string') {
    return { ok: false, reason: 'opsec-fail-closed: denylist input must be a string' };
  }
  const rawEntries = rawText
    .split(/\r?\n/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return [];
      if (trimmed.startsWith('re:')) return [trimmed];
      return trimmed.includes('||') ? trimmed.split('||') : [trimmed];
    })
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && !entry.startsWith('#'));

  const rules = [];
  let index = startIndex;
  for (const entry of rawEntries) {
    const hash = shortHash(entry.toLowerCase());
    if (entry.startsWith('re:')) {
      const pattern = entry.slice(3).trim();
      if (!pattern) {
        return {
          ok: false,
          reason: `opsec-fail-closed: empty regex pattern at rule#${index} (sha256:${hash})`,
        };
      }
      let compiled;
      try {
        compiled = new RegExp(pattern, 'i');
      } catch {
        return {
          ok: false,
          reason: `opsec-fail-closed: invalid regex at rule#${index} (sha256:${hash})`,
        };
      }
      rules.push({
        index,
        hash,
        match: (text) => compiled.test(text),
      });
    } else {
      const needle = entry.toLowerCase();
      rules.push({
        index,
        hash,
        match: (text) => text.toLowerCase().includes(needle),
      });
    }
    index += 1;
  }

  return { ok: true, rules };
}

function isTruthyFlag(value) {
  return value === '1' || value === 'true' || value === 'TRUE' || value === 'yes';
}

/**
 * Load active denylist rules from env (`OPSEC_DENY_TERMS`, `OPSEC_DENY_FILE`) and optionally
 * the local user file (`~/.config/agy-opsec/deny-in-public.txt`).
 */
export function loadDenyRules({
  env = process.env,
  defaultFile = DEFAULT_PUBLIC_DENY_FILE,
} = {}) {
  const rules = [];
  let nextIndex = 1;
  let sourceCount = 0;

  const envTerms = env.OPSEC_DENY_TERMS;
  if (typeof envTerms === 'string' && envTerms.trim().length > 0) {
    const parsed = parseDenyTerms(envTerms, nextIndex);
    if (!parsed.ok) return parsed;
    rules.push(...parsed.rules);
    nextIndex += parsed.rules.length;
    sourceCount += 1;
  }

  const explicitFile = env.OPSEC_DENY_FILE;
  if (typeof explicitFile === 'string' && explicitFile.trim().length > 0) {
    const resolved = path.resolve(explicitFile.trim());
    let content;
    try {
      content = fs.readFileSync(resolved, 'utf8');
    } catch {
      return {
        ok: false,
        reason: 'opsec-fail-closed: OPSEC_DENY_FILE is missing or unreadable',
      };
    }
    const parsed = parseDenyTerms(content, nextIndex);
    if (!parsed.ok) return parsed;
    if (parsed.rules.length === 0) {
      return {
        ok: false,
        reason: 'opsec-fail-closed: OPSEC_DENY_FILE contains zero active rules',
      };
    }
    rules.push(...parsed.rules);
    nextIndex += parsed.rules.length;
    sourceCount += 1;
  }

  const skipDefaultFile = isTruthyFlag(env.OPSEC_DISABLE_DEFAULT_FILE);
  if (!skipDefaultFile && defaultFile && fs.existsSync(defaultFile)) {
    let content;
    try {
      content = fs.readFileSync(defaultFile, 'utf8');
    } catch {
      return {
        ok: false,
        reason: 'opsec-fail-closed: local public denylist file is unreadable',
      };
    }
    const parsed = parseDenyTerms(content, nextIndex);
    if (!parsed.ok) return parsed;
    rules.push(...parsed.rules);
    nextIndex += parsed.rules.length;
    sourceCount += 1;
  }

  const required = isTruthyFlag(env.OPSEC_REQUIRE_DENYLIST);
  if (required && rules.length === 0) {
    return {
      ok: false,
      reason:
        'opsec-fail-closed: OPSEC_REQUIRE_DENYLIST is enabled, but no active rules were loaded from OPSEC_DENY_TERMS or a denylist file',
    };
  }

  return { ok: true, rules, sourceCount };
}

/** Format a redacted match identifier. Never contains the matched secret or snippet. */
export function formatOpsecHit(hit) {
  return `rule#${hit.index} (sha256:${hit.hash})`;
}

/** Scan a string against compiled rules; returns the first hit or null. */
export function scanText(text, rules) {
  if (typeof text !== 'string' || text.length === 0 || !Array.isArray(rules) || rules.length === 0) {
    return null;
  }
  for (const rule of rules) {
    if (rule.match(text)) {
      return { index: rule.index, hash: rule.hash, label: formatOpsecHit(rule) };
    }
  }
  return null;
}

/**
 * Load allowed public-zone git emails from `OPSEC_ALLOWED_EMAILS` and/or
 * `~/.config/agy-opsec/config.json` (`publicAllowedEmails`).
 */
export function loadAllowedEmails({
  env = process.env,
  configFile = DEFAULT_OPSEC_CONFIG_FILE,
} = {}) {
  const emails = new Set();

  if (typeof env.OPSEC_ALLOWED_EMAILS === 'string' && env.OPSEC_ALLOWED_EMAILS.trim().length > 0) {
    for (const part of env.OPSEC_ALLOWED_EMAILS.split(/[,\r\n]+/)) {
      const clean = part.trim().toLowerCase();
      if (clean && !clean.startsWith('#')) emails.add(clean);
    }
  }

  const explicitConfig = env.OPSEC_CONFIG_FILE?.trim();
  const skipDefault = isTruthyFlag(env.OPSEC_DISABLE_DEFAULT_FILE);
  const candidateConfig = explicitConfig || (!skipDefault ? configFile : null);

  if (candidateConfig && (explicitConfig || fs.existsSync(candidateConfig))) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(candidateConfig, 'utf8'));
    } catch {
      return {
        ok: false,
        reason: 'opsec-fail-closed: opsec config file is missing or invalid JSON',
      };
    }
    if (Array.isArray(parsed?.publicAllowedEmails)) {
      for (const item of parsed.publicAllowedEmails) {
        if (typeof item === 'string' && item.trim()) {
          emails.add(item.trim().toLowerCase());
        }
      }
    }
  }

  const required = isTruthyFlag(env.OPSEC_REQUIRE_EMAIL_ALLOWLIST);
  if (required && emails.size === 0) {
    return {
      ok: false,
      reason: 'opsec-fail-closed: OPSEC_REQUIRE_EMAIL_ALLOWLIST is enabled, but no allowed emails are configured',
    };
  }

  return { ok: true, emails: [...emails] };
}

export function checkEmailAllowed(email, allowedEmails) {
  if (!Array.isArray(allowedEmails) || allowedEmails.length === 0) {
    return { ok: true };
  }
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized) {
    return { ok: false, reason: 'opsec-deny: git author/committer email is empty' };
  }
  if (!allowedEmails.includes(normalized)) {
    const emailHash = shortHash(normalized);
    return {
      ok: false,
      reason: `opsec-deny: git email (sha256:${emailHash}) is not in the public email allowlist`,
    };
  }
  return { ok: true };
}

function collectToolTexts(toolName, args) {
  if (!args || typeof args !== 'object') return [];
  const texts = [];
  const pushIfString = (value) => {
    if (typeof value === 'string' && value.length > 0) texts.push(value);
  };

  if (toolName === 'run_command') {
    pushIfString(args.CommandLine);
  } else if (toolName === 'Bash') {
    pushIfString(args.command);
  } else if (toolName === 'write_to_file') {
    pushIfString(args.TargetFile);
    pushIfString(args.CodeContent);
  } else if (toolName === 'replace_file_content') {
    pushIfString(args.TargetFile);
    pushIfString(args.ReplacementContent);
  } else if (toolName === 'multi_replace_file_content') {
    pushIfString(args.TargetFile);
    if (Array.isArray(args.ReplacementChunks)) {
      for (const chunk of args.ReplacementChunks) {
        pushIfString(chunk?.ReplacementContent);
      }
    }
  } else if (toolName === 'Write') {
    pushIfString(args.file_path);
    pushIfString(args.content);
  } else if (toolName === 'Edit') {
    pushIfString(args.file_path);
    pushIfString(args.new_string);
  }

  return texts;
}

/**
 * Evaluate a PreToolUse call (Antigravity or Claude Code) against the public-repo opsec denylist.
 * Returns `{ decision: 'deny', reason }` on match or fail-closed error, or `null` when allowed.
 */
export function judgeOpsecToolCall(toolName, args, options = {}) {
  const loaded = loadDenyRules(options);
  if (!loaded.ok) {
    return { decision: 'deny', reason: loaded.reason };
  }
  if (loaded.rules.length === 0) return null;

  const texts = collectToolTexts(toolName, args);
  for (const text of texts) {
    const hit = scanText(text, loaded.rules);
    if (hit) {
      return {
        decision: 'deny',
        reason: `opsec-deny: blocked ${toolName} matching ${hit.label}. Do not write or pass forbidden private/pen-name terms in a public repo.`,
      };
    }
  }
  return null;
}
