import { stampFieldUndo } from '../../shared/drive/fieldEditClocks';
import type { StanzaSong } from '../db/stanzaDb';
import { STANZA_CLOCKED_FIELDS } from './stanzaSongMetadataMerge';

/**
 * The row an undo or redo writes when it puts back a whole-song snapshot.
 *
 * An undo is a new edit, so it gets a new `updatedAt`. Writing the snapshot's own stamp moves the
 * row back in time, and Drive merge decides by `updatedAt`: once the edit has been pushed, the
 * remote copy is newer than the undone row, so the next sync takes the remote side and the edit
 * comes back. `mergePracticeMarkers` also assumes an undo bumps `updatedAt`: a restored section
 * only outlives its tombstone when its row was touched after the delete.
 *
 * `undone` is the other side of the edit: the fields that differ get a new clock too.
 *
 * Every snapshot restore in Stanza goes through here; `stanzaSongUndoRestore.test.ts` checks
 * that no workspace undo puts a snapshot back by hand.
 */
export function stanzaSongRestoredByUndo(
  snapshot: StanzaSong,
  now: number = Date.now(),
  undone: StanzaSong = snapshot,
): StanzaSong {
  const restored = { ...structuredClone(snapshot), updatedAt: now };
  return stampFieldUndo(undone, restored, STANZA_CLOCKED_FIELDS, new Date(now).toISOString());
}
