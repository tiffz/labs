import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * Which CI runs reach which Playwright tests.
 *
 * Until 2026-12 the full smoke matched `e2e/smoke/*.spec.ts` only. The 16 specs under
 * `src/<app>/e2e/` ran on their own app's PRs and nowhere else: not on a Dependabot PR, not on a
 * `src/shared/**` change, not nightly. Six root-level `e2e/*.spec.ts` files ran in no CI job at all.
 * A dependency bump that broke one of those apps merged green.
 *
 * `check-e2e-reach.mjs` asks Playwright for every test it discovers, reads the commands the CI
 * workflows actually run, and fails when a test is not selected by them. This module is the pure
 * part, so `src/shared/e2eReach.test.ts` can exercise it on fixtures.
 */

/**
 * The runs that must reach every test. Each one runs on the changes most likely to break an
 * arbitrary test: a dependency bump, a `src/shared/**` change, a workflow edit, and every night.
 */
export const CI_LANES = [
  {
    name: 'CI full mode (Dependabot, src/shared, workflows, package.json)',
    workflow: '.github/workflows/ci.yml',
    job: 'e2e-legs',
    stepIf: /e2e_mode == 'full'/,
  },
  {
    name: 'nightly',
    workflow: '.github/workflows/nightly-portfolio-audit.yml',
    job: 'playwright-cold',
  },
];

/**
 * Tests a lane may leave out, by tag, with the reason. Each still has to be reached by every other
 * lane. A tag, not a file list, because the property belongs to the test: a spec file can hold one
 * soak test beside ordinary ones, and those ordinary ones must still run.
 */
export const LANE_EXEMPT_TAGS = {
  'CI full mode (Dependabot, src/shared, workflows, package.json)': {
    '@soak':
      'heap soaks and giant-asset loads take minutes each and need a quiet machine; they run nightly in test:e2e:soak (docs/CI_PATH_SCOPING.md)',
    '@flaky': 'quarantined for up to a week; the nightly still runs them and tracks them in an issue (e2eQuarantine.mjs)',
  },
};

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.claude',
  '.cursor',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
]);

/** Every `*.spec.ts` in the repo, repo-relative with forward slashes, sorted. */
export function listSpecFilesOnDisk(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.name.endsWith('.spec.ts')) {
        out.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  return out.sort();
}

/**
 * The steps of one job in a workflow file, as `{ name, if, run }`. Line-based on purpose: the repo
 * has no YAML parser dependency, and these files are hand-written with one step per `- name:` (or
 * `- uses:`) at a fixed indent. Returns `null` when the job is missing, so a renamed job fails
 * loudly instead of reading as a lane that runs nothing.
 */
export function workflowJobSteps(yamlText, job) {
  const lines = yamlText.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^ {2}${job}:\\s*$`).test(l));
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}[\w-]+:\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const body = lines.slice(start + 1, end);
  const stepIndent = body.find((l) => /^\s*- (name|uses|run):/.test(l))?.match(/^(\s*)-/)?.[1].length;
  if (stepIndent === undefined) return [];

  const steps = [];
  let current = null;
  for (let i = 0; i < body.length; i += 1) {
    const line = body[i];
    if (new RegExp(`^ {${stepIndent}}- `).test(line)) {
      current = { name: '', if: '', run: '' };
      steps.push(current);
    }
    if (!current) continue;
    const field = line.replace(new RegExp(`^ {${stepIndent}}- `), ' '.repeat(stepIndent + 2));
    const m = field.match(new RegExp(`^ {${stepIndent + 2}}(name|if|run):\\s?(.*)$`));
    if (!m) continue;
    const [, key, value] = m;
    if (key === 'run' && /^[|>]-?\s*$/.test(value)) {
      const block = [];
      for (let j = i + 1; j < body.length; j += 1) {
        const next = body[j];
        if (next.trim() !== '' && next.search(/\S/) <= stepIndent + 2) break;
        block.push(next.trim());
      }
      current.run = block.join('\n');
    } else {
      current[key] = value.trim().replace(/^'(.*)'$/, '$1');
    }
  }
  return steps;
}

/**
 * Split shell text into commands, and each command into words, the way `sh` does: commands end at
 * a newline, `;` or `&&` outside quotes, and quotes group words. An unmatched quote throws rather
 * than guessing, since a guess could hide a lane.
 */
export function shellCommands(text) {
  const commands = [];
  let words = [];
  let word = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\n' || c === ';') {
      endCommand();
      i += 1;
    } else if (c === '&' && text[i + 1] === '&') {
      endCommand();
      i += 2;
    } else if (/\s/.test(c)) {
      endWord();
      i += 1;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      if (close === -1) throw new Error(`unmatched ' in: ${text}`);
      word = (word ?? '') + text.slice(i + 1, close);
      i = close + 1;
    } else if (c === '"') {
      word = word ?? '';
      i += 1;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && '$`"\\\n'.includes(text[i + 1])) {
          word += text[i + 1];
          i += 2;
        } else {
          word += text[i];
          i += 1;
        }
      }
      if (i >= text.length) throw new Error(`unmatched " in: ${text}`);
      i += 1;
    } else if (c === '\\') {
      // A backslash-newline continues the line; any other backslash escapes the next character.
      if (text[i + 1] !== '\n') word = (word ?? '') + text[i + 1];
      i += 2;
    } else {
      word = (word ?? '') + c;
      i += 1;
    }
  }
  endCommand();
  return commands;
}

