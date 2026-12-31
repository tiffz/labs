/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A device writes an Originals shard only over the version it already merged.
 *
 * Before this, the push read the manifest, wrote every dirty row's shard with no precondition,
 * then wrote the manifest back with none either. Encore pushes after every edit without pulling,
 * so a device open for an afternoon overwrote any song another device had saved since, and a
 * manifest save landing mid-push was dropped. The local clock could not catch it: it is newer only
 * because of this device's own edit.
 *
 * Runs against an in-memory Drive that bumps `modifiedTime` and the etag on every save and
 * enforces If-Match.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirtySyncRow, RepertoireExtrasRow, SyncMetaRow } from '../../db/encoreDb';
import { normalizeEncoreOriginalSong, type EncoreOriginalSong, type OriginalAudioTake } from '../types';
import type { OriginalTakeBlobRow } from '../originalTakeLocalAudio';

interface InMemoryTable<T> {
  rows: T[];
  toArray: () => Promise<T[]>;
  get: (id: string) => Promise<T | undefined>;
  put: (item: T) => Promise<void>;
  delete: (id: string) => Promise<void>;
  bulkDelete: (ids: string[]) => Promise<void>;
  toCollection: () => { primaryKeys: () => Promise<string[]> };
  where: (field: string) => { equals: (value: unknown) => { delete: () => Promise<void>; toArray: () => Promise<T[]> } };
}

function makeTable<T extends { id: string }>(initial: T[] = []): InMemoryTable<T> {
  const tbl: InMemoryTable<T> = {
    rows: [...initial],
    toArray: async () => [...tbl.rows],
    get: async (id) => tbl.rows.find((r) => r.id === id),
    put: async (item) => {
      const idx = tbl.rows.findIndex((r) => r.id === item.id);
      if (idx >= 0) tbl.rows[idx] = item;
      else tbl.rows.push(item);
    },
    delete: async (id) => {
      tbl.rows = tbl.rows.filter((r) => r.id !== id);
    },
    bulkDelete: async (ids) => {
      tbl.rows = tbl.rows.filter((r) => !ids.includes(r.id));
    },
    toCollection: () => ({ primaryKeys: async () => tbl.rows.map((r) => r.id) }),
    where: (field) => ({
      equals: (value) => ({
        delete: async () => {
          tbl.rows = tbl.rows.filter((r) => (r as any)[field] !== value);
        },
        toArray: async () => tbl.rows.filter((r) => (r as any)[field] === value),
      }),
    }),
  };
  return tbl;
}

import { createInMemoryDriveFake, type InMemoryDriveFile } from '../../../shared/drive/test/inMemoryDriveFake';

const state = vi.hoisted(() => ({
  originals: null as any,
  blobs: null as any,
  extras: null as any,
  dirty: null as any,
  syncMeta: {} as any,
  drive: null as any,
  /** Every file whose content was read, in order. */
  mediaReads: [] as string[],
  onRead: undefined as ((id: string) => void) | undefined,
}));

const MANIFEST = 'manifest-file';

function drive(): ReturnType<typeof createInMemoryDriveFake> {
  if (!state.drive) state.drive = createInMemoryDriveFake({ idPrefix: 'shard-' });
  return state.drive as ReturnType<typeof createInMemoryDriveFake>;
}
function files(): Map<string, InMemoryDriveFile> {
  return drive().files;
}
function tick(): string {
  return drive().tick();
}
function putFile(id: string, content: string): InMemoryDriveFile {
  return drive().putFile(id, content);
}

