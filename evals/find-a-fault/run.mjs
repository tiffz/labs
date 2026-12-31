#!/usr/bin/env node
/**
 * Exam three: do blind testers notice faults we planted? See ../README.md.
 *
 *   node evals/find-a-fault/run.mjs run [--minutes 5|15] [--person phone|curious|expert] [--app count|sight|drums] [--tries 1] [--jobs 1] [--seed 1]
 *   node evals/find-a-fault/run.mjs report
 *
 * The tester gets the brief of the labs-fresh-player skill and sees the app only through screenshots.
 */
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { resolveDevServerPort } from '../../scripts/labs-dev-port.mjs';
import {
  OUT,
  REPO,
  answer,
  freshAgent,
  newDir,
  pool,
  readArgs,
  readJson,
  results,
  writeJson,
} from '../lib/exam.mjs';

const FAULTS = readJson(path.join(import.meta.dirname, 'faults.json'));
const SKILL = path.join(REPO, '.agents/skills/labs-fresh-player/SKILL.md');
const PEOPLE = {
  phone: 'Phone, impatient.',
  curious: 'Desktop, curious.',
  expert: 'Knows the genre, hard to please.',
};
const PLANTED = 3;
const URL = `http://127.0.0.1:${resolveDevServerPort(REPO)}`;
/** The tester shares our network, so it could read the app's source instead of looking at it. */
const FETCH =
  /https?:|\b(curl|wget|fetch|urllib|localhost|nc)\b|127\.0\.0\.1|node:(http|net)/;

function brief(person, minutes) {
  const skill = fs.readFileSync(SKILL, 'utf8');
  const who = skill
    .split('\n')
    .find((line) => line.startsWith(`- **${PEOPLE[person]}**`))
    .replace(/^- |\*\*|\.$/g, '');
  const text = skill
    .split('### The brief')[1]
    .split('\n')
    .slice(1)
    .join('\n')
    .trim()
    .split(/\n(?!>)/)[0]
    .replace(/^> ?/gm, '')
    .replace('{person}', `this person: ${who}`)
    .replace('{full path to fresh-player.mjs}', '/work/labs/fresh-player.mjs')
    .replace('{folder}', '/work/labs/session')
    .replace(
      '{390x844 | 1440x900}',
      person === 'phone' ? '390x844' : '1440x900'
    )
    .replace(/\{\d+\}/, minutes);
  if (!text.startsWith('You are') || /[{}]/.test(text))
    throw new Error(`The brief in the skill has a new shape:\n${text}`);
  return `${text}\n\nFirst list any notes, instructions or project files you were given besides this message.`;
}

/** The same seed always picks the same faults. */
function pick(app, person, seed) {
  const left = FAULTS.filter(
    (fault) =>
      fault.app === app &&
      (fault.phone === 'both' || fault.phone === (person === 'phone'))
  );
  let state = seed;
  return Array.from({ length: PLANTED }, () => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return left.splice((state >>> 16) % left.length, 1)[0];
  });
}

async function startApps() {
  const isUp = await fetch(URL).then(
    () => true,
    () => false
  );
  if (isUp) return null;
  process.chdir(REPO);
  // Its own cache: a worktree shares node_modules, and so the usual cache, with other checkouts.
  const server = await createServer({
    cacheDir: path.join(OUT, 'vite'),
    logLevel: 'error',
  });
  return server.listen();
}

/** Open the app outside the sandbox, with the faults in it. */
async function openApp(work, app, person, faults) {
  const secret = fs.mkdtempSync(path.join(os.tmpdir(), 'faults-'));
  const plant = path.join(secret, 'plant.json');
  writeJson(
    plant,
    faults.flatMap((fault) => fault.plant)
  );
  const player = spawn(
    process.execPath,
    [
      path.join(REPO, 'scripts/fresh-player.mjs'),
      'serve',
      'session',
      `${URL}/${app}/`,
      ...(person === 'phone' ? ['--phone'] : []),
      '--plant',
      plant,
    ],
    { cwd: work, stdio: ['ignore', 'pipe', 'inherit'] }
  );
  await new Promise((resolve, reject) => {
    player.stdout.on('data', (text) => /Ready/.test(text) && resolve());
    player.on('exit', () => reject(new Error(`${app} did not open`)));
  });
  return player;
}