/** The words of one command (see `shellCommands`). */
export function shellWords(command) {
  return shellCommands(command).flat();
}

/**
 * The `playwright test` argument lists a `run:` block executes. Follows `npm run <script> -- <args>`
 * through `package.json` scripts, including scripts that chain with `&&`.
 */
export function playwrightInvocations(run, scripts, depth = 0) {
  if (depth > 5) throw new Error(`npm script recursion too deep in: ${run}`);
  const out = [];
  for (const words of shellCommands(run)) {
    const pw = words.findIndex((w, i) => w === 'playwright' && words[i + 1] === 'test');
    if (pw !== -1) {
      out.push(words.slice(pw + 2));
      continue;
    }
    if (words[0] === 'npm' && words[1] === 'run') {
      const script = words[2];
      if (!(script in scripts)) throw new Error(`npm run ${script}: no such script in package.json`);
      const dashDash = words.indexOf('--');
      const extra = dashDash === -1 ? [] : words.slice(dashDash + 1);
      for (const args of playwrightInvocations(scripts[script], scripts, depth + 1)) {
        out.push([...args, ...extra]);
      }
    }
  }
  return out;
}

/** Playwright's own `forceRegExp`: `/re/flags` literal, else the text as a case-insensitive regex. */
function forceRegExp(pattern) {
  const literal = pattern.match(/^\/(.*)\/([gi]*)$/);
  return literal ? new RegExp(literal[1], literal[2].replace('g', '')) : new RegExp(pattern, 'i');
}

const VALUE_FLAGS = new Set([
  '--project',
  '--grep',
  '-g',
  '--grep-invert',
  '--workers',
  '-j',
  '--output',
  '--reporter',
  '--config',
  '-c',
  '--shard',
  '--retries',
  '--timeout',
  '--repeat-each',
  '--max-failures',
  '--tsconfig',
]);

/**
 * What one `playwright test` argument list selects: projects, file filters, title greps, and its
 * shard. `key` is the argument list without `--shard`, so the shards of one run can be grouped.
 */
export function parsePlaywrightArgs(args) {
  const parsed = { projects: [], fileFilters: [], grep: null, grepInvert: null, shard: null, key: '' };
  const kept = [];
  for (let i = 0; i < args.length; i += 1) {
    let arg = args[i];
    let value;
    const eq = arg.match(/^(--[\w-]+)=(.*)$/);
    if (eq) [, arg, value] = eq;
    if (arg.startsWith('-')) {
      if (VALUE_FLAGS.has(arg) && value === undefined) {
        i += 1;
        value = args[i];
      }
      if (arg === '--shard') {
        const [index, total] = value.split('/').map(Number);
        parsed.shard = { index, total };
        continue;
      }
      kept.push(arg, value ?? '');
      if (arg === '--project') parsed.projects.push(value);
      if (arg === '--grep' || arg === '-g') parsed.grep = forceRegExp(value);
      if (arg === '--grep-invert') parsed.grepInvert = forceRegExp(value);
      continue;
    }
    kept.push(arg);
    parsed.fileFilters.push(forceRegExp(arg.replace(/:\d+(:\d+)?$/, '')));
  }
  parsed.key = kept.join(' ').trim();
  return parsed;
}

