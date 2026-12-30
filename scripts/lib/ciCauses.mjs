/**
 * Why CI failed: one record per cause in docs/ci-failures/, and whether each fix held.
 *
 * Why: causes used to live in issue comments and commit messages, so nobody could see that one pull
 * request's new test turned 23 other runs red in a day, or that a "fixed" failure had come back.
 * The process, and what each field is for: docs/CI_FAILURE_LOOP.md.
 *
 * Pure functions only; scripts/ci-causes.mjs talks to GitHub. Guard: src/shared/ciCauses.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRed } from './ciFailureSpecs.mjs';

export const CAUSES_DIR = 'docs/ci-failures';

/** `caught` means a branch broke something and CI said so. That is CI working, so it needs no whys. */
const KINDS = ['product', 'test', 'ci', 'provider', 'caught'];
const LEVELS = ['event', 'code', 'system'];
const BASES = ['measured', 'read', 'inferred'];

/** Fewer steps than this stops at what broke, before what let it break. */
const MIN_WHYS = 3;

/** A quiet week can be luck, so a fix has to outlast both a number of days and a number of runs. */
export const MIN_DAYS_TO_HOLD = 7;
export const MIN_RUNS_TO_HOLD = 20;

/** After this long without a repeat, the record has done its job. */
const RETIRE_AFTER_DAYS = 90;

/** This many causes of one class means fixing them one at a time is not working. */
const CLASS_LIMIT = 3;

const DAY_MS = 86_400_000;
const isText = (v) =>
  typeof v === 'string' && v.trim() !== '' && !v.includes('TODO');

const parse = (text, where) => {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${where} is not valid JSON: ${err.message}`, {
      cause: err,
    });
  }
};

/**
 * The records in this checkout, plus with `ref` (such as origin/main) any it lacks from that branch.
 * A checkout cut before someone recorded a cause would otherwise call that failure unexplained, and
 * its author would analyse it again. A record in this checkout wins: it may be mid-edit.
 */
export function loadCauses(root = '.', { ref } = {}) {
  const dir = join(root, CAUSES_DIR);
  const records = new Map();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    records.set(
      name.replace(/\.json$/, ''),
      parse(readFileSync(join(dir, name), 'utf8'), `${CAUSES_DIR}/${name}`)
    );
  }
  if (ref) {
    // Inside a git hook, an inherited GIT_DIR would win over `-C root`.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
    );
    const git = (...args) =>
      execFileSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    let paths;
    try {
      paths = git('ls-tree', '--name-only', ref, '--', `${CAUSES_DIR}/`)
        .split('\n')
        .filter((p) => p.endsWith('.json'));
    } catch (err) {
      throw new Error(
        `could not read the records on ${ref}: ${String(err.stderr || err.message).trim()}`,
        { cause: err }
      );
    }
    for (const path of paths) {
      const id = path.slice(CAUSES_DIR.length + 1).replace(/\.json$/, '');
      if (!records.has(id))
        records.set(id, parse(git('show', `${ref}:${path}`), `${ref}:${path}`));
    }
  }
  return [...records]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, record]) => ({ ...record, id }));
}

/** {@link loadCauses} with the records on origin/main, or this checkout's alone, said on stderr. */
export function loadKnownCauses(root = '.') {
  try {
    return loadCauses(root, { ref: 'origin/main' });
  } catch (err) {
    if (!err.message.startsWith('could not read the records')) throw err;
    console.error(
      `> ${err.message}\n> So only this checkout's records count. \`git fetch origin main\` fixes it.\n`
    );
    return loadCauses(root);
  }
}

/** Root cause classes, defined as bullets. A file name in the same doc must not pass as one. */
export function readKnownClasses(root = '.') {
  const doc = 'docs/CONTINUOUS_PROCESS_IMPROVEMENT.md';
  const bullets = readFileSync(join(root, doc), 'utf8').matchAll(/^- `([^`]+)`/gm);
  return new Set([...bullets].map(([, name]) => name));
}

/** Says that nobody looked. "The test does not check beat 2" is a finding, so only these forms count. */
const NOT_SEARCHED = new RegExp(
  [
    "(?:\\b(?:not|never|nobody)|n't)\\b(?: \\w+){0,2} (?:checked|looked|searched)\\b(?! by)",
    "(?:\\b(?:we|i)|^|[.;:,]) ?(?:did not|didn't) (?:\\w+ )?(?:check|look|search)\\b",
    '\\b(?:yet|still|left|remains?) to (?:be )?(?:check|look|search)(?:ed)?\\b|\\bto be (?:checked|searched)\\b|\\bunchecked\\b|\\btbd\\b',
  ].join('|'),
  'i'
);
/** With nothing found, the search is the whole answer. */
const saysNothing = (search) =>
  /^\W*(?:none|n\/?a|nothing)\b/i.test(search) || search.trim().split(/\s+/).length < 3;

/** Someone has to have looked: what for, and each place it turned up, fixed or with what is still wrong. */
function siblingProblems(siblings) {
  const { search, found } = siblings ?? {};
  if (!isText(search) || !Array.isArray(found))
    return ['`siblings`: needs `search`, what you looked for and where, and `found`, a list that may be empty'];
  const texts = [search, ...found.flatMap((f) => [f?.where, f?.issue])].filter(isText);
  const skipped =
    found.length === 0 && saysNothing(search) ? [search] : texts.map((t) => NOT_SEARCHED.exec(t)).find(Boolean);
  return [
    ...found
      .filter((f) => !isText(f?.where) || (f.fixed === true) === isText(f.issue))
      .map((f) => `\`siblings.found\`: ${JSON.stringify(f)} needs \`where\`, and \`"fixed": true\` or an \`issue\``),
    ...(skipped ? [`\`siblings\`: "${skipped[0]}" is not an answer. Look now, then write what you found`] : []),
  ];
}

