import { describe, expect, it } from 'vitest';
import {
  CRASH_LABEL,
  fetchDigest,
  githubClient,
  issueBody,
  issueTitle,
  MAX_NEW_PER_RUN,
  PIPELINE_LABEL,
  planCrashIssueSync,
  readIssueMarkers,
  // @ts-expect-error -- plain .mjs script module, no types
} from '../../scripts/crashIssueSync.mjs';

/**
 * How the crash beacon's digest becomes `prod-crash` issues (`.github/workflows/crash-issues.yml`).
 * The rules that matter: never file twice, never act on absence, respect a mute, and say so
 * loudly when the pipeline itself breaks. End-to-end coverage against the real worker lives in
 * scripts/crashBeaconE2e.mjs.
 */

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-13T12:00:00Z');

type Entry = {
  signature: string;
  app: string;
  message: string;
  sources: string[];
  routes: string[];
  count: number;
  firstSeen: number;
  lastSeen: number;
};

function entry(signature: string, overrides: Partial<Entry> = {}): Entry {
  return {
    signature,
    app: 'encore',
    message: "TypeError: Cannot read properties of undefined (reading 'title')",
    sources: ['window-error'],
    routes: ['/encore/#/song/:id'],
    count: 3,
    firstSeen: NOW - 2 * DAY,
    lastSeen: NOW - HOUR,
    ...overrides,
  };
}

function digest(...signatures: Entry[]) {
  return {
    version: 1,
    generatedAt: NOW,
    signatures,
    overflow: 0,
    maxSignatures: 300,
  };
}

let nextNumber = 1;
function issueFor(e: Entry, overrides: Record<string, unknown> = {}) {
  return {
    number: nextNumber++,
    state: 'open',
    state_reason: null,
    closed_at: null,
    body: issueBody(e),
    labels: [{ name: CRASH_LABEL }],
    ...overrides,
  };
}

const sig = (n: number) => n.toString(16).padStart(16, '0');
const types = (plan: { actions: Array<{ type: string }> }) =>
  plan.actions.map((a) => a.type);

describe('planCrashIssueSync', () => {
  it('opens an issue for a new, recent crash and nothing for an old one', () => {
    const plan = planCrashIssueSync({
      digest: digest(
        entry(sig(1)),
        entry(sig(2), { lastSeen: NOW - 15 * DAY })
      ),
      issues: [],
      now: NOW,
    });
    expect(types(plan)).toEqual(['create']);
    expect(plan.actions[0].body).toContain(
      `<!-- labs-crash-signature: ${sig(1)} -->`
    );
  });

  it('changes nothing when the issue already says what the digest says', () => {
    const e = entry(sig(1));
    expect(
      planCrashIssueSync({ digest: digest(e), issues: [issueFor(e)], now: NOW })
        .actions
    ).toEqual([]);
  });

  it('refreshes the body quietly, and comments only when a threshold is crossed', () => {
    const before = entry(sig(1), { count: 5 });
    const issue = issueFor(before);
    expect(
      types(
        planCrashIssueSync({
          digest: digest({ ...before, count: 9 }),
          issues: [issue],
          now: NOW,
        })
      )
    ).toEqual(['update']);

    const plan = planCrashIssueSync({
      digest: digest({ ...before, count: 150 }),
      issues: [issue],
      now: NOW,
    });
    expect(types(plan)).toEqual(['update', 'comment']);
    // One comment naming where it is now, not one per threshold skipped.
    expect(plan.actions[1].comment).toContain('reported 150 times');
  });

  it('closes an open issue after 14 quiet days', () => {
    const e = entry(sig(1), { lastSeen: NOW - 14 * DAY - 1 });
    const plan = planCrashIssueSync({
      digest: digest(e),
      issues: [issueFor(entry(sig(1)))],
      now: NOW,
    });
    expect(types(plan)).toEqual(['close']);
  });

  it('reopens a completed issue only when the crash comes back a day after it closed', () => {
    const closedAt = NOW - 3 * DAY;
    const closed = issueFor(entry(sig(1)), {
      state: 'closed',
      state_reason: 'completed',
      closed_at: new Date(closedAt).toISOString(),
    });
    const lateStragglers = entry(sig(1), {
      count: 4,
      lastSeen: closedAt + 2 * HOUR,
    });
    expect(
      planCrashIssueSync({
        digest: digest(lateStragglers),
        issues: [closed],
        now: NOW,
      }).actions
    ).toEqual([]);

    const back = entry(sig(1), { count: 9, lastSeen: NOW - HOUR });
    const plan = planCrashIssueSync({
      digest: digest(back),
      issues: [closed],
      now: NOW,
    });
    expect(types(plan)).toEqual(['reopen']);
    expect(plan.actions[0].comment).toContain('6 new reports');
  });

  it('never touches an issue the owner closed as not planned', () => {
    const muted = issueFor(entry(sig(1)), {
      state: 'closed',
      state_reason: 'not_planned',
      closed_at: new Date(NOW - 5 * DAY).toISOString(),
    });
    const plan = planCrashIssueSync({
      digest: digest(entry(sig(1), { count: 5000 })),
      issues: [muted],
      now: NOW,
    });
    expect(plan.actions).toEqual([]);
  });

  it('leaves an open issue alone when its crash is missing from the digest', () => {
    const plan = planCrashIssueSync({
      digest: digest(),
      issues: [issueFor(entry(sig(1)))],
      now: NOW,
    });
    expect(plan.actions).toEqual([]);
  });

  it('ignores an issue that carries a marker but not the label, so nobody can spoof one', () => {
    const e = entry(sig(1));
    const spoof = issueFor(e, { labels: [] });
    expect(
      types(
        planCrashIssueSync({ digest: digest(e), issues: [spoof], now: NOW })
      )
    ).toEqual(['create']);
  });

  it(`opens at most ${MAX_NEW_PER_RUN} per run, newest first, and says what it deferred`, () => {
    const entries = Array.from({ length: 7 }, (_, i) =>
      entry(sig(i + 1), { lastSeen: NOW - (i + 1) * HOUR })
    );
    const plan = planCrashIssueSync({
      digest: digest(...entries),
      issues: [],
      now: NOW,
    });
    const created = plan.actions.filter(
      (a: { type: string }) => a.type === 'create'
    );
    expect(created).toHaveLength(MAX_NEW_PER_RUN);
    expect(created[0].signature).toBe(sig(1));
    expect(types(plan)).toContain('pipeline-create');
    expect(plan.notes.join()).toContain('2 new crashes did not get an issue');
  });

  it('files a pipeline issue and touches no crash issue when the digest is unreadable', () => {
    const open = issueFor(entry(sig(1), { lastSeen: NOW - 30 * DAY }));
    const plan = planCrashIssueSync({
      digest: null,
      digestError: 'HTTP 502',
      issues: [open],
      now: NOW,
    });
    expect(types(plan)).toEqual(['pipeline-create']);
    expect(plan.actions[0].body).toContain('HTTP 502');
  });

  it('comments on the open pipeline issue rather than opening a second, and closes it when healthy', () => {
    const pipeline = {
      number: 99,
      state: 'open',
      body: 'x',
      labels: [{ name: PIPELINE_LABEL }],
    };
    expect(
      types(planCrashIssueSync({ digest: null, issues: [pipeline], now: NOW }))
    ).toEqual(['pipeline-comment']);
    expect(
      types(
        planCrashIssueSync({ digest: digest(), issues: [pipeline], now: NOW })
      )
    ).toEqual(['pipeline-close']);
  });

  it('reports dropped crashes as a pipeline problem', () => {
    const plan = planCrashIssueSync({
      digest: { ...digest(), overflow: 12 },
      issues: [],
      now: NOW,
    });
    expect(types(plan)).toEqual(['pipeline-create']);
    expect(plan.notes.join()).toContain('dropped 12 reports');
  });
});

