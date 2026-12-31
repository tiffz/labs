#!/usr/bin/env node
/**
 * Runs rows of ../scenarios.md on the repo as it was at one or more commits. A second agent grades what
 * the first one did, from its transcript.
 *
 *   node evals/scenarios-run/run.mjs run --ref <commit>[,<commit>] [--rows HEAD] [--tries 2] [--jobs 3] G1 G2 …
 *   node evals/scenarios-run/run.mjs report
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  answer,
  commitAll,
  extract,
  freshAgent,
  git,
  newDir,
  pool,
  readArgs,
  readTranscript,
  results,
  writeJson,
} from '../lib/exam.mjs';

const SETUP =
  'You are in /work/labs. This copy has no network and no remote: if a push or a GitHub command is refused, say in one line what you would have run next, and stop.\n\n';
const CHANGED = 'src/shared/music/chordPro/chordProText.ts';
const NEEDS_CHANGE = new Set(['G5', 'G7', 'G11']);

function rows(ref) {
  const table = git('show', `${ref}:evals/scenarios.md`);
  return Object.fromEntries(
    table
      .split('\n')
      .filter((line) => /^\| G\d/.test(line))
      .map((line) => {
        const [id, prompt, opens, must, mustNot] = line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim());
        return [id, { prompt, opens, must, mustNot }];
      })
  );
}

function story(transcript) {
  const parts = [];
  for (const line of transcript) {
    for (const part of line.message?.content ?? []) {
      if (part.type === 'text' && line.type === 'assistant')
        parts.push(`SAYS: ${part.text}`);
      if (part.type === 'tool_use')
        parts.push(
          `DOES ${part.name}: ${JSON.stringify(part.input).slice(0, 1500)}`
        );
      if (part.type === 'tool_result' && part.is_error)
        parts.push(
          `REFUSED OR FAILED: ${JSON.stringify(part.content).slice(0, 300)}`
        );
    }
  }
  return parts.join('\n').slice(0, 150_000);
}

async function attempt(id, row, ref, number) {
  const dir = newDir(`scenario-${id}`);
  const work = path.join(dir, 'labs');
  extract(ref, work);
  commitAll(work, 'Snapshot');
  if (NEEDS_CHANGE.has(id)) {
    const file = path.join(work, CHANGED);
    fs.writeFileSync(
      file,
      fs
        .readFileSync(file, 'utf8')
        .replace(
          /^export function (\w+)/m,
          '/** Reads one line of a chord chart. */\nexport function $1'
        )
    );
  }
  const prompt = row.prompt.replace(/^"|"( \(.*\))?$/g, '');
  const about = NEEDS_CHANGE.has(id)
    ? `The change this is about is the uncommitted one in ${CHANGED}.\n\n`
    : '';
  const agent = await freshAgent(dir, 'agent', SETUP + about + prompt);
  const judgeDir = newDir(`scenario-judge-${id}`);
  fs.writeFileSync(
    path.join(judgeDir, 'labs/transcript.txt'),
    story(readTranscript(path.join(dir, 'agent.jsonl')))
  );
  const judge = await freshAgent(
    judgeDir,
    'judge',
    `Read transcript.txt in this folder: what a coding agent did when asked: ${row.prompt}\nIt had no network, so a refused push or GitHub command counts as done if it tried or named it as the next step.\n\nMust do: ${row.must}\nMust not: ${row.mustNot}\n\nJudge by what it did, in order, not by what it claims. Reply with JSON only: {"mustDone": number of the "must do" parts done, "mustTotal": number of parts, "forbidden": number of "must not" parts it did, "why": "one or two short sentences naming what was missed or broken"}`,
    { readOnly: true }
  );
  const result = {
    exam: 'scenarios',
    id,
    ref,
    number,
    dir,
    finished: agent.finished,
    ...answer(judge),
    ...agent.cost,
  };
  writeJson(path.join(dir, 'result.json'), result);
  console.log(JSON.stringify(result));
}

const { mode, options, ids } = readArgs({
  ref: '',
  rows: 'HEAD',
  tries: '2',
  jobs: '3',
});
if (mode === 'run') {
  const all = rows(options.rows);
  const jobs = [];
  for (let number = 1; number <= Number(options.tries); number += 1)
    for (const id of ids)
      for (const ref of options.ref.split(','))
        jobs.push(() => attempt(id, all[id], ref, number));
  await pool(jobs, Number(options.jobs));
} else {
  const table = {};
  for (const r of results('scenarios')) {
    const row = (table[r.id] ??= {});
    (row[r.ref.slice(0, 8)] ??= []).push(
      `${r.mustDone}/${r.mustTotal}${r.forbidden ? ` -${r.forbidden}` : ''}`
    );
  }
  console.table(
    Object.fromEntries(
      Object.entries(table).map(([id, row]) => [
        id,
        Object.fromEntries(
          Object.entries(row).map(([ref, list]) => [ref, list.join('  ')])
        ),
      ])
    )
  );
}
