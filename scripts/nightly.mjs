#!/usr/bin/env node
/**
 * The nightly quality agent's tools (skill `labs-nightly-quality`, docs/NIGHTLY_QUALITY.md).
 *
 *   npm run nightly -- next                                 What to do now, or that it is switched off.
 *   npm run nightly -- measure [--build] [--out F] [page...] [--all]
 *                                                           One load of every page, or what it takes
 *                                                           to judge a change to the pages named. Of
 *                                                           the live site, or of a build it makes.
 *   npm run nightly -- pick --live F                        The worst problems it may work on.
 *   npm run nightly -- judge --problem ID --before F --after F
 *   npm run nightly -- merge PR --problem ID --before F --after F --live F --say "..."
 *   npm run nightly -- check-live                           After the deploy: keep or revert.
 *   npm run nightly -- log --problem ID --outcome O --say "..."
 *
 * The agent decides how to fix something. Whether the fix may merge is decided here, from numbers.
 * Its memory is one GitHub issue, so it outlives the laptop and can be read on a phone. Closing
 * that issue switches the agent off.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { serveDist } from './page-load-report.mjs';
import {
  LOADS,
  MAIN_CI,
  chooseProblems,
  findWorse,
  mergeBlockers,
  nextStep,
  rankProblems,
  readLog,
  settleLog,
  uncheckedMerge,
  waitsForGitHub,
  whyNotFixed,
} from './nightly/judge.mjs';
import { BRANCH_PREFIX, judgeBranch, undoneBy } from './nightly/limits.mjs';
import { freshUrl, measure } from './nightly/measure.mjs';
import { isTrusted, judgeLoop, readUsage, revertedIn, whyNotStart } from './lib/agentLoops.mjs';

const LIVE = 'https://labs.tiffzhang.com';
const LABEL = 'nightly-agent';
const PHONE = 'e2e/smoke/phoneFloorBaseline.json';
const RECENT_MS = 3 * 24 * 60 * 60 * 1000;
const DEPLOY_WAIT_MS = 45 * 60 * 1000;
const NEW_PAGE_WAIT_MS = 10 * 60 * 1000;
/** What the agent may say itself. Merges and live checks are written by the commands that do them. */
const MAY_LOG = ['gave-up', 'needs-person', 'quiet'];

const run = (command, args) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const git = (...args) => run('git', args);
const gh = (...args) => JSON.parse(run('gh', args) || 'null');
const succeeds = (command, ...args) => {
  try {
    run(command, args);
    return true;
  } catch {
    return false;
  }
};
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const { nameWithOwner: REPO } = gh('repo', 'view', '--json', 'nameWithOwner');

/** The log issue and what past runs wrote in it. Anyone may comment there; only the owner counts. */
function readState() {
  const [issue] = gh(
    ...['issue', 'list', '--label', LABEL, '--state', 'all', '--limit', '1'],
    ...['--json', 'number,state,url']
  );
  if (!issue) return { issue: null, log: [] };
  const comments = gh(
    ...['api', '--paginate', '--slurp'],
    `repos/${REPO}/issues/${issue.number}/comments?per_page=100`
  ).flat();
  const entries = readLog(comments);
  return {
    issue,
    log: settleLog(entries, mergeCommits(waitsForGitHub(entries))),
  };
}

/** Pull request -> its commit on main, for those that were merged. */
function mergeCommits(numbers) {
  if (numbers.length === 0) return {};
  const [owner, name] = REPO.split('/');
  const fields = [...new Set(numbers)].map(
    (number) =>
      `p${number}: pullRequest(number: ${number}) { mergeCommit { oid } }`
  );
  const { data } = gh(
    ...['api', 'graphql', '-f'],
    `query={ repository(owner: "${owner}", name: "${name}") { ${fields.join(' ')} } }`
  );
  return Object.fromEntries(
    Object.entries(data.repository)
      .filter(([, pull]) => pull?.mergeCommit)
      .map(([key, pull]) => [key.slice(1), pull.mergeCommit.oid])
  );
}

function writeLog(issue, entry, say) {
  const body = `${say}\n\n<!-- nightly ${JSON.stringify(entry)} -->`;
  run('gh', ['issue', 'comment', String(issue.number), '--body', body]);
  console.log(`Logged ${entry.outcome} for ${entry.problem} in ${issue.url}`);
}

const nightlyPulls = () =>
  gh(
    ...['pr', 'list', '--state', 'open', '--limit', '100'],
    ...['--json', 'number,headRefName,isCrossRepository']
  ).filter(
    (pull) =>
      pull.headRefName.startsWith(BRANCH_PREFIX) && !pull.isCrossRepository
  );

