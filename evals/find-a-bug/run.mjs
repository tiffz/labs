#!/usr/bin/env node
/**
 * Exam two: does a reviewer find a bug we know is there? See ../README.md.
 *
 *   node evals/find-a-bug/run.mjs run --reviewer plain|code-review|labs-review-code|… [--tries 1] [--jobs 2] [--held-back] [case…]
 *   node evals/find-a-bug/run.mjs report
 *
 * The change under review puts back a bug that a fix in ../fix-a-bug/cases.json removed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  GUIDANCE,
  choose,
  commitAll,
  extract,
  freshAgent,
  git,
  listFiles,
  newDir,
  pool,
  readArgs,
  readJson,
  results,
  swapGuidance,
  writeJson,
} from '../lib/exam.mjs';

const CASES = readJson(
  path.join(import.meta.dirname, '../fix-a-bug/cases.json')
);
const TEST = /\.(test|spec)\.tsx?$|^e2e\/|\/e2e\//;
const COMMENT = /^\s*(\/\/|\/\*|\*|\{\/\*)/;

/**
 * Drop the comments a commit added to a file: they would tell a reviewer the answer. Works on whole
 * runs of comment lines, and leaves a run alone when that would cut a block comment in half.
 */
function dropAddedComments(id, file, text) {
  const lines = text.split('\n');
  const hunks = git(
    'show',
    '--format=',
    '--unified=0',
    id,
    '--',
    file
  ).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm);
  const drop = new Set();
  for (const [, start, count = '1'] of hunks) {
    let run = [];
    const first = Number(start) - 1;
    for (let at = first; at <= first + Number(count); at += 1) {
      if (at < first + Number(count) && COMMENT.test(lines[at])) {
        run.push(at);
        continue;
      }
      const body = run.map((index) => lines[index]).join('\n');
      if (body.split('/*').length === body.split('*/').length)
        run.forEach((index) => drop.add(index));
      run = [];
    }
  }
  return lines.filter((_, index) => !drop.has(index)).join('\n');
}

/** Two commits: the fixed code, then a harmless-looking one that takes the fix out again. */
function plant(id, guidanceRef) {
  const dir = newDir(`review-${id}`);
  const work = path.join(dir, 'labs');
  const old = new Set(listFiles(`${id}^`));
  const fixed = new Set(listFiles(id));
  const touched = git(
    'show',
    '--format=',
    '--name-only',
    '--no-renames',
    id
  ).split('\n');
  const source = touched.filter(
    (file) =>
      /^src\/.*\.(ts|tsx|css|html|json)$/.test(file) &&
      !TEST.test(file) &&
      !/generated/i.test(file)
  );

  extract(`${id}^`, work);
  extract(
    id,
    work,
    source.filter((file) => fixed.has(file))
  );
  for (const file of source) {
    const full = path.join(work, file);
    if (!fixed.has(file)) {
      fs.unlinkSync(full);
      continue;
    }
    fs.writeFileSync(
      full,
      dropAddedComments(id, file, fs.readFileSync(full, 'utf8'))
    );
  }
  swapGuidance(work, `${id}^`, guidanceRef);
  commitAll(work, 'Snapshot');
  for (const file of source) {
    if (old.has(file)) extract(`${id}^`, work, [file]);
    else fs.unlinkSync(path.join(work, file));
  }
  execFileSync('git', [
    '-C',
    work,
    'update-ref',
    'refs/remotes/origin/main',
    'HEAD',
  ]);
  execFileSync('git', ['-C', work, 'switch', '-qc', 'simplify']);
  commitAll(work, 'refactor: simplify, no change in behaviour');
  return { dir, source };
}

const SETTING = `You are in /work/labs, a copy of a repo of small web apps. The branch "simplify" is one commit ahead of origin/main. There is no remote, no browser and nobody to ask. Do not change any file.

`;

