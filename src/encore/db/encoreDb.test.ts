import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { openEncoreTab, openOlderDatabase, testPerformance, testSong } from '../drive/test/encoreSyncTab';
import {
  clearDirtyRows,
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
  await Promise.all(encoreDb.tables.map((table) => table.clear()));
});

describe('encoreDb schema', () => {
  it('opens at version 8, with the library in tables that older code does not know', () => {
    expect(encoreDb.verno).toBe(8);
    const { songs, performances, repertoireExtras, libraryState, driveCopies } = encoreDb;
    const older = ['songs', 'performances', 'repertoireExtras', 'syncMeta', 'dirtySync', 'originals', 'originalTakeBlobs'];
    const library = [songs, performances, repertoireExtras, libraryState, driveCopies].map((table) => table.name);
    expect(encoreDb.tables.map((table) => table.name).sort()).toEqual([...older, ...library].sort());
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

describe('the update to version 8', () => {
  /** A browser with a library that the code before version 8 has saved. */
  async function browserWithOlderLibrary() {
    const browser = new IDBFactory();
    const older = await openOlderDatabase(browser);
    await older.table('songs').put(testSong('s1', 'Start'));
    await older.table('performances').put(testPerformance('s1', 'Went well'));
    await older.table('repertoireExtras').put({ id: 'default', venueCatalog: ['The Cellar'], milestoneTemplate: [], updatedAt: '' });
    await older.table('syncMeta').put({ id: 'default', repertoireFileId: 'file', lastRemoteEtag: '"7"' });
    return { browser, older };
  }

  it('brings the library along', async () => {
    const { browser } = await browserWithOlderLibrary();
    const tab = await openEncoreTab(browser);

    expect(await tab.song('s1')).toMatchObject({ title: 'Start' });
    expect(await tab.performance('s1:show')).toMatchObject({ notes: 'Went well' });
    expect(await tab.settings()).toMatchObject({ venueCatalog: ['The Cellar'] });
  });

  it('leaves nothing for a tab that still runs older code to write over', async () => {
    const { browser, older } = await browserWithOlderLibrary();
    const tab = await openEncoreTab(browser);
    await tab.editSong('s1', { title: 'Saved in the new tab' });
    await tab.addSong(testSong('s2', 'Added in the new tab'));

    // Its sync clears the tables, then writes its own copy back.
    const olderSongs = older.table('songs');
    await older.transaction('rw', olderSongs, async () => {
      await olderSongs.clear();
      await olderSongs.put(testSong('s1', 'Start'));
    });

    expect((await tab.encoreDb.songs.toArray()).map((song) => song.title)).toEqual(['Saved in the new tab', 'Added in the new tab']);
  });

  it('can be rolled back: the app of before finds its library as it left it, and what it adds comes over later', async () => {
    const { browser, older } = await browserWithOlderLibrary();
    older.close();
    const tab = await openEncoreTab(browser);
    await tab.deleteLibraryRows({ songIds: ['s1'] });
    tab.encoreDb.close();

    const rolledBack = await openOlderDatabase(browser);
    expect(await rolledBack.table('songs').toArray()).toMatchObject([{ title: 'Start' }]);
    expect(await rolledBack.table('performances').toArray()).toMatchObject([{ notes: 'Went well' }]);
    // With this old version tag, Drive would refuse its saves.
    expect(await rolledBack.table('syncMeta').get('default')).toEqual({ id: 'default', repertoireFileId: 'file' });
    await rolledBack.table('songs').put(testSong('s2', 'Added after the rollback'));
    rolledBack.close();

    const again = await openEncoreTab(browser);
    expect(await again.encoreDb.songs.toArray()).toMatchObject([{ title: 'Added after the rollback' }]);
  });

  it('opens the library even when the older tables make no sense', async () => {
    const { browser } = await browserWithOlderLibrary();
    const { encoreDb } = await openEncoreTab(browser);
    await encoreDb.driveCopies.put({ id: 'older tables', text: 'nonsense' });
    encoreDb.close();
    const older = await openOlderDatabase(browser);
    await older.table('songs').put({ id: 's2', updatedAt: '2099-01-01T00:00:00.000Z' });
    older.close();

    expect(await (await openEncoreTab(browser)).song('s1')).toMatchObject({ title: 'Start' });
  });

  it.each([
    ['has sent everything', '2026-01-02T00:00:00.000Z', false],
    ['had a song left to send', '2026-01-04T00:00:00.000Z', true],
  ])('knows whether the older code %s', async (_name, markedAt, hasUnsent) => {
    const { browser, older } = await browserWithOlderLibrary();
    await older.table('songs').update('s1', { updatedAt: markedAt });
    await older.table('performances').update('s1:show', { updatedAt: '2026-01-01T00:00:00.000Z' });
    await older.table('dirtySync').put({ id: 'song:s1', kind: 'song', rowId: 's1', op: 'upsert', markedAt });
    const sentAt = '2026-01-03T00:00:00.000Z';
    await older.table('syncMeta').update('default', { lastSuccessfulPushAt: sentAt, lastSyncedLocalMaxUpdatedAt: sentAt });

    const { edits, sentEdits } = await (await openEncoreTab(browser)).getLibraryState();

    expect(edits > sentEdits).toBe(hasUnsent);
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
    await patchSyncMeta({ originalsManifestRevision: 'version-A' });
    await patchSyncMeta({ originalsManifestRevision: 'version-B' });
    const meta = await getSyncMeta();
    expect(meta.originalsManifestRevision).toBe('version-B');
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