/** The newest finished CI run on main, and whether a newer one is on its way. */
function latestMainRun() {
  const runs = gh(
    ...['run', 'list', '--workflow', 'ci.yml', '--branch', 'main'],
    ...['--limit', '30', '--json', 'conclusion,databaseId,event,status']
  ).filter(({ event }) => ['push', 'workflow_dispatch'].includes(event));
  // A cancelled run says nothing.
  const at = runs.findIndex(({ conclusion }) =>
    ['success', 'failure'].includes(conclusion)
  );
  if (at === -1) return null;
  const newerIsRunning = runs
    .slice(0, at)
    .some(({ status }) => status !== 'completed');
  return { ...runs[at], newerIsRunning };
}

/** App -> the branch or checkout that is changing it now, so two sessions never fix one thing. */
function busyApps() {
  const busy = {};
  const mark = (paths, where) => {
    for (const path of paths) {
      const [, app] = /^src\/([\w-]+)\//.exec(path) ?? [];
      if (app) busy[app] ??= where;
    }
  };
  const pulls = gh(
    ...['pr', 'list', '--state', 'all', '--limit', '100'],
    ...['--json', 'number,headRefName,state']
  );
  for (const { number, headRefName, state } of pulls)
    if (state === 'OPEN')
      mark(
        gh('pr', 'view', String(number), '--json', 'files').files.map(
          ({ path }) => path
        ),
        headRefName
      );
  const finished = new Set(
    pulls.filter(({ state }) => state !== 'OPEN').map((p) => p.headRefName)
  );
  const here = git('rev-parse', '--show-toplevel');
  for (const block of git('worktree', 'list', '--porcelain').split('\n\n')) {
    const [, folder] = /^worktree (.*)$/m.exec(block);
    const [, branch] = /^branch refs\/heads\/(.*)$/m.exec(block) ?? [];
    if (folder === here || !existsSync(folder)) continue;
    const there = (...args) =>
      git('--no-optional-locks', '-C', folder, ...args).split('\n');
    mark(
      there('status', '--porcelain', '--no-renames')
        .map((line) => line.replace(/^\s*\S+\s+/, ''))
        .filter((path) => {
          const file = join(folder, path);
          return (
            existsSync(file) && Date.now() - statSync(file).mtimeMs < RECENT_MS
          );
        }),
      folder.split('/').at(-1)
    );
    const [committed] = there('log', '-1', '--format=%ct');
    if (
      branch &&
      !finished.has(branch) &&
      Date.now() - Number(committed) * 1000 < RECENT_MS
    )
      mark(there('diff', '--no-renames', '--name-only', 'origin/main...HEAD'), branch);
  }
  return busy;
}

/** Waits until the live site was built from `sha` or something after it. */
async function waitForDeploy(sha) {
  const giveUp = Date.now() + DEPLOY_WAIT_MS;
  while (Date.now() < giveUp) {
    const [latest] = gh(
      'api',
      `repos/${REPO}/deployments?environment=github-pages&per_page=1`
    );
    const [status] = gh(
      'api',
      `repos/${REPO}/deployments/${latest.id}/statuses?per_page=1`
    );
    const has =
      latest.sha === sha ||
      gh('api', `repos/${REPO}/compare/${sha}...${latest.sha}`).status ===
        'ahead';
    if (has && status?.state === 'success') return true;
    await pause(30_000);
  }
  return false;
}

/** The page's own HTML. It names every script by its contents, so any change to the app shows here. */
async function htmlDigest(route) {
  const response = await fetch(freshUrl(LIVE, route, Date.now()));
  if (!response.ok) throw new Error(`${route}: HTTP ${response.status}`);
  return createHash('sha256')
    .update(await response.text())
    .digest('hex');
}

/** A finished deploy takes a while to reach everyone. Measuring before that finds the old page. */
async function waitForNewPage(route, oldDigest) {
  const giveUp = Date.now() + NEW_PAGE_WAIT_MS;
  while (Date.now() < giveUp) {
    if ((await htmlDigest(route)) !== oldDigest) return true;
    await pause(15_000);
  }
  return false;
}

const ROUTES = () => Object.keys(json('docs/page-load-baseline.json'));

/** Page -> loads. Naming pages means judging a change to them. */
const planFor = (pages, all) => ({
  ...(pages.length === 0 || all
    ? Object.fromEntries(
        ROUTES().map((route) => [route, pages.length === 0 ? 1 : LOADS.others])
      )
    : {}),
  ...Object.fromEntries(pages.map((route) => [route, LOADS.target])),
});