/** Everything wrong with a record, in words its author can act on. Empty means it is complete. */
export function problemsWith(cause, { knownClasses, root = '.' }) {
  const problems = [];
  const need = (ok, message) => {
    if (!ok) problems.push(message);
  };
  need(isText(cause.title), '`title`: say what went wrong in one line');
  need(KINDS.includes(cause.kind), `\`kind\`: one of ${KINDS.join(', ')}`);
  need(
    Array.isArray(cause.runs) &&
      cause.runs.length > 0 &&
      cause.runs.every(Number.isInteger),
    '`runs`: the run ids you read'
  );
  if (cause.kind === 'caught') return problems;

  need(
    knownClasses.has(cause.class),
    '`class`: reuse a label from docs/CONTINUOUS_PROCESS_IMPROVEMENT.md, or add one there'
  );
  need(
    Array.isArray(cause.match) && cause.match.length > 0,
    '`match`: how to recognise this failure if it comes back'
  );
  for (const m of cause.match ?? []) {
    need(
      isText(m.test) && isText(m.error),
      '`match`: each entry needs `test` and `error`; a test can fail for two reasons'
    );
    try {
      new RegExp(m.error);
    } catch {
      problems.push(`\`match.error\` is not a valid pattern: ${m.error}`);
    }
  }

  need(
    Array.isArray(cause.workflows) && cause.workflows.length > 0,
    '`workflows`: names of the workflows it turns red'
  );
  need(
    cause.rate?.red > 0 && cause.rate?.of >= cause.rate?.red,
    '`rate`: how often it struck, as `red` of `of` runs; it sets how many clean runs prove the fix'
  );

  const fix = cause.fix ?? {};
  const prs = fix.prs ?? [];
  const chains = Object.entries(cause.whys ?? {});
  need(
    chains.length > 0,
    '`whys`: at least one question with its chain of answers'
  );
  for (const [question, steps] of chains) {
    need(
      isText(question) && question.endsWith('?'),
      `\`whys\`: "${question}" is not a question`
    );
    need(
      steps.length >= MIN_WHYS,
      `"${question}" stops after ${steps.length} answer(s); ask why at least ${MIN_WHYS} times`
    );
    for (const step of steps) {
      need(isText(step.because), `"${question}" has an empty answer`);
      need(
        LEVELS.includes(step.level),
        `"${step.because}": \`level\` is one of ${LEVELS.join(', ')}`
      );
      need(
        BASES.includes(step.basis),
        `"${step.because}": \`basis\` is one of ${BASES.join(', ')}`
      );
      need(
        step.basis === 'inferred' || isText(step.source),
        `"${step.because}": say where you ${step.basis === 'read' ? 'read' : 'measured'} it in \`source\``
      );
    }
    // An open record may stop where the trail went cold: it stays on the weekly list until it reaches the system.
    need(
      prs.length === 0 || steps.at(-1)?.level === 'system',
      `"${question}" must end at level "system": what let this happen, and would let the next one happen`
    );
  }
  need(
    cause.ruledOut === undefined ||
      (Array.isArray(cause.ruledOut) && cause.ruledOut.every(isText)),
    '`ruledOut`: a list of the ideas you tested and disproved'
  );
  problems.push(...siblingProblems(cause.siblings));
  need(
    isText(cause.wrongIf),
    '`wrongIf`: what you would see if this analysis were wrong'
  );

  need(
    Array.isArray(fix.prs) &&
      prs.every((p) => Number.isInteger(p) || p === 'this'),
    '`fix.prs`: pull request numbers, or "this" for the one that adds the record'
  );
  need(isText(fix.change), '`fix.change`: what changed, or what has to');
  need(
    ['case', 'class'].includes(fix.scope),
    '`fix.scope`: "class" if it stops every failure of this kind, else "case"'
  );
  if (prs.length > 0) {
    need(
      isText(fix.guard) || isText(fix.noGuard),
      '`fix.guard`: the file that fails if this comes back, or say why there is none in `fix.noGuard`'
    );
  }
  if (isText(fix.guard))
    need(
      existsSync(join(root, fix.guard)),
      `\`fix.guard\`: ${fix.guard} does not exist`
    );
  return problems;
}

