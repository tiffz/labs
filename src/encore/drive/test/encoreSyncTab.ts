import Dexie from 'dexie';
import { IDBFactory } from 'fake-indexeddb';
import { vi } from 'vitest';
import {
  token,
  type Change,
  type DeviceTab,
  type LibraryApp,
  type Question,
  type UndoStep,
} from '../../../shared/drive/test/deviceHistories';
import { createInMemoryDriveFake, DRIVE_FOLDER_MIME, serveInMemoryDrive } from '../../../shared/drive/test/inMemoryDriveFake';
import type { OpenQuestion } from '../../db/encoreDb';
import type { LibraryWrite } from '../../db/libraryWrites';
import type { EncorePerformance, EncoreSong, RepertoireWirePayload } from '../../types';
import {
  ENCORE_PERFORMANCES_FOLDER,
  ENCORE_RECORDINGS_FOLDER,
  ENCORE_ROOT_FOLDER,
  ENCORE_SHEET_MUSIC_FOLDER,
  REPERTOIRE_FILE_NAME,
} from '../constants';
import { valueAt } from '../mergeThreeWay';
import { defaultRepertoireExtrasRow, parseRepertoireWire, repertoireExtrasFromWire } from '../repertoireWire';
import { ENCORE_KINDS, changeSettings, changeShow, changeSong, viewOf } from './libraryAsPlaces';

// Each tab loads the app's modules anew. On a busy CI runner two of them took more than the usual 5 seconds.
vi.setConfig({ hookTimeout: 60_000 });

export const LIBRARY_FILE_ID = 'repertoire-file';
export const TOKEN = 'test-token';

/** Encore's folders on the test's Drive, as a device that has signed in knows them. */
export const FOLDERS = {
  rootFolderId: 'encore-folder',
  performancesFolderId: 'performances',
  sheetMusicFolderId: 'sheets',
  recordingsFolderId: 'recordings',
};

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
  const { readEncoreDriveUndoSnapshots } = await import('../encoreDriveUndoSnapshots');
  const { recordDeletedOriginalIds } = await import('../encoreRepertoireTombstones');
  const { pushOriginalsDirtyShards } = await import('../../originals/drive/originalsSharded');
  const { __resetDriveRequestGovernorForTests } = await import('../../../shared/drive/driveRequestGovernor');
  const { encoreDb } = db;

  return {
    ...db,
    ...writes,
    ...sync,
    readEncoreDriveUndoSnapshots,
    recordDeletedOriginalIds,
    pushOriginalsDirtyShards,
    async forgetEverything(): Promise<void> {
      await Promise.all(encoreDb.tables.map((table) => table.clear()));
      await db.patchSyncMeta({ ...FOLDERS, repertoireFileId: LIBRARY_FILE_ID });
    },
    /** A tab that closed gives back the Drive requests that it was waiting for. */
    forgetRequests: __resetDriveRequestGovernorForTests,

    song: (id: string) => encoreDb.songs.get(id),
    performance: (id: string) => encoreDb.performances.get(id),
    settings: async () => (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow(''),
    /** Save a change of a song the way a screen does. */
    async editSong(id: string, change: Partial<EncoreSong>): Promise<LibraryWrite> {
      const from = (await encoreDb.songs.get(id))!;
      return writes.saveLibraryRows({ songs: [{ from, to: { ...from, ...change } }] });
    },
    async editPerformance(id: string, change: Partial<EncorePerformance>): Promise<LibraryWrite> {
      const from = (await encoreDb.performances.get(id))!;
      return writes.saveLibraryRows({ performances: [{ from, to: { ...from, ...change } }] });
    },
    addSong: (song: EncoreSong) => writes.saveLibraryRows({ songs: [{ from: null, to: song }] }),
    addPerformance: (row: EncorePerformance) => writes.saveLibraryRows({ performances: [{ from: null, to: row }] }),
    /** The open questions, each with the value that this device holds. */
    async questions(): Promise<{ question: OpenQuestion; here: unknown }[]> {
      const { questions } = await db.getLibraryState();
      return Promise.all(
        questions.map(async (question) => {
          const table = question.kind === 'song' ? encoreDb.songs : encoreDb.performances;
          return { question, here: valueAt(await table.get(question.rowId), question.path) };
        }),
      );
    },
  };
}

export type EncoreTab = Awaited<ReturnType<typeof openEncoreTab>>;

/** The database as the code before version 8 opens it: in a tab left open, or after a rollback. */
export async function openOlderDatabase(browser: IDBFactory): Promise<Dexie> {
  const db = new Dexie('encore-repertoire', { indexedDB: browser });
  db.version(7).stores({
    songs: 'id, updatedAt, title, artist, practicing',
    performances: 'id, songId, date, updatedAt, venueTag',
    originals: 'id, updatedAt, title',
    originalTakeBlobs: 'id, songId, takeId, updatedAt',
    syncMeta: 'id',
    repertoireExtras: 'id',
    dirtySync: 'id, kind, markedAt',
  });
  return db.open();
}

