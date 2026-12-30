import Dexie from 'dexie';
import { IDBFactory } from 'fake-indexeddb';
import { vi } from 'vitest';
import { createInMemoryDriveFake, serveInMemoryDrive } from '../../../shared/drive/test/inMemoryDriveFake';
import {
  SHARED_ROW,
  type SyncReport,
  type SyncTestDevice,
  type TwoDeviceWorld,
} from '../../../shared/drive/test/twoDeviceHistories';
import type { EncorePerformance, EncoreSong, RepertoireWirePayload } from '../../types';
import type { RepertoireSyncResult } from '../repertoireSync';

export const LIBRARY_FILE_ID = 'repertoire-file';
export const TOKEN = 'test-token';

export function testSong(id: string, title: string, extra: Partial<EncoreSong> = {}): EncoreSong {
  const now = new Date().toISOString();
  return { id, title, artist: 'Someone', journalMarkdown: '', createdAt: now, updatedAt: now, ...extra };
}

export function testPerformance(songId: string, notes: string, extra: Partial<EncorePerformance> = {}): EncorePerformance {
  const now = new Date().toISOString();
  return { id: `${songId}:show`, songId, date: '2026-01-01', venueTag: '', notes, createdAt: now, updatedAt: now, ...extra };
}

export function libraryJson(songs: EncoreSong[], performances: EncorePerformance[] = [], extra: Partial<RepertoireWirePayload> = {}): string {
  const empty = { version: 1, exportedAt: new Date().toISOString(), venueCatalog: [], milestoneTemplate: [] };
  return JSON.stringify({ ...empty, songs, performances, ...extra });
}

/**
 * One browser tab, with its own copy of Encore's modules, as after sign-in: it knows its Drive file but
 * has never synced. Two tabs of one browser share the same `IDBFactory`.
 */
export async function openEncoreTab(browser: IDBFactory = new IDBFactory()) {
  vi.resetModules();
  Dexie.dependencies.indexedDB = browser;
  const db = await import('../../db/encoreDb');
  const writes = await import('../../db/libraryWrites');
  const sync = await import('../repertoireSync');
  const { recordDeletedExerciseRunIds } = await import('../encoreExerciseRunTombstones');
  const { readEncoreDriveUndoSnapshots } = await import('../encoreDriveUndoSnapshots');

  async function forgetEverything(): Promise<void> {
    await Promise.all(db.encoreDb.tables.map((table) => table.clear()));
    await db.patchSyncMeta({
      rootFolderId: 'root',
      performancesFolderId: 'performances',
      sheetMusicFolderId: 'sheets',
      recordingsFolderId: 'recordings',
      repertoireFileId: LIBRARY_FILE_ID,
    });
  }
  return { ...db, ...writes, ...sync, recordDeletedExerciseRunIds, readEncoreDriveUndoSnapshots, forgetEverything };
}

export type EncoreTab = Awaited<ReturnType<typeof openEncoreTab>>;

/** A song reads as its title, and says so when its performance is gone or holds something else. */
function readableRows(songs: EncoreSong[], performances: EncorePerformance[]): Map<string, string> {
  const notes = new Map(performances.map((p) => [p.songId, p.notes]));
  const rows = songs.map(({ id, title }): [string, string] => [
    id,
    notes.get(id) === title ? title : `${title}, performance ${notes.get(id) ?? 'gone'}`,
  ]);
  const titles = new Set(songs.map((s) => s.id));
  const orphans = performances.filter((p) => !titles.has(p.songId));
  return new Map([...rows, ...orphans.map((p): [string, string] => [p.id, 'performance without a song'])]);
}

/** A tab as the history runner sees it. Every row is a song and its one performance. */
function asTestDevice(tab: EncoreTab): SyncTestDevice {
  let undoLast: (() => Promise<void>) | undefined;

  return {
    rows: async () =>
      readableRows(await tab.encoreDb.songs.toArray(), await tab.encoreDb.performances.toArray()),
    async put(id, text) {
      const song = await tab.encoreDb.songs.get(id);
      const performance = await tab.encoreDb.performances.get(`${id}:show`);
      const updatedAt = new Date().toISOString();
      const write = await tab.saveLibraryRows({
        songs: [song ? { ...song, title: text, updatedAt } : testSong(id, text)],
        performances: [performance ? { ...performance, notes: text, updatedAt } : testPerformance(id, text)],
      });
      if (song) undoLast = write.undo;
    },
    async remove(id) {
      undoLast = (await tab.deleteLibraryRows({ songIds: [id] })).undo;
    },
    undo: async () => undoLast?.(),
    async save() {
      const result = await saveNow(tab);
      return result.conflict ? { asked: rowsAskedAbout(result) } : { asked: [], error: result.error };
    },
    sync: () => syncKeepingThisDevice(tab),
  };
}

const rowsAskedAbout = (result: RepertoireSyncResult): string[] =>
  (result.analysis?.bothEdited ?? []).map((row) => row.id.replace(/:show$/, ''));

/** The small save after an edit, in a tab that has synced since it opened. */
export function saveNow(tab: EncoreTab): Promise<RepertoireSyncResult> {
  return tab.saveRepertoire(TOKEN, { autoPushAllowed: true });
}

/** The full sync. When the app asks, the person keeps this device's copy of every row. */
export async function syncKeepingThisDevice(tab: EncoreTab): Promise<SyncReport> {
  const asked: string[] = [];
  let answeredAt: number | undefined;
  let result = await tab.syncRepertoire(TOKEN);
  try {
    while (result.conflict && asked.length < 10) {
      asked.push(...rowsAskedAbout(result));
      answeredAt = Date.now();
      const keepThisDevice = new Map((result.analysis?.bothEdited ?? []).map((row) => [row.id, 'local' as const]));
      result = await tab.resolveConflictWithChoices(TOKEN, keepThisDevice, result.analysis);
    }
    return { asked, answeredAt, error: result.error };
  } catch (e) {
    return { asked: [], error: String(e) };
  }
}

/** An in-memory Drive on the test's clock that answers every `fetch`, with the library file on it. */
export function openTestDrive(etagReadable: boolean) {
  const files = createInMemoryDriveFake({ now: () => Date.now() });
  const served = serveInMemoryDrive(files, { etagReadable });
  vi.stubGlobal('fetch', served.fetch);
  return {
    ...served,
    /** Save the library file, as another device would. */
    writeLibrary: (...library: Parameters<typeof libraryJson>) => void files.putFile(LIBRARY_FILE_ID, libraryJson(...library)),
    readLibrary: () => JSON.parse(files.getById(LIBRARY_FILE_ID).content) as RepertoireWirePayload,
    /** How often the library file has been saved. */
    libraryVersion: () => files.getById(LIBRARY_FILE_ID).version,
  };
}

/** Two devices and one Drive. Each call of the result starts them afresh. */
export async function openTwoDevices(etagReadable: boolean): Promise<() => Promise<TwoDeviceWorld>> {
  const tabs = [await openEncoreTab(), await openEncoreTab()] as const;
  const devices = { A: asTestDevice(tabs[0]), B: asTestDevice(tabs[1]) };

  return async () => {
    const drive = openTestDrive(etagReadable);
    const { id, text } = SHARED_ROW;
    drive.writeLibrary([testSong(id, text)], [testPerformance(id, text)]);
    for (const tab of tabs) await tab.forgetEverything();
    await devices.A.sync();
    await devices.B.sync();
    drive.requests.length = 0;
    return {
      drive,
      devices,
      rowsOnDrive: () => {
        const { songs, performances } = drive.readLibrary();
        return readableRows(songs, performances);
      },
    };
  };
}
