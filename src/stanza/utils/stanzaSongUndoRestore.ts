import type { StanzaSong } from '../db/stanzaDb';

/**
 * The row an undo or redo writes when it puts back a whole-song snapshot.
 *
 * An undo is a new edit, so it gets a new `updatedAt`. Writing the snapshot's own stamp moves the
 * row back in time, and Drive merge decides by `updatedAt`: once the edit has been pushed, the
 * remote copy is newer than the undone row, so the next sync takes the remote side and the edit
 * comes back. `mergePracticeMarkers` also assumes an undo bumps `updatedAt`: a restored section
 * only outlives its tombstone when its row was touched after the delete.
 *
 * Every snapshot restore in Stanza goes through here; `stanzaSongUndoRestore.test.ts` checks
 * that no workspace undo puts a snapshot back by hand.
 */
export function stanzaSongRestoredByUndo(snapshot: StanzaSong, now: number = Date.now()): StanzaSong {
  return { ...structuredClone(snapshot), updatedAt: now };
}
