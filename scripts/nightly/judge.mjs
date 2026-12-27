/**
 * What the nightly quality agent decides from numbers alone: which problem is worst, whether a
 * change fixed it, and whether anything else got worse. No network and no files, so every rule is
 * tested in src/shared/nightlyAgent.test.ts.
 *
 * A problem's id is its page and its measure: `/words/ paint`, `/zines/ a11y:color-contrast`.
 */

/** Good enough. A page inside these is not a problem. */
const GOAL = { paint: 2500, shift: 0.05, kb: 1000 };
/** What one fault costs a visitor, against a page twice as slow as it should be (2). */
const ERROR_COST = 6;
const FAULT_COST = {
  'color-contrast': 1.6,
  label: 2.5,
  'aria-input-field-name': 2.5,
  'nested-interactive': 2,
  'aria-required-children': 1.8,
  'aria-progressbar-name': 1.8,
};
const OTHER_FAULT_COST = 1.5;
/** Fifty copies of a fault are worse than one, but not fifty times. */
const manyCost = (count) => 1 + Math.log2(count) / 4;
const TIER = { protected: 1.5, standard: 1, experimental: 0.7 };
/** The catalog of shared controls: only the person building the apps opens it. */
const INTERNAL = { ui: 0.4 };
export const TRIES = 2;
/** Loads that settle a question: about the page being fixed, and about the others. */
export const LOADS = { target: 5, others: 3 };
/** The one repair that needs no measurements, and only while CI is red on `main`. */
export const MAIN_CI = 'main ci';

export const appOf = (route) => /^\/([\w-]+)/.exec(route)?.[1] ?? 'home';

/**
 * Problems, worst first.
 *
 * @param {object} input
 * @param {Record<string, any>} input.live      page -> summarize() row
 * @param {Record<string, any>} input.phone     e2e/smoke/phoneFloorBaseline.json
 * @param {Record<string, { tier: string }>} input.tiers
 */
export function rankProblems({ live, phone, tiers }) {
  const found = [];
  const add = (route, measure, cost, says) => {
    const app = appOf(route);
    const weight = INTERNAL[app] ?? TIER[tiers[app]?.tier] ?? TIER.standard;
    found.push({
      id: `${route} ${measure}`,
      app,
      cost: Number((cost * weight).toFixed(2)),
      says,
    });
  };
  for (const [route, row] of Object.entries(live)) {
    if (row.failed) {
      add(route, 'opens', ERROR_COST * 2, `did not open: ${row.failed}`);
      continue;
    }
    const [, paint] = row.paint;
    const [, , shift] = row.shift;
    const [, kb] = row.kb;
    if (paint > GOAL.paint)
      add(
        route,
        'paint',
        paint / GOAL.paint,
        `main content (${row.painted}) after ${(paint / 1000).toFixed(1)} s`
      );
    if (shift > GOAL.shift)
      add(
        route,
        'shift',
        1 + shift / 0.1,
        `jumps ${shift}, mostly ${row.moved}`
      );
    if (kb > GOAL.kb)
      add(route, 'kb', Math.sqrt(kb / GOAL.kb), `downloads ${kb} KB`);
    if (row.errors.length > 0)
      add(route, 'errors', ERROR_COST, `throws: ${row.errors[0]}`);
  }
  for (const [route, { a11y = {} }] of Object.entries(phone))
    for (const [rule, count] of Object.entries(a11y))
      add(
        route,
        `a11y:${rule}`,
        (FAULT_COST[rule] ?? OTHER_FAULT_COST) * manyCost(count),
        `${count} accessibility fault(s): ${rule}`
      );
  return found.sort((a, b) => b.cost - a.cost);
}

/**
 * The problems the agent may work on tonight, and why it skips the rest.
 *
 * @param {object} input
 * @param {ReturnType<typeof rankProblems>} input.problems
 * @param {{ problem: string, outcome: string }[]} input.log
 * @param {{ match: string, reason: string }[]} input.held  problems that wait for a person
 * @param {Record<string, string>} input.busy               app -> who is changing it now
 */
