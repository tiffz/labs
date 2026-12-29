/**
 * `npm run ci:watch -- main` must answer for the newest commit's CI/CD run. On 2026-12-28 it took the
 * newest run of any workflow, and said PASS for a Dependabot run while the deploy was still going.
 *
 * The script runs for real against a stand-in `gh` that filters runs the way GitHub does, so a query
 * that asks for too much gets the wrong run here too.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/ci-watch.mjs');

interface Run {
  databaseId: number;
  workflow: string;
  headSha: string;
  status: 'in_progress' | 'completed';
  conclusion: string;
}
/** What GitHub holds: the branch's newest commit, and its runs with the newest first. */
interface GitHub {
  head: string;
  runs: Run[];
}

const GH = `#!/usr/bin/env node
const { existsSync, readFileSync, renameSync } = require('node:fs');
const args = process.argv.slice(2);
const after = (...names) => { const i = args.findIndex((a) => names.includes(a)); return i < 0 ? undefined : args[i + 1]; };
const github = JSON.parse(readFileSync(__dirname + '/github.json', 'utf8'));
const say = (value) => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
if (args[0] === 'api' && args[1].includes('/branches/main')) say(github.head);
else if (args[0] === 'run' && args[1] === 'list') {
  say(github.runs
    .filter((run) => [undefined, run.workflow].includes(after('--workflow', '-w')))
    .filter((run) => [undefined, run.headSha].includes(after('--commit', '-c')))
    .slice(0, Number(after('--limit', '-L') ?? 20)));
  if (existsSync(__dirname + '/later.json')) renameSync(__dirname + '/later.json', __dirname + '/github.json');
} else if (args[0] === 'run' && args[1] === 'view') {
  const run = github.runs.find((r) => String(r.databaseId) === args[2]);
  say({ ...run, url: 'https://example.com/' + args[2], jobs: [{ name: 'build', conclusion: run.conclusion }] });
} else { console.error('unexpected gh call: ' + args.join(' ')); process.exit(1); }
`;

const run = (databaseId: number, over: Partial<Run> = {}): Run => ({
  databaseId,
  workflow: 'ci.yml',
  headSha: 'newcommit',
  status: 'completed',
  conclusion: 'success',
  ...over,
});

let bin: string;

beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), 'ci-watch-'));
  writeFileSync(join(bin, 'gh'), GH);
  chmodSync(join(bin, 'gh'), 0o755);
});
afterEach(() => rmSync(bin, { recursive: true }));

/** Watches main. `later` is what GitHub holds from the moment the watcher has first asked for a run. */
function watchMain(now: GitHub, later?: GitHub) {
  writeFileSync(join(bin, 'github.json'), JSON.stringify(now));
  if (later) writeFileSync(join(bin, 'later.json'), JSON.stringify(later));
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT, 'main', '--interval=1'], {
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
    encoding: 'utf8',
    timeout: 8_000,
  });
  return { status, line: stdout.trim() };
}

describe('watching a branch', () => {
  it('follows CI/CD, not a newer run of another workflow', () => {
    const { status, line } = watchMain({
      head: 'newcommit',
      runs: [run(3, { workflow: 'dependabot' }), run(2, { conclusion: 'failure' })],
    });
    expect(line).toBe(
      'CI_WATCH: FAIL branch=main commit=newcommi run=2 failed="build" url=https://example.com/2'
    );
    expect(status).toBe(1);
  });

  it('waits for the newest commit, though the commit before it passed', () => {
    const before = run(1, { headSha: 'oldcommit' });
    const { status, line } = watchMain(
      { head: 'newcommit', runs: [before] },
      { head: 'newcommit', runs: [run(2), before] }
    );
    expect(line).toBe('CI_WATCH: PASS branch=main commit=newcommi run=2 url=https://example.com/2');
    expect(status).toBe(0);
  });

  it('moves on when a newer commit lands and cancels the run it was watching', () => {
    const { line } = watchMain(
      { head: 'oldcommit', runs: [run(1, { headSha: 'oldcommit', status: 'in_progress', conclusion: '' })] },
      { head: 'newcommit', runs: [run(2), run(1, { headSha: 'oldcommit', conclusion: 'cancelled' })] }
    );
    expect(line).toContain('PASS branch=main commit=newcommi run=2');
  });
});
