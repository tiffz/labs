import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type { StanzaSong } from '../db/stanzaDb';
import { applyStanzaSongPatch } from '../db/stanzaPendingEdits';
import type { StanzaSongDriveRow } from '../drive/stanzaDriveEnvelope';
import { mergeDriveRowsIntoLocalLibrary } from '../drive/stanzaDriveMerge';
import { stanzaSongRestoredByUndo } from './stanzaSongUndoRestore';

const T_BEFORE_EDIT = 1_000;
const T_EDIT = 2_000;
const T_UNDO = 3_000;

function song(p: Partial<StanzaSong> & Pick<StanzaSong, 'id'>): StanzaSong {
  return { ytId: 'yt', title: 'Song', markers: [], stats: {}, updatedAt: T_BEFORE_EDIT, ...p };
}

/** What `flushDriveWrite` puts in `progress.json` for a YouTube row (no blobs). */
function pushed(row: StanzaSong): StanzaSongDriveRow {
  return JSON.parse(JSON.stringify(row)) as StanzaSongDriveRow;
}

/**
 * Edit → sync push → undo → sync pull, on one device. The pushed copy still holds the edit; the
 * undone row must win the merge, or the next sync brings the edit back.
 */
describe('undo survives the next Drive sync', () => {
  it('keeps an undone title change', () => {
    const before = song({ id: 's', title: 'Verse take' });
    const edited = { ...before, title: 'Chorus take', updatedAt: T_EDIT };
    const remote = pushed(edited);

    const undone = stanzaSongRestoredByUndo(before, T_UNDO);
    const { nextRows } = mergeDriveRowsIntoLocalLibrary([undone], [remote]);

    expect(nextRows[0].title).toBe('Verse take');
  });

  it('keeps an undone drum pattern change', () => {
    const before = song({ id: 's', drumPattern: 'D-T-' });
    const edited = { ...before, drumPattern: 'DKTK', updatedAt: T_EDIT };
    const remote = pushed(edited);

    const undone = stanzaSongRestoredByUndo(before, T_UNDO);
    const { nextRows } = mergeDriveRowsIntoLocalLibrary([undone], [remote]);

    expect(nextRows[0].drumPattern).toBe('D-T-');
  });

  it('leaves a first tempo set on the other device alone', () => {
    const cal = (bpm: number) => ({ bpm, anchorMediaTime: 0, source: 'tap' as const });
    const before = song({ id: 's' });
    const mistake = applyStanzaSongPatch(
      before,
      { metronomeSongCalibration: cal(88), drumPatternBySegmentId: { v: 'T---' } },
      { now: T_EDIT, touchUpdatedAt: true },
    );
    const other = applyStanzaSongPatch(
      before,
      { metronomeSongCalibration: cal(133), drumPatternBySegmentId: { v: 'D---' } },
      { now: T_EDIT - 1, touchUpdatedAt: true },
    );

    const undone = stanzaSongRestoredByUndo(before, T_UNDO, mistake);
    const { nextRows } = mergeDriveRowsIntoLocalLibrary([undone], [pushed(other)]);

    expect(nextRows[0].metronomeSongCalibration?.bpm).toBe(133);
    expect(nextRows[0].drumPatternBySegmentId).toEqual({ v: 'D---' });
  });

  it('does not share nested objects with the stored snapshot', () => {
    const before = song({ id: 's', markers: [{ id: 'm', time: 0, label: 'A' }] });
    const undone = stanzaSongRestoredByUndo(before, T_UNDO);
    undone.markers[0].label = 'B';
    expect(before.markers[0].label).toBe('A');
  });
});

/**
 * Source scan, not a behaviour test: the workspace's undo closures are not reachable from a unit
 * test. It fails when an undo/redo puts a snapshot variable straight back into `songs`.
 */
describe('workspace undo restores go through stanzaSongRestoredByUndo', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(join(here, '../components/StanzaWorkspace.tsx'), 'utf8');

  it('still finds the restore sites it guards', () => {
    expect(src.match(/stanzaSongRestoredByUndo\(/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
  });

  it('has no raw snapshot put', () => {
    const raw = src.match(/songs\.put\(\s*(structuredClone\()?\s*\w*[Ss]nap\w*\s*\)?\s*\)/g) ?? [];
    expect(raw).toEqual([]);
  });
});