/**
 * A sharded run selects its tests only if every shard of it runs. Collapses each complete set of
 * shards into one unsharded invocation, and names the shards nothing runs.
 */
export function mergeShards(parsedList) {
  const complete = parsedList.filter((p) => !p.shard);
  const incomplete = [];
  const groups = new Map();
  for (const p of parsedList.filter((p) => p.shard)) {
    const group = groups.get(p.key) ?? { totals: new Set(), indices: new Set(), sample: p };
    group.totals.add(p.shard.total);
    group.indices.add(p.shard.index);
    groups.set(p.key, group);
  }
  for (const [key, group] of groups) {
    if (group.totals.size > 1) {
      incomplete.push(`${key}: shards out of ${[...group.totals].join(' and ')} mixed`);
      continue;
    }
    const total = [...group.totals][0];
    const missing = [];
    for (let i = 1; i <= total; i += 1) if (!group.indices.has(i)) missing.push(`${i}/${total}`);
    if (missing.length > 0) incomplete.push(`${key}: shard ${missing.join(', ')} never runs`);
    else complete.push({ ...group.sample, shard: null });
  }
  return { complete, incomplete };
}

/**
 * Whether a parsed invocation selects a test. `test` is `{ project, absFile, grepTitle }`, where
 * `grepTitle` is what Playwright greps: project, file, describe titles, test title and tags.
 */
export function invocationSelects(parsed, test) {
  if (parsed.projects.length > 0 && !parsed.projects.includes(test.project)) return false;
  if (parsed.fileFilters.length > 0 && !parsed.fileFilters.some((re) => re.test(test.absFile))) return false;
  if (parsed.grep && !parsed.grep.test(test.grepTitle)) return false;
  if (parsed.grepInvert && parsed.grepInvert.test(test.grepTitle)) return false;
  return true;
}

/** Every test Playwright discovers under `root`, in every project. */
export function playwrightTests(root) {
  const json = execFileSync('npx', ['playwright', 'test', '--list', '--reporter=json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return listedTests(JSON.parse(json), root);
}

/** Flatten `playwright test --list --reporter=json` output into one record per (project, test). */
export function listedTests(report, root) {
  const out = [];
  const walk = (suite, titles) => {
    const here = suite.title && !suite.title.endsWith('.spec.ts') ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        const file = spec.file.split(path.sep).join('/');
        const tags = spec.tags?.map((tag) => (tag.startsWith('@') ? tag : `@${tag}`)) ?? [];
        out.push({
          project: t.projectName,
          file,
          absFile: path.join(root, file),
          title: [...here, spec.title].join(' › '),
          titles: [...here, spec.title],
          ownTitle: spec.title,
          grepTitle: [t.projectName, file, ...here, spec.title, ...tags].join(' '),
          tags,
          annotations: t.annotations ?? [],
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites) walk(suite, []);
  return out;
}

/**
 * The tests each lane fails to reach. `lanes` is `[{ name, invocations: string[][] }]`. A test
 * whose grep title carries a tag the lane exempts is not counted against that lane.
 */
export function unreachedByLane(tests, lanes, exemptTags = LANE_EXEMPT_TAGS) {
  const result = {};
  for (const lane of lanes) {
    const parsed = mergeShards(lane.invocations.map(parsePlaywrightArgs)).complete;
    const exempt = Object.keys(exemptTags[lane.name] ?? {});
    result[lane.name] = tests.filter(
      (t) =>
        !exempt.some((tag) => t.grepTitle.split(' ').includes(tag)) &&
        !parsed.some((p) => invocationSelects(p, t)),
    );
  }
  return result;
}