/** The failures of a run no record explains. A run listed in a record was read by hand, so it is explained. */
export function explainRun(run, causes) {
  const listed = causes.filter((c) => c.runs.includes(run.databaseId));
  if (listed.length > 0) return { causes: listed, unexplained: [] };
  const matched = new Set();
  const unexplained = [];
  for (const failure of run.failures ?? []) {
    const hits = causes.filter((c) =>
      (c.match ?? []).some(
        (m) =>
          failure.test.includes(m.test) &&
          new RegExp(m.error).test(failure.error)
      )
    );
    if (hits.length === 0) unexplained.push(failure);
    for (const hit of hits) matched.add(hit);
  }
  return { causes: [...matched], unexplained };
}

/**
 * Where a cause stands. Worked out from the runs each time, never stored: a stored "fixed" stays
 * true after the failure comes back.
 *
 * @param {object} cause
 * @param {object} facts
 * @param {number | null} facts.fixedAt  when the last fix reached main, or null
 * @param {object[]} facts.runs          every finished run in the window, each with its `causes`
 * @param {number} facts.now
 * @param {number} [facts.since]         start of the window: days before it were not looked at
 */
export function stateOf(cause, { fixedAt, runs, now, since = -Infinity }) {
  if (cause.kind === 'caught') return { state: 'caught' };
  const mine = runs.filter((r) => r.causes?.includes(cause));
  if (fixedAt === null) return { state: 'open', seen: mine.length };
  const after = runs.filter((r) => Date.parse(r.createdAt) > fixedAt);
  const back = mine.filter((r) => Date.parse(r.createdAt) > fixedAt);
  if (back.length > 0)
    return {
      state: 'came back',
      seen: mine.length,
      back: back.map((r) => r.databaseId),
    };

  const workflows = new Set(cause.workflows);
  // Only a green run shows the failure stayed away. A red one may have died before the test ran, or
  // hidden a repeat in a log nobody could read.
  const clean = after.filter(
    (r) => workflows.has(r.workflowName) && r.conclusion === 'success'
  ).length;
  // A repeat before the window would not be seen, so those days cannot count as quiet.
  const days = Math.floor((now - Math.max(fixedAt, since)) / DAY_MS);
  const needed = runsToTrust(cause.rate);
  const held = days >= MIN_DAYS_TO_HOLD && clean >= needed;
  return {
    state: held ? 'held' : 'watching',
    seen: mine.length,
    clean,
    needed,
    days,
    retire: held && days >= RETIRE_AFTER_DAYS,
  };
}

/**
 * Clean runs needed before silence means something: a failure that hit 1 run in 10 stays away for
 * 20 runs by luck one time in eight. Three times the old gap leaves about 1 chance in 20.
 */
export function runsToTrust(rate) {
  return rate
    ? Math.max(MIN_RUNS_TO_HOLD, Math.ceil((3 * rate.of) / rate.red))
    : MIN_RUNS_TO_HOLD;
}

/** Classes with several causes and no fix aimed at the whole class. */
export function classesOwed(causes) {
  const groups = Map.groupBy(
    causes.filter((c) => c.kind !== 'caught'),
    (c) => c.class
  );
  return [...groups]
    .filter(
      ([, list]) =>
        list.length >= CLASS_LIMIT &&
        !list.some((c) => c.fix.scope === 'class' && c.fix.prs.length > 0)
    )
    .map(([name, list]) => ({ name, causes: list.map((c) => c.id) }));
}

/** Red runs per seven days, oldest first, split by whether the change under test was at fault. */
export function weeklyTrend(runs, now, weeks) {
  return Array.from({ length: weeks }, (_, i) => {
    const end = now - (weeks - 1 - i) * 7 * DAY_MS;
    const mine = runs.filter(
      (r) =>
        Date.parse(r.createdAt) > end - 7 * DAY_MS &&
        Date.parse(r.createdAt) <= end
    );
    const red = mine.filter(isRed);
    const unread = red.filter((r) => r.unreadable).length;
    const caught = red.filter(
      (r) =>
        !r.unreadable &&
        r.unexplained.length === 0 &&
        r.causes.length > 0 &&
        r.causes.every((c) => c.kind === 'caught')
    ).length;
    // Counted against stability until someone shows it was the change's own fault.
    const unexplained = red.filter(
      (r) => !r.unreadable && r.unexplained.length > 0
    ).length;
    return {
      end: new Date(end).toISOString().slice(0, 10),
      runs: mine.length,
      red: red.length,
      caught,
      unread,
      unexplained,
      notTheChange: red.length - caught - unread,
    };
  });
}