export function chooseProblems({ problems, log, held, busy }) {
  const open = [];
  const skipped = [];
  for (const problem of problems) {
    const tries = log.filter(
      (entry) =>
        entry.problem === problem.id &&
        ['gave-up', 'reverted'].includes(entry.outcome)
    ).length;
    const hold = held.find(({ match }) => problem.id.startsWith(match));
    const why = hold
      ? hold.reason
      : log.some(
            (e) => e.problem === problem.id && e.outcome === 'needs-person'
          )
        ? 'waits for a person: see the log'
        : tries >= TRIES
          ? `tried ${tries} times: needs a person`
          : busy[problem.app] && `being changed in ${busy[problem.app]}`;
    if (why) skipped.push({ ...problem, why });
    else open.push(problem);
  }
  return { open, skipped };
}

/** Lower, by enough to matter, with every load after better than every load before. */
const clearlyLower = (from, to, share, floor) =>
  to[2] < from[0] && from[1] - to[1] >= Math.max(from[1] * share, floor);

/** Pages that got worse, in words. */
export function findWorse(before, after) {
  const worse = [];
  for (const [route, to] of Object.entries(after)) {
    const from = before[route];
    if (!from || from.failed) continue;
    if (to.failed) {
      worse.push(`${route} no longer opens: ${to.failed}`);
      continue;
    }
    if (clearlyLower(to.paint, from.paint, 0.05, 150))
      worse.push(
        `${route} main content went from ${from.paint[1]} to ${to.paint[1]} ms`
      );
    if (to.shift[2] > GOAL.shift && to.shift[2] > from.shift[2] + 0.02)
      worse.push(`${route} jumps ${to.shift[2]}, was ${from.shift[2]}`);
    if (clearlyLower(to.kb, from.kb, 0.05, 30))
      worse.push(`${route} downloads ${to.kb[1]} KB, was ${from.kb[1]} KB`);
    const thrown = to.errors.filter((error) => !from.errors.includes(error));
    if (thrown.length > 0) worse.push(`${route} now throws: ${thrown[0]}`);
  }
  return worse;
}

/**
 * Did the change fix `id`? Null when it did, else why not.
 *
 * Accessibility faults are counted by a browser test and not by a load, so for those `before` and
 * `after` carry the phone baseline of each side.
 */
export function whyNotFixed(id, before, after) {
  const [route, measure] = id.split(' ');
  if (measure.startsWith('a11y:')) {
    const rule = measure.slice('a11y:'.length);
    const count = ({ phone }) => phone?.[route]?.a11y?.[rule] ?? 0;
    return count(after) < count(before)
      ? null
      : `still ${count(after)} fault(s), was ${count(before)}`;
  }
  const from = before.pages[route];
  const to = after.pages[route];
  if (!from || !to) return `${route} was not measured on both sides`;
  if (to.failed) return `${route} does not open: ${to.failed}`;
  if (measure === 'opens') return null;
  if (measure === 'errors')
    return to.errors.length === 0 ? null : `still throws: ${to.errors[0]}`;
  if (from.loads < LOADS.target || to.loads < LOADS.target)
    return `needs ${LOADS.target} loads on each side`;
  if (measure === 'shift')
    return to.shift[2] <= GOAL.shift ? null : `still jumps ${to.shift[2]}`;
  const [share, floor] = { paint: [0.1, 200], kb: [0.1, 30] }[measure];
  return clearlyLower(from[measure], to[measure], share, floor)
    ? null
    : `${measure} went from ${from[measure].join('/')} to ${to[measure].join('/')}: not a clear gain`;
}

const ENTRY = /<!-- nightly (\{.*\}) -->\s*$/;
const OUTCOMES = [
  ...['merged', 'kept', 'reverted', 'fixed-main'],
  ...['gave-up', 'needs-person'],
];

/**
 * What past runs recorded. The repo is public, so a stranger can comment on the log issue: only the
 * owner's comments count, and only their data line is read.
 */
export function readLog(comments) {
  return comments
    .filter((comment) => comment.author_association === 'OWNER')
    .flatMap(({ body }) => {
      const [, data] = ENTRY.exec(body) ?? [];
      return data ? [JSON.parse(data)] : [];
    })
    .filter(({ outcome }) => OUTCOMES.includes(outcome));
}

const isRepair = (branch) => /^nightly\/(?:revert|main)-/.test(branch);

