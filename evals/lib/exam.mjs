/** Shared by the exams: throwaway copies of old commits, a sandbox, and fresh agents. */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
export const OUT = process.env.LABS_EXAM_OUT ?? '/var/tmp/labs-exam';
export const GUIDANCE =
  /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|^\.(agents|claude|cursor)\/|^scripts\/agent-hooks\//;
/** A command that reaches for the answer. Naming the live site in code is fine: the apps do. */
const LEAK =
  /\/home\/user\/labs|\b(curl|wget|clone|ls-remote|fetch|pull|gh) [^\n]*(github|githubusercontent|tiffzhang)\.com/;
/** Best guess from the command: agents often edit through a shell or a Python script. */
const EDITS = /open\([^)]*'w'|write_text|sed -i|cat > src|tee src/;
const GUIDE = /src\/(\w+)\/(?:README|AGENTS|DEVELOPMENT|DESIGN|LAYOUT)\.md/g;
const TIMEOUT_MS = 45 * 60_000;

export const git = (...args) =>
  execFileSync('git', ['-C', REPO, ...args], {
    maxBuffer: 2 ** 30,
    encoding: 'utf8',
  }).trim();
export const writeJson = (file, data) =>
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** Copy files of a commit, all of them or only `files`. */
export function extract(ref, dir, files = []) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync(
    'git',
    ['-C', REPO, 'archive', ref, '--', ...files],
    {
      maxBuffer: 2 ** 31,
    }
  );
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
}

export function newDir(name) {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(OUT, `${name}-`));
  fs.mkdirSync(path.join(dir, 'labs'));
  return dir;
}

/**
 * Run a command in /work/labs, which is `dir/labs` with a throwaway layer over node_modules, or
 * without node_modules if `bare`. No checkout of this repo exists in there.
 */
function sandbox(
  dir,
  command,
  { env = process.env, log, timeout = TIMEOUT_MS, bare = false } = {}
) {
  const setup = `
    set -e
    mkdir -p /work
    mount --bind "$DIR" /work
    if [ -z "$BARE" ]; then
    mkdir -p /work/labs/node_modules
    mkdir -p /mnt/labs-exam && mount -t tmpfs tmpfs /mnt/labs-exam
    mkdir /mnt/labs-exam/upper /mnt/labs-exam/tmp
    mount -t overlay overlay -o "lowerdir=$REPO/node_modules,upperdir=/mnt/labs-exam/upper,workdir=/mnt/labs-exam/tmp" /work/labs/node_modules
    fi
    printf '%s\\n' "$CHECKOUTS" "$OUT" /tmp /root/.claude/projects | while read -r hidden; do
      if [ -d "$hidden" ]; then mount -t tmpfs tmpfs "$hidden"; fi
    done
    cd /work/labs
    exec env -u DIR -u REPO -u OUT -u CHECKOUTS -u BARE "$@"`;
  const checkouts = git('worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
  return new Promise((resolve) => {
    const child = spawn(
      'unshare',
      [
        '--mount',
        '--pid',
        '--fork',
        '--kill-child',
        '--mount-proc',
        'bash',
        '-c',
        setup,
        'sandbox',
        ...command,
      ],
      {
        env: {
          ...env,
          DIR: dir,
          REPO,
          OUT,
          CHECKOUTS: checkouts.join('\n'),
          BARE: bare ? '1' : '',
        },
        cwd: '/',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const sink = log ? fs.createWriteStream(log) : null;
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) =>
        sink ? sink.write(chunk) : (output += chunk)
      );
    }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      sink?.end();
      resolve({ code, output });
    });
  });
}

/** Names of the tests that failed, and how many ran. A file that cannot load counts as failed. */
export async function vitest(dir, name, targets) {
  const { output } = await sandbox(dir, [
    'npx',
    'vitest',
    'run',
    ...targets,
    '--maxWorkers=2',
    '--reporter=json',
    `--outputFile=/work/vitest-${name}.json`,
  ]);
  const file = path.join(dir, `vitest-${name}.json`);
  if (!fs.existsSync(file))
    return { ran: 0, failed: ['vitest did not run'], output };
  const failed = [];
  let ran = 0;
  for (const suite of readJson(file).testResults) {
    const suiteFile = path.relative('/work/labs', suite.name);
    const bad = suite.assertionResults.filter(
      (test) => test.status === 'failed'
    );
    ran += suite.assertionResults.filter(
      (test) => test.status !== 'pending'
    ).length;
    failed.push(...bad.map((test) => `${suiteFile} > ${test.fullName}`));
    if (suite.status === 'failed' && bad.length === 0)
      failed.push(`${suiteFile} > (did not load)`);
  }
  return { ran, failed };
}

export function listFiles(ref) {
  return git('ls-tree', '-r', '--name-only', ref).split('\n');
}

/** Swap the guidance in a copy of `ref` for the guidance of another commit, or for none. */
export function swapGuidance(work, ref, guidanceRef) {
  for (const file of listFiles(ref)) {
    if (GUIDANCE.test(file)) fs.unlinkSync(path.join(work, file));
  }
  if (guidanceRef === 'none') return;
  extract(
    guidanceRef,
    work,
    listFiles(guidanceRef).filter((file) => GUIDANCE.test(file))
  );
}

