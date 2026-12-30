import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CRASH_LABEL,
  digestUrlFrom,
  fetchDigest,
  githubClient,
  issueBody,
  issueTitle,
  MAX_NEW_PER_RUN,
  MAX_OPEN,
  PIPELINE_LABEL,
  planCrashIssueSync,
  readIssueMarkers,
  runCrashIssueSync,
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
    lastOverflowAt: null as number | null,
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
    // The comment goes first: the update moves the count past the threshold, so if the comment
    // came second and failed, no later run would see the threshold crossed again.
    expect(types(plan)).toEqual(['comment', 'update']);
    // One comment naming where it is now, not one per threshold skipped.
    expect(plan.actions[0].comment).toContain('reported 150 times');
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
    expect(plan.notes.join()).toContain('2 crashes did not get an open issue');
    expect(plan.healthy).toBe(false);
  });

  it(`does not reopen past ${MAX_OPEN} open issues; reopens share the budget`, () => {
    const open = Array.from({ length: MAX_OPEN }, (_, i) =>
      issueFor(entry(sig(100 + i)))
    );
    const closed = issueFor(entry(sig(1)), {
      state: 'closed',
      state_reason: 'completed',
      closed_at: new Date(NOW - 3 * DAY).toISOString(),
    });
    const back = entry(sig(1), { count: 9, lastSeen: NOW - HOUR });
    const full = planCrashIssueSync({
      digest: digest(back),
      issues: [...open, closed],
      now: NOW,
    });
    expect(types(full)).toEqual(['pipeline-create']);
    expect(full.notes.join()).toContain('1 crash did not get an open issue');

    const room = planCrashIssueSync({
      digest: digest(back),
      issues: [...open.slice(1), closed],
      now: NOW,
    });
    expect(types(room)).toEqual(['reopen']);
    expect(room.healthy).toBe(true);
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

  it('comments on an open pipeline issue only when the set of problems changes, while keeping the run unhealthy', () => {
    const first = planCrashIssueSync({
      digest: null,
      digestError: 'HTTP 502',
      issues: [],
      now: NOW,
      runUrl: 'https://example.test/runs/1',
    });
    expect(types(first)).toEqual(['pipeline-create']);
    expect(first.healthy).toBe(false);

    const openPipeline = {
      number: 99,
      state: 'open',
      body: first.actions[0].body,
      labels: [{ name: PIPELINE_LABEL }],
    };

    // Next hourly run hits the exact same problem (different runUrl/time): stay red, do not spam comments.
    const sameProblem = planCrashIssueSync({
      digest: null,
      digestError: 'HTTP 502',
      issues: [openPipeline],
      now: NOW + HOUR,
      runUrl: 'https://example.test/runs/2',
    });
    expect(sameProblem.healthy).toBe(false);
    expect(sameProblem.notes.join()).toContain('HTTP 502');
    expect(sameProblem.actions).toEqual([]);

    // When the problem changes, comment once and refresh the body marker so subsequent runs stay quiet.
    const changed = planCrashIssueSync({
      digest: null,
      digestError: 'HTTP 503',
      issues: [openPipeline],
      now: NOW + 2 * HOUR,
      runUrl: 'https://example.test/runs/3',
    });
    expect(changed.healthy).toBe(false);
    expect(types(changed)).toEqual(['pipeline-comment']);
    expect(changed.actions[0].comment).toContain('HTTP 503');
    expect(changed.actions[0].body).toContain('HTTP 503');

    const afterUpdate = { ...openPipeline, body: changed.actions[0].body };
    const quietAgain = planCrashIssueSync({
      digest: null,
      digestError: 'HTTP 503',
      issues: [afterUpdate],
      now: NOW + 3 * HOUR,
      runUrl: 'https://example.test/runs/4',
    });
    expect(quietAgain.healthy).toBe(false);
    expect(quietAgain.actions).toEqual([]);
  });

  it('reports a recent drop as a pipeline problem, and an old one as healthy', () => {
    const plan = planCrashIssueSync({
      digest: { ...digest(), overflow: 12, lastOverflowAt: NOW - HOUR },
      issues: [],
      now: NOW,
    });
    expect(types(plan)).toEqual(['pipeline-create']);
    expect(plan.notes.join()).toContain('12 reports dropped in all');
    expect(plan.healthy).toBe(false);

    // `overflow` never resets. One burst two days ago must not hold the pipeline issue open.
    const pipeline = {
      number: 99,
      state: 'open',
      body: 'x',
      labels: [{ name: PIPELINE_LABEL }],
    };
    const later = planCrashIssueSync({
      digest: { ...digest(), overflow: 12, lastOverflowAt: NOW - 2 * DAY },
      issues: [pipeline],
      now: NOW,
    });
    expect(types(later)).toEqual(['pipeline-close']);
    expect(later.healthy).toBe(true);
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

  it('reads the real markers when the message holds marker-shaped text', () => {
    const e = entry(sig(7), {
      count: 10,
      message: `boom <!-- labs-crash-count: 9 --> <!-- labs-crash-signature: ${sig(8)} -->`,
    });
    expect(readIssueMarkers(issueBody(e))).toEqual({
      signature: sig(7),
      count: 10,
    });
    // So a quiet run stays quiet instead of commenting on the same threshold every hour.
    expect(
      planCrashIssueSync({ digest: digest(e), issues: [issueFor(e)], now: NOW })
        .actions
    ).toEqual([]);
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

describe('runCrashIssueSync', () => {
  /** A fake GitHub whose comment endpoint fails, recording every other write. */
  function fakeGitHub(d: ReturnType<typeof digest>, issues: object[]) {
    const writes: string[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = url.replace('https://gh.example/repos/o/r', '');
      if (url.startsWith('https://w.example/')) return Response.json(d);
      if (method === 'GET' && path.startsWith('/issues?labels=prod-crash&'))
        return Response.json(issues);
      if (method === 'GET') return Response.json([]);
      if (path === '/labels') return Response.json({}, { status: 201 });
      if (path.endsWith('/comments'))
        return new Response('{"message":"boom"}', { status: 502 });
      writes.push(`${method} ${path} ${init?.body ?? ''}`);
      return Response.json({});
    };
    const run = () =>
      runCrashIssueSync({
        digestUrl: 'https://w.example/v1/digest',
        apiUrl: 'https://gh.example',
        token: 't',
        repo: 'o/r',
        now: NOW,
        fetchImpl,
        retryDelayMs: 0,
      });
    return { writes, run };
  }

  it('does not record a crossed threshold when its comment fails, so the next run retries it', async () => {
    const before = entry(sig(1), { count: 5 });
    const { writes, run } = fakeGitHub(digest({ ...before, count: 12 }), [
      issueFor(before),
    ]);
    await expect(run()).rejects.toThrow('502');
    expect(writes).toEqual([]);
  });

  it('does not reopen when the reopen comment fails, so the next run retries both', async () => {
    const closed = issueFor(entry(sig(1)), {
      state: 'closed',
      state_reason: 'completed',
      closed_at: new Date(NOW - 3 * DAY).toISOString(),
    });
    const { writes, run } = fakeGitHub(
      digest(entry(sig(1), { count: 9, lastSeen: NOW - HOUR })),
      [closed]
    );
    await expect(run()).rejects.toThrow('502');
    expect(writes).toEqual([]);
  });
});

describe('digestUrlFrom', () => {
  it('derives the digest from the beacon URL with URL, not string surgery', () => {
    // The workflow used to run "${BEACON_URL%/v1/crash}/v1/digest", which turns
    // ".../v1/crash?source=labs" into ".../v1/crash?source=labs/v1/digest": a 405 every hour.
    expect(digestUrlFrom('https://beacon.example/v1/crash')).toBe(
      'https://beacon.example/v1/digest'
    );
    expect(
      digestUrlFrom(' https://beacon.example/v1/crash?source=labs#top ')
    ).toBe('https://beacon.example/v1/digest');
    expect(digestUrlFrom('not a url')).toBeNull();
    expect(digestUrlFrom('javascript:alert(1)')).toBeNull();
    expect(digestUrlFrom(undefined)).toBeNull();
  });

  it('is what the workflow uses: the step hands the script the variable untouched', () => {
    // A source scan, and honest about it: the shell step has no unit to call. It pins that the
    // URL reaches digestUrlFrom as the owner typed it, with no shell rewriting on the way.
    const workflow = readFileSync(
      resolve(__dirname, '../../.github/workflows/crash-issues.yml'),
      'utf8'
    );
    expect(workflow).toContain(
      'CRASH_BEACON_URL: ${{ vars.VITE_LABS_CRASH_BEACON_URL }}'
    );
    expect(workflow).not.toContain('/v1/digest');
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

  it('gives up on a digest that never finishes, in time to file the pipeline issue', async () => {
    let calls = 0;
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      calls += 1;
      const signal = init?.signal;
      // Headers arrive and the body never does: only the request's own signal can end it.
      return new Response(
        new ReadableStream({
          start(controller) {
            signal?.addEventListener('abort', () =>
              controller.error(signal.reason)
            );
          },
        }),
        { status: 200 }
      );
    };
    const result = await fetchDigest('https://w.example/v1/digest', {
      fetchImpl,
      attempts: 2,
      delayMs: 0,
      timeoutMs: 50,
    });
    expect(result.digest).toBeNull();
    expect(result.error).toContain('no answer within');
    expect(calls).toBe(2);
  }, 3000);

  it('reports an unusable beacon URL as a pipeline problem, not a crash', async () => {
    const result = await fetchDigest(null);
    expect(result.digest).toBeNull();
    expect(result.error).toContain('VITE_LABS_CRASH_BEACON_URL');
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
