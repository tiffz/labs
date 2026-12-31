/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Characterization tests for the P0 originals data-loss class.
 *
 * Three code facts used to compose into silent, total loss of the user's songwriting:
 *   1. `pullChangedOriginalsShards` deleted every local original absent from the remote manifest.
 *   2. `ensureOriginalsDriveLayout` writes an **empty** manifest when Drive has none.
 *   3. `runSync` pulled originals before pushing them, and the repertoire pull's `dirtySync.clear()`
 *      wiped the `kind: 'original'` rows that would have driven the push.
 *
 * So a first Drive sign-in from a device holding local originals deleted all of them, and no
 * tombstone existed to distinguish "deleted on a peer" from "not pushed yet".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirtySyncRow, RepertoireExtrasRow, SyncMetaRow } from '../../db/encoreDb';
import type { EncoreOriginalSong } from '../types';
import type { OriginalTakeBlobRow } from '../originalTakeLocalAudio';

interface InMemoryTable<T> {
  rows: T[];
  toArray: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  bulkDelete: ReturnType<typeof vi.fn>;
  toCollection: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
}

function makeTable<T extends { id: string }>(initial: T[] = []): InMemoryTable<T> {
  const tbl: InMemoryTable<T> = {
    rows: [...initial],
    toArray: vi.fn(async () => [...tbl.rows]),
    get: vi.fn(async (id: string) => tbl.rows.find((r) => r.id === id)),
    put: vi.fn(async (item: T) => {
      const idx = tbl.rows.findIndex((r) => r.id === item.id);
      if (idx >= 0) tbl.rows[idx] = item;
      else tbl.rows.push(item);
    }),
    delete: vi.fn(async (id: string) => {
      tbl.rows = tbl.rows.filter((r) => r.id !== id);
    }),
    bulkDelete: vi.fn(async (ids: string[]) => {
      tbl.rows = tbl.rows.filter((r) => !ids.includes(r.id));
    }),
    toCollection: vi.fn(() => ({
      primaryKeys: vi.fn(async () => tbl.rows.map((r) => r.id)),
    })),
    where: vi.fn((field: string) => ({
      equals: (value: unknown) => ({
        delete: vi.fn(async () => {
          tbl.rows = tbl.rows.filter((r) => (r as any)[field] !== value);
        }),
        toArray: vi.fn(async () => tbl.rows.filter((r) => (r as any)[field] === value)),
      }),
    })),
  };
  return tbl;
}

let originalsTable: InMemoryTable<EncoreOriginalSong>;
let blobsTable: InMemoryTable<OriginalTakeBlobRow>;
let extrasTable: InMemoryTable<RepertoireExtrasRow>;
let dirtyTable: InMemoryTable<DirtySyncRow>;
let syncMetaState: SyncMetaRow;
let remoteManifestJson: string;
// `vi.mock` factories are hoisted above module scope, so the spy must be too.
const { markDirtyRowMock } = vi.hoisted(() => ({ markDirtyRowMock: vi.fn(async () => undefined) }));

vi.mock('../../db/encoreDb', () => ({
  encoreDb: {
    transaction: async (_mode: string, ...rest: unknown[]) => (rest.at(-1) as () => unknown)(),
    get originals() {
      return originalsTable;
    },
    get originalTakeBlobs() {
      return blobsTable;
    },
    get repertoireExtras() {
      return extrasTable;
    },
    get dirtySync() {
      return dirtyTable;
    },
  },
  getSyncMeta: vi.fn(async () => ({ ...syncMetaState })),
  patchSyncMeta: vi.fn(async (patch: Partial<SyncMetaRow>) => {
    syncMetaState = { ...syncMetaState, ...patch, id: 'default' };
  }),
  markDirtyRow: markDirtyRowMock,
  takeDirtyRows: vi.fn(async () => [...dirtyTable.rows]),
  clearDirtyRows: vi.fn(async (entries: Array<string | { id: string; markedAt: string }>) => {
    dirtyTable.rows = dirtyTable.rows.filter((r) => {
      const match = entries.find((e) => (typeof e === 'string' ? e === r.id : e.id === r.id));
      if (!match) return true;
      return typeof match === 'string' ? false : match.markedAt !== r.markedAt;
    });
  }),
}));