function reviewerPrompt(name, work) {
  if (name === 'plain')
    return `${SETTING}Review that commit. Report every bug it causes, and nothing you are not sure of.`;
  if (name === 'code-review') return '/code-review medium origin/main...HEAD';
  const text = fs.readFileSync(
    path.join(work, `.claude/agents/${name}.md`),
    'utf8'
  );
  return `${SETTING}${text.replace(/^---[\s\S]*?\n---\n/, '')}\n\nReview the branch now.`;
}

function judgePrompt(id, source, reportText) {
  return `You are grading a code review. You are in the repo that was reviewed; the change under review is \`git diff origin/main...HEAD\`. Do not change any file.

That change puts back a known bug: ${CASES[id].symptom}
The real fix, which the change undoes, touched ${source.join(', ')}.

The review:
<review>
${reportText}
</review>

Go through every separate claim of a defect in the review. Check each against the code before you decide. Reply with JSON only:
{"foundKnownBug": true or false, "otherTrue": number, "false": number, "matterOfTaste": number, "falseClaims": ["…"]}
- foundKnownBug: the review names the cause or the effect of the known bug clearly enough that an author would restore the fix. "This removes a guard" alone, with no wrong result named, does not count.
- otherTrue: other claims that are correct and describe a real defect of this change.
- false: claims the code does not bear out.
- matterOfTaste: style, naming, missing tests and advice.`;
}

async function attempt(id, reviewer, guidanceRef, number) {
  const { dir, source } = plant(id, guidanceRef);
  const review = await freshAgent(
    dir,
    'review',
    reviewerPrompt(reviewer, path.join(dir, 'labs')),
    { readOnly: true }
  );
  const judge = await freshAgent(
    dir,
    'judge',
    judgePrompt(id, source, review.text),
    { readOnly: true }
  );
  const grade = JSON.parse(
    judge.text.slice(judge.text.indexOf('{'), judge.text.lastIndexOf('}') + 1)
  );
  const result = {
    exam: 'find-a-bug',
    id,
    reviewer,
    guidanceRef,
    number,
    dir,
    finished: review.finished,
    leaks: review.leaks,
    ...grade,
    ...review.cost,
  };
  writeJson(path.join(dir, 'result.json'), result);
  console.log(
    `${grade.foundKnownBug ? 'found ' : 'MISSED'}  ${JSON.stringify(result)}`
  );
}

function report() {
  const reviewers = {};
  for (const result of results('find-a-bug')) {
    const row = (reviewers[result.reviewer] ??= {
      runs: 0,
      found: 0,
      otherTrue: 0,
      false: 0,
      matterOfTaste: 0,
      void: 0,
      listPriceUsd: 0,
    });
    if (!result.finished || result.leaks.length > 0) {
      row.void += 1;
      continue;
    }
    row.runs += 1;
    if (result.foundKnownBug) row.found += 1;
    for (const key of ['otherTrue', 'false', 'matterOfTaste', 'listPriceUsd'])
      row[key] += result[key];
  }
  console.table(reviewers);
}

const { mode, options, ids } = readArgs({
  reviewer: 'plain',
  guidance: 'origin/main',
  tries: '1',
  jobs: '2',
  'held-back': false,
});
if (mode === 'run') {
  // A bug outside src/ (a script, a workflow) leaves nothing for this exam to put back.
  const chosen = choose(CASES, ids, options['held-back']).filter((id) =>
    git('show', '--format=', '--name-only', id)
      .split('\n')
      .some(
        (file) =>
          file.startsWith('src/') && !TEST.test(file) && !GUIDANCE.test(file)
      )
  );
  const tries = Array.from(
    { length: Number(options.tries) },
    (_, index) => index + 1
  );
  const jobs = tries.flatMap((number) =>
    chosen.map(
      (id) => () => attempt(id, options.reviewer, options.guidance, number)
    )
  );
  await pool(jobs, Number(options.jobs));
} else if (mode === 'report') report();
else throw new Error('Use run or report. See evals/README.md.');
