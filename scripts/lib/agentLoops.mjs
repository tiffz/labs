/**
 * The rules for agents that run without anyone watching (docs/AGENT_LOOPS.md). Pure functions, so
 * src/shared/agentLoops.test.ts can check them. The command line is scripts/agent-loops.mjs.
 */
const DAY = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 28;
/** Reverted merges in the window that stop a loop. */
const MAX_REVERTS = 2;
/** Pull requests thrown away in a row that say the work is unwanted. */
const MAX_UNWANTED = 3;
const MAX_OPEN_PULLS = 2;

/** The repo is public: a stranger can comment on a log issue, or open a pull request from a fork. */
const TRUSTED = new Set(['tiffz', 'claude[bot]']);
export const isTrusted = (item) => TRUSTED.has(item.user?.login);

const daysSince = (date, now) => (now - Date.parse(date)) / DAY;

/** The data line at the end of a trusted log comment, or null. Prose is never read. */
export function readEntry(comment, marker) {
  if (!isTrusted(comment)) return null;
  const found = new RegExp(`<!-- ${marker} (\\{.*\\}) -->\\s*$`).exec(comment.body ?? '');
  if (!found) return null;
  try {
    return { ...JSON.parse(found[1]), at: comment.created_at };
  } catch {
    return null;
  }
}

/** Signs of life for one loop: only things that needed write access to GitHub. */
export function signsOfLife(loop, { pulls, comments }) {
  const own = pulls.filter(
    (pull) => pull.head.ref.startsWith(loop.branch) && pull.head.repo?.full_name === pull.base.repo.full_name,
  );
  const marker = loop.marker ?? 'loop';
  const entries = comments
    .map((comment) => readEntry(comment, marker))
    .filter((entry) => entry && (loop.marker || entry.id === loop.id));
  return { own, entries };
}

/**
 * Judges a loop by what it left on GitHub, never by whether its run "succeeded": the audit fixer
 * reported success every day while each push was refused.
 *
 * @returns {{ id: string, state: 'off' | 'ok' | 'broken' | 'stop', why: string[], counts: object }}
 */
export function judgeLoop(loop, facts, now) {
  const { own, entries } = signsOfLife(loop, facts);
  const recent = own.filter((pull) => daysSince(pull.created_at, now) <= WINDOW_DAYS);
  const merged = recent.filter((pull) => pull.merged_at);
  const reverted = merged.filter((pull) => facts.revertedShas.has(pull.merge_commit_sha));
  const open = own.filter((pull) => pull.state === 'open');
  const closed = own
    .filter((pull) => pull.state === 'closed')
    .sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at));
  const counts = { opened: recent.length, merged: merged.length, reverted: reverted.length, open: open.length };
  if (!loop.on) return { id: loop.id, state: 'off', why: [], counts };

  const stop = [];
  if (reverted.length >= MAX_REVERTS) stop.push(`${reverted.length} of its ${merged.length} merges were undone in ${WINDOW_DAYS} days`);
  const latest = closed.slice(0, MAX_UNWANTED);
  if (latest.length === MAX_UNWANTED && latest.every((pull) => !pull.merged_at)) {
    stop.push(`its last ${MAX_UNWANTED} closed pull requests were thrown away`);
  }
  if (open.length > MAX_OPEN_PULLS) stop.push(`${open.length} of its pull requests are waiting (limit ${MAX_OPEN_PULLS})`);
  if (stop.length) return { id: loop.id, state: 'stop', why: stop, counts };

  const dates = [loop.watchFrom, ...own.map((pull) => pull.created_at), ...entries.map((entry) => entry.at)];
  const quiet = Math.floor(daysSince(new Date(Math.max(...dates.map((date) => Date.parse(date)))), now));
  if (quiet > loop.maxQuietDays) {
    const why = `nothing on GitHub from it for ${quiet} days (limit ${loop.maxQuietDays}): no pull request and no log line`;
    return { id: loop.id, state: 'broken', why: [why], counts };
  }
  return { id: loop.id, state: 'ok', why: [], counts };
}

/** `--usage` as a percent. NaN, which stops the run, for nothing, a blank, a minus or a share such as 0.85. */
export function readUsage(text) {
  const percent = /^\d+(\.\d+)?$/.test(text ?? '') ? Number(text) : NaN;
  return percent > 0 && percent < 1 ? NaN : percent;
}

/** Why this loop may not start a run now. Empty means go. */
export function whyNotStart({ loop, switchState, health, usagePercent, maxUsage }) {
  if (!loop) return ['it is not in docs/agent-loops.json'];
  const why = [];
  if (!loop.on) why.push('it is off in docs/agent-loops.json');
  if (switchState !== 'open') why.push('the agent-loops issue is closed, which switches every loop off');
  if (health?.state === 'stop') why.push(...health.why);
  // A missing number is not a low number.
  if (!Number.isFinite(usagePercent)) why.push('the weekly plan usage is unknown: pass --usage as a percent, such as 42');
  else if (usagePercent >= maxUsage) why.push(`the week's plan usage is ${usagePercent}% (limit ${maxUsage}%), and the rest is Tiff's`);
  return why;
}

/** Why no new product proposal may be filed now. Closed as completed = yes, as not planned = no. */
export function whyNotPropose(issues, limits, now) {
  const trusted = issues.filter(isTrusted);
  const why = [];
  const open = trusted.filter((issue) => issue.state === 'open');
  if (open.length >= limits.maxOpen) why.push(`${open.length} proposals already wait for Tiff`);
  const newest = Math.max(...trusted.map((issue) => Date.parse(issue.created_at)));
  if (trusted.length && (now - newest) / DAY < limits.minDaysApart) {
    why.push(`the last proposal is under ${limits.minDaysApart} days old`);
  }
  const decided = trusted
    .filter((issue) => issue.state === 'closed')
    .sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at))
    .slice(0, limits.pauseAfterNos);
  if (
    decided.length === limits.pauseAfterNos &&
    decided.every((issue) => issue.state_reason === 'not_planned') &&
    daysSince(decided[0].closed_at, now) < limits.pauseDays
  ) {
    why.push(`Tiff said no to the last ${limits.pauseAfterNos}: wait ${limits.pauseDays} days`);
  }
  return why;
}

/** The commits that `git revert` says it undid, from commit messages on main. */
export const revertedIn = (messages) =>
  new Set(messages.flatMap((text) => [...text.matchAll(/This reverts commit ([0-9a-f]{40})/g)].map(([, sha]) => sha)));

export function formatReport(results, loops) {
  const job = new Map(loops.map((loop) => [loop.id, loop.job]));
  return [
    '# Agent loops',
    '',
    `| Loop | State | Opened | Merged | Undone | Waiting | (last ${WINDOW_DAYS} days) |`,
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...results.map(
      ({ id, state, counts: c }) =>
        `| ${id} | ${state} | ${c.opened} | ${c.merged} | ${c.reverted} | ${c.open} | ${job.get(id)} |`,
    ),
    '',
    ...results.flatMap(({ id, state, why }) => why.map((line) => `- **${id}** (${state}): ${line}.`)),
  ].join('\n');
}