/** An in-memory Drive that answers every `fetch`, with the library file on it. `now` is its clock. */
export function openTestDrive(etagReadable: boolean, now = () => Date.now()) {
  const files = createInMemoryDriveFake({ now });
  const { rootFolderId, performancesFolderId, sheetMusicFolderId, recordingsFolderId } = FOLDERS;
  for (const [id, name, parent] of [
    [rootFolderId, ENCORE_ROOT_FOLDER, 'root'],
    [performancesFolderId, ENCORE_PERFORMANCES_FOLDER, rootFolderId],
    [sheetMusicFolderId, ENCORE_SHEET_MUSIC_FOLDER, rootFolderId],
    [recordingsFolderId, ENCORE_RECORDINGS_FOLDER, rootFolderId],
  ] as const) {
    files.addFile(name, parent, DRIVE_FOLDER_MIME, '', 0, id);
  }
  const served = serveInMemoryDrive(files, { etagReadable });
  vi.stubGlobal('fetch', served.fetch);
  /** The library file that the app would find now. */
  const libraryFile = () => files.list(`name='${REPERTOIRE_FILE_NAME}' and trashed=false`)[0]!;
  return {
    ...served,
    files,
    libraryFile,
    /** Save the library file as older code would, which does not say what it holds. */
    writeLibrary: (...library: Parameters<typeof libraryJson>) =>
      void files.putFile(LIBRARY_FILE_ID, libraryJson(...library), REPERTOIRE_FILE_NAME, rootFolderId),
    readLibrary: () => parseRepertoireWire(libraryFile().content),
    /** How often the library file has been saved. */
    libraryVersion: () => libraryFile().version,
  };
}

/** A tab as the history player sees it. */
export function asDeviceTab(tab: EncoreTab, options: { accessToken: string }): DeviceTab {
  const shown = new Map<Question, Awaited<ReturnType<EncoreTab['questions']>>[number]>();
  const undoable = ({ undo, redo }: LibraryWrite): UndoStep => ({
    undo: async () => void (await undo()),
    redo: async () => void (await redo()),
  });

  async function open(place: string): Promise<(change: Change) => Promise<UndoStep>> {
    const [songId = '', part = ''] = place.split('/');
    if (!songId.startsWith('song:')) {
      const settings = await tab.settings();
      return async (change) => undoable(await tab.saveRepertoireSettings(settings, changeSettings(settings, change)));
    }
    const isShow = part.startsWith('show:');
    let song = (await tab.song(songId)) ?? null;
    let show = (isShow && (await tab.performance(part))) || null;
    return async (change) => {
      const isWhole = change.do === 'remove' && change.place === (isShow ? `${songId}/${part}` : songId);
      if (isWhole) return undoable(await tab.deleteLibraryRows(isShow ? { performanceIds: [part] } : { songIds: [songId] }));
      const text = 'text' in change ? change.text : '';
      const showStep = { from: show, to: show ? changeShow(show, change) : testPerformance(songId, text, { id: part }) };
      const songStep = { from: song, to: song ? changeSong(song, change) : testSong(songId, text) };
      const write = await tab.saveLibraryRows(isShow ? { performances: [showStep] } : { songs: [songStep] });
      // The screen goes on from what it shows. Others may have changed more by now.
      if (isShow) show = showStep.to;
      else song = songStep.to;
      return undoable(write);
    };
  }

  return {
    reopen: tab.forgetRequests,
    view: async () =>
      viewOf({
        songs: await tab.encoreDb.songs.toArray(),
        performances: await tab.encoreDb.performances.toArray(),
        settings: await tab.settings(),
      }),
    open,
    sync: async () => (await tab.syncRepertoire(options.accessToken)).error,
    async questions() {
      return (await tab.questions()).map((open) => {
        const [onDrive, ...waiting] = open.question.others.map(String);
        const question = { here: [String(open.here)], onDrive: [onDrive!], waiting };
        shown.set(question, open);
        return question;
      });
    },
    answer: (question, keep) =>
      tab.answerQuestions([{ ...shown.get(question)!, keep: keep === 'here' ? 'here' : 'drive' }]),
  };
}

/** Encore on a few devices, for the history player. */
export async function openEncoreDevices(devices: number, tabs: number): Promise<LibraryApp> {
  const opened: EncoreTab[][] = [];
  for (let d = 0; d < devices; d++) {
    const browser = new IDBFactory();
    opened.push([]);
    for (let t = 0; t < tabs; t++) opened[d]!.push(await openEncoreTab(browser));
  }
  return {
    kinds: ENCORE_KINDS,
    devices: opened.map((device, d) => device.map((tab, t) => asDeviceTab(tab, { accessToken: token(d, t) }))),
    async startOver(drive) {
      const songs = [testSong('song:1', 'first title', { journalMarkdown: 'first notes' }), testSong('song:2', 'second title')];
      const performances = [testPerformance('song:1', 'show notes', { id: 'show:3' })];
      drive.putFile(LIBRARY_FILE_ID, libraryJson(songs, performances, { ownerDisplayName: 'my name' }));
      for (const [first, ...others] of opened) {
        await first!.forgetEverything();
        for (const tab of [first!, ...others]) tab.forgetRequests();
      }
    },
    viewOfDrive(drive) {
      const wire = parseRepertoireWire(drive.getById(LIBRARY_FILE_ID).content);
      return viewOf({ ...wire, settings: repertoireExtrasFromWire(wire) });
    },
  };
}

