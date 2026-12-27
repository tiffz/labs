import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { SCOPED_SMOKE_EXCLUDE, derivedAppSmokeSpecs, scopedSpecsForApp, scopedTestList } from '../../scripts/scopedE2eSpecs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * App smoke specs are derived from their names, so a new `e2e/smoke/<app>-*.spec.ts` runs on that
 * app's PRs without a list edit. The hand list had drifted: `drums-toolbar-consistency` and
 * `encore-originals-title-editing` existed but never ran on their app's PRs.
 */
describe('scoped e2e specs are derived from file names', () => {
  it('selects every <app>-*.spec.ts for its app', () => {
    const encore = derivedAppSmokeSpecs('encore', ROOT);
    expect(encore).toContain('e2e/smoke/encore-originals-title-editing.spec.ts');
    expect(encore).toContain('e2e/smoke/encore-originals-bulk-play.spec.ts');
    expect(derivedAppSmokeSpecs('drums', ROOT)).toContain('e2e/smoke/drums-toolbar-consistency.spec.ts');
    expect(derivedAppSmokeSpecs('stanza', ROOT)).toContain('e2e/smoke/stanza-library.spec.ts');
  });

  it('leaves out the named exclusions, and only those', () => {
    expect(derivedAppSmokeSpecs('encore', ROOT)).not.toContain('e2e/smoke/encore-typing-latency.spec.ts');
    for (const excluded of Object.keys(SCOPED_SMOKE_EXCLUDE)) {
      expect(readdirSync(path.join(ROOT, 'e2e/smoke')), `${excluded} no longer exists; remove it from the exclusions`).toContain(
        path.basename(excluded),
      );
    }
  });

  it('does not take another app\'s specs by prefix', () => {
    // Prefixes end at the hyphen: "count" must not pick up "counter-…".
    const root = mkdtempSync(path.join(tmpdir(), 'scoped-e2e-'));
    mkdirSync(path.join(root, 'e2e/smoke'), { recursive: true });
    for (const f of ['count-tap.spec.ts', 'counter-reset.spec.ts', 'count-notes.ts']) {
      writeFileSync(path.join(root, 'e2e/smoke', f), '');
    }
    expect(derivedAppSmokeSpecs('count', root)).toEqual(['e2e/smoke/count-tap.spec.ts']);
  });

  it('keeps explicit entries and does not duplicate a derived one', () => {
    const explicit = ['e2e/smoke/encore-originals-bulk-play.spec.ts', { file: 'e2e/smoke/app-shells.spec.ts', grep: '/encore/' }];
    const all = scopedSpecsForApp('encore', explicit, ROOT);
    expect(all.filter((e: unknown) => e === 'e2e/smoke/encore-originals-bulk-play.spec.ts')).toHaveLength(1);
    expect(all).toContainEqual({ file: 'e2e/smoke/app-shells.spec.ts', grep: '/encore/' });
  });
});

describe('a scoped run is one Playwright launch', () => {
  const SEP = String.fromCharCode(0x203a);
  const test = (file: string, titles: string[], more: { tags?: string[]; project?: string } = {}) => {
    const { tags = [], project = 'e2e' } = more;
    return { project, file, titles, title: titles.join(' / '), tags, grepTitle: [project, file, ...titles, ...tags].join(' ') };
  };
  const tests = [
    test('e2e/a.spec.ts', ['one']),
    test('e2e/a.spec.ts', ['two']),
    test('e2e/shells.spec.ts', ['shells', 'boots /drums/']),
    test('e2e/shells.spec.ts', ['shells', 'boots /words/']),
  ];

  it('names a whole spec once, and only the matching tests of a grep', () => {
    const drums = { file: 'e2e/shells.spec.ts', grep: '/drums/' };
    const { lines, unmatched, count } = scopedTestList(['e2e/a.spec.ts', drums, 'e2e/a.spec.ts'], tests);
    expect(lines).toEqual([`[e2e] ${SEP} e2e/a.spec.ts`, `[e2e] ${SEP} e2e/shells.spec.ts ${SEP} shells ${SEP} boots /drums/`]);
    expect(unmatched).toEqual([]);
    expect(count).toBe(3);
  });

  it('reports a missing spec and a grep that matches nothing', () => {
    const { unmatched } = scopedTestList(['e2e/gone.spec.ts', { file: 'e2e/shells.spec.ts', grep: '/gone/' }], tests);
    expect(unmatched).toEqual(['e2e/gone.spec.ts', 'e2e/shells.spec.ts --grep "/gone/"']);
  });

  it('does not call a quarantined spec missing, nor count it', () => {
    const { unmatched, count } = scopedTestList(['e2e/q.spec.ts'], [test('e2e/q.spec.ts', ['shaky'], { tags: ['@flaky'] })]);
    expect(unmatched).toEqual([]);
    expect(count).toBe(0);
  });

  it('ignores tests of other projects', () => {
    const visual = test('e2e/v.spec.ts', ['looks right'], { project: 'visual' });
    expect(scopedTestList(['e2e/v.spec.ts'], [visual]).unmatched).toEqual(['e2e/v.spec.ts']);
  });

  it('refuses a title that a list line cannot hold', () => {
    const odd = test('e2e/shells.spec.ts', [`boots /drums/ ${SEP} twice`]);
    expect(() => scopedTestList([{ file: 'e2e/shells.spec.ts', grep: '/drums/' }], [odd])).toThrow(/cannot name/);
  });
});
