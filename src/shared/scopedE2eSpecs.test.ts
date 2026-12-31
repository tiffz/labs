import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import { listSpecFilesOnDisk } from '../../scripts/e2eReach.mjs';
// @ts-expect-error -- plain .mjs script module, no types
import { SCOPED_SMOKE_EXCLUDE, derivedAppSmokeSpecs, scopedSpecsForApp, scopedTestList } from '../../scripts/scopedE2eSpecs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * App smoke specs are derived from their names, so a new `e2e/<app>-*.spec.ts`, in smoke/ or not,
 * runs on that app's PRs without a list edit. The hand list had drifted: `drums-toolbar-consistency` and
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

  // These eight ran on no scoped PR, and main then counted the code as fully tested.
  it.each([
    ['encore', 'e2e/encore-originals-chord-paint.spec.ts'],
    ['encore', 'e2e/encore-originals-navigation.spec.ts'],
    ['stanza', 'e2e/stanza-stems-blob-urls.spec.ts'],
    ['stanza', 'e2e/stanza-viewer-layout.spec.ts'],
    ['cats', 'src/cats/overhaul/e2e/cats-contrast.spec.ts'],
    ['cats', 'src/cats/overhaul/e2e/cats-init.spec.ts'],
    ['cats', 'src/cats/overhaul/e2e/cats-steady-layout.spec.ts'],
    ['cats', 'src/cats/overhaul/e2e/cats-things.spec.ts'],
  ])('%s runs %s', (app, spec) => {
    expect(derivedAppSmokeSpecs(app, ROOT)).toContain(spec);
  });

  it('every spec runs with some app, or is left out by name with a reason', () => {
    const apps = readdirSync(path.join(ROOT, 'src'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    const derived = apps.flatMap((app) => derivedAppSmokeSpecs(app, ROOT));
    const runner = readFileSync(path.join(ROOT, 'scripts/run-scoped-e2e.mjs'), 'utf8');
    const unaccounted = listSpecFilesOnDisk(ROOT).filter(
      (f: string) => !f.endsWith('.visual.spec.ts') && !derived.includes(f) && !runner.includes(`'${f}'`) && !SCOPED_SMOKE_EXCLUDE[f],
    );
    expect(unaccounted, 'name it for its app, list it in APP_SMOKE_SPECS, or give a reason in SCOPED_SMOKE_EXCLUDE').toEqual([]);
  });

  it('leaves out the named exclusions, and only those', () => {
    expect(derivedAppSmokeSpecs('encore', ROOT)).not.toContain('e2e/smoke/encore-typing-latency.spec.ts');
    for (const excluded of Object.keys(SCOPED_SMOKE_EXCLUDE)) {
      expect(existsSync(path.join(ROOT, excluded)), `${excluded} no longer exists; remove it from the exclusions`).toBe(true);
    }
  });

  it('does not take another app\'s specs by prefix', () => {
    // Prefixes end at the hyphen: "count" must not pick up "counter-…".
    const root = mkdtempSync(path.join(tmpdir(), 'scoped-e2e-'));
    const own = ['e2e/count-in.spec.ts', 'e2e/smoke/count-tap.spec.ts', 'src/count/e2e/a.spec.ts', 'src/count/new/e2e/b.spec.ts'];
    const others = ['e2e/smoke/counter-reset.spec.ts', 'e2e/smoke/count-notes.ts', 'src/counter/e2e/c.spec.ts', 'src/count/e2e/d.visual.spec.ts'];
    for (const f of [...own, ...others]) {
      mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      writeFileSync(path.join(root, f), '');
    }
    expect(derivedAppSmokeSpecs('count', root)).toEqual(own);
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