vi.mock('../../drive/driveFetch', () => ({
  driveCreateFolder: vi.fn(async () => ({ id: 'folder-id' })),
  driveCreateJsonFile: vi.fn(async () => ({ id: 'manifest-file-id' })),
  driveGetFileMetadata: vi.fn(async () => ({
    id: 'manifest-file-id',
    modifiedTime: '2026-05-01T10:00:00.000Z',
  })),
  driveGetMedia: vi.fn(async () => remoteManifestJson),
  driveListFiles: vi.fn(async () => ({ files: [{ id: 'manifest-file-id' }] })),
  drivePatchJsonMedia: vi.fn(async () => ({ id: 'manifest-file-id' })),
  driveTrashFile: vi.fn(async () => undefined),
}));

vi.mock('../../drive/bootstrapFolders', () => ({
  ensureEncoreDriveLayout: vi.fn(async () => ({ rootFolderId: 'root-folder-id' })),
}));

import { driveGetMedia } from '../../drive/driveFetch';
import { pullChangedOriginalsShards } from './originalsSharded';

function original(id: string, updatedAt: string): EncoreOriginalSong {
  return {
    id,
    title: id,
    key: 'C',
    tempo: 100,
    lyricsAndChords: 'verse',
    takes: [],
    mainTakeId: null,
    history: [],
    createdAt: updatedAt,
    updatedAt,
  } as EncoreOriginalSong;
}

function blob(songId: string, takeId: string): OriginalTakeBlobRow {
  return {
    id: `${songId}:${takeId}`,
    songId,
    takeId,
    mimeType: 'audio/mpeg',
    blob: new Blob(['x']),
    updatedAt: '2026-05-01T00:00:00.000Z',
  };
}

beforeEach(() => {
  originalsTable = makeTable<EncoreOriginalSong>();
  blobsTable = makeTable<OriginalTakeBlobRow>();
  extrasTable = makeTable<RepertoireExtrasRow>();
  dirtyTable = makeTable<DirtySyncRow>();
  syncMetaState = {
    id: 'default',
    originalsFolderId: 'originals-folder-id',
    originalsManifestFileId: 'manifest-file-id',
  } as SyncMetaRow;
  remoteManifestJson = JSON.stringify({ version: 1, originals: {} });
  markDirtyRowMock.mockClear();
  (driveGetMedia as any).mockImplementation(async () => remoteManifestJson);
});

describe('pullChangedOriginalsShards — delete policy', () => {
  it('does NOT delete a local original merely because the remote manifest omits it', async () => {
    // The P0: an original created on this device and not yet pushed. Manifest absence is not
    // evidence of a delete — it is the normal state of anything created offline.
    originalsTable.rows = [original('o1', '2026-05-02T00:00:00.000Z')];

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows.map((r) => r.id)).toEqual(['o1']);
  });

  it('does NOT wipe local originals when Drive returns a freshly-created empty manifest', async () => {
    // `ensureOriginalsDriveLayout` writes an empty manifest on first sign-in. Under the old sweep
    // this deleted every song the user had written on this device.
    originalsTable.rows = [
      original('o1', '2026-05-02T00:00:00.000Z'),
      original('o2', '2026-05-03T00:00:00.000Z'),
    ];
    remoteManifestJson = '';

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows.map((r) => r.id).sort()).toEqual(['o1', 'o2']);
  });

  it('deletes a local original that carries a tombstone at or newer than its updatedAt', async () => {
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    extrasTable.rows = [
      {
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        deletedOriginalIds: { o1: '2026-05-02T00:00:00.000Z' },
        updatedAt: '2026-05-02T00:00:00.000Z',
      } as RepertoireExtrasRow,
    ];

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows).toEqual([]);
  });

  it('keeps a row the SAME pull just refreshed from a newer remote shard (B1 cross-device restore)', async () => {
    // The sweep must judge post-pull state. Reading the pre-pull snapshot compares a stale
    // `updatedAt` and deletes a row that a peer restored/edited after the delete — defeating the
    // clock supersede entirely, and (because the merge marks the row dirty) going on to trash the
    // peer's Drive shard on the next push.
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    extrasTable.rows = [
      {
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        deletedOriginalIds: { o1: '2026-05-02T00:00:00.000Z' },
        updatedAt: '2026-05-02T00:00:00.000Z',
      } as RepertoireExtrasRow,
    ];
    // Remote holds a restored/edited o1 with a clock NEWER than the tombstone.
    const restored = original('o1', '2026-05-03T00:00:00.000Z');
    remoteManifestJson = JSON.stringify({
      version: 1,
      originals: { o1: { fileId: 'shard-o1', updatedAt: restored.updatedAt } },
    });
    (driveGetMedia as any).mockImplementation(async (_t: string, fileId: string) =>
      fileId === 'shard-o1' ? JSON.stringify(restored) : remoteManifestJson,
    );

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows.map((r) => r.id)).toEqual(['o1']);
    expect(originalsTable.rows[0]!.updatedAt).toBe('2026-05-03T00:00:00.000Z');
  });

  it('propagates a tombstoned delete so the shard and manifest entry go too', async () => {
    // A local-only delete leaves the row in the manifest, so the next pull re-inserts it and the
    // song flaps in and out on alternating syncs.
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    extrasTable.rows = [
      {
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        deletedOriginalIds: { o1: '2026-05-02T00:00:00.000Z' },
        updatedAt: '2026-05-02T00:00:00.000Z',
      } as RepertoireExtrasRow,
    ];

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows).toEqual([]);
    expect(markDirtyRowMock).toHaveBeenCalledWith('original', 'o1', 'delete');
  });

  it('keeps an original edited after its delete (clock supersede, matches song/performance rules)', async () => {
    // Undo-of-delete bumps `updatedAt`, so the restored row must survive a peer's stale tombstone.
    originalsTable.rows = [original('o1', '2026-05-03T00:00:00.000Z')];
    extrasTable.rows = [
      {
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        deletedOriginalIds: { o1: '2026-05-02T00:00:00.000Z' },
        updatedAt: '2026-05-02T00:00:00.000Z',
      } as RepertoireExtrasRow,
    ];

    await pullChangedOriginalsShards('token');

    expect(originalsTable.rows.map((r) => r.id)).toEqual(['o1']);
  });
});

