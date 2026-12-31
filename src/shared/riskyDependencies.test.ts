import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { RISKY_DEPENDENCIES } from '../../scripts/riskyDependencies.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  overrides?: Record<string, unknown>;
};

type Entry = { why: string; group?: string; tests: Record<string, string>; gap?: string };
const REGISTRY = RISKY_DEPENDENCIES as Record<string, Entry>;

/** Runtime dependencies on 0.x: semver lets any minor or patch of these break the API. */
const ZERO_X = Object.entries(pkg.dependencies)
  .filter(([, range]) => /^[\^~]?0\./.test(range))
  .map(([name]) => name)
  .sort();

/**
 * The guard behind `scripts/riskyDependencies.mjs`: a dependency Dependabot can bump with green CI
 * must have a test that sees its output, and that test must run on the bump.
 */
describe('risky dependencies are covered by behaviour tests', () => {
  it('registers every 0.x runtime dependency', () => {
    // Anchors: the packages that broke Forms (#67) and drive Muscle picking.
    expect(ZERO_X).toEqual(expect.arrayContaining(['three', 'three-bvh-csg', 'three-mesh-bvh']));
    expect(ZERO_X.filter((name) => !(name in REGISTRY))).toEqual([]);
  });

  it('lists only packages the app still depends on', () => {
    expect(Object.keys(REGISTRY).filter((name) => !(name in pkg.dependencies))).toEqual([]);
  });

  it('names at least one existing test per package; only packages past 1.0 may record a gap', () => {
    const problems: string[] = [];
    for (const [name, entry] of Object.entries(REGISTRY)) {
      const files = Object.keys(entry.tests);
      if (files.length === 0 && !(entry.gap && !ZERO_X.includes(name))) {
        problems.push(`${name}: no behaviour test${ZERO_X.includes(name) ? ' (0.x packages may not record a gap)' : ''}`);
      }
      for (const file of files) {
        if (!existsSync(path.join(ROOT, file))) problems.push(`${name}: ${file} does not exist`);
        if (!/\.(test\.tsx?|spec\.ts)$/.test(file)) problems.push(`${name}: ${file} is not a Vitest or Playwright file`);
      }
      if (entry.gap && files.length > 0) problems.push(`${name}: has tests, so remove its gap`);
    }
    expect(problems).toEqual([]);
  });

  it('runs every Vitest and e2e test in full when package.json or the lockfile changes', async () => {
    // CI picks Vitest full mode via grep and e2e full mode via scripts/ciE2eScope.mjs. Apply both
    // directly to the two files a Dependabot PR touches, rather than trusting a comment.
    const ci = read('.github/workflows/ci.yml');
    const patterns = [...ci.matchAll(/grep -qE '(\^\(src\/shared\/[^']+)'/g)].map((m) => new RegExp(m[1]));
    expect(patterns).toHaveLength(1); // Vitest scope
    for (const re of patterns) {
      expect(re.test('package.json')).toBe(true);
      expect(re.test('package-lock.json')).toBe(true);
    }
    expect(ci).toContain('node scripts/ciE2eScope.mjs');
    // @ts-expect-error -- plain .mjs script module, no types
    const { resolveCiE2eScope } = await import('../../scripts/ciE2eScope.mjs');
    expect(resolveCiE2eScope({ event: 'pull_request', changedFiles: ['package.json'] }).mode).toBe('full');
    expect(resolveCiE2eScope({ event: 'pull_request', changedFiles: ['package-lock.json'] }).mode).toBe('full');
    // Full-mode Vitest runs `npm test` with no exclusions beyond e2e folders and one benchmark.
    // A registered Vitest file must not be one the default config skips.
    for (const entry of Object.values(REGISTRY)) {
      for (const file of Object.keys(entry.tests)) {
        if (file.endsWith('.spec.ts')) continue; // check:e2e-reach proves full mode runs every spec
        expect(file, `${file} is skipped by the default Vitest run`).not.toMatch(/\/e2e\/|bpmDetectionBenchmark/);
      }
    }
  });

  it('gives each 0.x package a Dependabot group of its own, ahead of the catch-all', () => {
    const yml = read('.github/dependabot.yml');
    const rootBlock = yml.slice(yml.indexOf('directory: /\n'), yml.indexOf('directory: /workers'));
    const groupOrder = [...rootBlock.matchAll(/^ {6}([\w-]+):\s*$/gm)].map((m) => m[1]);
    const patternsOf = (group: string): string[] => {
      const start = rootBlock.search(new RegExp(`^ {6}${group}:\\s*$`, 'm'));
      const rest = rootBlock.slice(start).split('\n').slice(1);
      const end = rest.findIndex((l) => /^ {0,6}\S/.test(l));
      const body = rest.slice(0, end === -1 ? undefined : end).join('\n');
      const list = body.match(/patterns:\n((?:\s+- .+\n?)+)/)?.[1] ?? '';
      return [...list.matchAll(/- '?([^'\n]+)'?/g)].map((m) => m[1].trim());
    };
    expect(groupOrder.at(-1)).toBe('minor-and-patch');

    const problems: string[] = [];
    for (const name of ZERO_X) {
      const group = REGISTRY[name]?.group;
      if (!group) {
        problems.push(`${name}: no group in the registry`);
        continue;
      }
      if (!groupOrder.includes(group)) problems.push(`${name}: group "${group}" missing from dependabot.yml`);
      else if (!patternsOf(group).includes(name)) problems.push(`${name}: not listed in group "${group}"`);
    }
    expect(problems).toEqual([]);
  });
});