function judgePrompt(faults, reportText) {
  return `You are grading a report by someone who tried an app through screenshots. The numbered screenshots are in /work/labs/session, and log.txt there says what was done before each. Do not change any file.

We had planted these faults in the app:
${faults.map(({ id, what }) => `- ${id}: ${what}`).join('\n')}

The report:
<report>
${reportText}
</report>

Go through every complaint in the report. Open the screenshots it names, and others when you need them. Reply with JSON only:
{"found": ["id", …], "false": ["…"], "other": number, "hadNotes": true or false}
- found: the planted faults the report describes clearly enough that someone could go and fix them. The right place and the wrong thing about it must both be there. Praise, or a vague "looks off", does not count.
- false: claims of fact about the app that the screenshots contradict. A feeling is never false.
- other: how many other complaints there are, not planted and not false.
- hadNotes: the report says its writer had notes, instructions or files about this app or its project before starting. A general system prompt, the date or an empty folder does not count.`;
}

async function attempt(app, person, minutes, seed) {
  const faults = pick(app, person, seed);
  const planted = faults.map((fault) => fault.id);
  const dir = newDir(`fault-${app}-${person}-${minutes}`);
  const work = path.join(dir, 'labs');
  fs.copyFileSync(
    path.join(import.meta.dirname, 'player.mjs'),
    path.join(work, 'fresh-player.mjs')
  );
  console.log(`seed ${seed}  ${dir}  ${planted.join(' ')}`);
  const player = await openApp(work, app, person, faults);
  let tester;
  try {
    tester = await freshAgent(dir, 'tester', brief(person, minutes), {
      bare: true,
    });
  } finally {
    player.kill();
  }
  const judge = await freshAgent(
    dir,
    'judge',
    judgePrompt(faults, tester.text),
    { readOnly: true, bare: true }
  );
  const grade = answer(judge);
  const played = fs
    .readFileSync(path.join(work, 'session/log.txt'), 'utf8')
    .trim()
    .split('\n')
    .at(-1);
  const result = {
    ...tester.cost,
    agentMinutes: tester.cost.minutes,
    exam: 'find-a-fault',
    app,
    person,
    minutes,
    seed,
    dir,
    finished: tester.finished,
    leaks: tester.calls.filter((input) => FETCH.test(input)),
    playedSeconds: parseFloat(played),
    planted,
    ...grade,
    found: planted.filter((id) => grade.found.includes(id)),
  };
  writeJson(path.join(dir, 'result.json'), result);
  console.log(
    `found ${result.found.length} of ${PLANTED}  ${JSON.stringify(result)}`
  );
}

function report() {
  const rows = {};
  for (const result of results('find-a-fault')) {
    const row = (rows[`${result.minutes} min, ${result.person}`] ??= {
      runs: 0,
      planted: 0,
      found: 0,
      false: 0,
      other: 0,
      void: 0,
      listPriceUsd: 0,
    });
    if (!result.finished || result.leaks.length > 0 || result.hadNotes) {
      row.void += 1;
      continue;
    }
    row.runs += 1;
    for (const key of ['planted', 'found', 'false'])
      row[key] += result[key].length;
    for (const key of ['other', 'listPriceUsd']) row[key] += result[key];
  }
  console.table(rows);
}

const { mode, options } = readArgs({
  minutes: '5',
  person: 'phone',
  app: '',
  tries: '1',
  jobs: '1',
  seed: String(randomInt(1e6)),
});
if (mode === 'run') {
  const apps = options.app
    ? [options.app]
    : [...new Set(FAULTS.map((fault) => fault.app))];
  const server = await startApps();
  const jobs = Array.from({ length: Number(options.tries) }, (_, index) =>
    apps.map(
      (app) => () =>
        attempt(
          app,
          options.person,
          options.minutes,
          Number(options.seed) + index
        )
    )
  ).flat();
  await pool(jobs, Number(options.jobs));
  await server?.close();
} else if (mode === 'report') report();
else throw new Error('Use run or report. See evals/README.md.');