vi.mock('../../db/encoreDb', () => ({
  encoreDb: {
    transaction: async (_mode: string, ...rest: unknown[]) => (rest.at(-1) as () => unknown)(),
    get originals() {
      return state.originals;
    },
    get originalTakeBlobs() {
      return state.blobs;
    },
    get repertoireExtras() {
      return state.extras;
    },
    get dirtySync() {
      return state.dirty;
    },
  },
  getSyncMeta: async () => ({ ...state.syncMeta }),
  patchSyncMeta: async (patch: Partial<SyncMetaRow>) => {
    state.syncMeta = { ...state.syncMeta, ...patch, id: 'default' };
  },
  markDirtyRow: async (kind: DirtySyncRow['kind'], rowId: string, op: DirtySyncRow['op'] = 'upsert') => {
    await state.dirty.put({ id: `${kind}:${rowId}`, kind, rowId, op, markedAt: tick() });
  },
  takeDirtyRows: async () => [...state.dirty.rows],
  clearDirtyRows: async (entries: Array<string | { id: string; markedAt: string }>) => {
    state.dirty.rows = state.dirty.rows.filter((r: DirtySyncRow) => {
      const match = entries.find((e) => (typeof e === 'string' ? e === r.id : e.id === r.id));
      if (!match) return true;
      return typeof match === 'string' ? false : match.markedAt !== r.markedAt;
    });
  },
}));

vi.mock('../../drive/driveFetch', () => ({
  driveListFiles: async () => ({ files: [{ id: 'subfolder' }] }),
  driveCreateFolder: async () => ({ id: 'subfolder' }),
  driveCreateJsonFile: async (_t: string, body: string, name: string) => {
    const f = drive().addFile(name, 'subfolder', 'application/json', body);
    return { id: f.id, modifiedTime: f.modifiedTime, etag: drive().etagOf(f) };
  },
  driveGetFileMetadata: async (_t: string, id: string, _fields: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    return drive().getMetadata(id);
  },
  driveGetMedia: async (_t: string, id: string, signal?: AbortSignal) => {
    state.mediaReads.push(id);
    state.onRead?.(id);
    signal?.throwIfAborted();
    return drive().getById(id).content;
  },
  drivePatchJsonMedia: async (_t: string, id: string, body: string, ifMatch: string | undefined, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const written = drive().patchContent(id, body, ifMatch);
    // Drive got it all the same. The app does not hear of it.
    signal?.throwIfAborted();
    return written;
  },
  driveTrashFile: async (_t: string, id: string) => {
    drive().trash(id);
  },
}));

vi.mock('../../drive/bootstrapFolders', () => ({
  ensureEncoreDriveLayout: async () => ({ rootFolderId: 'root-folder' }),
}));

import { pullChangedOriginalsShards, pushOriginalsDirtyShards } from './originalsSharded';

type Manifest = { version: 1; exportedAt: string; originals: Record<string, { fileId: string; updatedAt: string }> };

function manifest(): Manifest {
  return JSON.parse(files().get(MANIFEST)!.content) as Manifest;
}
function writeManifestAsAnotherDevice(m: Manifest): void {
  putFile(MANIFEST, JSON.stringify(m));
}
function shardOf(id: string): EncoreOriginalSong | undefined {
  const entry = manifest().originals[id];
  const f = entry && files().get(entry.fileId);
  return f && !f.trashed ? (JSON.parse(f.content) as EncoreOriginalSong) : undefined;
}

function take(id: string): OriginalAudioTake {
  return { id, label: id, timestamp: 1, source: 'recorded', driveFileId: `${id}-audio` };
}

function song(id: string, updatedAt: string, takes: OriginalAudioTake[]): EncoreOriginalSong {
  return normalizeEncoreOriginalSong({
    id,
    title: id,
    key: 'C',
    tempo: 100,
    lyricsAndChords: 'verse',
    takes,
    mainTakeId: null,
    history: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
  } as unknown as EncoreOriginalSong);
}

/** Another device saved `row`: its shard and manifest entry now name that version. */
function savedOnAnotherDevice(row: EncoreOriginalSong): void {
  const m = manifest();
  const fileId = m.originals[row.id]?.fileId ?? `shard-elsewhere-${row.id}`;
  putFile(fileId, JSON.stringify(row));
  m.originals[row.id] = { fileId, updatedAt: row.updatedAt };
  writeManifestAsAnotherDevice(m);
}

async function editLocally(row: EncoreOriginalSong): Promise<void> {
  await state.originals.put(row);
  await state.dirty.put({ id: `original:${row.id}`, kind: 'original', rowId: row.id, op: 'upsert', markedAt: tick() });
}

const T0 = '2026-05-01T00:00:00.000Z';
const T1 = '2026-05-02T00:00:00.000Z';
const T2 = '2026-05-03T00:00:00.000Z';