/** Pins with a reason other than a peer range. */
const PINNED: Record<string, string> = {
  '@ffmpeg/core': 'src/shared/music/audioCodecs.ts checks the hash of this exact version',
};

type Hold = { name: string; below: string };
type LockEntry = { version?: string; peerDependencies?: Record<string, string> };

/** `>=19.4` in a Dependabot ignore, or `~6.0.0` in package.json, both hold a package below a version. */
function listHolds(dependabot: string, ranges: Record<string, string>): Hold[] {
  const ignored = [
    ...dependabot.matchAll(/- dependency-name: '([^']+)'\n\s+versions: \['([^']+)'\]/g),
  ].map(([, name, range]) => ({ name, below: range.replace(/^>=\s*/, '') }));
  const capped = Object.entries(ranges)
    .filter(([name, range]) => !/^\^/.test(range) && !(name in PINNED))
    .map(([name, range]) => {
      const tilde = range.match(/^~(\d+)\.(\d+)/);
      return { name, below: tilde ? `${tilde[1]}.${Number(tilde[2]) + 1}` : range };
    });
  return [...ignored, ...capped];
}

/** Is version `a` below version `b`? Missing parts count as 0. */
const isBelow = (a: number[], b: number[]) => {
  const at = [0, 1, 2].find((i) => (a[i] ?? 0) !== (b[i] ?? 0));
  return at !== undefined && (a[at] ?? 0) < (b[at] ?? 0);
};
const numbers = (version: string) => version.split('-')[0].split('.').map(Number);
/** Adds 1 to one part and drops the rest: the first version past `^`, `~`, `<=` or an `x`. */
const bump = (parts: number[], at: number) => [...parts.slice(0, at), parts[at] + 1];

/** Does an npm range accept a version? Null when we cannot read the range. Prerelease tags are ignored. */
function accepts(range: string, version: number[]): boolean | null {
  const alternatives = range.split('||').map((alternative) =>
    alternative
      .trim()
      .replace(/^(\S+)\s+-\s+(\S+)$/, '>=$1 <=$2')
      .replace(/([<>=^~])\s+/g, '$1')
      .split(/\s+/)
      .map((token) => {
        const match = token.match(/^(\^|~|[<>]=?|=)?v?((?:\d+|[xX*])(?:\.(?:\d+|[xX*])){0,2})(?:[-+][\w.+-]+)?$/);
        if (!match) return token === '' ? true : null;
        const [, operator = '=', text] = match;
        const wild = text.split('.').findIndex((part) => /[xX*]/.test(part));
        const parts = text.split('.').slice(0, wild === -1 ? 3 : wild).map(Number);
        if (parts.length === 0) return true;
        const last = parts.length - 1;
        const firstNonZero = parts.findIndex((part) => part > 0);
        if (operator === '<') return isBelow(version, parts);
        if (operator === '>') return !isBelow(version, bump(parts, last));
        if (operator !== '<=' && isBelow(version, parts)) return false;
        if (operator === '>=') return true;
        const end = { '^': firstNonZero === -1 ? last : firstNonZero, '~': Math.min(1, last) }[operator] ?? last;
        return isBelow(version, bump(parts, end));
      })
  );
  if (alternatives.flat().includes(null)) return null;
  return alternatives.some((tokens) => tokens.every(Boolean));
}

