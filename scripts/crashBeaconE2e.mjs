#!/usr/bin/env node
/**
 * Crash → digest → GitHub issue, end to end, with nothing mocked but GitHub.
 *
 * Boots the real worker under `wrangler dev` (workerd, local SQLite Durable Object), posts beacons
 * the way `navigator.sendBeacon` does, then runs `scripts/crashIssueSync.mjs` against a fake
 * GitHub REST API on localhost and checks the issues it writes.
 *
 *   node scripts/crashBeaconE2e.mjs
 *
 * Needs wrangler: `npm ci --prefix workers/labs-crash-beacon` first, or set WRANGLER to a command.
 * CI runs this before every deploy (`.github/workflows/deploy-crash-beacon.yml`).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CRASH_LABEL,
  PIPELINE_LABEL,
  runCrashIssueSync,
} from './crashIssueSync.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_DIR = path.join(ROOT, 'workers/labs-crash-beacon');
const ORIGIN = 'https://labs.tiffzhang.com';
const REPO = 'tiffz/labs';
const TOKEN = 'fake-token-for-e2e';
const HOUR_MS = 60 * 60 * 1000;

let failures = 0;
function check(condition, label) {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}`);
  }
}

/** An in-memory GitHub: just the issue, comment and label endpoints the sync calls. */
function startFakeGitHub() {
  const state = {
    issues: [],
    comments: [],
    labels: new Set(),
    tokensSeen: new Set(),
  };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length
      ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
      : null;
    state.tokensSeen.add(req.headers.authorization ?? '');
    const url = new URL(req.url, 'http://localhost');
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(data === null ? '' : JSON.stringify(data));
    };
    const base = `/repos/${REPO}`;
    if (req.method === 'POST' && url.pathname === `${base}/labels`) {
      if (state.labels.has(body.name))
        return send(422, { message: 'Validation Failed' });
      state.labels.add(body.name);
      return send(201, { name: body.name });
    }
    if (req.method === 'GET' && url.pathname === `${base}/issues`) {
      const label = url.searchParams.get('labels');
      const page = Number(url.searchParams.get('page') ?? '1');
      const matching = state.issues.filter((i) =>
        i.labels.some((l) => l.name === label)
      );
      return send(200, page === 1 ? matching : []);
    }
    if (req.method === 'POST' && url.pathname === `${base}/issues`) {
      const issue = {
        number: state.issues.length + 1,
        title: body.title,
        body: body.body,
        state: 'open',
        state_reason: null,
        closed_at: null,
        labels: (body.labels ?? []).map((name) => ({ name })),
      };
      state.issues.push(issue);
      return send(201, issue);
    }
    const issueMatch = url.pathname.match(
      new RegExp(`^${base}/issues/(\\d+)(/comments)?$`)
    );
    if (issueMatch) {
      const issue = state.issues.find(
        (i) => i.number === Number(issueMatch[1])
      );
      if (!issue) return send(404, { message: 'Not Found' });
      if (issueMatch[2] && req.method === 'POST') {
        state.comments.push({ number: issue.number, body: body.body });
        return send(201, { id: state.comments.length });
      }
      if (req.method === 'PATCH') {
        if (body.body !== undefined) issue.body = body.body;
        if (body.state === 'closed') {
          issue.state = 'closed';
          issue.state_reason = body.state_reason ?? 'completed';
          issue.closed_at = new Date().toISOString();
        } else if (body.state === 'open') {
          issue.state = 'open';
          issue.state_reason = 'reopened';
          issue.closed_at = null;
        }
        return send(200, issue);
      }
    }
    return send(404, {
      message: `fake GitHub has no ${req.method} ${url.pathname}`,
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        server,
        state,
        url: `http://127.0.0.1:${server.address().port}`,
      })
    );
  });
}

