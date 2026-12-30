import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearDirtyRows,
  clearRepertoireDirtyRows,
  dirtySyncRowKey,
  encoreDb,
  getSyncMeta,
  markDirtyRow,
  markDirtyRows,
  patchSyncMeta,
  takeDirtyRows,
} from './encoreDb';
import type { EncorePerformance, EncoreSong } from '../types';
import type { EncoreOriginalSong } from '../originals/types';

beforeEach(async () => {
  await encoreDb.songs.clear();
  await encoreDb.performances.clear();
  await encoreDb.syncMeta.clear();
  await encoreDb.repertoireExtras.clear();
  await encoreDb.dirtySync.clear();
  await encoreDb.originals.clear();
  await encoreDb.originalTakeBlobs.clear();
});

afterEach(async () => {
  await encoreDb.songs.clear();
  await encoreDb.performances.clear();
  await encoreDb.syncMeta.clear();
  await encoreDb.repertoireExtras.clear();
  await encoreDb.dirtySync.clear();
  await encoreDb.originals.clear();
  await encoreDb.originalTakeBlobs.clear();
});

describe('encoreDb schema', () => {
  it('opens at version 7 with repertoire + originals tables', async () => {
    expect(encoreDb.verno).toBe(7);
    expect(encoreDb.tables.map((t) => t.name).sort()).toEqual(
      ['dirtySync', 'originalTakeBlobs', 'originals', 'performances', 'repertoireExtras', 'songs', 'syncMeta'].sort(),
    );
  });

  it('round-trips an EncoreSong with primary key + secondary indexes', async () => {
    const now = new Date().toISOString();
    const s: EncoreSong = {
      id: 's1',
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
      journalMarkdown: '',
      practicing: true,
      createdAt: now,
      updatedAt: now,
    };
    await encoreDb.songs.put(s);
    const out = await encoreDb.songs.get('s1');
    expect(out?.title).toBe('Bohemian Rhapsody');

    const byArtist = await encoreDb.songs.where('artist').equals('Queen').toArray();
    expect(byArtist).toHaveLength(1);

    const practicing = await encoreDb.songs.filter((row) => row.practicing === true).toArray();
    expect(practicing.map((p) => p.id)).toContain('s1');
  });

  it('round-trips an EncorePerformance with songId index', async () => {
    const now = new Date().toISOString();
    const p: EncorePerformance = {
      id: 'p1',
      songId: 's1',
      date: '2025-01-15',
      venueTag: 'Open Mic',
      notes: '',
      createdAt: now,
      updatedAt: now,
    };
    await encoreDb.performances.put(p);
    const list = await encoreDb.performances.where('songId').equals('s1').toArray();
    expect(list).toHaveLength(1);
    expect(list[0]!.id).toBe('p1');
  });
});

describe('getSyncMeta / patchSyncMeta', () => {
  it('getSyncMeta lazily creates a default row when none exists', async () => {
    expect(await encoreDb.syncMeta.count()).toBe(0);
    const meta = await getSyncMeta();
    expect(meta).toEqual({ id: 'default' });
    expect(await encoreDb.syncMeta.count()).toBe(1);
  });

  it('patchSyncMeta merges patches without losing existing fields', async () => {
    await patchSyncMeta({ rootFolderId: 'root-1' });
    await patchSyncMeta({ repertoireFileId: 'file-1' });
    const meta = await getSyncMeta();
    expect(meta).toEqual({
      id: 'default',
      rootFolderId: 'root-1',
      repertoireFileId: 'file-1',
    });
  });

  it('patchSyncMeta overwrites the same field on subsequent patches', async () => {
    await patchSyncMeta({ lastRemoteModified: 'version-A' });
    await patchSyncMeta({ lastRemoteModified: 'version-B' });
    const meta = await getSyncMeta();
    expect(meta.lastRemoteModified).toBe('version-B');
  });

  it('patchSyncMeta does not clear optional fields when patch omits them via undefined', async () => {
    await patchSyncMeta({ snapshotFileId: 'snap-1', rootFolderId: 'root-1' });
    await patchSyncMeta({ rootFolderId: 'root-2', snapshotFileId: undefined });
    const meta = await getSyncMeta();
    expect(meta.rootFolderId).toBe('root-2');
    expect(meta.snapshotFileId).toBe('snap-1');
  });

  it('patchSyncMeta always pins the row id to "default"', async () => {
    await patchSyncMeta({
      // @ts-expect-error - test explicitly tries to override the id
      id: 'attacker',
      rootFolderId: 'root-1',
    });
    const meta = await getSyncMeta();
    expect(meta.id).toBe('default');
    expect(await encoreDb.syncMeta.count()).toBe(1);
  });

  it('repeated getSyncMeta calls do not duplicate the default row', async () => {
    await getSyncMeta();
    await getSyncMeta();
    await getSyncMeta();
    expect(await encoreDb.syncMeta.count()).toBe(1);
  });
});