/** Holds without a peer range that accepts the installed version and refuses the held one. */
function deadHolds(holds: Hold[], packages: Record<string, LockEntry>): string[] {
  return holds.flatMap(({ name, below }) => {
    const ranges = Object.values(packages).flatMap(({ peerDependencies }) => peerDependencies?.[name] ?? []);
    const installed = numbers(packages[`node_modules/${name}`]?.version ?? '');
    if (ranges.some((range) => accepts(range, installed) && accepts(range, numbers(below)) === false)) return [];
    const unread = ranges.filter((range) => accepts(range, installed) === null);
    return [
      `${name} below ${below}${unread.length ? ` (this test cannot read the peer range ${unread.join(', ')})` : ''}`,
    ];
  });
}

describe('version holds have a live reason', () => {
  const dependabot = read('.github/dependabot.yml');
  const holds = listHolds(dependabot, { ...pkg.dependencies, ...pkg.devDependencies });
  const { packages } = JSON.parse(read('package-lock.json')) as { packages: Record<string, LockEntry> };

  it('finds every hold', () => {
    const versionLists = dependabot.match(/^\s+versions:/gm) ?? [];
    expect(listHolds(dependabot, {})).toHaveLength(versionLists.length);
    expect(listHolds('', { a: '^1.2.0', b: '~6.0.0', c: '1.2.3' })).toEqual([
      { name: 'b', below: '6.1' },
      { name: 'c', below: '1.2.3' },
    ]);
    expect(pkg.overrides, 'An override is a hold: check it here before you add one').toBeUndefined();
  });

  it('backs each one with a peer range in the lockfile', () => {
    expect(
      deadHolds(holds, packages),
      'Nothing asks for these any more. Move the hold to the new peer limit, or delete it'
    ).toEqual([]);
  });

  it.each([
    // range, a version it accepts, a version it refuses
    ['>=19 <19.4', '19.3.1', '19.4'],
    ['>= 19 < 19.4.0', '19.3.1', '19.4'],
    ['^19.2.0', '19.3.1', '20'],
    ['^0.2.3', '0.2.9', '0.3'],
    ['^0.0.3', '0.0.3', '0.0.4'],
    ['~19.3.0', '19.3.1', '19.4'],
    ['~19', '19.3.1', '20'],
    ['<=19.3', '19.3.1', '19.4'],
    ['<=19.3.1', '19.3.1', '19.3.2'],
    ['19.3.x', '19.3.1', '19.4'],
    ['19.*', '19.3.1', '20'],
    ['19', '19.3.1', '20'],
    ['^17 || ^18.0.0-0 || ~19.3', '19.3.1', '19.4'],
    ['18.0.0 - 19.3', '19.3.1', '19.4'],
    ['18 - 19.3.1', '19.3.1', '19.4'],
    ['>19.2', '19.3.1', '19.2.9'],
    ['19.3.1', '19.3.1', '19.3.2'],
  ])('reads the range %s', (range, yes, no) => {
    expect(accepts(range, numbers(yes))).toBe(true);
    expect(accepts(range, numbers(no))).toBe(false);
  });

  it('calls a hold dead once every peer range accepts the held version', () => {
    const verdict = (peer: string, below = '19.3') =>
      deadHolds([{ name: 'react', below }], {
        'node_modules/react': { version: '19.2.9' },
        'node_modules/fiber': { peerDependencies: { react: peer } },
      });
    expect(verdict('>=19 <19.3')).toEqual([]);
    expect(verdict('~19.2.0')).toEqual([]);
    expect(verdict('>=19 <19.4')).toEqual(['react below 19.3']);
    expect(verdict('*')).toEqual(['react below 19.3']);
    // Refuses the installed version too, so it is not what holds React here.
    expect(verdict('^18')).toEqual(['react below 19.3']);
    expect(verdict('latest')).toEqual([
      'react below 19.3 (this test cannot read the peer range latest)',
    ]);
  });
});
