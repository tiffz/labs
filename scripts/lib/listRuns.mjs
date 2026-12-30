/**
 * Read the GitHub REST API through `gh`, and list workflow runs without losing any.
 *
 * Why: a filtered runs query stops at 1,000 results and says nothing. In the week to 2026-12-30 it
 * returned 1,000 of 1,189 runs, so every report read four days and called it seven.
 * Guard: src/shared/listRuns.test.ts.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const DAY_MS = 86_400_000;
const PER_PAGE = 100;
const RUNS_CAP = 1000;

/** 5xx and network failures are worth a retry; auth and 4xx are not. */
const TRANSIENT = /HTTP 5\d\d|ECONNRESET|ETIMEDOUT|EAI_AGAIN|timed? ?out|connection reset|unexpected EOF/i;

/** GET a REST path. `gh` fills in `{owner}/{repo}`. Throws when GitHub does not answer. */
export async function ghGet(path, { attempts = 4, backoffMs = 5000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { stdout } = await execFileAsync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(stdout);
    } catch (err) {
      const reason = String(err.stderr || err.message).trim();
      if (attempt >= attempts || !TRANSIENT.test(reason))
        throw new Error(`could not read ${path} from GitHub: ${reason}`, { cause: err });
      await new Promise((resolve) => setTimeout(resolve, backoffMs * 2 ** (attempt - 1)));
    }
  }
}

/**
 * Every item of a paged list, or an error. `key` names the array in each page. The total comes from
 * the first page: past the cap GitHub sends an empty page that claims a total of 0.
 */
export async function ghGetAll(path, key, { get = ghGet, cap = Infinity } = {}) {
  const items = new Map();
  let total;
  for (let page = 1; ; page += 1) {
    const body = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=${PER_PAGE}&page=${page}`);
    total ??= body.total_count;
    if (total >= cap) throw new Error(`${path} has ${total} results, and GitHub returns at most ${cap}`);
    // By id: a run that starts while we read pushes an older one onto the next page as well.
    for (const item of body[key]) items.set(item.id, item);
    if (items.size >= total) return [...items.values()];
    if (body[key].length === 0) throw new Error(`${path} returned ${items.size} of ${total} results`);
  }
}

const second = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/**
 * Every workflow run created from `since` up to, not including, `until` (Dates or ms), newest first.
 * Throws rather than return part of the list.
 */
export async function listRuns(since, until, { get } = {}) {
  // Written so that NaN, as from `--days abc`, throws too: an empty list would read as a quiet week.
  if (!(since < until)) throw new Error('the start of the window must be a date before its end');
  // GitHub stamps whole seconds, and its ranges include both ends.
  const end = Math.ceil(until / 1000) * 1000;
  const runs = [];
  for (let from = Math.ceil(since / 1000) * 1000; from < end; ) {
    const next = Math.min((Math.floor(from / DAY_MS) + 1) * DAY_MS, end);
    const path = `repos/{owner}/{repo}/actions/runs?created=${second(from)}..${second(next - 1000)}`;
    runs.push(...(await ghGetAll(path, 'workflow_runs', { get, cap: RUNS_CAP })));
    from = next;
  }
  return runs
    .map((r) => ({
      databaseId: r.id,
      workflowName: r.name,
      path: r.path,
      event: r.event,
      status: r.status,
      conclusion: r.conclusion,
      headBranch: r.head_branch,
      headSha: r.head_sha,
      checkSuiteId: r.check_suite_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      url: r.html_url,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.databaseId - a.databaseId);
}