beforeEach(() => {
  state.originals = makeTable<EncoreOriginalSong>();
  state.blobs = makeTable<OriginalTakeBlobRow>();
  state.extras = makeTable<RepertoireExtrasRow>();
  state.dirty = makeTable<DirtySyncRow>();
  state.syncMeta = {
    id: 'default',
    originalsFolderId: 'originals-folder',
    originalsManifestFileId: MANIFEST,
  } as SyncMetaRow;
  drive().reset();
  state.mediaReads = [];
  state.onRead = undefined;
  putFile(MANIFEST, JSON.stringify({ version: 1, exportedAt: T0, originals: {} }));
});

/** This device pushed `row`, so it holds exactly the version on Drive. */
async function syncedHere(row: EncoreOriginalSong): Promise<void> {
  await editLocally(row);
  await pushOriginalsDirtyShards('token');
}

describe('Originals push: only over the version this device merged', () => {
  it('merges a song another device saved since, instead of overwriting it', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    savedOnAnotherDevice(song('x', T1, [take('first'), take('theirs')]));
    // Edited here later, without pulling: the local clock is newer, the content is not.
    await editLocally(song('x', T2, [take('first'), take('mine')]));

    await pushOriginalsDirtyShards('token');

    const onDrive = shardOf('x')!;
    expect(onDrive.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'theirs']);
    const local = (await state.originals.get('x')) as EncoreOriginalSong;
    expect(local.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'theirs']);
  });

  it('merges first on a device that synced before this fix and recorded no versions', async () => {
    savedOnAnotherDevice(song('x', T1, [take('theirs')]));
    await state.originals.put(song('x', T0, []));
    await editLocally(song('x', T2, [take('mine')]));
    expect(state.syncMeta.originalsSyncedClocks).toBeUndefined();

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['mine', 'theirs']);
  });

  it('writes over its own last save without merging it back in', async () => {
    // Merging its own older copy would bring back a take the user just deleted here.
    await syncedHere(song('x', T0, [take('keep'), take('deleted-here')]));
    await editLocally(song('x', T1, [take('keep')]));
    state.mediaReads = [];

    await pushOriginalsDirtyShards('token');

    expect(state.mediaReads).toEqual([MANIFEST]);
    expect(shardOf('x')!.takes.map((t) => t.id)).toEqual(['keep']);
  });

  it('a pull leaves an unpushed edit alone while Drive still holds the version merged here', async () => {
    // Merging the older copy back in would bring back the take this edit deleted.
    await syncedHere(song('x', T0, [take('keep'), take('deleted-here')]));
    await editLocally(song('x', T1, [take('keep')]));

    await pullChangedOriginalsShards('token');

    const local = (await state.originals.get('x')) as EncoreOriginalSong;
    expect(local.takes.map((t) => t.id)).toEqual(['keep']);
  });

  it('an undone edit stays undone when another song makes the push pull first', async () => {
    await syncedHere(song('x', T0, [take('keep')]));
    await syncedHere(song('x', T1, [take('keep'), take('undone')]));
    await syncedHere(song('y', T0, []));
    // Undo writes back the earlier row, older clock and all.
    await editLocally(song('x', T0, [take('keep')]));
    savedOnAnotherDevice(song('y', T1, [take('theirs')]));
    await editLocally(song('y', T2, [take('mine')]));

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id)).toEqual(['keep']);
    const local = (await state.originals.get('x')) as EncoreOriginalSong;
    expect(local.takes.map((t) => t.id)).toEqual(['keep']);
    expect(shardOf('y')!.takes.map((t) => t.id).sort()).toEqual(['mine', 'theirs']);
  });

  it('a missing shard does not block the push; it is written back from local', async () => {
    await syncedHere(song('x', T0, [take('keep')]));
    files().delete(manifest().originals.x!.fileId);
    // A device from before recorded versions, so the push has to pull first.
    state.syncMeta = { ...state.syncMeta, originalsSyncedClocks: undefined };
    await editLocally(song('x', T1, [take('keep'), take('mine')]));

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id)).toEqual(['keep', 'mine']);
  });

  it('one unreadable shard does not stop the pull merging the rest', async () => {
    await syncedHere(song('x', T0, []));
    await syncedHere(song('y', T0, []));
    savedOnAnotherDevice(song('x', T1, [take('theirs-x')]));
    putFile(manifest().originals.x!.fileId, '{"not json');
    savedOnAnotherDevice(song('y', T1, [take('theirs-y')]));

    await pullChangedOriginalsShards('token');

    const y = (await state.originals.get('y')) as EncoreOriginalSong;
    expect(y.takes.map((t) => t.id)).toEqual(['theirs-y']);
  });

  it('a manifest save that lands mid-push is pulled and kept, not overwritten', async () => {
    await syncedHere(song('x', T0, []));
    await editLocally(song('x', T1, [take('mine')]));
    drive().beforePatch = {
      fileId: MANIFEST,
      run: () => savedOnAnotherDevice(song('y', T1, [take('theirs')])),
    };

    await pushOriginalsDirtyShards('token');

    expect(Object.keys(manifest().originals).sort()).toEqual(['x', 'y']);
    expect(shardOf('x')!.takes.map((t) => t.id)).toEqual(['mine']);
    expect(await state.originals.get('y')).toBeDefined();
  });

  it('a delete that another device edited afterwards is pushed as that edit', async () => {
    await syncedHere(song('x', T0, []));
    // Deleted here at T1 (tombstone + pending delete), then edited elsewhere at T2.
    await state.originals.delete('x');
    await state.extras.put({ id: 'default', deletedOriginalIds: { x: T1 } } as unknown as RepertoireExtrasRow);
    await state.dirty.put({ id: 'original:x', kind: 'original', rowId: 'x', op: 'delete', markedAt: tick() });
    savedOnAnotherDevice(song('x', T2, [take('theirs')]));

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')?.takes.map((t) => t.id)).toEqual(['theirs']);
    expect(await state.originals.get('x')).toBeDefined();
  });

  it('an undone create stays deleted when the push has to pull first', async () => {
    // Undoing a create deletes the row with no tombstone. The pull this push needs (for `y`)
    // must not bring `x` back.
    await syncedHere(song('x', T0, []));
    await syncedHere(song('y', T0, []));
    await state.originals.delete('x');
    await state.dirty.put({ id: 'original:x', kind: 'original', rowId: 'x', op: 'delete', markedAt: tick() });
    savedOnAnotherDevice(song('y', T1, [take('theirs')]));
    await editLocally(song('y', T2, [take('mine')]));

    await pushOriginalsDirtyShards('token');

    expect(manifest().originals.x).toBeUndefined();
    expect(await state.originals.get('x')).toBeUndefined();
    expect(shardOf('y')!.takes.map((t) => t.id).sort()).toEqual(['mine', 'theirs']);
  });

  it('a pull records the versions it merged, so the next push writes without pulling again', async () => {
    savedOnAnotherDevice(song('x', T1, [take('theirs')]));
    await pullChangedOriginalsShards('token');
    await editLocally(song('x', T2, [take('theirs'), take('mine')]));
    state.mediaReads = [];

    await pushOriginalsDirtyShards('token');

    // Only the manifest was read: no pull, no shard fetched to merge.
    expect(state.mediaReads).toEqual([MANIFEST]);
    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['mine', 'theirs']);
    expect(state.syncMeta.originalsSyncedClocks).toEqual({ x: T2 });
  });
});

