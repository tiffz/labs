import type { LabsUndoCommit } from '../../shared/undo/LabsUndoContext';
import { recordStanzaSongRemoved, restoreStanzaSong } from '../drive/stanzaDriveTombstones';
import { stanzaSongRestoredByUndo } from '../utils/stanzaSongUndoRestore';
import { stanzaDb, type StanzaSong } from './stanzaDb';

/**
 * Undo step for a song just added. `wasRemoved`: the add brought back a song removed earlier, so the
 * undo removes the song everywhere again, and not only this row.
 */
export function undoAddedStanzaSong(
  row: StanzaSong,
  wasRemoved: boolean,
  select: (next: (current: string | null) => string | null) => void,
): LabsUndoCommit {
  const { id } = row;
  const added = structuredClone(row);
  return {
    undo: async () => {
      recordStanzaSongRemoved(wasRemoved ? row : { id });
      await stanzaDb.takes.where('songId').equals(id).delete();
      await stanzaDb.songs.delete(id);
      select((current) => (current === id ? null : current));
    },
    redo: async () => {
      restoreStanzaSong(row);
      await stanzaDb.songs.put(stanzaSongRestoredByUndo(added));
      select(() => id);
    },
  };
}