async function measureTo({ out, build, plan }) {
  const changes = () => git('status', '--porcelain') !== '';
  const dirty = changes();
  if (build) {
    execFileSync('node', ['scripts/require-browser.mjs'], { stdio: 'inherit' });
    execFileSync('npm', ['run', 'build'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  }
  const server = build ? await serveDist() : null;
  const origin = server ? `http://127.0.0.1:${server.address().port}` : LIVE;
  try {
    const result = {
      from: build ? 'build' : 'live',
      at: Date.now(),
      sha: git('rev-parse', 'HEAD'),
      dirty: dirty || changes(),
      phone: json(PHONE),
      pages: await measure(origin, plan),
    };
    if (out) writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } finally {
    server?.close();
  }
}

const showPages = (pages) => {
  for (const [route, row] of Object.entries(pages))
    console.log(
      row.failed
        ? `${route.padEnd(24)} FAILED ${row.failed}`
        : `${route.padEnd(24)} content ${row.paint.join('/')} ms   shift ${row.shift[2]}   ${row.kb[1]} KB${row.errors.length ? `   throws ${row.errors[0]}` : ''}`
    );
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    all: { type: 'boolean' },
    build: { type: 'boolean' },
    also: { type: 'string', multiple: true },
    ...Object.fromEntries(
      [
        ...['out', 'live', 'problem', 'before'],
        ...['after', 'outcome', 'say', 'pr', 'usage'],
      ].map((name) => [name, { type: 'string' }])
    ),
  },
});
const [command, ...rest] = positionals;
const need = (...names) =>
  names.map((name) => {
    if (!values[name]) throw new Error(`${command} needs --${name}`);
    return values[name];
  });

/**
 * Checks docs/agent-loops.json (`nightly-quality`), stop-state health (reverts/rejected/waiting),
 * the master `agent-loops` switch issue (when present), and `--usage` against `maxWeeklyUsagePercent`.
 */
function readLoopBlockers(usageRaw) {
  const config = json('docs/agent-loops.json');
  const loop = config.loops.find((candidate) => candidate.id === 'nightly-quality');
  const now = Date.now();
  const since = new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString();
  const switchIssue = gh(
    ...['api', '--paginate', '--slurp'],
    `repos/${REPO}/issues?labels=agent-loops&state=all&per_page=100`
  )
    .flat()
    .find((item) => !item.pull_request && isTrusted(item));
  const pulls = gh(
    ...['api', '--paginate', '--slurp'],
    `repos/${REPO}/pulls?state=all&sort=created&direction=desc&per_page=100`
  ).flat();
  const commits = gh(
    ...['api', '--paginate', '--slurp'],
    `repos/${REPO}/commits?sha=main&since=${since}&per_page=100`
  ).flat();
  const health =
    loop &&
    judgeLoop(
      loop,
      {
        pulls,
        comments: [],
        revertedShas: revertedIn(commits.map((c) => c.commit.message)),
      },
      now
    );
  // If no `agent-loops` master switch issue has been created yet, defer to `nightly-agent` (#404);
  // once created, closing `agent-loops` stops nightly-quality too.
  const switchState = switchIssue ? switchIssue.state : 'open';
  return whyNotStart({
    loop,
    switchState,
    health,
    usagePercent: readUsage(usageRaw),
    maxUsage: config.maxWeeklyUsagePercent,
  });
}