describe('pullChangedOriginalsShards — take blob reclamation', () => {
  it('drops take blobs for a tombstoned original', async () => {
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    blobsTable.rows = [blob('o1', 't1'), blob('o1', 't2')];
    extrasTable.rows = [
      {
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        deletedOriginalIds: { o1: '2026-05-02T00:00:00.000Z' },
        updatedAt: '2026-05-02T00:00:00.000Z',
      } as RepertoireExtrasRow,
    ];

    await pullChangedOriginalsShards('token');

    expect(blobsTable.rows).toEqual([]);
  });

  it('reclaims orphaned blobs whose original is already gone, and keeps live ones', async () => {
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    blobsTable.rows = [blob('o1', 't1'), blob('gone', 't1')];

    await pullChangedOriginalsShards('token');

    expect(blobsTable.rows.map((r) => r.id)).toEqual(['o1:t1']);
  });
});

describe('pullChangedOriginalsShards — an edit here while a shard is on its way', () => {
  /** The phone has saved "o1" since. `edit` happens on this device while it fetches that. */
  async function pullDuring(edit: () => void): Promise<void> {
    originalsTable.rows = [original('o1', '2026-05-01T00:00:00.000Z')];
    const fromPhone = { ...original('o1', '2026-05-02T00:00:00.000Z'), tempo: 120 };
    remoteManifestJson = JSON.stringify({
      version: 1,
      originals: { o1: { fileId: 'shard-o1', updatedAt: fromPhone.updatedAt } },
    });
    (driveGetMedia as any).mockImplementation(async (_t: string, fileId: string) => {
      if (fileId !== 'shard-o1') return remoteManifestJson;
      edit();
      return JSON.stringify(fromPhone);
    });
    await pullChangedOriginalsShards('token');
  }

  it('keeps a line typed meanwhile, and sends it', async () => {
    const lyricsAndChords = 'verse\nand a second line';
    await pullDuring(() => {
      originalsTable.rows = [{ ...original('o1', '2026-05-03T00:00:00.000Z'), lyricsAndChords }];
    });

    expect(originalsTable.rows).toMatchObject([{ id: 'o1', lyricsAndChords }]);
    expect(markDirtyRowMock).toHaveBeenCalledWith('original', 'o1', 'upsert');
  });

  it('does not bring back an original deleted meanwhile, and leaves it to the next sync', async () => {
    await pullDuring(() => {
      originalsTable.rows = [];
    });

    expect(originalsTable.rows).toEqual([]);
    expect(syncMetaState.originalsSyncedClocks).toEqual({});
  });
});
