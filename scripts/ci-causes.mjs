#!/usr/bin/env node
/**
 * Why CI has been failing, whether each fix held, and which failures nobody has explained yet.
 *
 * Usage:
 *   npm run ci:causes                      the last 30 days
 *   npm run ci:causes -- --days 7
 *   npm run ci:causes -- --new <run-id>    start a record for that run
 *   npm run ci:causes -- --check           exit 1 when something needs work (the weekly job)
 *
 * It refuses, with exit 1, while a record in this checkout is incomplete.
 * Exit 2 means there is no result: GitHub could not be read, or this script broke. The process:
 * docs/CI_FAILURE_LOOP.md.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  CAUSES_DIR,
  classesOwed,
  explainRun,
  loadCauses,
  loadKnownCauses,
  MIN_DAYS_TO_HOLD,
  problemsWith,
  readKnownClasses,
  stateOf,
  weeklyTrend,
} from './lib/ciCauses.mjs';
import { isRed, readFailedSpecs } from './lib/ciFailureSpecs.mjs';

// Node exits 1 on a crash, which the weekly job would read as "something to do".
process.on('uncaughtException', (err) => {
  console.error(`ci-causes: broke, so there is no result: ${err.stack ?? err}`);
  process.exit(2);
});

const execFileAsync = promisify(execFile);
const args = process.argv.slice(2);
const firstLine = (error) => error.trim().split('\n')[0];
const valueOf = (flag) =>
  args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const days = Number(valueOf('--days') ?? 30);
const newRun = valueOf('--new');
const now = Date.now();
const windowStart = now - days * 86_400_000;
/** The weekly job posts this report in an issue, where a relative link leads nowhere. */
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
const linkBase = GITHUB_REPOSITORY
  ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/main/`
  : '';

/** Goes red to report the failures counted here, so counting it would count them twice. */
const REPORTS_ON_CI = 'Weekly engineering health';
/** The trend is about the workflows that test the code. A red run of any other still needs a cause. */
const TREND_WORKFLOWS = [
  'CI/CD',
  'e2e prod build (advisory)',
  'Live site check',
  'Nightly Portfolio Audit',
];

async function gh(...ghArgs) {
  try {
    return (
      await execFileAsync('gh', ghArgs, {
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      })
    ).stdout;
  } catch (err) {
    console.error(
      `ci-causes: could not read GitHub, so there is no result: ${String(err.stderr || err.message).trim()}`
    );
    process.exit(2);
  }
}

const workflowNames = new Set(
  readdirSync('.github/workflows').map(
    (file) =>
      /^name:\s*(.+?)\s*$/m.exec(
        readFileSync(`.github/workflows/${file}`, 'utf8')
      )?.[1]
  )
);

async function finishedRuns() {
  const since = new Date(windowStart).toISOString();
  const limit = 1000;
  const fields =
    'databaseId,workflowName,conclusion,event,headBranch,createdAt,url';
  const all = JSON.parse(
    await gh(
      'run',
      'list',
      '--limit',
      String(limit),
      '--created',
      `>=${since}`,
      '--json',
      fields
    )
  );
  if (all.length === limit)
    console.log(
      `> Only the newest ${limit} runs were read, so this covers less than ${days} days.\n`
    );
  const finished = all.filter((r) => r.conclusion === 'success' || isRed(r));
  const known = finished.filter(
    (r) => workflowNames.has(r.workflowName) && r.workflowName !== REPORTS_ON_CI
  );
  const skipped = finished.filter(
    (r) => isRed(r) && !workflowNames.has(r.workflowName)
  ).length;
  return { runs: known, skipped };
}

/** When the last of a cause's fixes reached main, or null when one has not. */
async function fixedAt(cause) {
  const prs = cause.fix?.prs ?? [];
  if (prs.length === 0) return null;
  const times = await Promise.all(
    prs.map(async (pr) => {
      if (pr !== 'this')
        return Date.parse(
          JSON.parse(await gh('api', `repos/{owner}/{repo}/pulls/${pr}`))
            .merged_at ?? ''
        );
      const commits = JSON.parse(
        await gh(
          'api',
          `repos/{owner}/{repo}/commits?path=${CAUSES_DIR}/${cause.id}.json&per_page=100`
        )
      );
      return Date.parse(commits.at(-1)?.commit.committer.date ?? '');
    })
  );
  return times.some(Number.isNaN) ? null : Math.max(...times);
}

// A thin record would count as an explanation. Only this checkout's: its author can fix it.
const knownClasses = readKnownClasses();
const thin = loadCauses().flatMap((c) =>
  problemsWith(c, { knownClasses }).map((p) => `- ${CAUSES_DIR}/${c.id}.json ${p}`)
);
if (!newRun && thin.length > 0) {
  console.log(`No report until these records are complete:\n\n${thin.join('\n')}`);
  process.exit(1);
}

const causes = loadKnownCauses();
const { runs, skipped } = await finishedRuns();
for (const run of runs) Object.assign(run, { causes: [], unexplained: [] });

const red = runs.filter(isRed);
const listed = new Set(causes.flatMap((c) => c.runs));
const toRead = red.filter(
  (r) => !listed.has(r.databaseId) || String(r.databaseId) === newRun
);
const { read, unreadable } = await readFailedSpecs(toRead);
for (const { runId, failures } of read)
  runs.find((r) => r.databaseId === runId).failures = failures;
for (const { runId } of unreadable)
  runs.find((r) => r.databaseId === runId).unreadable = true;
for (const run of red) Object.assign(run, explainRun(run, causes));

if (newRun) startRecord(runs.find((r) => String(r.databaseId) === newRun));
else await report();

function startRecord(run) {
  if (!run || !isRed(run)) {
    console.error(
      `ci-causes: run ${newRun} is not a failed run from the last ${days} days. Pass --days to look further back.`
    );
    process.exit(2);
  }
  if (!run.failures) {
    console.error(
      `ci-causes: the logs of run ${newRun} could not be read, so there is nothing to start from.`
    );
    process.exit(2);
  }
  if (run.causes.length > 0) {
    console.log(
      `Partly explained by ${run.causes.map((c) => `${CAUSES_DIR}/${c.id}.json`).join(', ')}.`
    );
    console.log(
      'If its fix has landed, the failure came back: the old analysis stopped too early, so extend that record.'
    );
  }
  if (run.unexplained.length === 0) return;
  // Same test and the same first line of error. Read each run anyway: one listed in `runs` counts as
  // explained whatever its error says.
  const { test, error } = run.unexplained[0];
  const same = red.filter((r) =>
    r.unexplained.some(
      (f) => f.test === test && firstLine(f.error) === firstLine(error)
    )
  );
  const workflows = [...new Set(same.map((r) => r.workflowName))].sort();
  const draft = {
    title: 'TODO what went wrong, in one line',
    kind: 'TODO product | test | ci | provider | caught',
    class: 'TODO a label from docs/CONTINUOUS_PROCESS_IMPROVEMENT.md',
    workflows,
    runs: same.map((r) => r.databaseId).sort((a, b) => a - b),
    rate: {
      red: same.length,
      of: runs.filter((r) => workflows.includes(r.workflowName)).length,
    },
    match: run.unexplained.map((f) => ({
      test: f.test,
      error: 'TODO a pattern only this cause produces',
    })),
    whys: {
      'TODO Why did it fail?': [
        { because: 'TODO', level: 'event', basis: 'measured', source: run.url },
        { because: 'TODO', level: 'code', basis: 'read', source: 'TODO' },
        { because: 'TODO', level: 'system', basis: 'inferred', source: '' },
      ],
    },
    siblings: {
      search: 'TODO what you looked for, and where',
      found: [{ where: 'TODO', issue: 'TODO or "fixed": true instead' }],
    },
    wrongIf: 'TODO',
    fix: {
      prs: ['this'],
      scope: 'TODO case | class',
      change: 'TODO',
      guard: 'TODO',
    },
  };
  const path = `${CAUSES_DIR}/draft-${newRun}.json`;
  writeFileSync(path, `${JSON.stringify(draft, null, 2)}\n`);
  console.log(
    `Started ${path}: rename it after the cause, not the test. Same failure in ${same.length} unexplained run(s).`
  );
  for (const f of run.unexplained)
    console.log(
      `\n### ${f.test}\n\n${f.error.trim().split('\n').slice(0, 14).join('\n')}`
    );
  console.log('\nNext: skill labs-ci-failure.');
}

