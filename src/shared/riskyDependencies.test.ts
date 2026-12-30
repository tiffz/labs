import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { RISKY_DEPENDENCIES } from '../../scripts/riskyDependencies.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };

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