describe('issue text', () => {
  it('keeps digest text inside code, so it cannot mention, link or break out', () => {
    const e = entry(sig(1), {
      message: 'boom `@everyone` [x](https://spam.example) #12',
    });
    const title = issueTitle(e);
    const body = issueBody(e);
    expect(title).toBe(
      "Crash in encore: `boom '@everyone' [x](https://spam.example) #12`"
    );
    // The only fence in the body is the one around the message.
    expect(body.match(/```/g)).toHaveLength(2);
    expect(body).toContain("boom '@everyone' [x](https://spam.example) #12");
    // Outside the fence and the code spans, none of the message's text survives.
    const prose = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
    expect(prose).not.toContain('@everyone');
    expect(prose).not.toContain('spam.example');
  });

  it('round-trips the markers it writes', () => {
    expect(readIssueMarkers(issueBody(entry(sig(7), { count: 42 })))).toEqual({
      signature: sig(7),
      count: 42,
    });
    expect(readIssueMarkers('an issue a person wrote')).toBeNull();
  });
});

describe('githubClient', () => {
  it('throws on a failed call without echoing the token', async () => {
    const fetchImpl = async () =>
      new Response('{"message":"Bad credentials"}', { status: 401 });
    const gh = githubClient({
      apiUrl: 'https://gh.example',
      token: 'ghs_secret',
      repo: 'o/r',
      fetchImpl,
    });
    const error = await gh.comment(1, 'x').catch((e: Error) => e);
    expect(String(error)).toContain('401');
    expect(String(error)).not.toContain('ghs_secret');
  });

  it('treats "label already exists" as success', async () => {
    const fetchImpl = async () => new Response('{}', { status: 422 });
    const gh = githubClient({
      apiUrl: 'https://gh.example',
      token: 't',
      repo: 'o/r',
      fetchImpl,
    });
    await expect(
      gh.ensureLabel('prod-crash', 'B60205', 'd')
    ).resolves.toBeUndefined();
  });
});

describe('fetchDigest', () => {
  it('retries, then reports the last error instead of an empty digest', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response('nope', { status: 503 });
    };
    expect(
      await fetchDigest('https://w.example/v1/digest', {
        fetchImpl,
        delayMs: 0,
      })
    ).toEqual({ digest: null, error: 'HTTP 503' });
    expect(calls).toBe(3);
  });

  it('refuses a response that is not a digest', async () => {
    const fetchImpl = async () => new Response('{"hello":1}', { status: 200 });
    const result = await fetchDigest('https://w.example/v1/digest', {
      fetchImpl,
      attempts: 1,
    });
    expect(result.digest).toBeNull();
  });
});
