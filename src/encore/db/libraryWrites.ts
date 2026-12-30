import type { Table } from 'dexie';
import {
  clearDeletedPerformanceIds,
  clearDeletedSongIds,
  recordDeletedPerformanceIds,
  recordDeletedSongIds,
} from '../drive/encoreRepertoireTombstones';
import { defaultRepertoireExtrasRow, maxUpdatedAt } from '../drive/repertoireWire';
import type { EncorePerformance, EncoreSong } from '../types';
import { sameJson } from '../utils/sameJson';
import { encoreDb, markDirtyRow, markDirtyRows, type RepertoireExtrasRow } from './encoreDb';
import { clockAfter } from './rowClock';

/*
 * Every change a person makes to the library goes through here, so that sync can count on three things:
 *
 * - The change, its push mark and its delete record are saved together. A sync in another tab never sees
 *   one without the others.
 * - Every written row gets a later clock than the row or delete record it replaces, also on a device
 *   whose clock runs behind. The newest clock wins a merge.
 * - Undo and redo are changes like any other: new clock, push mark, delete record.
 */

/** Takes a change back, or makes it again. */
export type LibraryWrite = { undo: () => Promise<void>; redo: () => Promise<void> };

type RowChange<T> = { put: T[]; remove: string[] };
type LibraryChange = { songs: RowChange<EncoreSong>; performances: RowChange<EncorePerformance> };

/** Change one table. Rows that already hold the same are left alone. `back` is the change that undoes it. */
async function changeRows<T extends { id: string; updatedAt: string }>(
  kind: 'song' | 'performance',
  table: Table<T, string>,
  { put, remove }: RowChange<T>,
  deletedAt: Record<string, string> = {},
) {
  const before = new Map<string, T>();
  for (const row of await table.bulkGet([...put.map((row) => row.id), ...remove])) {
    if (row) before.set(row.id, row);
  }
  const written = put
    .filter((row) => !sameJson(row, before.get(row.id)))
    .map((row) => {
      const replaced = [before.get(row.id)?.updatedAt ?? '', deletedAt[row.id] ?? ''].sort()[1]!;
      return row.updatedAt > replaced ? row : { ...row, updatedAt: clockAfter(replaced) };
    });
  const removed = remove.flatMap((id) => before.get(id) ?? []);
  await table.bulkPut(written);
  await table.bulkDelete(removed.map((row) => row.id));
  await markDirtyRows([
    ...written.map((row) => ({ kind, rowId: row.id, op: 'upsert' as const })),
    ...removed.map((row) => ({ kind, rowId: row.id, op: 'delete' as const })),
  ]);
  const back: RowChange<T> = {
    put: [...written.flatMap((row) => before.get(row.id) ?? []), ...removed],
    remove: written.filter((row) => !before.has(row.id)).map((row) => row.id),
  };
  return { writtenIds: written.map((row) => row.id), removed, back };
}

/** Run `run` as one step: nothing in this tab or another can change the library in the middle of it. */
export function inLibraryTransaction<T>(run: () => Promise<T>): Promise<T> {
  const { songs, performances, repertoireExtras, dirtySync, syncMeta } = encoreDb;
  return encoreDb.transaction('rw', [songs, performances, repertoireExtras, dirtySync, syncMeta], run);
}

function applyChange(change: LibraryChange): Promise<LibraryChange> {
  const { songs, performances, repertoireExtras } = encoreDb;
  return inLibraryTransaction(async () => {
    const extras = await repertoireExtras.get('default');
    // A song takes its performances with it.
    const ofRemovedSongs = await performances.where('songId').anyOf(change.songs.remove).primaryKeys();
    const song = await changeRows('song', songs, change.songs, extras?.deletedSongIds);
    const performance = await changeRows(
      'performance',
      performances,
      {
        put: change.performances.put,
        remove: [...new Set([...change.performances.remove, ...ofRemovedSongs])],
      },
      extras?.deletedPerformanceIds,
    );
    const deletedAt = clockAfter(maxUpdatedAt(song.removed, performance.removed));
    await recordDeletedSongIds(song.removed.map((row) => row.id), deletedAt);
    await recordDeletedPerformanceIds(performance.removed.map((row) => row.id), deletedAt);
    await clearDeletedSongIds(song.writtenIds);
    await clearDeletedPerformanceIds(performance.writtenIds);
    return { songs: song.back, performances: performance.back };
  });
}

/** Apply `change` with `apply`, which returns the change that takes it back. */
async function reversible<Change>(change: Change, apply: (change: Change) => Promise<Change>): Promise<LibraryWrite> {
  let back = await apply(change);
  const swap = async () => {
    back = await apply(back);
  };
  return { undo: swap, redo: swap };
}

export function saveLibraryRows(rows: {
  songs?: EncoreSong[];
  performances?: EncorePerformance[];
}): Promise<LibraryWrite> {
  return reversible(
    { songs: { put: rows.songs ?? [], remove: [] }, performances: { put: rows.performances ?? [], remove: [] } },
    applyChange,
  );
}

/** Deleting a song deletes its performances too. */
export function deleteLibraryRows(ids: { songIds?: string[]; performanceIds?: string[] }): Promise<LibraryWrite> {
  return reversible(
    { songs: { put: [], remove: ids.songIds ?? [] }, performances: { put: [], remove: ids.performanceIds ?? [] } },
    applyChange,
  );
}

/** Change a performance as it is now. Does nothing when it has been deleted meanwhile. */
export function updatePerformance(id: string, change: (now: EncorePerformance) => EncorePerformance): Promise<void> {
  return inLibraryTransaction(async () => {
    const now = await encoreDb.performances.get(id);
    if (now) await saveLibraryRows({ performances: [change(now)] });
  });
}

export type RepertoireSettings = Partial<Omit<RepertoireExtrasRow, 'id' | 'updatedAt'>>;

/** Change the settings named in `patch`. Undo puts back only those. */
export function saveRepertoireSettings(patch: RepertoireSettings): Promise<LibraryWrite> {
  return reversible(patch, (next) =>
    inLibraryTransaction(async () => {
      const current = (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow('');
      const back: RepertoireSettings = Object.fromEntries(
        (Object.keys(next) as (keyof RepertoireSettings)[]).map((key) => [key, current[key]]),
      );
      // Saving what is already there is not a change, and must not beat a change from another device.
      if (!sameJson(next, back)) {
        await encoreDb.repertoireExtras.put({ ...current, ...next, updatedAt: clockAfter(current.updatedAt) });
        await markDirtyRow('extras', 'default');
      }
      return back;
    }),
  );
}
