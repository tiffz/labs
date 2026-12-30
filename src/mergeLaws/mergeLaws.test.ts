/**
 * Four laws every Drive merge must keep, checked for every field of every synced row.
 *
 *   same    merging a copy with itself changes nothing
 *   order   both devices end up with the same value, whichever one merges
 *   newer   of two edits, the later one arrives
 *   delete  clearing a field, or deleting a row, sticks
 *
 * Each field gets two values (plus "empty") and three clocks, and every pair is merged both ways.
 * A field that breaks a law needs a reason in `except`. A reason the field no longer needs fails the
 * test, so the table cannot go stale. `BUG:` marks a fault to fix. `GAP:` marks an edit no merge can
 * honour yet, because the saved data does not record it (most often a delete).
 *
 * The tables are next to this file, one per app.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ENCORE } from './encoreMergeLaws';
import { GESTURE } from './gestureMergeLaws';
import { LYREFLY } from './lyreflyMergeLaws';
import type { Field, Law, Row, Table } from './mergeLawKit';
import { SCALES } from './scalesMergeLaws';
import { STANZA } from './stanzaMergeLaws';
import { ZINEBOX } from './zineboxMergeLaws';

/** Lists of rows and of strings are sets here, and every kind of empty is the same empty. */
function canon(value: unknown): string {
  const clean = (v: unknown): unknown => {
    if (v instanceof Blob) return `blob:${v.size}`;
    if (Array.isArray(v)) {
      const items = v.map(clean);
      const isSet = v.every((x) => typeof x === 'string' || (x && typeof x === 'object' && 'id' in x));
      if (isSet) items.sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
      return items.length > 0 ? items : undefined;
    }
    if (v && typeof v === 'object') {
      const kept = Object.entries(v)
        .map(([k, x]) => [k, clean(x)] as const)
        .filter(([, x]) => x !== undefined)
        .sort(([x], [y]) => (x < y ? -1 : 1));
      return kept.length > 0 ? Object.fromEntries(kept) : undefined;
    }
    return v === null || v === '' ? undefined : v;
  };
  return JSON.stringify(clean(value)) ?? 'empty';
}

const CLOCKS = [1, 2, 3];

/** The first break of each law, as `law -> what happened`. */
function brokenLaws(t: Table, key: string, field: Field): Partial<Record<Law, string>> {
  const broken: Partial<Record<Law, string>> = {};
  const states = [
    { value: field.a, kind: 'edit' },
    { value: field.b, kind: 'edit' },
    ...(field.empty ? [{ value: field.empty.value, kind: 'empty' }] : []),
    ...(field.beside !== undefined ? [{ value: field.beside, kind: 'beside' }] : []),
  ];
  const copies = states.flatMap((s) =>
    (t.at ? CLOCKS : [0]).map((clock) => {
      const row: Row = { ...t.base, [key]: s.value };
      if (s.value === undefined) delete row[key];
      return { ...s, clock, row: t.at ? t.at(row, clock) : row, want: canon(s.value) };
    }),
  );
  for (const x of copies) {
    const self = canon(t.merge(x.row, x.row)[key]);
    if (self !== x.want) broken.same ??= `${x.want} merged with itself gives ${self}`;
    for (const y of copies) {
      if (x.want === y.want) continue;
      const here = canon(t.merge(x.row, y.row)[key]);
      const there = canon(t.merge(y.row, x.row)[key]);
      const pair = `${x.want}@${x.clock} with ${y.want}@${y.clock}`;
      if (here !== there) {
        const law = t.at && x.clock === y.clock ? 'tie' : 'order';
        broken[law] ??= `${pair}: one device keeps ${here}, the other ${there}`;
      }
      if (x.clock <= y.clock || x.kind === 'beside' || y.kind !== 'edit') continue;
      const lost = [here, there].find((got) => got !== x.want);
      if (lost !== undefined) broken[x.kind === 'empty' ? 'delete' : 'newer'] ??= `${pair}: gives ${lost}`;
    }
  }
  return broken;
}

const TABLES = [...STANZA, ...ENCORE, ...GESTURE, ...ZINEBOX, ...LYREFLY, ...SCALES];

/** `*Merge.ts` files that do not merge two devices' saved copies. */
const NOT_A_DEVICE_MERGE: Record<string, string> = {
  'gesture/drive/prepareGestureDriveMerge.ts': 'builds the delete filters the Gesture merge takes',
  'stanza/organize/stanzaOrganizeMerge.ts': 'joins rows the owner picked on one device',
  'stanza/utils/stanzaPlaybackStateMerge.ts': 'skips repaints of the playhead',
};
/** Owned elsewhere: Cat Clicker keeps its own merge tests. */
const SKIPPED_APPS = ['cats'];

describe('merge laws', () => {
  it('has a table for every *Merge.ts', () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const found = (fs.readdirSync(src, { recursive: true }) as string[])
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('Merge.ts') && !SKIPPED_APPS.includes(file.split('/')[0]))
      .sort();
    const listed = [...new Set([...TABLES.flatMap((t) => t.covers), ...Object.keys(NOT_A_DEVICE_MERGE)])].sort();
    expect(found).toEqual(listed);
  });

  it.each(TABLES)('$name', (t) => {
    const problems: string[] = [];
    let tied = false;
    for (const [key, field] of Object.entries(t.fields)) {
      if (typeof field === 'string') continue;
      const broken = brokenLaws(t, key, field);
      tied ||= broken.tie !== undefined;
      if (t.tie) delete broken.tie;
      for (const [law, what] of Object.entries(broken)) {
        if (!field.except[law as Law]) problems.push(`${key} breaks "${law}": ${what}`);
      }
      for (const law of Object.keys(field.except)) {
        if (!broken[law as Law]) problems.push(`${key} keeps "${law}" now: delete its exception`);
      }
    }
    if (t.tie && !tied) problems.push('no field needs the "tie" reason now: delete it');
    for (const { what, comesBack, except } of t.deletes) {
      const back = comesBack(true) || comesBack(false);
      if (back && !except) problems.push(`deleting ${what} does not stick`);
      if (!back && except) problems.push(`deleting ${what} sticks now: delete its exception`);
    }
    expect(problems).toEqual([]);
  });
});