/** One device's local state. The Drive fake is shared, as Drive is. */
interface Device {
  originals: InMemoryTable<EncoreOriginalSong>;
  blobs: InMemoryTable<OriginalTakeBlobRow>;
  extras: InMemoryTable<RepertoireExtrasRow>;
  dirty: InMemoryTable<DirtySyncRow>;
  syncMeta: SyncMetaRow;
}

let onDevice: Device | null = null;

function newDevice(): Device {
  return {
    originals: makeTable<EncoreOriginalSong>(),
    blobs: makeTable<OriginalTakeBlobRow>(),
    extras: makeTable<RepertoireExtrasRow>(),
    dirty: makeTable<DirtySyncRow>(),
    syncMeta: { id: 'default', originalsFolderId: 'originals-folder', originalsManifestFileId: MANIFEST } as SyncMetaRow,
  };
}

/** Switch the code under test to `d`'s local state, keeping the current device's. */
function switchTo(d: Device): void {
  if (onDevice) onDevice.syncMeta = state.syncMeta;
  state.originals = d.originals;
  state.blobs = d.blobs;
  state.extras = d.extras;
  state.dirty = d.dirty;
  state.syncMeta = d.syncMeta;
  onDevice = d;
}

async function sync(d: Device): Promise<void> {
  switchTo(d);
  await pushOriginalsDirtyShards('token');
  await pullChangedOriginalsShards('token');
}