async function report() {
  console.log(`# Why CI failed, last ${days} days\n`);
  const trendRuns = runs.filter((r) =>
    TREND_WORKFLOWS.includes(r.workflowName)
  );
  console.log(
    '| Week to | Runs | Red | The change was at fault | Anything else | Of which not explained yet | Share of runs |'
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const w of weeklyTrend(
    trendRuns,
    now,
    Math.max(1, Math.floor(days / 7))
  )) {
    const share =
      w.runs === 0
        ? 'no runs'
        : `${((100 * w.notTheChange) / w.runs).toFixed(0)}%`;
    const unread = w.unread > 0 ? ` (+${w.unread} with unreadable logs)` : '';
    console.log(
      `| ${w.end} | ${w.runs} | ${w.red} | ${w.caught} | ${w.notTheChange}${unread} | ${w.unexplained} | ${share} |`
    );
  }
  console.log(
    '\n"Anything else" is the number to push to zero: red that says nothing about the change under test.'
  );

  const unexplained = red.filter(
    (r) => r.unexplained.length > 0 || r.unreadable
  );
  console.log(`\n## Nobody has explained these (${unexplained.length})\n`);
  if (unexplained.length === 0)
    console.log(`All ${red.length} red runs have a cause.`);
  for (const g of groupByFailure(unexplained)) {
    console.log(
      `- **${g.runs.length} run(s)** ${g.test}\n  ${g.error}\n  Start: \`npm run ci:causes -- --new ${g.runs[0]}\`${g.runs.length > 1 ? ` · also ${g.runs.slice(1).join(', ')}` : ''}`
    );
  }
  const unreadRuns = unexplained
    .filter((r) => r.unreadable)
    .map((r) => r.databaseId);
  if (unreadRuns.length > 0)
    console.log(
      `- **${unreadRuns.length} run(s)** whose logs could not be read: ${unreadRuns.join(', ')}`
    );

  const states = await Promise.all(
    causes.map(async (cause) => ({
      cause,
      ...stateOf(cause, {
        fixedAt: await fixedAt(cause),
        runs,
        now,
        since: windowStart,
      }),
    }))
  );
  const order = ['came back', 'open', 'watching', 'held'];
  console.log(
    '\n## Causes\n\n| Cause | Red runs | Where it stands |\n| --- | --- | --- |'
  );
  for (const s of states
    .filter((x) => x.state !== 'caught')
    .sort(
      (a, b) =>
        order.indexOf(a.state) - order.indexOf(b.state) || b.seen - a.seen
    )) {
    console.log(
      `| [${s.cause.title}](${linkBase}${CAUSES_DIR}/${s.cause.id}.json) | ${s.seen} | ${describe(s)} |`
    );
  }

  const owed = classesOwed(causes);
  if (owed.length > 0) {
    console.log('\n## One fix at a time is not working here\n');
    for (const { name, causes: ids } of owed)
      console.log(
        `- \`${name}\`: ${ids.length} separate causes (${ids.join(', ')}). Fix the class, not the next case.`
      );
  }
  const retire = states.filter((s) => s.retire);
  if (retire.length > 0)
    console.log(
      `\nQuiet for months, so delete the record (git keeps it): ${retire.map((s) => s.cause.id).join(', ')}`
    );
  else if (days < 90)
    console.log(
      '\nTo see which records have been quiet long enough to delete: `npm run ci:causes -- --days 90`.'
    );
  if (skipped > 0)
    console.log(
      `\nLeft out: ${skipped} red run(s) of workflows this repo does not have, such as throwaway probes.`
    );

  const work =
    unexplained.length +
    states.filter((s) => s.state === 'came back' || s.state === 'open').length +
    owed.length;
  console.log(
    work === 0
      ? '\nNothing to do.'
      : `\n${work} thing(s) to do. Skill: labs-ci-failure.`
  );
  if (args.includes('--check') && work > 0) process.exit(1);
}

/** One line per failing test, most frequent first: forty runs of one failure are one thing to explain. */
function groupByFailure(list) {
  const groups = new Map();
  for (const run of list) {
    for (const f of run.unexplained) {
      const g = groups.get(f.test) ?? {
        test: f.test,
        error: firstLine(f.error).slice(0, 160),
        runs: [],
      };
      g.runs.push(run.databaseId);
      groups.set(f.test, g);
    }
  }
  return [...groups.values()].sort((a, b) => b.runs.length - a.runs.length);
}

function describe(s) {
  if (s.state === 'came back')
    return `**Came back** after its fix, in ${s.back.join(', ')}. The analysis stopped too early.`;
  if (s.state === 'open') return `**Open**: ${s.cause.fix.change}`;
  if (s.state === 'held')
    return `Held: ${s.clean} clean runs in ${s.days} days`;
  return `Too soon to say: ${s.clean} of ${s.needed} clean runs, ${s.days} of ${MIN_DAYS_TO_HOLD} days`;
}