function freePort() {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startWorker(port, persistDir) {
  const local = path.join(WORKER_DIR, 'node_modules/.bin/wrangler');
  const [cmd, ...prefix] = process.env.WRANGLER
    ? process.env.WRANGLER.split(' ')
    : existsSync(local)
      ? [local]
      : ['npx', '--yes', 'wrangler@4'];
  const args = [
    ...prefix,
    'dev',
    '--port',
    String(port),
    '--ip',
    '127.0.0.1',
    '--persist-to',
    persistDir,
    '--var',
    `ALLOWED_ORIGINS:${ORIGIN}`,
    '--show-interactive-dev-session=false',
  ];
  const child = spawn(cmd, args, {
    cwd: WORKER_DIR,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${base}/health`);
      if (res.ok) return { child, base };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill('SIGTERM');
  throw new Error(
    `wrangler dev did not come up on ${base}:\n${log.slice(-3000)}`
  );
}

/** POST the way sendBeacon does: a string body, so text/plain and no preflight. */
function beacon(base, payload, { origin = ORIGIN, ip, raw } = {}) {
  const headers = { 'Content-Type': 'text/plain;charset=UTF-8' };
  if (origin) headers.Origin = origin;
  if (ip) headers['CF-Connecting-IP'] = ip;
  return fetch(`${base}/v1/crash`, {
    method: 'POST',
    headers,
    body: raw ?? JSON.stringify(payload),
  });
}

const SONG_CRASH = (hash, songId) => ({
  appId: 'encore',
  source: 'window-error',
  message: `TypeError: Cannot read properties of undefined (reading 'title') at https://labs.tiffzhang.com/encore/js/SongScreen-${hash}.js?token=sekrit-${songId}`,
  route: `/encore/?share=sekrit#/song/${songId}?tab=notes`,
  timestamp: Date.now(),
});

async function main() {
  const persistDir = path.join(
    ROOT,
    '.cache/crash-beacon-e2e',
    String(Date.now())
  );
  mkdirSync(persistDir, { recursive: true });
  const github = await startFakeGitHub();
  const port = await freePort();
  console.log(
    `crash beacon e2e: wrangler dev on ${port}, fake GitHub at ${github.url}`
  );
  const { child, base } = await startWorker(port, persistDir);
  const sync = (digestUrl = `${base}/v1/digest`) =>
    runCrashIssueSync({
      digestUrl,
      apiUrl: github.url,
      token: TOKEN,
      repo: REPO,
      runUrl: 'https://github.com/tiffz/labs/actions/runs/1',
      retryDelayMs: 10,
    });

  try {
    console.log('ingest');
    let res = await beacon(
      base,
      SONG_CRASH('BxY12_3a', '3f9a2c1e-1111-4222-8333-123456789abc')
    );
    check(res.status === 202, `a real beacon is taken (got ${res.status})`);
    res = await beacon(
      base,
      SONG_CRASH('Qq98_zzP', '77b2c1e0-2222-4333-8444-abcdefabcdef')
    );
    check(
      res.status === 202,
      'the same crash from another deploy and song is taken'
    );
    res = await beacon(base, {
      appId: 'stanza',
      source: 'unhandled-rejection',
      message:
        'Drive save failed for jane.doe@example.com: "My secret song" is locked (file 1AbCdEfGhIjKlMnOpQrStUv123)',
      route: '/stanza/',
    });
    check(
      res.status === 202,
      'a crash carrying an email, a title and a file id is taken'
    );

    check(
      (await beacon(base, SONG_CRASH('a', 'b'), { origin: null })).status ===
        403,
      'no Origin → 403'
    );
    check(
      (
        await beacon(base, SONG_CRASH('a', 'b'), {
          origin: 'https://evil.example',
        })
      ).status === 403,
      'a foreign Origin → 403'
    );
    check(
      (await beacon(base, null, { raw: 'x'.repeat(5000) })).status === 413,
      'a 5 KB body → 413'
    );
    check(
      (await beacon(base, null, { raw: '{not json' })).status === 400,
      'a body that is not JSON → 400'
    );
    check(
      (await beacon(base, { ...SONG_CRASH('a', 'b'), source: 'console' }))
        .status === 400,
      'an unknown source → 400'
    );
    check(
      (await beacon(base, { ...SONG_CRASH('a', 'b'), appId: '../etc' }))
        .status === 400,
      'a malformed appId → 400'
    );
    check(
      (await fetch(`${base}/v1/crash`)).status === 405,
      'GET /v1/crash → 405'
    );

    console.log('digest');
    const digestRes = await fetch(`${base}/v1/digest`);
    const digestText = await digestRes.text();
    const digest = JSON.parse(digestText);
    check(digestRes.status === 200 && digest.version === 1, 'the digest reads');
    check(
      digest.overflow === 0 && digest.lastOverflowAt === null,
      `nothing dropped yet reads as null, not 0 (got ${digest.overflow}, ${digest.lastOverflowAt})`
    );
    check(
      digest.signatures.length === 2,
      `two signatures, not three: the two song crashes group (got ${digest.signatures.length})`
    );
    const song = digest.signatures.find((s) => s.app === 'encore');
    check(song?.count === 2, `the song crash counts 2 (got ${song?.count})`);
    check(
      song?.routes.join() === '/encore/#/song/:id',
      `the route folds the song id and drops queries (got ${song?.routes.join()})`
    );
    check(
      song?.message ===
        "TypeError: Cannot read properties of undefined (reading 'title') at https://labs.tiffzhang.com/encore/js/SongScreen-<hash>.js",
      `the asset hash and query string are gone (got ${song?.message})`
    );
    for (const secret of [
      'sekrit',
      'jane',
      'example.com',
      'My secret song',
      '1AbCdEfGhIjKlMnOpQrStUv123',
      '3f9a2c1e',
      'share=',
    ]) {
      check(
        !digestText.includes(secret),
        `the digest does not contain ${JSON.stringify(secret)}`
      );
    }

    console.log('sync → issues');
    let plan = await sync();
    let crashIssues = github.state.issues.filter((i) =>
      i.labels.some((l) => l.name === CRASH_LABEL)
    );
    check(
      crashIssues.length === 2,
      `two prod-crash issues open (got ${crashIssues.length})`
    );
    check(
      plan.digestOk &&
        !github.state.issues.some((i) =>
          i.labels.some((l) => l.name === PIPELINE_LABEL)
        ),
      'no pipeline issue'
    );
    check(
      [...github.state.tokensSeen].every((t) => t === `Bearer ${TOKEN}`),
      'every GitHub call carries the token'
    );
    const songIssue = crashIssues.find((i) => i.title.includes('encore'));
    check(
      songIssue?.body.includes(
        `<!-- labs-crash-signature: ${song.signature} -->`
      ),
      'the song issue carries its signature'
    );
    const allIssueText =
      JSON.stringify(github.state.issues) +
      JSON.stringify(github.state.comments);
    for (const secret of ['sekrit', 'jane', 'My secret song', '3f9a2c1e']) {
      check(
        !allIssueText.includes(secret),
        `no issue contains ${JSON.stringify(secret)}`
      );
    }

    plan = await sync();
    check(
      plan.actions.length === 0,
      `a second sync with nothing new changes nothing (got ${plan.actions.map((a) => a.type).join()})`
    );

    console.log('threshold comment');
    for (let i = 0; i < 8; i += 1)
      await beacon(base, SONG_CRASH(`h${i}xxxxx`, `id-${i}0000000`));
    plan = await sync();
    check(
      plan.actions.some(
        (a) => a.type === 'update' && a.number === songIssue.number
      ),
      'the song issue body refreshes'
    );
    const comment = github.state.comments.find(
      (c) => c.number === songIssue.number
    );
    check(
      Boolean(comment?.body.includes('reported 10 times')),
      `one comment at 10 reports (got ${comment?.body})`
    );
    check(
      songIssue.body.includes('<!-- labs-crash-count: 10 -->'),
      'the body records 10'
    );

    console.log('muted');
    songIssue.state = 'closed';
    songIssue.state_reason = 'not_planned';
    songIssue.closed_at = new Date(
      Date.now() - 3 * 24 * 3600 * 1000
    ).toISOString();
    await beacon(base, SONG_CRASH('mute1234', 'id-mute0000'));
    plan = await sync();
    check(
      songIssue.state === 'closed' &&
        !plan.actions.some((a) => a.number === songIssue.number),
      'a not-planned issue stays closed and untouched'
    );

    console.log('reopen');
    songIssue.state_reason = 'completed';
    await beacon(base, SONG_CRASH('back1234', 'id-back0000'));
    plan = await sync();
    check(
      songIssue.state === 'open',
      'a completed issue reopens when the crash comes back'
    );

    console.log('pipeline');
    plan = await sync(`http://127.0.0.1:${await freePort()}/v1/digest`);
    const pipeline = github.state.issues.find((i) =>
      i.labels.some((l) => l.name === PIPELINE_LABEL)
    );
    check(
      !plan.digestOk && pipeline?.state === 'open',
      'an unreachable digest opens one pipeline issue'
    );
    check(
      !plan.actions.some((a) =>
        ['close', 'update', 'create', 'reopen'].includes(a.type)
      ),
      'and changes no crash issue'
    );
    await sync();
    check(pipeline?.state === 'closed', 'the next healthy run closes it');

    console.log('rate limit');
    // The worker counts in fixed clock-hour windows. A burst that straddles a boundary gets two
    // allowances and would read as a broken limiter, so start it well inside one window.
    const msLeftInHour = HOUR_MS - (Date.now() % HOUR_MS);
    if (msLeftInHour < 60_000) {
      console.log(
        `  waiting ${Math.ceil(msLeftInHour / 1000)}s for the next rate-limit window`
      );
      await new Promise((r) => setTimeout(r, msLeftInHour + 1000));
    }
    const statuses = [];
    for (let i = 0; i < 61; i += 1) {
      statuses.push(
        (
          await beacon(
            base,
            { ...SONG_CRASH('rl', 'rl'), message: 'Rate limit probe' },
            { ip: '203.0.113.9' }
          )
        ).status
      );
    }
    check(
      statuses.slice(0, 60).every((s) => s === 202) && statuses[60] === 429,
      `the 61st report in an hour from one IP → 429 (got ${statuses.at(-1)})`
    );
    check(
      (
        await beacon(
          base,
          { ...SONG_CRASH('rl', 'rl'), message: 'Rate limit probe' },
          { ip: '203.0.113.10' }
        )
      ).status === 202,
      'another IP is still taken'
    );

    console.log('overflow');
    // Fill the store to its cap with distinct crashes, from several IPs to stay under the per-IP
    // limit, until the worker drops one.
    let outcome = '';
    for (let i = 0; i < 320 && outcome !== 'overflow'; i += 1) {
      const res = await beacon(
        base,
        {
          appId: 'cats',
          source: 'window-error',
          message: `Overflow probe ${i}`,
          route: '/cats/',
          timestamp: Date.now(),
        },
        { ip: `198.51.100.${1 + Math.floor(i / 50)}` }
      );
      outcome = (await res.json()).outcome;
    }
    check(
      outcome === 'overflow',
      `a full store drops the next new crash (got ${outcome})`
    );
    const full = await (await fetch(`${base}/v1/digest`)).json();
    check(
      full.overflow === 1 &&
        typeof full.lastOverflowAt === 'number' &&
        Math.abs(Date.now() - full.lastOverflowAt) < 60_000,
      `the digest counts the drop and says when (got ${full.overflow}, ${full.lastOverflowAt})`
    );
    plan = await sync();
    check(
      !plan.healthy && plan.notes.some((n) => n.includes('dropping reports')),
      'a fresh drop makes the sync unhealthy and says so'
    );
  } finally {
    child.kill('SIGTERM');
    github.server.close();
    rmSync(persistDir, { recursive: true, force: true });
  }

  if (failures > 0) {
    console.error(`crash beacon e2e: ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('crash beacon e2e: all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