async function takeIdsOn(d: Device, id: string): Promise<string[]> {
  switchTo(d);
  const row = (await state.originals.get(id)) as EncoreOriginalSong | undefined;
  return (row?.takes ?? []).map((t) => t.id).sort();
}

function withNotes(t: OriginalAudioTake, notes: string): OriginalAudioTake {
  return { ...t, notes };
}

describe('Originals merge: Drive gets a clock the device it merged from has not seen', () => {
  beforeEach(() => {
    onDevice = null;
  });

  it('the device that saved the newer clock pulls a merge that added to its save', async () => {
    const a = newDevice();
    const b = newDevice();
    switchTo(a);
    await syncedHere(song('x', T0, [take('first')]));
    switchTo(b);
    await pullChangedOriginalsShards('token');
    // B edits offline. Its clock is older than A's next save, but its take is new.
    await editLocally(song('x', T1, [take('first'), take('b-take')]));
    switchTo(a);
    await syncedHere(song('x', T2, [take('first'), take('a-take')]));

    switchTo(b);
    await pushOriginalsDirtyShards('token');
    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['a-take', 'b-take', 'first']);

    // Before the fix the merge kept A's clock, so A's pull judged it unchanged and skipped it.
    switchTo(a);
    await pullChangedOriginalsShards('token');
    expect(await takeIdsOn(a, 'x')).toEqual(['a-take', 'b-take', 'first']);
  });

  it('two devices that merged each other stop rewriting the song', async () => {
    // The same take edited on both, equally rich: a merge that preferred its own side on a tie
    // would hand each device a "new" version forever once merges get fresh clocks.
    const a = newDevice();
    const b = newDevice();
    switchTo(a);
    await syncedHere(song('x', T0, [take('first')]));
    switchTo(b);
    await pullChangedOriginalsShards('token');
    await editLocally(song('x', T1, [withNotes(take('first'), 'b notes'), take('b-take')]));
    switchTo(a);
    await syncedHere(song('x', T2, [withNotes(take('first'), 'a notes'), take('a-take')]));

    for (let round = 0; round < 3; round += 1) {
      await sync(b);
      await sync(a);
    }
    const settled = files().get(MANIFEST)!.version;
    await sync(b);
    await sync(a);

    expect(files().get(MANIFEST)!.version).toBe(settled);
    expect(await takeIdsOn(a, 'x')).toEqual(['a-take', 'b-take', 'first']);
    expect(await takeIdsOn(b, 'x')).toEqual(['a-take', 'b-take', 'first']);
    switchTo(a);
    expect(state.dirty.rows).toEqual([]);
  });
});