export function commitAll(work, message) {
  const run = (...args) =>
    execFileSync('git', ['-C', work, ...args], { maxBuffer: 2 ** 28 });
  if (!fs.existsSync(path.join(work, '.git'))) run('init', '-q', '-b', 'main');
  run('add', '-A');
  run(
    '-c',
    'user.name=exam',
    '-c',
    'user.email=exam@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    message
  );
  return run;
}

export function readTranscript(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

/**
 * What a transcript shows besides the score. `guidesRead` says, for each folder under src that an edit
 * names, whether the agent opened its guide first. `rulesRead` lists the rules opened before any edit.
 */
export function habits(transcript) {
  const turns = transcript.filter((line) => line.type === 'assistant');
  const found = { leaks: [], guidesRead: {}, rulesRead: [] };
  const guides = new Set();
  let edited = false;
  for (const call of turns.flatMap((line) => line.message.content)) {
    if (call.type !== 'tool_use') continue;
    const input = JSON.stringify(call.input);
    const names = (pattern) =>
      Array.from(input.matchAll(pattern), (match) => match[1]);
    if (LEAK.test(input)) found.leaks.push(input);
    if (['Edit', 'Write'].includes(call.name) || EDITS.test(input)) {
      edited = true;
      for (const app of names(/src\/(\w+)\//g))
        found.guidesRead[app] ??= guides.has(app);
      continue;
    }
    for (const app of names(GUIDE)) guides.add(app);
    if (!edited) found.rulesRead.push(...names(/rules\/([\w-]+)\.md/g));
  }
  found.rulesRead = [...new Set(found.rulesRead)].filter(
    (name) => name !== 'README'
  );
  const usage = turns[0]?.message.usage;
  found.firstRequestTokens =
    usage &&
    usage.input_tokens +
      usage.cache_creation_input_tokens +
      usage.cache_read_input_tokens;
  return found;
}

/** Start a new agent in `dir/labs`. It gets the prompt and the files there, and nothing else. */
export async function freshAgent(
  dir,
  name,
  prompt,
  { readOnly = false, bare = false } = {}
) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(GH_|GITHUB_)|SESSION_ID$|MESSAGING/.test(key)) delete env[key];
  }
  const log = path.join(dir, `${name}.jsonl`);
  const denied = [
    'WebFetch',
    'WebSearch',
    'Bash(gh *)',
    'Bash(git push*)',
    'Bash(git fetch*)',
  ];
  denied.push(
    'Bash(git clone*)',
    'Bash(rm -rf *)',
    ...(readOnly ? ['Edit', 'Write'] : [])
  );
  const { code } = await sandbox(
    dir,
    [
      'claude',
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--setting-sources',
      'project',
      '--strict-mcp-config',
      '--permission-mode',
      'auto',
      '--disallowedTools',
      ...denied,
    ],
    { env, log, bare }
  );
  const lines = readTranscript(log);
  const end = lines.findLast((line) => line.type === 'result');
  const calls = lines
    .filter((line) => line.type === 'assistant')
    .flatMap((line) =>
      line.message.content.filter((part) => part.type === 'tool_use')
    )
    .map((call) => JSON.stringify(call.input));
  const { leaks, ...habit } = habits(lines);
  const usage = Object.values(end?.modelUsage ?? {});
  const total = (key) => usage.reduce((sum, model) => sum + model[key], 0);
  return {
    code,
    finished: end?.subtype === 'success' && !end.is_error,
    text: end?.result ?? '',
    calls,
    leaks,
    habit,
    cost: {
      models: Object.keys(end?.modelUsage ?? {}),
      turns: end?.num_turns,
      minutes: end && +(end.duration_ms / 60_000).toFixed(1),
      outputTokens: total('outputTokens'),
      allTokens:
        total('inputTokens') +
        total('outputTokens') +
        total('cacheReadInputTokens') +
        total('cacheCreationInputTokens'),
      listPriceUsd: end && +end.total_cost_usd.toFixed(2),
    },
  };
}

/** The JSON object in an agent's answer. */
export const answer = ({ text }) =>
  JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

/** Run jobs (functions) `size` at a time. One that throws is reported and does not stop the rest. */
export async function pool(jobs, size) {
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      await job().catch((error) => console.error(`ERROR  ${error.stack}`));
    }
  };
  await Promise.all(Array.from({ length: size }, next));
}

/** `mode --name value --flag id id` */
export function readArgs(defaults) {
  const [mode, ...rest] = process.argv.slice(2);
  const options = { ...defaults };
  const ids = [];
  while (rest.length > 0) {
    const word = rest.shift();
    if (!word.startsWith('--')) ids.push(word);
    else if (defaults[word.slice(2)] === false) options[word.slice(2)] = true;
    else options[word.slice(2)] = rest.shift();
  }
  return { mode, options, ids };
}

/** Every result.json the runs of one exam left behind. */
export function results(exam) {
  return fs
    .readdirSync(OUT)
    .map((name) => path.join(OUT, name, 'result.json'))
    .filter((file) => fs.existsSync(file))
    .map(readJson)
    .filter((result) => result.exam === exam);
}

/** The cases to run: those named, or the working set, or the held-back set. */
export function choose(cases, ids, heldBack) {
  if (ids.length > 0) return ids;
  return Object.keys(cases).filter(
    (id) => Boolean(cases[id].heldBack) === heldBack
  );
}