describe('dirtySync helpers', () => {
  it('markDirtyRow upserts under a stable compound id (kind:rowId)', async () => {
    await markDirtyRow('song', 's1', 'upsert');
    await markDirtyRow('song', 's1', 'upsert'); // same row → coalesces
    const rows = await takeDirtyRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(dirtySyncRowKey('song', 's1'));
    expect(rows[0]!.op).toBe('upsert');
  });

  it('markDirtyRow promotes a row from upsert → delete on later writes', async () => {
    await markDirtyRow('song', 's1', 'upsert');
    await markDirtyRow('song', 's1', 'delete');
    const rows = await takeDirtyRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.op).toBe('delete');
  });

  it('markDirtyRows is a no-op for an empty list', async () => {
    await markDirtyRows([]);
    expect((await takeDirtyRows()).length).toBe(0);
  });

  it('markDirtyRows + clearDirtyRows round-trips a batch of mixed kinds', async () => {
    await markDirtyRows([
      { kind: 'song', rowId: 's1' },
      { kind: 'performance', rowId: 'p1' },
      { kind: 'extras', rowId: 'default' },
    ]);
    const rows = await takeDirtyRows();
    expect(rows.map((r) => r.id).sort()).toEqual(
      [dirtySyncRowKey('song', 's1'), dirtySyncRowKey('performance', 'p1'), dirtySyncRowKey('extras', 'default')].sort(),
    );
    await clearDirtyRows(rows.map((r) => r.id));
    expect((await takeDirtyRows()).length).toBe(0);
  });

  it('clearDirtyRows is a no-op for an empty id list (does not wipe other entries)', async () => {
    await markDirtyRow('song', 's1', 'upsert');
    await clearDirtyRows([]);
    expect((await takeDirtyRows()).length).toBe(1);
  });

  it('clearDirtyRows preserves a row edited while its push was in flight', async () => {
    await markDirtyRow('song', 's1', 'upsert');
    await markDirtyRow('song', 's2', 'upsert');
    const snapshot = await takeDirtyRows();

    // User edits s1 again while the push of `snapshot` is in flight (even within the same ms).
    await markDirtyRow('song', 's1', 'upsert');

    await clearDirtyRows(snapshot.map(({ id, markedAt }) => ({ id, markedAt })));

    const remaining = await takeDirtyRows();
    expect(remaining.map((r) => r.id)).toEqual([dirtySyncRowKey('song', 's1')]);
  });

  it('clearRepertoireDirtyRows keeps `original` intent and drops the kinds that pull owns', async () => {
    // P0 regression: the repertoire pull used to `dirtySync.clear()` everything, stranding an
    // unpushed original for the originals pull to delete. Exercised against real Dexie because the
    // sync-layer tests mock this helper out.
    await markDirtyRows([
      { kind: 'song', rowId: 's1' },
      { kind: 'performance', rowId: 'p1' },
      { kind: 'extras', rowId: 'default' },
      { kind: 'original', rowId: 'o1' },
      { kind: 'original', rowId: 'o2', op: 'delete' },
    ]);

    await clearRepertoireDirtyRows();

    const rows = await takeDirtyRows();
    expect(rows.map((r) => r.id).sort()).toEqual(
      [dirtySyncRowKey('original', 'o1'), dirtySyncRowKey('original', 'o2')].sort(),
    );
    expect(rows.every((r) => r.kind === 'original')).toBe(true);
  });

  it('clearRepertoireDirtyRows is safe when only originals are dirty', async () => {
    await markDirtyRow('original', 'o1', 'upsert');
    await clearRepertoireDirtyRows();
    expect((await takeDirtyRows()).map((r) => r.id)).toEqual([dirtySyncRowKey('original', 'o1')]);
  });

  it('stores originals and marks dirty kind original', async () => {
    const row: EncoreOriginalSong = {
      id: 'orig-1',
      title: 'Demo',
      key: 'G',
      tempo: 90,
      lyricsAndChords: '[G]hello',
      takes: [],
      mainTakeId: null,
      history: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await encoreDb.originals.put(row);
    await markDirtyRow('original', row.id);
    const dirty = await takeDirtyRows();
    expect(dirty.some((d) => d.kind === 'original' && d.rowId === row.id)).toBe(true);
  });
});
