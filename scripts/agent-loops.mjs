#!/usr/bin/env node
/**
 * Controls for agents that run without anyone watching (docs/AGENT_LOOPS.md).
 *
 *   npm run loops                                  How each loop is doing
 *   npm run loops -- check                         Same; exit 1 when a loop is broken or must stop
 *   npm run loops -- start <id> --usage <percent>  May this run start? exit 1 = no, and why
 *   npm run loops -- log <id> --say "<text>"       Record a finished run, quiet ones too
 *   npm run loops -- may-propose                   May a product proposal be filed? exit 1 = no
 *
 * Exit 2 means GitHub could not be read or written: no answer, never "all is well".
 * Rules and tests: scripts/lib/agentLoops.mjs, src/shared/agentLoops.test.ts.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { formatReport, isTrusted, judgeLoop, revertedIn, whyNotPropose, whyNotStart } from './lib/agentLoops.mjs';

const LABEL = 'agent-loops';
const REPO = process.env.GITHUB_REPOSITORY || 'tiffz/labs';
const config = JSON.parse(readFileSync(new URL('../docs/agent-loops.json', import.meta.url), 'utf8'));
const now = Date.now();

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const getAll = (path) => JSON.parse(gh('api', '--paginate', '--slurp', `repos/${REPO}/${path}`)).flat();

/** The newest trusted issue with this label, or undefined. Labels need write access, titles do not. */
const logIssue = (label) =>
  getAll(`issues?labels=${label}&state=all&per_page=100`).find((issue) => !issue.pull_request && isTrusted(issue));

function readFacts() {
  const since = new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString();
  const labels = [LABEL, ...config.loops.flatMap((loop) => loop.log ?? [])];
  const issues = Object.fromEntries(labels.map((label) => [label, logIssue(label)]));
  return {
    switchIssue: issues[LABEL],
    // All of them: on 2026-12-30 the newest 100 went back 4 days, and a loop is judged on 28.
    pulls: getAll('pulls?state=all&sort=created&direction=desc&per_page=100'),
    comments: Object.values(issues).flatMap((issue) =>
      issue ? getAll(`issues/${issue.number}/comments?per_page=100`) : [],
    ),
    revertedShas: revertedIn(getAll(`commits?sha=main&since=${since}&per_page=100`).map((c) => c.commit.message)),
  };
}

const judgeAll = (facts) => config.loops.map((loop) => judgeLoop(loop, facts, now));

function answer(why, yes) {
  console.log(why.length ? `no: ${why.join('; ')}` : yes);
  process.exitCode = why.length ? 1 : 0;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { usage: { type: 'string' }, say: { type: 'string' } },
});
const [command = 'report', id] = positionals;
const loop = config.loops.find((candidate) => candidate.id === id);

const commands = {
  report: () => console.log(formatReport(judgeAll(readFacts()), config.loops)),
  check() {
    const results = judgeAll(readFacts());
    console.log(formatReport(results, config.loops));
    if (results.some(({ state }) => state === 'broken' || state === 'stop')) process.exitCode = 1;
  },
  start() {
    const facts = readFacts();
    answer(
      whyNotStart({
        loop,
        switchState: facts.switchIssue?.state,
        health: loop && judgeLoop(loop, facts, now),
        usagePercent: values.usage === undefined ? NaN : Number(values.usage),
        maxUsage: config.maxWeeklyUsagePercent,
      }),
      'go',
    );
  },
  log() {
    if (!loop || !values.say) throw new Error('usage: npm run loops -- log <id> --say "<text>"');
    const issue = logIssue(LABEL);
    if (!issue) throw new Error(`there is no issue labelled ${LABEL}`);
    const body = `**${loop.id}:** ${values.say}\n\n<!-- loop ${JSON.stringify({ id: loop.id })} -->`;
    // REST, because cloud sessions cannot use GraphQL, which `gh issue comment` needs.
    gh('api', `repos/${REPO}/issues/${issue.number}/comments`, '-f', `body=${body}`);
    console.log(`Logged in ${issue.html_url}`);
  },
  'may-propose': () =>
    answer(
      whyNotPropose(getAll('issues?labels=proposal&state=all&per_page=100'), config.proposals, now),
      'yes, one',
    ),
};

try {
  if (!commands[command]) throw new Error(`unknown command: ${command}`);
  commands[command]();
} catch (error) {
  console.error(`agent-loops: no answer. ${error.stderr || error.message}`);
  process.exitCode = 2;
}
