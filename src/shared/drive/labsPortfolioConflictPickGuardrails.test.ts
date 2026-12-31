import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => path.join(dir, f));
}

const read = (file: string) => fs.readFileSync(file, 'utf8');

const CALLS_SUITE = /\bdescribeConflictPicks\s*[(<]/;
/** A brand does not survive a parameter typed with plain strings: the compiler lets it through. */
const STRING_KEYED_PICKS = /Map<\s*string,\s*(?:'local'\s*\|\s*'remote'|'remote'\s*\|\s*'local'|LabsPortfolioConflictChoice)\s*>/;

/** Apps let off, by name, with the reason. */
const EXEMPT: Record<string, string> = {
  stanza:
    'Has its own hook, which strips the kind from each key and does not ask again when a song changed while the dialog was open. Its own test, stanzaConflictPicks.test.tsx, holds the pick on both devices.',
};

/** Four apps once ignored every pick in this dialog, and each app's own tests passed. */
describe('Drive review dialog guardrail', () => {
  const apps = fs
    .readdirSync(SRC_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'shared')
    .map((d) => ({ name: d.name, files: filesUnder(path.join(SRC_ROOT, d.name)) }))
    .filter(({ files }) => files.some((f) => !f.includes('.test.') && read(f).includes('<LabsPortfolioConflictReviewDialog')));

  it('finds the apps that show the dialog', () => {
    expect(apps.map((a) => a.name)).toEqual(expect.arrayContaining(['gesture', 'lyrefly', 'scales', 'stanza', 'zinebox']));
  });

  const held = apps.filter((a) => !(a.name in EXEMPT));

  it.each(held)('$name clicks real picks through its real sync path', ({ files }) => {
    const covered = files.some((f) => f.includes('.test.') && CALLS_SUITE.test(read(f)));
    expect(covered, 'run describeConflictPicks from shared/drive/test/conflictPickSuite.tsx').toBe(true);
  });

  it.each(held)('$name reads picks by LabsPortfolioConflictKey', ({ files }) => {
    const loose = files.filter((f) => !f.includes('.test.') && STRING_KEYED_PICKS.test(read(f)));
    expect(loose, 'type the picks as LabsPortfolioConflictChoices, so a bare row id does not compile').toEqual([]);
  });

  it('recognises a call and a loose parameter, not a mention', () => {
    expect(['describeConflictPicks(app)', "describeConflictPicks<Row>('x', app)"].every((c) => CALLS_SUITE.test(c))).toBe(true);
    expect(CALLS_SUITE.test('// see describeConflictPicks in shared')).toBe(false);
    expect(STRING_KEYED_PICKS.test("choices: ReadonlyMap<string, 'local' | 'remote'>,")).toBe(true);
    expect(STRING_KEYED_PICKS.test('choices: Map<string, LabsPortfolioConflictChoice>,')).toBe(true);
    expect(STRING_KEYED_PICKS.test('choices: LabsPortfolioConflictChoices,')).toBe(false);
  });
});
