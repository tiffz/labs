import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Merging to main must not deploy the crash beacon. A new public endpoint on the owner's Cloudflare
 * account is theirs to switch on, so `deploy-crash-beacon.yml` deploys only when someone runs it by
 * hand (ADR 0016 § Switching it on).
 *
 * Behavioural, not a string match: this finds every job that runs `wrangler deploy` and EVALUATES
 * its `if:` for a push to main, a pull request and a manual run, with the Cloudflare token present.
 * An expression the little evaluator below cannot read throws, so a rewrite of the condition fails
 * the test loudly instead of passing it by accident.
 */

const root = resolve(__dirname, '../..');
const WORKFLOW = '.github/workflows/deploy-crash-beacon.yml';

type Job = { name: string; condition: string | null; text: string };

/** Top-level jobs of a workflow, each with its job-level `if:` (null when it has none). */
function jobsOf(yaml: string): Job[] {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (start < 0) throw new Error('no jobs: block');
  const jobs: Job[] = [];
  let current: { name: string; lines: string[] } | null = null;
  for (const line of lines.slice(start + 1)) {
    const head = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (head) {
      if (current) jobs.push(finish(current));
      current = { name: head[1] ?? '', lines: [] };
    } else if (current && /^\S/.test(line)) {
      break; // a new top-level key ends `jobs:`
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) jobs.push(finish(current));
  return jobs;
}

function finish({ name, lines }: { name: string; lines: string[] }): Job {
  const at = lines.findIndex((l) => /^ {4}if:/.test(l));
  let condition: string | null = null;
  if (at >= 0) {
    const inline = (lines[at] ?? '').replace(/^ {4}if:\s*/, '');
    if (/^[>|]-?\s*$/.test(inline)) {
      const block: string[] = [];
      for (const l of lines.slice(at + 1)) {
        if (!/^ {6,}\S/.test(l)) break;
        block.push(l.trim());
      }
      condition = block.join(' ');
    } else {
      condition = inline;
    }
    condition = condition.replace(/^\$\{\{\s*|\s*\}\}$/g, '').trim();
  }
  return { name, condition, text: lines.join('\n') };
}

type Context = Record<string, string>;

/**
 * Evaluate the subset of GitHub's expression language a job condition here uses: `==`, `!=`,
 * `&&`, `||`, `!`, parentheses, quoted strings and context paths. Anything else throws.
 */
function evaluate(expression: string, context: Context): boolean {
  const tokens =
    expression.match(
      /\s*('(?:[^']|'')*'|&&|\|\||==|!=|!|\(|\)|[A-Za-z_][\w.-]*)\s*/g
    ) ?? [];
  if (tokens.join('').replace(/\s/g, '') !== expression.replace(/\s/g, ''))
    throw new Error(`cannot read the condition: ${expression}`);
  const queue = tokens.map((t) => t.trim());
  const peek = () => queue[0];
  const take = () => queue.shift();

  const value = (): string => {
    const token = take();
    if (token === undefined) throw new Error('unexpected end');
    if (token === '(') {
      const inner = or();
      if (take() !== ')') throw new Error('missing )');
      return inner ? 'true' : '';
    }
    if (token.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
    if (token === 'true') return 'true';
    if (token === 'false') return '';
    if (/^[A-Za-z_]/.test(token)) {
      if (peek() === '(') throw new Error(`unsupported function ${token}()`);
      return context[token] ?? '';
    }
    throw new Error(`unexpected ${token}`);
  };
  const comparison = (): boolean => {
    const left = value();
    if (peek() === '==' || peek() === '!=') {
      const op = take();
      const equal = left.toLowerCase() === value().toLowerCase();
      return op === '==' ? equal : !equal;
    }
    return left !== '';
  };
  const unary = (): boolean => {
    if (peek() === '!') {
      take();
      return !unary();
    }
    return comparison();
  };
  const and = (): boolean => {
    let result = unary();
    while (peek() === '&&') {
      take();
      result = unary() && result;
    }
    return result;
  };
  const or = (): boolean => {
    let result = and();
    while (peek() === '||') {
      take();
      result = and() || result;
    }
    return result;
  };
  const result = or();
  if (queue.length) throw new Error(`trailing ${queue.join(' ')}`);
  return result;
}

/** A job with no `if:` always runs. */
const runs = (job: Job, context: Context) =>
  job.condition === null ? true : evaluate(job.condition, context);

const onMain = {
  'github.ref': 'refs/heads/main',
  'secrets.CLOUDFLARE_API_TOKEN': 'present',
};
const PUSH = { ...onMain, 'github.event_name': 'push' };
const PULL = {
  'github.ref': 'refs/pull/356/merge',
  'github.event_name': 'pull_request',
  'secrets.CLOUDFLARE_API_TOKEN': 'present',
};
const MANUAL = { ...onMain, 'github.event_name': 'workflow_dispatch' };

describe('deploy-crash-beacon.yml deploys only when run by hand', () => {
  const jobs = jobsOf(readFileSync(resolve(root, WORKFLOW), 'utf8'));
  const deployers = jobs.filter((j) => /wrangler deploy/.test(j.text));

  it('finds the job that deploys', () => {
    // Derived, not listed: a second job that runs `wrangler deploy` is covered by existing.
    expect(deployers.map((j) => j.name)).toEqual(['deploy']);
  });

  it('does not deploy on a push to main or on a pull request', () => {
    for (const job of deployers) {
      expect(runs(job, PUSH), `${job.name} on push to main`).toBe(false);
      expect(runs(job, PULL), `${job.name} on a pull request`).toBe(false);
    }
  });

  it('still deploys when the owner runs it on main, so the gate is not "never"', () => {
    for (const job of deployers) {
      expect(runs(job, MANUAL), `${job.name} run by hand`).toBe(true);
    }
  });

  it('still verifies every push and pull request', () => {
    const verify = jobs.find((j) => j.name === 'verify');
    expect(verify).toBeDefined();
    expect(runs(verify!, PUSH)).toBe(true);
    expect(runs(verify!, PULL)).toBe(true);
  });
});

describe('the condition evaluator', () => {
  it('reads what job conditions here use, and refuses the rest', () => {
    const c = { 'github.event_name': 'push', 'github.ref': 'refs/heads/main' };
    expect(
      evaluate(
        "github.event_name == 'push' && github.ref == 'refs/heads/main'",
        c
      )
    ).toBe(true);
    expect(
      evaluate(
        "github.event_name != 'pull_request' && !(github.ref == 'refs/heads/x')",
        c
      )
    ).toBe(true);
    expect(
      evaluate("github.event_name == 'workflow_dispatch' || vars.X == '1'", c)
    ).toBe(false);
    expect(() => evaluate("startsWith(github.ref, 'refs/heads/')", c)).toThrow(
      /cannot read|unsupported/
    );
  });
});