/** One thing at a time, and trouble before new work. */
export function nextStep({ issue, log, pulls, mainRun }) {
  if (issue?.state !== 'OPEN')
    return {
      do: 'stop',
      why: `the log issue is ${issue ? 'closed' : 'missing'}, so the agent is off`,
    };
  const last = log.at(-1);
  const finish = (pull) => ({
    do: 'finish-pr',
    why: 'one open pull request at a time',
    pr: pull.number,
    branch: pull.headRefName,
  });
  const repair = pulls.find((pull) => isRepair(pull.headRefName));
  if (repair) return finish(repair);
  if (mainRun?.conclusion === 'failure')
    return {
      do: 'fix-main',
      why: 'CI is red on main',
      run: mainRun.databaseId,
      ...(last?.outcome === 'merged' && { ourLastMerge: last.sha }),
    };
  if (pulls.length > 0) return finish(pulls[0]);
  if (last?.outcome === 'merged')
    return { do: 'check-live', why: 'the last merge was never checked live' };
  return { do: 'pick', why: 'nothing is in the way' };
}

const REQUIRED = ['checks', 'build', 'vitest', 'e2e'];

/** What is missing from the measurements, given which files changed. */
function evidenceGaps({
  problem,
  evidence,
  changed,
  allPages,
  measuredThisCode,
  measuredOldCode,
}) {
  const { before, after, live } = evidence;
  const gaps = [];
  if (!measuredThisCode || after.dirty)
    gaps.push('the "after" numbers are from other code');
  if (!measuredOldCode || before.dirty)
    gaps.push('the "before" numbers are not from main');
  if (live.from !== 'live') gaps.push('the "live" numbers are from a build');
  // Shared code reaches every app, so every app has to be looked at.
  const apps = new Set([appOf(problem)]);
  for (const path of changed) apps.add(/^src\/([\w-]+)\//.exec(path)?.[1]);
  const shared = changed.some((path) =>
    /^(?:src\/shared\/|index\.html)/.test(path)
  );
  const needed = allPages.filter((page) => shared || apps.has(appOf(page)));
  for (const [name, { pages }] of Object.entries({ before, after, live }))
    for (const page of needed)
      if (!pages[page]) gaps.push(`"${name}" did not measure ${page}`);
      else if (pages[page].loads < LOADS.others)
        gaps.push(`"${name}" loaded ${page} fewer than ${LOADS.others} times`);
  return gaps;
}

/** Everything that stands between a pull request and `main`. Empty when it may merge. */
export function mergeBlockers(facts) {
  const { issue, pull, evidence, checks, problem } = facts;
  const blockers = facts.limits.map((limit) => `limits: ${limit}`);
  const stop = (when, why) => when && blockers.push(why);
  stop(issue?.state !== 'OPEN', 'the agent is switched off');
  stop(
    !pull.headRefName.startsWith('nightly/') || pull.isCrossRepository,
    'not a nightly branch of this repo'
  );
  stop(pull.state !== 'OPEN' || pull.isDraft, 'the pull request is not open');
  stop(pull.baseRefName !== 'main', 'it does not target main');
  stop(
    pull.headRefOid !== facts.head || !facts.clean,
    'this checkout is not the code in the pull request'
  );
  stop(!facts.merges, 'it conflicts with main');
  for (const name of REQUIRED)
    stop(
      !checks.some((check) => check.name === name && check.bucket === 'pass'),
      `check "${name}" has not passed`
    );
  for (const { name, bucket } of checks)
    stop(
      ['fail', 'cancel', 'pending'].includes(bucket),
      `"${name}": ${bucket}`
    );

  const mainIsRed = facts.mainRun?.conclusion === 'failure';
  if (facts.undo) return blockers;
  if (problem === MAIN_CI) {
    stop(!mainIsRed, 'CI is not red on main, so this needs measurements');
    return blockers;
  }
  stop(mainIsRed, 'CI is red on main');
  blockers.push(...evidenceGaps(facts));
  const notFixed = whyNotFixed(problem, evidence.before, evidence.after);
  stop(notFixed, `not fixed: ${notFixed}`);
  for (const worse of findWorse(evidence.before.pages, evidence.after.pages))
    blockers.push(`worse: ${worse}`);
  return blockers;
}
