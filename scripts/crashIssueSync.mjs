#!/usr/bin/env node
/**
 * Turn the crash beacon's digest into GitHub issues: one `prod-crash` issue per crash signature
 * (`.github/workflows/crash-issues.yml`, hourly).
 *
 * Pull, not push. The worker never holds a GitHub token: this job reads the worker's public,
 * already-scrubbed digest and writes issues with the workflow's own GITHUB_TOKEN, which needs no
 * owner setup and never expires.
 *
 * Per signature:
 *   - no issue yet, seen in the last 14 days  → open one
 *   - open                                    → refresh the body quietly; comment when reports
 *                                               pass 10, 100 or 1,000; close after 14 quiet days
 *   - closed as completed, seen again a day or
 *     more after it closed                    → reopen with a comment
 *   - closed as not planned                   → muted; never touched again
 * Opening and reopening share one budget: at most 5 a run and 30 open at once.
 * A signature missing from the digest is left alone. Absence is not evidence: the worker may have
 * pruned it or the digest may be partial.
 *
 * When the digest cannot be read, the worker has dropped crashes in the last 3 hours, or a cap
 * kept a crash from an open issue, one `prod-crash-pipeline` issue says so and the run fails. The
 * issue closes on the next healthy run. A pipeline that fails silently is the same as having no
 * pipeline (docs/CI_CHECK_VALUE.md § The solo rule).
 *
 * Writes that notify go first. A threshold comment posts before the body records the new count,
 * and a reopen comment before the reopen, so a failed comment is retried next run rather than
 * lost behind a checkpoint that already moved.
 *
 * CLI env: CRASH_BEACON_URL (the VITE_LABS_CRASH_BEACON_URL variable, as set), GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL (default
 * https://api.github.com), RUN_URL, GITHUB_STEP_SUMMARY. The token is sent only to GITHUB_API_URL
 * and never printed.
 * Unit tests: src/shared/crashIssueSync.test.ts. End to end: scripts/crashBeaconE2e.mjs.
 */
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CRASH_LABEL = 'prod-crash';
export const PIPELINE_LABEL = 'prod-crash-pipeline';
export const PIPELINE_TITLE = 'Crash beacon pipeline needs attention';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const STALE_AFTER_MS = 14 * DAY_MS;
export const REOPEN_GRACE_MS = DAY_MS;
export const COMMENT_THRESHOLDS = [10, 100, 1000];
export const MAX_NEW_PER_RUN = 5;
export const MAX_OPEN = 30;
/** A drop this recent counts as current. The job runs hourly, and GitHub can delay a schedule. */
export const OVERFLOW_RECENT_MS = 3 * HOUR_MS;

// The body opens with the signature and ends with the count, and the message sits between them.
// A scrubbed message can still hold marker-shaped text, so read the FIRST signature and the LAST
// count, never whichever comes first.
const SIGNATURE_MARKER = /<!-- labs-crash-signature: ([0-9a-f]{16}) -->/;
const COUNT_MARKER = /<!-- labs-crash-count: (\d+) -->/g;
const PIPELINE_PROBLEMS_MARKER =
  /<!-- labs-crash-pipeline-problems: ([0-9a-f]{16}) -->/g;

function pipelineProblemsHash(problems) {
  return createHash('sha256')
    .update(problems.join('\n'))
    .digest('hex')
    .slice(0, 16);
}

function readPipelineProblemsMarker(body) {
  const matches = [...(body ?? '').matchAll(PIPELINE_PROBLEMS_MARKER)];
  return matches.at(-1)?.[1] ?? null;
}

/** Format a time for an issue: `2026-12-13 01:45 UTC`. */
function when(ms) {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function plural(n, one, many = `${one}s`) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** The digest is scrubbed, but anyone can POST to the worker: never let its text reach Markdown
 * outside a code span or fence, where it could link, mention or format. */
function codeSpan(text) {
  return `\`${String(text).replace(/`/g, "'").replace(/\s+/g, ' ')}\``;
}