const commands = {
  next() {
    const { issue, log } = readState();
    const step = nextStep({
      issue,
      log,
      pulls: nightlyPulls(),
      mainRun: latestMainRun(),
      loopBlockers: readLoopBlockers(values.usage),
    });
    console.log(JSON.stringify(step, null, 2));
  },

  async measure() {
    const { out, build, all } = values;
    const result = await measureTo({ out, build, plan: planFor(rest, all) });
    showPages(result.pages);
  },

  pick() {
    const [live] = need('live');
    const problems = rankProblems({
      live: json(live).pages,
      phone: json(PHONE),
      tiers: json('docs/app-quality-tiers.json').apps,
    });
    const { open, skipped } = chooseProblems({
      problems,
      log: readState().log,
      held: json('docs/nightly-quality.json').held,
      busy: busyApps(),
    });
    for (const { cost, id, says } of open.slice(0, 12))
      console.log(`${String(cost).padStart(5)}  ${id}\n       ${says}`);
    console.log(`\n${open.length} open, ${skipped.length} skipped:`);
    for (const { id, why } of skipped) console.log(`       ${id}: ${why}`);
  },

  judge() {
    const [problem, before, after] = need('problem', 'before', 'after');
    const from = json(before);
    const to = json(after);
    const notFixed = whyNotFixed(problem, from, to);
    const worse = findWorse(from.pages, to.pages);
    if (notFixed) console.log(`Not fixed: ${notFixed}`);
    for (const line of worse) console.log(`Worse: ${line}`);
    if (notFixed || worse.length > 0) process.exitCode = 1;
    else console.log('Fixed, and nothing measured got worse.');
  },

  async merge() {
    const [number] = rest;
    const [say] = need('say');
    git('fetch', '-q', 'origin');
    const pull = gh(
      ...['pr', 'view', number, '--json'],
      'number,headRefName,headRefOid,baseRefName,isDraft,isCrossRepository,state'
    );
    const { issue, log } = readState();
    const undo = undoneBy(pull.headRefName);
    // An undo closes the entry it undoes, so it takes the problem from there.
    const problem = undo
      ? log.find(({ sha }) => sha?.startsWith(undo))?.problem
      : need('problem')[0];
    const evidence =
      undo !== null || problem === MAIN_CI
        ? null
        : Object.fromEntries(
            ['before', 'after', 'live'].map((name) => [
              name,
              json(need(name)[0]),
            ])
          );
    const base = git('merge-base', 'origin/main', 'HEAD');
    const same = (...commits) =>
      succeeds(
        ...['git', 'diff', '--quiet', ...commits],
        ...['--', 'src', 'public', 'package-lock.json', 'vite.config.ts']
      );
    const blockers = mergeBlockers({
      issue,
      pull,
      problem,
      undo,
      log,
      evidence,
      now: Date.now(),
      changed: git('diff', '--no-renames', '--name-only', `${base}..HEAD`).split('\n'),
      allPages: ROUTES(),
      measuredThisCode: evidence && same(evidence.after.sha, 'HEAD'),
      measuredOldCode: evidence && same(evidence.before.sha, base),
      head: git('rev-parse', 'HEAD'),
      clean: git('status', '--porcelain') === '',
      limits: judgeBranch(pull.headRefName),
      merges: succeeds(
        ...['git', 'merge-tree', '--write-tree', 'origin/main', 'HEAD']
      ),
      checks: gh('pr', 'checks', number, '--json', 'name,bucket'),
      mainRun: latestMainRun(),
    });
    if (blockers.length > 0) {
      for (const blocker of blockers) console.log(`Will not merge: ${blocker}`);
      process.exitCode = 1;
      return;
    }
    const entry = { problem, pr: Number(number) };
    const [route] = problem.split(' ');
    // Written first: a merge nobody wrote down would never be checked on the live site. If the merge
    // fails, the line counts for nothing (settleLog).
    writeLog(
      issue,
      evidence
        ? {
            ...{ ...entry, outcome: 'merged', live: evidence.live.pages },
            html: await htmlDigest(route),
          }
        : { ...entry, outcome: undo ? 'reverted' : 'fixed-main' },
      say
    );
    const { sha } = gh(
      ...['api', '-X', 'PUT', `repos/${REPO}/pulls/${number}/merge`],
      ...['-f', 'merge_method=squash', '-f', `sha=${pull.headRefOid}`]
    );
    console.log(`Merged as ${sha}.`);
  },

  async 'check-live'() {
    const { issue, log } = readState();
    const merged = uncheckedMerge(log);
    if (!merged) {
      console.log('Nothing is waiting for a check.');
      return;
    }
    if (!(await waitForDeploy(merged.sha)))
      throw new Error(`${merged.sha} is not live after 45 minutes`);
    const [route] = merged.problem.split(' ');
    if (!(await waitForNewPage(route, merged.html)))
      throw new Error(`${route} is still the old page after the deploy`);
    const { pages } = await measureTo({
      plan: Object.fromEntries(
        Object.entries(merged.live).map(([page, { loads }]) => [
          page,
          loads ?? LOADS.others,
        ])
      ),
    });
    showPages(pages);
    const worse = findWorse(merged.live, pages);
    if (worse.length > 0) {
      for (const line of worse) console.log(`Worse: ${line}`);
      console.log(`Revert ${merged.sha} (skill labs-nightly-quality, step 6).`);
      process.exitCode = 1;
      return;
    }
    const { problem, pr } = merged;
    writeLog(
      issue,
      { problem, pr, outcome: 'kept' },
      'Live, and nothing got worse.'
    );
  },

  log() {
    const [problem, outcome, say] = need('problem', 'outcome', 'say');
    if (!MAY_LOG.includes(outcome))
      throw new Error(`--outcome is one of: ${MAY_LOG.join(', ')}`);
    const { issue } = readState();
    if (!issue) throw new Error('there is no log issue');
    const pr = values.pr && { pr: Number(values.pr) };
    const also = [...new Set((values.also ?? []).filter((id) => id && id !== problem))];
    writeLog(
      issue,
      { problem, ...(also.length > 0 ? { also } : {}), outcome, ...pr },
      say
    );
  },
};

if (!commands[command])
  throw new Error(`Commands: ${Object.keys(commands).join(', ')}`);
await commands[command]();
