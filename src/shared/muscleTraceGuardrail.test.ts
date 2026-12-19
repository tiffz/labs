/**
 * Every e2e spec that opens Muscle Memory must turn off trace DOM snapshots (why:
 * e2e/helpers/muscleTrace.ts). A source scan: it proves the setting is there, not that it is fast.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SMOKE_ROUTE_SPECS } from '../../e2e/routeRegistry';

const root = resolve(__dirname, '../..');
const specs = ['e2e', 'src'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.spec.ts'))
    .map((file) => join(dir, file))
);
const source = (file: string) => readFileSync(join(root, file), 'utf8');
const opensMuscle = specs.filter((file) =>
  /goto\(\s*[`'"]\/muscle\/|route === '\/muscle\/'/.test(source(file))
);

describe('Muscle Memory e2e trace', () => {
  it('finds the specs that open Muscle Memory', () => {
    expect(opensMuscle).toContain('e2e/smoke/muscle-boot.spec.ts');
    expect(opensMuscle).toContain('e2e/smoke/muscle-study-journey.spec.ts');
  });

  it.each(opensMuscle)('%s skips DOM snapshots', (file) => {
    expect(source(file)).toMatch(/^test\.use\(\{ trace: MUSCLE_TRACE \}\);$/m);
  });

  it('every route left out of app-shells is booted by the spec it names', () => {
    const own = SMOKE_ROUTE_SPECS.filter((s) => s.ownBootSpec);
    expect(own.map((s) => s.route)).toContain('/muscle/');
    for (const { route, ownBootSpec } of own) {
      expect(specs).toContain(ownBootSpec);
      expect(source(ownBootSpec!)).toContain(`s.route === '${route}'`);
    }
  });
});