export function issueTitle(entry) {
  const message =
    entry.message.length > 90
      ? `${entry.message.slice(0, 89)}…`
      : entry.message;
  return `Crash in ${entry.app}: ${codeSpan(message)}`;
}

export function issueBody(entry) {
  return [
    `<!-- labs-crash-signature: ${entry.signature} -->`,
    `Production visitors hit this crash in **${entry.app}**.`,
    '',
    '```text',
    entry.message.replace(/`/g, "'"),
    '```',
    '',
    '| Reports | First seen | Last seen |',
    '| --- | --- | --- |',
    `| ${entry.count.toLocaleString('en-US')} | ${when(entry.firstSeen)} | ${when(entry.lastSeen)} |`,
    '',
    `**Where:** ${entry.routes.map(codeSpan).join(', ') || 'unknown'}`,
    `**Caught by:** ${entry.sources.map(codeSpan).join(', ') || 'unknown'}`,
    '',
    'The crash beacon filed this from anonymous reports (docs/adr/0016-client-crash-telemetry.md).',
    'The worker strips query strings, ids, emails and quoted text before it stores anything.',
    '',
    `This issue updates itself every hour, comments when reports pass ${COMMENT_THRESHOLDS.map((t) => t.toLocaleString('en-US')).join(', ')},`,
    'and closes after 14 days with no new reports. If the crash comes back after that, it reopens.',
    'To stop hearing about it, close it as **not planned**.',
    '',
    `<!-- labs-crash-count: ${entry.count} -->`,
  ].join('\n');
}

/** The signature and last-written count an issue carries, or null for an issue this job did not write. */
export function readIssueMarkers(body) {
  const signature = SIGNATURE_MARKER.exec(body ?? '')?.[1];
  if (!signature) return null;
  const counts = [...(body ?? '').matchAll(COUNT_MARKER)];
  const count = counts.length ? Number(counts.at(-1)[1]) : NaN;
  return { signature, count: Number.isFinite(count) ? count : null };
}

function thresholdCrossed(before, after) {
  return (
    [...COMMENT_THRESHOLDS]
      .reverse()
      .find((t) => before !== null && before < t && after >= t) ?? null
  );
}

/** Prefer an open issue; else the most recently closed one. */
function pickIssue(candidates) {
  const open = candidates.find((i) => i.state === 'open');
  if (open) return open;
  return [...candidates].sort(
    (a, b) => Date.parse(b.closed_at ?? 0) - Date.parse(a.closed_at ?? 0)
  )[0];
}

/**
 * Decide every write for one run. Pure: same digest and issues in, same actions out.
 *
 * @param {{ digest: { signatures: Array<object>, overflow: number, lastOverflowAt: number | null,
 *   maxSignatures: number } | null,
 *   digestError?: string, issues: Array<object>, now: number, runUrl?: string }} input
 * @returns {{ actions: Array<object>, notes: string[], healthy: boolean }}
 */
export function planCrashIssueSync({
  digest,
  digestError,
  issues,
  now,
  runUrl,
}) {
  const actions = [];
  const notes = [];
  const pipelineProblems = [];
  const crashIssues = issues.filter(
    (i) =>
      !i.pull_request && i.labels?.some((l) => (l.name ?? l) === CRASH_LABEL)
  );
  const pipelineIssue = issues.find(
    (i) =>
      !i.pull_request &&
      i.state === 'open' &&
      i.labels?.some((l) => (l.name ?? l) === PIPELINE_LABEL)
  );

  if (!digest) {
    pipelineProblems.push(
      `The crash digest could not be read: ${digestError ?? 'unknown error'}. No crash issues were changed.`
    );
  } else {
    const bySignature = new Map();
    for (const issue of crashIssues) {
      const markers = readIssueMarkers(issue.body);
      if (!markers) continue;
      const list = bySignature.get(markers.signature) ?? [];
      list.push({ ...issue, markers });
      bySignature.set(markers.signature, list);
    }
    let openCount = crashIssues.filter((i) => i.state === 'open').length;
    let opened = 0; // opened or reopened this run
    let deferred = 0;
    const budgetLeft = () => opened < MAX_NEW_PER_RUN && openCount < MAX_OPEN;

    // Newest first, so a cap defers the oldest crashes, not the one happening now.
    const entries = [...digest.signatures].sort(
      (a, b) => b.lastSeen - a.lastSeen
    );
    for (const entry of entries) {
      const existing = bySignature.get(entry.signature);
      const quietFor = now - entry.lastSeen;
      if (!existing) {
        if (quietFor >= STALE_AFTER_MS) continue;
        if (!budgetLeft()) {
          deferred += 1;
          continue;
        }
        actions.push({
          type: 'create',
          signature: entry.signature,
          title: issueTitle(entry),
          body: issueBody(entry),
        });
        opened += 1;
        openCount += 1;
        continue;
      }

      const issue = pickIssue(existing);
      const body = issueBody(entry);
      const before = issue.markers.count;

      if (issue.state === 'open') {
        if (quietFor >= STALE_AFTER_MS) {
          actions.push({
            type: 'close',
            number: issue.number,
            body,
            comment: `No reports for 14 days (last ${when(entry.lastSeen)}). Closing; this reopens if the crash comes back.`,
          });
          continue;
        }
        // The comment goes before the update that moves the body's count past the threshold.
        const crossed = thresholdCrossed(before, entry.count);
        if (crossed !== null) {
          actions.push({
            type: 'comment',
            number: issue.number,
            comment: `This crash has now been reported ${plural(entry.count, 'time')} (last ${when(entry.lastSeen)}).`,
          });
        }
        // GitHub may hand the body back with CRLF line ends; compare without them.
        if ((issue.body ?? '').replace(/\r\n/g, '\n') !== body)
          actions.push({ type: 'update', number: issue.number, body });
        continue;
      }

      if (issue.state_reason === 'not_planned') continue; // muted by the owner
      const closedAt = Date.parse(issue.closed_at ?? '');
      if (!Number.isFinite(closedAt)) continue;
      if (entry.lastSeen > closedAt + REOPEN_GRACE_MS) {
        if (!budgetLeft()) {
          deferred += 1;
          continue;
        }
        opened += 1;
        openCount += 1;
        const since = before === null ? null : entry.count - before;
        actions.push({
          type: 'reopen',
          number: issue.number,
          body,
          comment: `This crash came back after the issue closed${since && since > 0 ? `: ${plural(since, 'new report')}` : ''}, most recently ${when(entry.lastSeen)}. Reopening.`,
        });
      }
    }

    if (deferred > 0) {
      pipelineProblems.push(
        `${plural(deferred, 'crash', 'crashes')} did not get an open issue this run: at most ${MAX_NEW_PER_RUN} opened or reopened per run and ${MAX_OPEN} open at once. Close some \`${CRASH_LABEL}\` issues, or wait for the next run.`
      );
    }
    // `overflow` only grows, so judge health by when the last drop happened, not by the total.
    const lastDrop = digest.lastOverflowAt;
    if (typeof lastDrop === 'number' && now - lastDrop < OVERFLOW_RECENT_MS) {
      pipelineProblems.push(
        `The worker is dropping reports because it already holds ${digest.maxSignatures} distinct crashes: ${plural(digest.overflow, 'report')} dropped in all, the last at ${when(lastDrop)}. Old ones age out after 90 days with no reports; a sudden jump here may be someone spamming the endpoint.`
      );
    }
  }

  if (pipelineProblems.length > 0) {
    const hash = pipelineProblemsHash(pipelineProblems);
    const text = [
      ...pipelineProblems.map((p) => `- ${p}`),
      '',
      runUrl ? `Run: ${runUrl}` : '',
      '',
      'This issue closes itself on the next run without these problems.',
    ]
      .filter((line, i, all) => line !== '' || all[i - 1] !== '')
      .join('\n');
    const body = `${text}\n\n<!-- labs-crash-pipeline-problems: ${hash} -->`;
    if (!pipelineIssue) {
      actions.push({ type: 'pipeline-create', title: PIPELINE_TITLE, body });
    } else if (readPipelineProblemsMarker(pipelineIssue.body) !== hash) {
      actions.push({
        type: 'pipeline-comment',
        number: pipelineIssue.number,
        comment: text,
        body,
      });
    }
    notes.push(...pipelineProblems);
  } else if (pipelineIssue) {
    actions.push({
      type: 'pipeline-close',
      number: pipelineIssue.number,
      comment: `The crash pipeline is healthy again${runUrl ? ` (${runUrl})` : ''}. Closing.`,
    });
  }

  return { actions, notes, healthy: pipelineProblems.length === 0 };
}

/** A tiny GitHub REST client over fetch. Throws on any non-2xx so a half-applied run fails loudly. */
export function githubClient({ apiUrl, token, repo, fetchImpl = fetch }) {
  const base = `${apiUrl.replace(/\/$/, '')}/repos/${repo}`;
  async function call(method, path, body) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'labs-crash-issue-sync',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (
      !res.ok &&
      !(method === 'POST' && path === '/labels' && res.status === 422)
    ) {
      const detail = (await res.text()).slice(0, 300);
      throw new Error(`GitHub ${method} ${path} → ${res.status}: ${detail}`);
    }
    return res.status === 204 ? null : res.json();
  }
  return {
    async ensureLabel(name, color, description) {
      await call('POST', '/labels', { name, color, description });
    },
    async listIssues(label) {
      const all = [];
      for (let page = 1; page <= 20; page += 1) {
        const batch = await call(
          'GET',
          `/issues?labels=${encodeURIComponent(label)}&state=all&per_page=100&page=${page}`
        );
        all.push(...batch);
        if (batch.length < 100) break;
      }
      return all;
    },
    createIssue: (title, body, labels) =>
      call('POST', '/issues', { title, body, labels }),
    updateIssue: (number, fields) => call('PATCH', `/issues/${number}`, fields),
    comment: (number, body) =>
      call('POST', `/issues/${number}/comments`, { body }),
  };
}