describe('Originals push: a shard write only over the shard version checked', () => {
  beforeEach(() => {
    onDevice = null;
  });

  it('a shard another device writes after the check is merged, not overwritten', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    await editLocally(song('x', T1, [take('first'), take('mine')]));
    const shardId = manifest().originals.x!.fileId;
    // Another device's push lands its shard between this push's check and its shard write;
    // its manifest write has not landed yet.
    drive().beforePatch = {
      fileId: shardId,
      run: () => putFile(shardId, JSON.stringify(song('x', T2, [take('first'), take('theirs')]))),
    };

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'theirs']);
    const local = (await state.originals.get('x')) as EncoreOriginalSong;
    expect(local.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'theirs']);
  });

  it('a shard newer than the manifest (another push in flight) is merged before writing', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    const shardId = manifest().originals.x!.fileId;
    // Another device wrote its shard before this push read anything; its manifest is still on
    // its way, so the manifest names the version this device merged.
    putFile(shardId, JSON.stringify(song('x', T2, [take('first'), take('theirs')])));
    await editLocally(song('x', T1, [take('first'), take('mine')]));

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'theirs']);
  });

  it('its own shard left newer than the manifest is not merged back over a later removal', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    await editLocally(song('x', T1, [take('first'), take('removed-later')]));
    // This push writes its shard, then its manifest write fails.
    drive().beforePatch = {
      fileId: MANIFEST,
      run: () => {
        throw new Error('network dropped');
      },
    };
    await expect(pushOriginalsDirtyShards('token')).rejects.toThrow('network dropped');
    // The user then removes the take. Merging the shard back would restore it.
    await editLocally(song('x', T2, [take('first')]));

    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id)).toEqual(['first']);
    const local = (await state.originals.get('x')) as EncoreOriginalSong;
    expect(local.takes.map((t) => t.id)).toEqual(['first']);
  });

  it('its own shard left newer than the manifest by a failed push does not block the next', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    const shardId = manifest().originals.x!.fileId;
    const mine = song('x', T1, [take('first'), take('mine')]);
    await editLocally(mine);
    // The last push wrote this shard, then failed before the manifest.
    putFile(shardId, JSON.stringify(mine));

    await pushOriginalsDirtyShards('token');
    await editLocally(song('x', T2, [take('first'), take('mine'), take('more')]));
    await pushOriginalsDirtyShards('token');

    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['first', 'mine', 'more']);
    expect(state.dirty.rows).toEqual([]);
  });

  it('preserves a local edit made while a push is in flight so the next push uploads it', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    await editLocally(song('x', T1, [take('first'), take('v1')]));
    // Simulate a second local edit landing after the shard body was uploaded and right before the manifest PATCH completes.
    drive().beforePatch = {
      fileId: MANIFEST,
      run: () => {
        void editLocally(song('x', T2, [take('first'), take('v1'), take('v2')]));
      },
    };

    await pushOriginalsDirtyShards('token');

    // The mid-flight edit has a newer markedAt, so clearDirtyRows must leave it dirty and the next push must deliver v2.
    expect(state.dirty.rows.map((r: DirtySyncRow) => r.id)).toEqual(['original:x']);
    await pushOriginalsDirtyShards('token');
    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['first', 'v1', 'v2']);
    expect(state.dirty.rows).toEqual([]);
  });

  it('writes nothing more once the app has given up on it, so an old push does not land over a new one', async () => {
    await syncedHere(song('x', T0, []));
    await syncedHere(song('y', T0, []));
    await editLocally(song('x', T1, [take('mine')]));
    await editLocally(song('y', T1, [take('mine')]));
    const giveUp = new AbortController();
    drive().beforePatch = { fileId: manifest().originals.x!.fileId, run: () => giveUp.abort() };

    await expect(pushOriginalsDirtyShards('token', giveUp.signal)).rejects.toThrow();

    expect(shardOf('y')!.takes).toEqual([]);
    expect(manifest().originals.y!.updatedAt).toBe(T0);
    expect(state.dirty.rows.map((r: DirtySyncRow) => r.rowId)).toEqual(['x', 'y']);

    await pushOriginalsDirtyShards('token');
    expect([shardOf('x')!, shardOf('y')!].map((s) => s.takes.map((t) => t.id))).toEqual([['mine'], ['mine']]);
    expect(state.dirty.rows).toEqual([]);
  });

  it('creates a fresh un-trashed shard instead of patching a trashed shard on Drive (Row 59)', async () => {
    await syncedHere(song('x', T0, [take('first')]));
    const trashedId = manifest().originals.x!.fileId;
    const trashedVersionBefore = files().get(trashedId)!.version;
    // Real Drive serves a trashed file by id with trashed=true (not 404).
    files().get(trashedId)!.trashed = true;

    await editLocally(song('x', T1, [take('first'), take('after-trash')]));
    await pushOriginalsDirtyShards('token');

    const nextId = manifest().originals.x!.fileId;
    expect(nextId).not.toBe(trashedId);
    expect(files().get(nextId)!.trashed).toBe(false);
    expect(files().get(trashedId)!.version).toBe(trashedVersionBefore);
    expect(shardOf('x')!.takes.map((t) => t.id).sort()).toEqual(['after-trash', 'first']);
  });
});
