import { encoreDb, getLibraryState, type RepertoireExtrasRow } from '../db/encoreDb';
import { clockAfter } from '../db/rowClock';
import { defaultRepertoireExtrasRow } from './repertoireWire';

/*
 * Originals have a table and a sync of their own, but their delete records travel with the library's
 * settings: the one thing that every device merges. `pullChangedOriginalsShards` deletes an original only
 * when it has a record here, never because Drive's list lacks it. The record of a song or a performance
 * is kept by the write that deletes it (`db/libraryWrites.ts`).
 */

async function changeDeletedOriginals(change: (records: Record<string, string>) => void): Promise<void> {
  await encoreDb.transaction('rw', encoreDb.repertoireExtras, encoreDb.libraryState, async () => {
    const settings: RepertoireExtrasRow =
      (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
    const deletedOriginalIds = { ...settings.deletedOriginalIds };
    change(deletedOriginalIds);
    await encoreDb.repertoireExtras.put({ ...settings, deletedOriginalIds, updatedAt: clockAfter(settings.updatedAt) });
    const state = await getLibraryState();
    await encoreDb.libraryState.put({ ...state, edits: state.edits + 1 });
  });
}

/** Record that the person deleted these originals. */
export function recordDeletedOriginalIds(ids: readonly string[]): Promise<void> {
  return changeDeletedOriginals((records) => {
    for (const id of ids) records[id] = clockAfter(records[id] ?? '');
  });
}

/** Undo of a delete. */
export function clearDeletedOriginalIds(ids: readonly string[]): Promise<void> {
  return changeDeletedOriginals((records) => {
    for (const id of ids) delete records[id];
  });
}