/**
 * The digest URL for a beacon URL, or null when the beacon URL is not an http(s) URL.
 *
 * The worker routes on the exact path, so the digest is the same origin at `/v1/digest`, with
 * no query or fragment. String surgery on the variable broke on `.../v1/crash?source=labs`.
 */
export function digestUrlFrom(beaconUrl) {
  if (typeof beaconUrl !== 'string') return null;
  let url;
  try {
    url = new URL(beaconUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  url.pathname = '/v1/digest';
  url.search = '';
  url.hash = '';
  return url.href;
}

/**
 * Per-attempt deadline. It covers the body as well as the headers, so a digest that stalls
 * mid-stream fails here. Three attempts plus delays stay near 100 s, well inside the job's
 * 5-minute timeout, which leaves time to file the pipeline issue.
 */
export const DIGEST_TIMEOUT_MS = 30_000;

/** Read the digest, retrying twice: one dropped connection must not file a pipeline issue. */
export async function fetchDigest(
  url,
  {
    fetchImpl = fetch,
    attempts = 3,
    delayMs = 2000,
    timeoutMs = DIGEST_TIMEOUT_MS,
  } = {}
) {
  if (!url)
    return {
      digest: null,
      error:
        'VITE_LABS_CRASH_BEACON_URL is not an http(s) URL, so there is no digest to read',
    };
  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const res = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const digest = await res.json();
      if (digest?.version !== 1 || !Array.isArray(digest.signatures))
        throw new Error('unexpected digest shape');
      return { digest };
    } catch (error) {
      lastError = signal.aborted
        ? `no answer within ${timeoutMs} ms`
        : error instanceof Error
          ? error.message
          : String(error);
      if (attempt < attempts) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return { digest: null, error: lastError };
}

/** One full run: read digest and issues, plan, apply. Returns the plan for logging and tests. */
export async function runCrashIssueSync({
  digestUrl,
  apiUrl,
  token,
  repo,
  runUrl,
  now = Date.now(),
  fetchImpl = fetch,
  retryDelayMs,
}) {
  const gh = githubClient({ apiUrl, token, repo, fetchImpl });
  const { digest, error } = await fetchDigest(digestUrl, {
    fetchImpl,
    delayMs: retryDelayMs,
  });
  await gh.ensureLabel(
    CRASH_LABEL,
    'B60205',
    'A crash production visitors hit (filed by crash-issues.yml)'
  );
  await gh.ensureLabel(
    PIPELINE_LABEL,
    'D93F0B',
    'The crash beacon pipeline itself is unhealthy'
  );
  const issues = [
    ...(await gh.listIssues(CRASH_LABEL)),
    ...(await gh.listIssues(PIPELINE_LABEL)),
  ];
  const plan = planCrashIssueSync({
    digest,
    digestError: error,
    issues,
    now,
    runUrl,
  });

  for (const action of plan.actions) {
    switch (action.type) {
      case 'create':
        await gh.createIssue(action.title, action.body, [CRASH_LABEL]);
        break;
      case 'update':
        await gh.updateIssue(action.number, { body: action.body });
        break;
      case 'comment':
        await gh.comment(action.number, action.comment);
        break;
      case 'close':
        await gh.updateIssue(action.number, { body: action.body });
        await gh.comment(action.number, action.comment);
        await gh.updateIssue(action.number, {
          state: 'closed',
          state_reason: 'completed',
        });
        break;
      case 'reopen':
        // Comment first: if it fails, the issue stays closed and the next run tries both again.
        await gh.comment(action.number, action.comment);
        await gh.updateIssue(action.number, {
          body: action.body,
          state: 'open',
        });
        break;
      case 'pipeline-create':
        await gh.createIssue(action.title, action.body, [PIPELINE_LABEL]);
        break;
      case 'pipeline-comment':
        // Comment first: if it fails, the problem-set marker stays old and the next run retries.
        await gh.comment(action.number, action.comment);
        if (action.body) await gh.updateIssue(action.number, { body: action.body });
        break;
      case 'pipeline-close':
        await gh.comment(action.number, action.comment);
        await gh.updateIssue(action.number, {
          state: 'closed',
          state_reason: 'completed',
        });
        break;
      default:
        throw new Error(`Unknown action ${action.type}`);
    }
  }
  return { ...plan, digestOk: Boolean(digest) };
}

function summarize(plan) {
  const counts = {};
  for (const a of plan.actions) counts[a.type] = (counts[a.type] ?? 0) + 1;
  const parts = Object.entries(counts).map(([type, n]) => `${type} ×${n}`);
  return parts.length ? parts.join(', ') : 'no changes';
}

async function main() {
  const required = ['CRASH_BEACON_URL', 'GITHUB_TOKEN', 'GITHUB_REPOSITORY'];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`crashIssueSync: missing env ${missing.join(', ')}`);
    process.exit(2);
  }
  const plan = await runCrashIssueSync({
    // An unusable URL yields null, which files the pipeline issue rather than exiting quietly.
    digestUrl: digestUrlFrom(process.env.CRASH_BEACON_URL),
    apiUrl: process.env.GITHUB_API_URL || 'https://api.github.com',
    token: process.env.GITHUB_TOKEN,
    repo: process.env.GITHUB_REPOSITORY,
    runUrl: process.env.RUN_URL,
  });
  const line = `crashIssueSync: ${summarize(plan)}${plan.healthy ? '' : ' (pipeline unhealthy)'}`;
  console.log(line);
  for (const note of plan.notes) console.log(`crashIssueSync: ${note}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Crash issues\n\n${line}\n${plan.notes.map((n) => `\n- ${n}`).join('')}\n`
    );
  }
  // The pipeline issue is the notification; exit non-zero too so the run shows red.
  if (!plan.healthy) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(
      `crashIssueSync: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  });
}
