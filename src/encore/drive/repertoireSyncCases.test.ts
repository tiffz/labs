import 'fake-indexeddb/auto';
import type Dexie from 'dexie';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirtySyncRow, RepertoireExtrasRow } from '../db/encoreDb';
import { createBlankOriginalSong } from '../originals/types';
import type { EncorePerformance, EncorePracticeExerciseRun, EncoreSong, RepertoireWirePayload } from '../types';
import { NO_VIDEO, performanceVideoCount } from '../utils/performanceVideoModel';
import { buildWireFromTables, repertoireExtrasFromWire } from './repertoireWire';
import type { RepertoireSyncResult } from './repertoireSync';
import {
  FOLDERS,
  LIBRARY_FILE_ID,
  openEncoreTab,
  openOlderDatabase,
  openTestDrive,
  testPerformance,
  testSong,
  TOKEN,
  type EncoreTab,
} from './test/encoreSyncTab';

/*
 * One story per way a change used to get lost, on a Drive whose version tag (ETag) the page can read and
 * on one where it cannot. The sync and database code is real. `repertoireSyncHistories.test.ts` plays
 * random mixes of the same.
 */

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

let now = 0;
let drive: ReturnType<typeof openTestDrive>;
let laptop: EncoreTab;
let phone: EncoreTab;
/** The laptop's second tab: same browser, same database. */
let laptopTab2: EncoreTab;
/** How far the clock of a device is off. */
const clocksOff = new Map<EncoreTab, number>();

function wait(ms: number): void {
  now += ms;
  vi.setSystemTime(now);
}

/** Do something on a device, by the clock of that device. */
async function on<T>(tab: EncoreTab, run: () => Promise<T>): Promise<T> {
  vi.setSystemTime(now + (clocksOff.get(tab) ?? 0));
  try {
    return await run();
  } finally {
    vi.setSystemTime(now);
  }
}

/** A sync, a second after what happened before. */
function sync(tab: EncoreTab, options?: Parameters<EncoreTab['syncRepertoire']>[1]) {
  wait(SECOND);
  return on(tab, () => tab.syncRepertoire(TOKEN, options));
}
/** The one after an edit. */
const save = (tab: EncoreTab) => sync(tab);

/** What the app asks: the field, the value here, and the value on Drive. */
const asked = async (tab: EncoreTab) =>
  (await tab.questions()).map(({ question, here }) => [question.path.at(-1), here, question.others[0]]);
const choose = async (tab: EncoreTab, keep: 'here' | 'drive') =>
  tab.answerQuestions((await tab.questions()).map((question) => ({ ...question, keep })));

const titles = (songs: readonly EncoreSong[]) => songs.map((song) => song.title).sort();
const titlesOnDrive = () => titles(drive.readLibrary().songs);
const titlesOn = async (tab: EncoreTab) => titles(await tab.encoreDb.songs.toArray());

/** Rows in a fixed order, without the clocks: those only matter to older code. */
const contentOf = <T extends { id: string }>(rows: readonly T[]) =>
  rows.map((row) => ({ ...row, updatedAt: '' })).sort((a, b) => a.id.localeCompare(b.id));
const settingsOf = (file: RepertoireWirePayload) => ({ ...repertoireExtrasFromWire(file), updatedAt: '' });
const libraryOn = async (tab: EncoreTab) => ({
  songs: contentOf(await tab.encoreDb.songs.toArray()),
  performances: contentOf(await tab.encoreDb.performances.toArray()),
  settings: settingsOf(buildWireFromTables([], [], await tab.settings())),
});

/** Everybody syncs until nobody has news. Then both devices and Drive hold the same: this. */
async function everywhere() {
  for (const tab of [laptop, phone, laptop, phone]) {
    wait(MINUTE);
    expect(await sync(tab)).toMatchObject({ ok: true });
  }
  const library = await libraryOn(laptop);
  expect(await libraryOn(phone)).toEqual(library);
  const file = drive.readLibrary();
  expect({ songs: contentOf(file.songs), performances: contentOf(file.performances), settings: settingsOf(file) }).toEqual(library);
  return library;
}

/** Both devices hold this library. That was an hour ago. */
async function startWith(songs: EncoreSong[], performances: EncorePerformance[] = [], settings: Parameters<typeof drive.writeLibrary>[2] = {}) {
  drive.writeLibrary(songs, performances, settings);
  await sync(laptop);
  await sync(phone);
  wait(HOUR);
}

const exercise = (id: string, ...answers: string[]): EncorePracticeExerciseRun => {
  const at = new Date().toISOString();
  return { id, kind: 'characterNineQuestions', status: 'draft', startedAt: at, updatedAt: at, answers };
};
const video = (id: string, externalVideoUrl = `https://example.com/${id}`) => ({ id, externalVideoUrl, createdAt: '2026-01-01' });

/** What older code notes about a row that it has to send. */
const mark = (kind: DirtySyncRow['kind'], rowId: string, op: DirtySyncRow['op'] = 'upsert', markedAt = new Date().toISOString()) => ({
  id: `${kind}:${rowId}`, kind, rowId, op, markedAt,
});

/** The laptop as the older code left it, sure that it was in step with the file on Drive. Then it gets this code. */
async function updateLaptop(left: {
  songs: EncoreSong[];
  performances?: EncorePerformance[];
  settings?: Partial<RepertoireExtrasRow>;
  marks?: DirtySyncRow[];
  /** Drive's time for the version that it last saw. */
  fileSeen?: string;
  /** When it last synced. */
  syncedAt?: string;
}): Promise<void> {
  laptopBrowser = new IDBFactory();
  const older = await openOlderDatabase(laptopBrowser);
  const at = left.syncedAt ?? new Date().toISOString();
  await older.table('songs').bulkPut(left.songs);
  await older.table('performances').bulkPut(left.performances ?? []);
  await older.table('repertoireExtras').put({ id: 'default', venueCatalog: [], milestoneTemplate: [], updatedAt: at, ...left.settings });
  await older.table('dirtySync').bulkPut(left.marks ?? []);
  await older.table('syncMeta').put({
    id: 'default',
    ...FOLDERS,
    repertoireFileId: LIBRARY_FILE_ID,
    lastRemoteModified: left.fileSeen ?? drive.libraryFile().modifiedTime,
    lastSyncedLocalMaxUpdatedAt: at,
    lastSuccessfulPullAt: at,
    lastSuccessfulPushAt: at,
  });
  older.close();
  laptop = await openEncoreTab(laptopBrowser);
  wait(HOUR);
}

/** Older code saves on the laptop, in a tab that is still open beside this code. */
async function saveInOldTab(change: (older: Dexie) => Promise<unknown>): Promise<void> {
  const older = await openOlderDatabase(laptopBrowser);
  await change(older);
  older.close();
  wait(MINUTE);
}

/** The same while Encore is closed, or after a rollback. Then Encore starts again. */
async function saveWithOlderCode(change: (older: Dexie) => Promise<unknown>): Promise<void> {
  laptop.encoreDb.close();
  await saveInOldTab(change);
  laptop = await openEncoreTab(laptopBrowser);
}

const browserAtStart = new IDBFactory();
let laptopBrowser = browserAtStart;
let tabsAtStart: [EncoreTab, EncoreTab];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  tabsAtStart = [await openEncoreTab(laptopBrowser), await openEncoreTab(laptopBrowser)];
  phone = await openEncoreTab();
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([true, false])('Encore sync (version tag readable: %s)', (etagReadable) => {
  beforeEach(async () => {
    clocksOff.clear();
    now = Date.parse('2026-01-01T10:00:00.000Z');
    vi.setSystemTime(now);
    drive = openTestDrive(etagReadable, () => now);
    laptopBrowser = browserAtStart;
    [laptop, laptopTab2] = tabsAtStart;
    await laptop.forgetEverything();
    await phone.forgetEverything();
  });

  describe('the first sync on a device', () => {
    it('sends songs added before signing in, and brings in the ones on Drive', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')]);
      await laptop.addSong(testSong('s2', 'Added before signing in'));
      wait(HOUR);

      expect(titles((await everywhere()).songs)).toEqual(['Added before signing in', 'From the phone']);
    });

    it('leaves the name on Drive as it is when this device had one of its own, and adds its venues', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')], [], { ownerDisplayName: 'Name on Drive', venueCatalog: ['The Cellar'] });
      wait(MINUTE);
      await laptop.saveRepertoireSettings({}, { ownerDisplayName: 'Name typed here', venueCatalog: ['Home'] });
      await save(laptop);

      expect(drive.readLibrary()).toMatchObject({ ownerDisplayName: 'Name on Drive', venueCatalog: ['Home', 'The Cellar'] });
      expect(await laptop.settings()).toMatchObject({ ownerDisplayName: 'Name on Drive' });
    });

    it('merges first when it is only a small save', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')]);
      await laptop.addSong(testSong('s2', 'From the laptop'));

      await save(laptop);

      expect(titlesOnDrive()).toEqual(['From the laptop', 'From the phone']);
    });

    it('writes nothing from an empty device', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')], [], { milestoneTemplate: [{ id: 'm1', label: 'Memorized', sortOrder: 0 }] });
      const before = drive.libraryVersion();
      // The app fills in empty settings when it starts, stamped later than the copy on Drive.
      wait(HOUR);
      await laptop.encoreDb.repertoireExtras.put({
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        updatedAt: new Date().toISOString(),
      });

      await sync(laptop);

      expect(drive.libraryVersion()).toBe(before);
      expect((await laptop.settings()).milestoneTemplate).toHaveLength(1);
    });

    it('keeps the milestones set up before signing in when Drive has none', async () => {
      const milestoneTemplate = [{ id: 'm1', label: 'Memorized', sortOrder: 0 }];
      await laptop.saveRepertoireSettings({}, { milestoneTemplate });
      wait(HOUR);
      drive.writeLibrary([]);

      expect((await everywhere()).settings).toMatchObject({ milestoneTemplate });
    });

    it('ends in an error to try again when Drive does not answer the search for its folders', async () => {
      await laptop.addSong(testSong('s1', 'From the laptop'));
      drive.writeLibrary([]);
      await laptop.encoreDb.syncMeta.clear();
      drive.cutConnection('now');
      expect(await sync(laptop)).toEqual({ ok: false, error: 'The test cut this connection.' });

      drive.reconnect();
      expect(titles((await everywhere()).songs)).toEqual(['From the laptop']);
    });

    it('sends what is left after a sync that Drive cut short', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')]);
      await laptop.addSong(testSong('s2', 'Added before signing in'));
      drive.cutConnection('before a write');
      expect(await sync(laptop)).toMatchObject({ ok: false });
      expect(titlesOnDrive()).toEqual(['From the phone']);

      drive.reconnect();

      expect(titles((await everywhere()).songs)).toEqual(['Added before signing in', 'From the phone']);
    });
  });

  describe('two devices', () => {
    beforeEach(() => startWith([testSong('s1', 'Start')], [testPerformance('s1', 'Start')]));

    it('merge what each of them changed, and one save writes once', async () => {
      await phone.addSong(testSong('s2', 'From the phone'));
      await save(phone);
      await laptop.addSong(testSong('s3', 'From the laptop'));
      const before = drive.libraryVersion();

      expect(await save(laptop)).toMatchObject({ ok: true });

      expect(drive.libraryVersion() - before).toBe(1);
      expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone', 'Start']);
    });

    it('both get through when the other one saves again in the middle', async () => {
      const wanted = ['Start'];
      const add = async (tab: EncoreTab, title: string) => {
        wanted.push(title);
        await tab.addSong(testSong(title, title));
      };
      for (let request = 0; request < 6; request++) {
        await add(phone, `Phone ${request}`);
        await save(phone);
        await add(laptop, `Laptop ${request}`);
        drive.interruptAt(request, async () => {
          await add(phone, `Phone again ${request}`);
          await save(phone);
        });

        expect(await save(laptop), `before request ${request}`).toMatchObject({ ok: true });
        drive.clearInterruption();
        wait(HOUR);
      }
      expect(titles((await everywhere()).songs)).toEqual(wanted.sort());
    });

    it('do not ask when both made the same change', async () => {
      await phone.editSong('s1', { title: 'The same words' });
      await save(phone);
      await laptop.editSong('s1', { title: 'The same words' });
      await sync(laptop);

      expect(await asked(laptop)).toEqual([]);
      expect((await everywhere()).songs).toMatchObject([{ title: 'The same words' }]);
    });

    it('do not ask about what the app fills in by itself', async () => {
      await phone.editSong('s1', { albumArtUrl: 'https://example.com/phone.jpg' });
      await save(phone);
      wait(MINUTE);
      await laptop.editSong('s1', { albumArtUrl: 'https://example.com/laptop.jpg' });
      await sync(laptop);

      expect(await asked(laptop)).toEqual([]);
      expect((await everywhere()).songs).toMatchObject([{ albumArtUrl: 'https://example.com/laptop.jpg' }]);
    });

    it('keep the videos that each of them added to one performance', async () => {
      await phone.editPerformance('s1:show', { videos: [video('from-the-phone')] });
      await save(phone);
      await laptop.editPerformance('s1:show', { videos: [video('from-the-laptop')] });

      const [show] = (await everywhere()).performances;
      expect(show!.videos?.map(({ id }) => id).sort()).toEqual(['from-the-laptop', 'from-the-phone']);
    });

    it('leave out what one of them has taken away: the last tag, the key, the last video', async () => {
      await laptop.editSong('s1', { tags: ['jazz'], performanceKey: 'Eb' });
      await laptop.editPerformance('s1:show', { videos: [video('v1')] });
      await everywhere();
      await laptop.editSong('s1', { tags: undefined, performanceKey: undefined });
      await laptop.editPerformance('s1:show', { videos: [] });
      await phone.editSong('s1', { journalMarkdown: 'Notes from the phone' });

      const { songs, performances } = await everywhere();
      expect(songs).toMatchObject([{ journalMarkdown: 'Notes from the phone' }]);
      expect(songs[0]!.tags ?? []).toEqual([]);
      expect(songs[0]!.performanceKey).toBeUndefined();
      expect(performances[0]!.videos ?? []).toEqual([]);
    });

    it('a video that one of them takes away stays away, though the other has put it in a folder since', async () => {
      const film = { id: 'v1', videoTargetDriveFileId: 'film', createdAt: '2026-01-01' };
      await laptop.editPerformance('s1:show', { videos: [film], videoTargetDriveFileId: 'film', primaryVideoId: 'v1' });
      await everywhere();
      await laptop.editPerformance('s1:show', { ...NO_VIDEO, videos: undefined });
      const inFolder = { videoShortcutDriveFileId: 'shortcut' };
      await phone.editPerformance('s1:show', { ...inFolder, videos: [{ ...film, ...inFolder }] });

      expect(performanceVideoCount((await everywhere()).performances[0]!)).toBe(0);
    });

    it('a song that one of them deletes goes, though the other has stored a cover and empty notes in it', async () => {
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await phone.editSong('s1', { albumArtUrl: 'https://example.com/cover.jpg', journalMarkdown: '<p></p>' });

      expect(await everywhere()).toMatchObject({ songs: [], performances: [] });
    });

    it('a song that is gone from the file though nobody deleted it comes back', async () => {
      const text = drive.files.getById(LIBRARY_FILE_ID).content;
      await phone.addSong(testSong('s2', 'From the phone'));
      await save(phone);
      await sync(laptop);
      // A fault writes the newest file without the song.
      const file = JSON.parse(drive.files.getById(LIBRARY_FILE_ID).content);
      drive.files.putFile(LIBRARY_FILE_ID, JSON.stringify({ ...file, songs: JSON.parse(text).songs }));

      expect(titles((await everywhere()).songs)).toEqual(['From the phone', 'Start']);
    });

    it('a song that is gone from a device though nobody deleted it comes back, and never leaves Drive', async () => {
      await laptop.encoreDb.songs.delete('s1');
      await laptop.addSong(testSong('s2', 'From the laptop'));
      await save(laptop);

      expect(titlesOnDrive()).toEqual(['From the laptop', 'Start']);
      expect(await titlesOn(laptop)).toEqual(['From the laptop', 'Start']);
    });
  });

  describe.each([
    ['is right', 0],
    ['is 5 minutes slow', -5 * MINUTE],
    ['is 36 hours fast', 36 * HOUR],
  ])('when the clock of the phone %s', (_name, off) => {
    beforeEach(async () => {
      await startWith(
        [testSong('s1', 'Start'), testSong('s2', 'Unwanted')],
        [testPerformance('s1', 'First show'), testPerformance('s2', 'Unwanted')],
      );
      clocksOff.set(phone, off);
    });

    it('edits and deletes reach the other device, both ways', async () => {
      await on(phone, () => phone.editSong('s1', { title: 'From the phone' }));
      await save(phone);
      await sync(laptop);
      wait(MINUTE);
      await laptop.editSong('s1', { title: 'From the laptop' });
      await save(laptop);
      await sync(phone);
      expect(await titlesOn(phone)).toEqual(['From the laptop', 'Unwanted']);

      await on(phone, () => phone.deleteLibraryRows({ songIds: ['s2'] }));
      await save(phone);

      expect(await everywhere()).toMatchObject({
        songs: [{ title: 'From the laptop' }],
        performances: [{ notes: 'First show' }],
      });
    });

    it('nobody loses words that both typed: the app asks', async () => {
      await on(phone, () => phone.editSong('s1', { title: 'From the phone' }));
      await save(phone);
      await laptop.editSong('s1', { title: 'From the laptop' });
      await sync(laptop);

      expect(await asked(laptop)).toEqual([['title', 'From the laptop', 'From the phone']]);
    });

    it('nobody loses words that both typed when their copies carry the same clock', async () => {
      await on(phone, () => phone.editSong('s1', { performanceKey: 'Eb' }));
      await save(phone);
      await sync(laptop);
      // Now both type in one moment, or each a millisecond after a clock from the future.
      clocksOff.clear();
      await phone.editSong('s1', { title: 'From the phone' });
      await laptop.editSong('s1', { title: 'From the laptop' });
      await save(phone);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([['title', 'From the laptop', 'From the phone']]);
    });

    it('nobody loses words to a clock that was wrong before and is right now', async () => {
      await on(phone, () => phone.addSong(testSong('s3', 'Another')));
      await save(phone);
      clocksOff.clear();
      await phone.editSong('s1', { title: 'From the phone' });
      await laptop.editSong('s1', { title: 'From the laptop' });
      await sync(laptop);
      await sync(phone);

      expect(await asked(phone)).toEqual([['title', 'From the phone', 'From the laptop']]);
    });

    it('a song that the laptop edits after the phone deleted it comes back, with its performances', async () => {
      await on(phone, () => phone.deleteLibraryRows({ songIds: ['s1'] }));
      await save(phone);
      wait(HOUR);
      await laptop.editSong('s1', { title: 'Better title' });

      expect(await everywhere()).toMatchObject({
        songs: [{ title: 'Better title' }, { title: 'Unwanted' }],
        performances: [{ notes: 'First show' }, { notes: 'Unwanted' }],
      });
    });

    it('a performance whose editor was open on the laptop comes back with its song, and with the words typed', async () => {
      const from = (await laptop.performance('s1:show'))!;
      await on(phone, () => phone.deleteLibraryRows({ songIds: ['s1'] }));
      await save(phone);
      await sync(laptop);
      expect(await laptop.song('s1')).toBeUndefined();
      await on(laptop, () => laptop.saveLibraryRows({ performances: [{ from, to: { ...from, notes: 'Typed all along' } }] }));

      const { songs, performances } = await everywhere();
      expect(titles(songs)).toContain('Start');
      expect(performances).toContainEqual(expect.objectContaining({ id: 's1:show', notes: 'Typed all along' }));
    });

    it('a performance that the laptop logs for a song that the phone deleted brings the song back', async () => {
      await on(phone, () => phone.deleteLibraryRows({ songIds: ['s1'] }));
      await save(phone);
      wait(HOUR);
      await laptop.addPerformance(testPerformance('s1', 'Tonight', { id: 's1:tonight' }));

      const { songs, performances } = await everywhere();
      expect(titles(songs)).toEqual(['Start', 'Unwanted']);
      expect(performances.map((row) => row.notes)).toEqual(['First show', 'Tonight', 'Unwanted']);
    });
  });

  describe('a song that somebody deleted and that comes back', () => {
    beforeEach(() =>
      startWith(
        [testSong('s1', 'Start', { journalMarkdown: 'Old notes', tags: ['Slow'] }), testSong('s2', 'Other')],
        [testPerformance('s1', 'First show')],
      ),
    );

    /** The laptop types notes, logs a performance and deletes the song. The phone changed the key before it saw any of that. */
    async function deleteWhatThePhoneChanges() {
      await laptop.editSong('s1', { journalMarkdown: 'An hour of notes' });
      await laptop.addPerformance(testPerformance('s1', 'Tonight', { id: 's1:tonight' }));
      await save(laptop);
      await phone.editSong('s1', { performanceKey: 'Eb' });
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await save(phone);
      return undo;
    }

    it('has what each device knew of it, and the sync says which song it is', async () => {
      await deleteWhatThePhoneChanges();

      expect(await sync(laptop)).toMatchObject({ ok: true, kept: ['Start'] });

      expect(await asked(laptop)).toEqual([]);
      const { songs, performances } = await everywhere();
      expect(songs[0]).toMatchObject({ title: 'Start', journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
      expect(performances.map(({ notes }) => notes)).toEqual(['First show', 'Tonight']);
    });

    it('is named too when the phone has only logged a performance of it', async () => {
      await phone.addPerformance(testPerformance('s1', 'Tonight', { id: 's1:tonight' }));
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await save(phone);

      expect(await sync(laptop)).toMatchObject({ ok: true, kept: ['Start'] });
      expect(titles((await everywhere()).songs)).toEqual(['Other', 'Start']);
    });

    it('is named too when an old tab here has changed it', async () => {
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await saveInOldTab(async (older) => {
        await older.table('songs').put(testSong('s1', 'Start', { journalMarkdown: 'Old tab notes', updatedAt: new Date().toISOString() }));
        await older.table('dirtySync').put(mark('song', 's1'));
      });

      expect(await sync(laptop)).toMatchObject({ ok: true, kept: ['Start'] });
      expect(await laptop.song('s1')).toMatchObject({ journalMarkdown: 'Old tab notes' });
    });

    it('is named by the next sync when Drive refused the upload right after', async () => {
      await deleteWhatThePhoneChanges();
      await laptop.editSong('s2', { title: 'Other title' });
      const { fetch: answer } = drive;
      vi.stubGlobal('fetch', async (...request: Parameters<typeof fetch>) =>
        request[1]?.method === 'PATCH' ? new Response('{}', { status: 400 }) : answer(...request),
      );
      expect(await sync(laptop)).toMatchObject({ ok: false });
      vi.stubGlobal('fetch', answer);

      expect(await sync(laptop)).toMatchObject({ ok: true, kept: ['Start'] });
      expect((await sync(laptop)).kept).toBeUndefined();
    });

    it('is not named when the phone took its own delete back', async () => {
      const { undo } = await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      await sync(laptop);
      await undo();
      await save(phone);

      expect((await sync(laptop)).kept).toBeUndefined();
      expect(await titlesOn(laptop)).toEqual(['Other', 'Start']);
    });

    it('undo after the next sync loses nothing and asks nothing', async () => {
      const undo = await deleteWhatThePhoneChanges();
      await sync(laptop);
      expect(await undo()).toEqual([]);

      const { songs } = await everywhere();
      expect(songs[0]).toMatchObject({ journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
      expect([await asked(laptop), await asked(phone)]).toEqual([[], []]);
    });

    it('undo before the next sync cannot tell whether the phone put the old notes back, so it asks', async () => {
      const undo = await deleteWhatThePhoneChanges();
      expect(await undo()).toEqual([]);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([['journalMarkdown', 'An hour of notes', 'Old notes']]);
      await choose(laptop, 'here');
      const { songs } = await everywhere();
      expect(songs[0]).toMatchObject({ journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
    });

    it('undo does not let words return in silence that were taken back before', async () => {
      const typed = await laptop.editSong('s1', { journalMarkdown: 'Typed by mistake' });
      await save(laptop);
      await save(phone);
      await phone.editSong('s1', { performanceKey: 'Eb' });
      await typed.undo();
      await save(laptop);
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await save(phone);
      await undo();
      await sync(laptop);

      expect(await laptop.encoreDb.songs.get('s1')).toMatchObject({ journalMarkdown: 'Old notes', performanceKey: 'Eb' });
      expect(await asked(laptop)).toEqual([['journalMarkdown', 'Old notes', 'Typed by mistake']]);
    });

    it('undo brings back words that were never sent', async () => {
      await laptop.editSong('s1', { journalMarkdown: 'Typed a second ago' });
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await phone.editSong('s1', { performanceKey: 'Eb' });
      await save(phone);
      await sync(laptop);
      expect(await undo()).toEqual([]);

      expect((await everywhere()).songs[0]).toMatchObject({ journalMarkdown: 'Typed a second ago', performanceKey: 'Eb' });
    });

    it('undo works for many songs at once', async () => {
      const songIds = Array.from({ length: 150 }, (_, i) => `many${i}`);
      await phone.saveLibraryRows({ songs: songIds.map((id) => ({ from: null, to: testSong(id, 'Old title') })) });
      await save(phone);
      await sync(laptop);
      const { undo } = await laptop.deleteLibraryRows({ songIds });
      await save(laptop);
      await phone.saveLibraryRows({
        songs: songIds.map((id) => ({ from: testSong(id, 'Old title'), to: testSong(id, 'New title') })),
      });
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual([]);
      expect((await titlesOn(laptop)).filter((title) => title === 'New title')).toHaveLength(150);
    });

    it('is no news when the other device only took its own delete back', async () => {
      const { undo } = await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      await sync(laptop);
      expect(await titlesOn(laptop)).toEqual(['Other']);
      await undo();
      await save(phone);

      expect(await sync(laptop)).toEqual({ ok: true });
      expect(await titlesOn(laptop)).toEqual(['Other', 'Start']);
    });

    it('keeps away what the phone took out of it, after undo on the laptop', async () => {
      await phone.editSong('s1', { title: 'New title', tags: [] });
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await save(phone);
      await undo();

      expect((await everywhere()).songs).toContainEqual(expect.objectContaining({ title: 'New title', tags: [] }));
      expect([await asked(laptop), await asked(phone)]).toEqual([[], []]);
    });

    it('has what the phone put back before it knew of the delete', async () => {
      const { undo } = await phone.editSong('s1', { title: 'Phone title' });
      await save(phone);
      await sync(laptop);
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await undo();
      await save(phone);

      expect(titles((await everywhere()).songs)).toEqual(['Other', 'Start']);
    });

    it('keeps what the phone put back, after undo on the laptop', async () => {
      const { undo } = await phone.editSong('s1', { title: 'Phone title' });
      await save(phone);
      await sync(laptop);
      const deleted = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await undo();
      await save(phone);
      await sync(laptop);
      expect(await titlesOn(laptop)).toEqual(['Other', 'Start']);
      await deleted.undo();

      expect(titles((await everywhere()).songs)).toEqual(['Other', 'Start']);
    });

    it('has what the phone put back before it deleted the song by mistake', async () => {
      const typed = await phone.editSong('s1', { journalMarkdown: 'Typed over the old notes' });
      await save(phone);
      await sync(laptop);
      await typed.undo();
      const deleted = await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      await sync(laptop);
      await deleted.undo();

      expect((await everywhere()).songs).toContainEqual(expect.objectContaining({ title: 'Start', journalMarkdown: 'Old notes' }));
    });

    it('has the notes from a tablet that the phone had not seen yet', async () => {
      const tablet = await openEncoreTab();
      await sync(tablet);
      await tablet.editSong('s1', { journalMarkdown: 'An hour of notes' });
      await save(tablet);
      await sync(laptop);
      await phone.editSong('s1', { performanceKey: 'Eb' });
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await save(phone);

      expect((await everywhere()).songs[0]).toMatchObject({ journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
    });

    it('leaves out a performance that the other device had deleted by itself', async () => {
      await phone.deleteLibraryRows({ songIds: ['s1'] });
      await laptop.deleteLibraryRows({ performanceIds: ['s1:show'] });
      await laptop.editSong('s1', { performanceKey: 'Eb' });
      await save(laptop);

      const { songs, performances } = await everywhere();
      expect(titles(songs)).toEqual(['Other', 'Start']);
      expect(performances).toEqual([]);
    });

    it('undo leaves alone what somebody typed since, though nothing older was ever sent', async () => {
      await laptop.addPerformance(testPerformance('s1', 'Tonight', { id: 's1:tonight' }));
      const from = (await laptop.performance('s1:tonight'))!;
      const { undo } = await laptop.deleteLibraryRows({ performanceIds: ['s1:tonight'] });
      await laptop.saveLibraryRows({ performances: [{ from, to: { ...from, notes: 'Typed in an open editor' } }] });
      await save(laptop);
      await undo();

      expect(await laptop.performance('s1:tonight')).toMatchObject({ notes: 'Typed in an open editor' });
    });

    it('has its performances when it comes back because somebody types in it', async () => {
      const from = (await laptop.song('s1'))!;
      await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      await sync(laptop);
      await laptop.saveLibraryRows({ songs: [{ from, to: { ...from, artist: 'Typed all along' } }] });
      expect(await laptop.performance('s1:show')).toMatchObject({ notes: 'First show' });

      const { songs, performances } = await everywhere();
      expect(songs).toContainEqual(expect.objectContaining({ title: 'Start', artist: 'Typed all along' }));
      expect(performances).toMatchObject([{ notes: 'First show' }]);
    });
  });

  describe('a performance that the phone changed and then deleted, while its editor was open on the laptop', () => {
    let from: EncorePerformance;
    beforeEach(async () => {
      await startWith([testSong('s1', 'Start')], [testPerformance('s1', 'First show', { venueTag: 'Old venue' })]);
      from = (await laptop.performance('s1:show'))!;
      await phone.editPerformance('s1:show', { venueTag: 'New venue' });
      await save(phone);
      await sync(laptop);
      await phone.deleteLibraryRows({ performanceIds: ['s1:show'] });
      await save(phone);
      await sync(laptop);
    });

    it('comes back with the words typed and with the change from the phone', async () => {
      await laptop.saveLibraryRows({ performances: [{ from, to: { ...from, notes: 'Typed all along' } }] });

      const whole = { notes: 'Typed all along', venueTag: 'New venue' };
      expect(await laptop.performance('s1:show')).toMatchObject(whole);
      expect((await everywhere()).performances).toMatchObject([whole]);
    });

    it('stays deleted when somebody saves the editor without a change', async () => {
      const { isChange } = await laptop.saveLibraryRows({ performances: [{ from, to: { ...from, updatedAt: new Date().toISOString() } }] });

      expect(isChange).toBe(false);
      expect((await everywhere()).performances).toEqual([]);
    });
  });

  describe('a question', () => {
    beforeEach(async () => {
      await startWith([testSong('s1', 'Start'), testSong('s2', 'Other')], [testPerformance('s1', 'First show')]);
      await phone.editSong('s1', { title: 'Phone title' });
      await save(phone);
      await laptop.editSong('s1', { title: 'Laptop title' });
    });

    it('is about the one field that both changed, and holds nothing else back', async () => {
      await laptop.editSong('s1', { journalMarkdown: 'Laptop notes' });
      await laptop.editSong('s2', { title: 'Another change' });

      expect(await save(laptop)).toMatchObject({ ok: true });

      expect(await asked(laptop)).toEqual([['title', 'Laptop title', 'Phone title']]);
      await sync(phone);
      expect(await phone.song('s1')).toMatchObject({ title: 'Phone title', journalMarkdown: 'Laptop notes' });
      expect(await titlesOn(phone)).toEqual(['Another change', 'Phone title']);
    });

    it('stays open until somebody answers it, however often the devices save', async () => {
      for (let i = 0; i < 3; i++) {
        for (const tab of [laptop, phone]) {
          await tab.editSong('s2', { journalMarkdown: `Change ${i}` });
          await sync(tab);
          wait(HOUR);
        }
      }
      expect(await asked(laptop)).toEqual([['title', 'Laptop title', 'Phone title']]);
      expect(await asked(phone)).toEqual([]);
      expect(await titlesOn(laptop)).toContain('Laptop title');
      expect(titlesOnDrive()).toContain('Phone title');
    });

    it.each([
      ['here', 'Laptop title'],
      ['drive', 'Phone title'],
    ] as const)('answered with "%s" is closed for good, on every device', async (keep, title) => {
      await sync(laptop);
      expect(await choose(laptop, keep)).toBe(true);

      expect(titles((await everywhere()).songs)).toEqual([title, 'Other'].sort());
      expect(await asked(laptop)).toEqual([]);
    });

    it('is asked again when the phone has changed the title since the dialog showed it', async () => {
      await sync(laptop);
      await phone.editSong('s1', { title: 'Newer phone title' });
      await save(phone);

      await choose(laptop, 'here');
      await sync(laptop);

      expect(await asked(laptop)).toEqual([['title', 'Laptop title', 'Newer phone title']]);
      expect(titlesOnDrive()).toContain('Newer phone title');
    });

    it('takes no words that were typed in another tab since the dialog showed it', async () => {
      await sync(laptop);
      const [shown] = await laptop.questions();
      await laptopTab2.editSong('s1', { title: 'Typed in the other tab' });

      expect(await laptop.answerQuestions([{ ...shown!, keep: 'drive' }])).toBe(false);

      expect(await laptop.song('s1')).toMatchObject({ title: 'Typed in the other tab' });
      expect(await asked(laptop)).toEqual([['title', 'Typed in the other tab', 'Phone title']]);
    });

    it('left open in a second tab changes nothing once the title is another', async () => {
      await sync(laptop);
      const shownInTab2 = await laptopTab2.questions();
      await phone.editSong('s1', { title: 'Newer phone title' });
      await save(phone);
      await sync(laptop);
      await laptop.editSong('s1', { journalMarkdown: 'An evening of notes' });

      expect(await laptopTab2.answerQuestions(shownInTab2.map((question) => ({ ...question, keep: 'drive' })))).toBe(false);

      expect(await laptop.song('s1')).toMatchObject({ title: 'Laptop title', journalMarkdown: 'An evening of notes' });
      expect(await asked(laptop)).toEqual([['title', 'Laptop title', 'Newer phone title']]);
    });

    it('closes by itself when the phone comes to say the same', async () => {
      await sync(laptop);
      await phone.editSong('s1', { title: 'Laptop title' });
      await save(phone);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([]);
    });

    it.each(['before', 'after'])('keeps its song when the phone deletes that %s the laptop knows', async (when) => {
      await sync(laptop);
      await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      if (when === 'after') {
        await sync(laptop);
        // The title from the phone went with its copy of the song.
        expect(await asked(laptop)).toEqual([]);
      }
      await choose(laptop, 'here');

      expect(await everywhere()).toMatchObject({
        songs: [{ title: 'Laptop title' }, { title: 'Other' }],
        performances: [{ notes: 'First show' }],
      });
    });

    it('about the notes of a performance takes no video from anybody', async () => {
      await phone.editPerformance('s1:show', { notes: 'Phone notes', videos: [video('from-the-phone')] });
      await save(phone);
      await laptop.editPerformance('s1:show', { notes: 'Laptop notes', videos: [video('from-the-laptop')] });
      await sync(laptop);
      await choose(laptop, 'drive');

      const [show] = (await everywhere()).performances;
      expect(show).toMatchObject({ notes: 'Phone notes' });
      expect(show!.videos?.map(({ id }) => id).sort()).toEqual(['from-the-laptop', 'from-the-phone']);
    });

    it('about the link of a video takes the link that somebody chose', async () => {
      await phone.editPerformance('s1:show', { videos: [video('v1', 'https://example.com/phone')] });
      await save(phone);
      await laptop.editPerformance('s1:show', { videos: [video('v1', 'https://example.com/laptop')] });
      await sync(laptop);
      expect(await asked(laptop)).toContainEqual(['externalVideoUrl', 'https://example.com/laptop', 'https://example.com/phone']);
      await choose(laptop, 'drive');

      expect((await everywhere()).performances).toMatchObject([{ videos: [{ externalVideoUrl: 'https://example.com/phone' }] }]);
    });

    it('about the link of a video keeps the video when the phone then deletes that', async () => {
      await phone.editPerformance('s1:show', { videos: [video('v1', 'https://example.com/phone')] });
      await save(phone);
      await laptop.editPerformance('s1:show', { videos: [video('v1', 'https://example.com/laptop')] });
      await sync(laptop);
      await phone.editPerformance('s1:show', { videos: [] });
      await save(phone);
      await sync(laptop);

      expect((await asked(laptop)).map(([field]) => field)).toEqual(['title']);
      await choose(laptop, 'here');
      expect((await everywhere()).performances).toMatchObject([{ videos: [{ externalVideoUrl: 'https://example.com/laptop' }] }]);
    });
  });

  describe('an exercise', () => {
    const answersOn = async (tab: EncoreTab) =>
      ((await tab.song('s1'))?.practiceExerciseRuns ?? []).map((run) => (run.kind === 'characterNineQuestions' ? run.answers : []));

    beforeEach(() => startWith([testSong('s1', 'Start', { practiceExerciseRuns: [exercise('r1', 'one', '', '')] })]));

    it('gets the answers that two devices gave to two of its questions', async () => {
      await phone.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', '', 'from the phone')] });
      await save(phone);
      await laptop.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', 'from the laptop', '')] });
      await everywhere();

      expect(await asked(laptop)).toEqual([]);
      expect(await answersOn(phone)).toEqual([['one', 'from the laptop', 'from the phone']]);
    });

    it('asks about the one question that both devices answered', async () => {
      await phone.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', 'phone two', 'phone three')] });
      await save(phone);
      await laptop.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', 'laptop two', '')] });
      await sync(laptop);

      expect((await laptop.questions()).map(({ question, here }) => [question.path, here, question.others])).toEqual([
        [['practiceExerciseRuns', 'r1', 'answers', '#2'], 'laptop two', ['phone two']],
      ]);
      expect(await answersOn(laptop)).toEqual([['one', 'laptop two', 'phone three']]);
    });

    describe('that puts lyrics in your own words', () => {
      const withLine = (original: string, rewrite: string): Partial<EncoreSong> => {
        const lines = [{ original: 'First line', rewrite: '' }, { original, rewrite }];
        const run = { ...exercise('r2'), kind: 'lyricsInOwnWords' as const, sections: [{ title: 'Verse 1', lines }] };
        return { practiceExerciseRuns: [run] };
      };
      const linesOn = (song: EncoreSong | undefined) =>
        song?.practiceExerciseRuns?.flatMap((run) => (run.kind === 'lyricsInOwnWords' ? (run.sections ?? []) : [])).flatMap(({ lines }) => lines);

      beforeEach(async () => {
        await laptop.editSong('s1', withLine('Secnod line', ''));
        await everywhere();
        await phone.editSong('s1', withLine('Secnod line', 'from the phone'));
        await save(phone);
      });

      it.each([
        ['nobody', 'Secnod line', 'Secnod line'],
        ['the laptop', 'Second line', 'Secnod line'],
        ['the phone', 'Secnod line', 'Second line'],
      ])('asks about a line that both wrote, when %s has corrected the lyrics', async (_who, onLaptop, onPhone) => {
        await phone.editSong('s1', withLine(onPhone, 'from the phone'));
        await save(phone);
        await laptop.editSong('s1', withLine(onLaptop, 'from the laptop'));
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['rewrite', 'from the laptop', 'from the phone']]);
        const corrected = [onLaptop, onPhone].find((line) => line === 'Second line') ?? 'Secnod line';
        expect(linesOn(await laptop.song('s1'))?.[1]).toEqual({ original: corrected, rewrite: 'from the laptop' });
        expect(linesOn(drive.readLibrary().songs[0])?.[1]).toEqual({ original: corrected, rewrite: 'from the phone' });
      });

      it.each(['laptop', 'phone'])('goes on asking when the %s corrects the lyrics of that line later', async (who) => {
        await laptop.editSong('s1', withLine('Secnod line', 'from the laptop'));
        await sync(laptop);
        const tab = who === 'laptop' ? laptop : phone;
        await tab.editSong('s1', withLine('Second line', `from the ${who}`));
        await save(tab);
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['rewrite', 'from the laptop', 'from the phone']]);
        expect(linesOn(await laptop.song('s1'))?.[1]).toEqual({ original: 'Second line', rewrite: 'from the laptop' });
        expect(linesOn(drive.readLibrary().songs[0])?.[1]).toEqual({ original: 'Second line', rewrite: 'from the phone' });
      });
    });

    it('that two devices each started stays on both', async () => {
      await phone.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', '', ''), exercise('from-the-phone', 'phone')] });
      await save(phone);
      await laptop.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'one', '', ''), exercise('from-the-laptop', 'laptop')] });
      await sync(laptop);
      // Typing in one of them leaves the other alone.
      const runs = (await laptop.song('s1'))!.practiceExerciseRuns!;
      await laptop.editSong('s1', {
        practiceExerciseRuns: runs.map((run) => (run.id === 'from-the-laptop' ? exercise(run.id, 'laptop, longer') : run)),
      });
      await everywhere();

      expect((await answersOn(phone)).flat().sort()).toEqual(['', '', 'laptop, longer', 'one', 'phone']);
    });

    it('cleared on one device stays cleared, whatever the other one changes in the song', async () => {
      await laptop.editSong('s1', { practiceExerciseRuns: [] });
      await save(laptop);
      await phone.editSong('s1', { title: 'Phone title' });
      await everywhere();

      expect(await answersOn(laptop)).toEqual([]);
      expect(titlesOnDrive()).toEqual(['Phone title']);
    });

    it('brought back by undo after "Clear" stays, on every device', async () => {
      const { undo } = await laptop.editSong('s1', { practiceExerciseRuns: [] });
      await save(laptop);
      await sync(phone);
      await undo();
      await save(laptop);
      await everywhere();

      expect(await answersOn(phone)).toEqual([['one', '', '']]);
    });
  });

  describe('settings', () => {
    const learnIt = { id: 'm1', label: 'Learn it', sortOrder: 0 };
    const performIt = { id: 'm2', label: 'Perform it', sortOrder: 1 };
    const sorting = { repertoire: { sorting: [{ id: 'title', desc: true }] } };

    beforeEach(() => startWith([], [], { milestoneTemplate: [learnIt], ownerDisplayName: 'Old name' }));

    it('of a later release stay in the file, though this one does not know them', async () => {
      const setlists = [{ id: 'l1', name: 'Friday' }];
      drive.files.putFile(LIBRARY_FILE_ID, JSON.stringify({ ...JSON.parse(drive.libraryFile().content), setlists }));
      await sync(laptop);
      await laptop.saveRepertoireSettings({}, { ownerDisplayName: 'My name' });
      await save(laptop);
      await phone.addSong(testSong('new', 'From the phone'));
      await sync(phone);

      expect(JSON.parse(drive.libraryFile().content)).toMatchObject({ setlists, ownerDisplayName: 'My name' });
    });

    it('go one by one: an older table sort takes no milestone from the other device', async () => {
      await laptop.saveRepertoireSettings({}, { tableUi: sorting });
      wait(HOUR);
      const settings = await phone.settings();
      await phone.saveRepertoireSettings(settings, { milestoneTemplate: [learnIt, performIt], ownerDisplayName: 'New name' });
      await save(phone);
      await save(laptop);

      expect((await everywhere()).settings).toMatchObject({
        milestoneTemplate: [learnIt, performIt],
        ownerDisplayName: 'New name',
        tableUi: sorting,
      });
    });

    it('never ask: the device that syncs last wins the one that both changed', async () => {
      await phone.saveRepertoireSettings({ ownerDisplayName: 'Old name' }, { ownerDisplayName: 'Phone name', venueCatalog: ['The Cellar'] });
      await save(phone);
      await laptop.saveRepertoireSettings({ ownerDisplayName: 'Old name' }, { ownerDisplayName: 'Laptop name' });
      await sync(laptop);

      expect((await everywhere()).settings).toMatchObject({ ownerDisplayName: 'Laptop name', venueCatalog: ['The Cellar'] });
      expect(await asked(laptop)).toEqual([]);
    });
  });

  describe('undo, after a sync has brought in what the phone did since', () => {
    beforeEach(() => startWith([testSong('s1', 'Start')], [testPerformance('s1', 'First show')]));

    it('takes back its own change and leaves the notes from the phone', async () => {
      const { undo } = await laptop.editSong('s1', { performanceKey: 'Eb' });
      await save(laptop);
      await sync(phone);
      await phone.editSong('s1', { journalMarkdown: 'Two pages of notes' });
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual([]);

      const [song] = (await everywhere()).songs;
      expect(song).toMatchObject({ journalMarkdown: 'Two pages of notes' });
      expect(song!.performanceKey).toBeUndefined();
    });

    it('of the first milestone leaves the one from the phone', async () => {
      const done = { state: 'done' as const };
      const { undo } = await laptop.editSong('s1', { milestoneProgress: { m1: done } });
      await save(laptop);
      await sync(phone);
      await phone.editSong('s1', { milestoneProgress: { m1: done, m2: done } });
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual([]);

      const [song] = (await everywhere()).songs;
      expect(song!.milestoneProgress).toEqual({ m2: done });
    });

    it('does not bring back a performance that the phone has deleted, and says so', async () => {
      const { undo } = await laptop.editPerformance('s1:show', { notes: 'Longer notes' });
      await save(laptop);
      await sync(phone);
      await phone.deleteLibraryRows({ performanceIds: ['s1:show'] });
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual(['Start']);

      expect((await everywhere()).performances).toEqual([]);
    });

    it('of a new song leaves it when the phone has logged a performance of it, and says so', async () => {
      const { undo } = await laptop.addSong(testSong('s2', 'New'));
      await save(laptop);
      await sync(phone);
      await phone.addPerformance(testPerformance('s2', 'Tonight: went very well'));
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual(['New']);

      const { songs, performances } = await everywhere();
      expect(titles(songs)).toEqual(['New', 'Start']);
      expect(performances.map((row) => row.notes)).toContain('Tonight: went very well');
    });

    it('of a deleted performance leaves it away when the phone has deleted its song since, and says so', async () => {
      const { undo } = await laptop.deleteLibraryRows({ performanceIds: ['s1:show'] });
      await save(laptop);
      await sync(phone);
      await phone.deleteLibraryRows({ songIds: ['s1'] });
      await save(phone);
      await sync(laptop);

      expect(await undo()).toEqual(['a performance']);
      expect(await everywhere()).toMatchObject({ songs: [], performances: [] });
    });

    it('of a deleted song brings it back on the phone, which knew of the delete', async () => {
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await sync(phone);
      expect(await titlesOn(phone)).toEqual([]);
      await undo();

      expect(await everywhere()).toMatchObject({ songs: [{ title: 'Start' }], performances: [{ notes: 'First show' }] });
    });

    it.each<[string, () => Promise<{ undo: () => Promise<string[]> }>]>([
      ['a deleted song', () => laptop.deleteLibraryRows({ songIds: ['s1'] })],
      ['a removed video', () => laptop.editPerformance('s1:show', { videos: [] })],
      ['a cleared exercise', () => laptop.editSong('s1', { practiceExerciseRuns: [] })],
      ['emptied notes', () => laptop.editSong('s1', { journalMarkdown: '' })],
    ])('of %s asks again what was still open, and the phone keeps its own words', async (_what, change) => {
      await laptop.editSong('s1', { practiceExerciseRuns: [exercise('r1', 'Start')] });
      await laptop.editPerformance('s1:show', { videos: [video('v1')] });
      await save(laptop);
      await sync(phone);
      for (const [tab, words] of [[phone, 'From the phone'], [laptop, 'From the laptop']] as const) {
        wait(MINUTE);
        await tab.editSong('s1', { journalMarkdown: words, practiceExerciseRuns: [exercise('r1', words)] });
        await tab.editPerformance('s1:show', { videos: [video('v1', `https://example.com/${words.slice(9)}`)] });
      }
      await save(phone);
      await sync(laptop);
      const open = await asked(laptop);
      expect(open).toHaveLength(3);
      const { undo } = await change();
      await save(laptop);

      expect(await undo()).toEqual([]);
      const sorted = (questions: typeof open) => questions.map((question) => JSON.stringify(question)).sort();
      expect(sorted(await asked(laptop))).toEqual(sorted(open));
      await save(laptop);
      await sync(phone);
      expect(await phone.song('s1')).toMatchObject({ journalMarkdown: 'From the phone', practiceExerciseRuns: [{ answers: ['From the phone'] }] });
      expect((await phone.encoreDb.performances.get('s1:show'))!.videos).toMatchObject([{ externalVideoUrl: 'https://example.com/phone' }]);
    });
  });

  describe('two tabs on one database', () => {
    it('a pull in one tab keeps the notes, the song and the performance the other tab saves meanwhile', async () => {
      const lost: string[] = [];
      // The saves start a little later each time, so that they land in every gap of the pull.
      for (let turns = 0; turns < 40; turns++) {
        await laptop.forgetEverything();
        const start = testSong('s1', 'Start');
        drive.writeLibrary([start]);
        await sync(laptop);
        drive.writeLibrary([start, testSong('s2', 'From the phone')]);

        let saves: Promise<void> | undefined;
        drive.interruptAt(1, async () => {
          saves = (async () => {
            for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
            await laptopTab2.editSong('s1', { journalMarkdown: 'My notes' });
            await laptopTab2.addSong(testSong('s3', 'From tab 2'));
            await laptopTab2.addPerformance(testPerformance('s1', 'Went well'));
          })();
        });
        await sync(laptop);
        await saves;
        await sync(laptop);

        const { songs, performances } = drive.readLibrary();
        if (songs.find((s) => s.id === 's1')?.journalMarkdown !== 'My notes') lost.push(`notes (${turns} turns)`);
        if (!songs.some((s) => s.id === 's2')) lost.push(`the phone's song (${turns} turns)`);
        if (!songs.some((s) => s.id === 's3')) lost.push(`song (${turns} turns)`);
        if (performances[0]?.notes !== 'Went well') lost.push(`performance (${turns} turns)`);
      }
      expect(lost).toEqual([]);
    });

    it('a tab that waits long for an older version takes nothing back', async () => {
      await startWith([testSong('s1', 'Start')]);
      await phone.editSong('s1', { title: 'First change' });
      await save(phone);
      drive.interruptAt(1, async () => {
        await phone.editSong('s1', { title: 'Second change' });
        await save(phone);
        await sync(laptopTab2);
      }, 'before its answer arrives');
      await sync(laptop);

      expect(await titlesOn(laptop)).toEqual(['Second change']);
      expect(titles((await everywhere()).songs)).toEqual(['Second change']);
    });

    it('an upload that lands after a newer one of the other tab takes nothing away', async () => {
      await startWith([testSong('s1', 'Start')]);
      await laptop.editSong('s1', { title: 'From tab 1' });
      drive.interruptAt(1, async () => {
        await laptopTab2.addSong(testSong('s2', 'From tab 2'));
        await save(laptopTab2);
      });
      await save(laptop);

      expect(titles((await everywhere()).songs)).toEqual(['From tab 1', 'From tab 2']);
    });
  });

  it('a new computer, set up from a copy of the old one, and the old one lose nothing to each other', async () => {
    await startWith([testSong('s1', 'Start'), testSong('s2', 'Other')]);
    const newLaptop = await openEncoreTab();
    for (const { name } of laptop.encoreDb.tables) {
      const table = newLaptop.encoreDb.table(name);
      await table.clear();
      await table.bulkPut(await laptop.encoreDb.table(name).toArray());
    }
    await newLaptop.editSong('s1', { artist: 'From the new one' });
    await save(newLaptop);
    await sync(laptop);

    await laptop.editSong('s2', { title: 'From the old one' });
    drive.cutConnection('before a write');
    expect(await save(laptop)).toMatchObject({ ok: false });
    drive.reconnect();
    await newLaptop.editSong('s1', { title: 'From the new one' });
    await save(newLaptop);

    expect(titles((await everywhere()).songs)).toEqual(['From the new one', 'From the old one']);
  });

  describe('two devices that save at the same moment', () => {
    /** Both have looked at Drive. Then the phone writes, and the laptop writes over it. */
    async function saveOnBoth(): Promise<void> {
      drive.interruptAt(1, async () => void (await save(phone)));
      await save(laptop);
    }

    it('lose nothing once both have synced again', async () => {
      await startWith([testSong('s1', 'Start'), testSong('s2', 'Unwanted'), testSong('s3', 'Kept')]);
      await phone.editSong('s1', { title: 'Phone title' });
      await phone.deleteLibraryRows({ songIds: ['s2'] });
      await phone.addSong(testSong('s4', 'From the phone'));
      await phone.saveRepertoireSettings({}, { ownerDisplayName: 'New name' });
      await laptop.addSong(testSong('s5', 'From the laptop'));
      await saveOnBoth();

      const { songs, settings } = await everywhere();
      expect(titles(songs)).toEqual(['From the laptop', 'From the phone', 'Kept', 'Phone title']);
      expect(settings.ownerDisplayName).toBe('New name');
    });

    it('a save that lands while the other device merges is still on Drive afterwards', async () => {
      await startWith([testSong('s1', 'Start')]);
      await phone.addSong(testSong('s2', 'From the phone'));
      await save(phone);
      await laptop.editSong('s1', { title: 'From the laptop' });
      drive.interruptAt(2, async () => {
        await phone.addSong(testSong('s3', 'Phone again'));
        await save(phone);
      });
      await save(laptop);

      expect(titlesOnDrive()).toEqual(['From the laptop', 'From the phone', 'Phone again']);
    });

    it('ask nothing when a slow upload lands after ten small saves of the laptop', async () => {
      await startWith([testSong('s1', 'Start', { tags: ['Slow'] })]);
      const start = drive.libraryFile().content;
      await phone.addSong(testSong('s2', 'From the phone'));
      await save(phone);
      const slowUpload = drive.libraryFile().content;
      drive.files.putFile(LIBRARY_FILE_ID, start);
      for (let i = 1; i <= 12; i++) {
        await laptop.editSong('s1', { title: `Title ${i}`, tags: [] });
        await save(laptop);
      }
      drive.files.putFile(LIBRARY_FILE_ID, slowUpload);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([]);
      expect((await everywhere()).songs).toMatchObject([{ title: 'Title 12', tags: [] }, { title: 'From the phone' }]);
    });

    it('ask nothing after fifteen uploads that Drive refused', async () => {
      await startWith([testSong('s1', 'Start'), testSong('s2', 'Other')]);
      const { fetch: answer } = drive;
      vi.stubGlobal('fetch', async (...request: Parameters<typeof fetch>) =>
        request[1]?.method === 'PATCH' ? new Response('{}', { status: 400 }) : answer(...request),
      );
      for (let i = 1; i <= 15; i++) {
        wait(MINUTE);
        await laptop.editSong('s1', { title: `Title ${i}` });
        expect(await save(laptop)).toMatchObject({ ok: false });
      }
      vi.stubGlobal('fetch', answer);
      await phone.editSong('s1', { journalMarkdown: 'From the phone' });
      await phone.editSong('s2', { title: 'Other, from the phone' });
      await save(phone);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([]);
      expect((await everywhere()).songs).toMatchObject([
        { title: 'Title 15', journalMarkdown: 'From the phone' },
        { title: 'Other, from the phone' },
      ]);
    });

    it('an older upload that lands last takes nothing away from a phone that has read a newer one', async () => {
      await startWith([testSong('s1', 'Start')]);
      await laptop.editSong('s1', { title: 'First words' });
      drive.interruptAt(1, async () => {
        await laptopTab2.editSong('s1', { title: 'Last words' });
        await save(laptopTab2);
        await sync(phone);
      });
      await save(laptop);
      await sync(phone);

      expect(await titlesOn(phone)).toEqual(['Last words']);
      expect(titles((await everywhere()).songs)).toEqual(['Last words']);
    });

    it('still ask about a title that both changed', async () => {
      await startWith([testSong('s1', 'Start')]);
      await phone.editSong('s1', { title: 'Phone title' });
      await laptop.editSong('s1', { title: 'Laptop title' });
      await saveOnBoth();
      for (const tab of [phone, laptop]) await sync(tab);

      expect([...(await asked(laptop)), ...(await asked(phone))]).toHaveLength(1);
      expect(await titlesOn(laptop)).toEqual(['Laptop title']);
      expect(await titlesOn(phone)).toEqual(['Phone title']);
    });

    it('and then undo it: neither title comes back unasked', async () => {
      await startWith([testSong('s1', 'Start')]);
      const from = (await laptop.song('s1'))!;
      const onLaptop = await laptop.saveLibraryRows({ songs: [{ from, to: { ...from, title: 'Laptop title' } }] });
      const onPhone = await phone.saveLibraryRows({ songs: [{ from, to: { ...from, title: 'Phone title' } }] });
      drive.interruptAt(1, async () => {
        await save(phone);
        await onLaptop.undo();
        await save(laptopTab2);
        drive.cutConnection('once the next request has landed');
      });
      await save(laptop);
      drive.reconnect();
      await onPhone.undo();
      for (const tab of [phone, laptop, phone]) await sync(tab);

      // Without a readable tag, the older upload lands last, and each device has read what the other one undid.
      expect(await titlesOn(phone)).toEqual([etagReadable ? 'Start' : 'Laptop title']);
      expect(await asked(phone)).toEqual(etagReadable ? [] : [['title', 'Laptop title', 'Phone title']]);
    });
  });

  describe('trouble on the way', () => {
    beforeEach(async () => {
      await startWith([testSong('s1', 'Start')]);
      await phone.addSong(testSong('s2', 'From the phone'));
      await save(phone);
      await laptop.editSong('s1', { title: 'From the laptop' });
    });

    it.each([
      ['look at the version', 0],
      ['download', 1],
      ['second look', 2],
      ['upload', 3],
    ])('a failed %s is an error to try again, never a question', async (_what, request) => {
      drive.interruptAt(request, async () => drive.cutConnection('now'));

      expect(await sync(laptop)).toEqual({ ok: false, error: 'The test cut this connection.' });

      drive.reconnect();
      expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone']);
    });

    it('half a download is an error to try again, never a question', async () => {
      const file = drive.libraryFile();
      const { content } = file;
      Object.assign(file, { content: content.slice(0, 40) });
      expect(await sync(laptop)).toEqual({ ok: false, error: 'The library on Drive did not arrive whole.' });

      Object.assign(file, { content });
      expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone']);
    });

    it('a request that Drive never answers ends in an error, and the next save goes through', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now });
      let result: Promise<RepertoireSyncResult>;
      try {
        drive.interruptAt(0, () => new Promise(() => {}));
        result = save(laptop);
        await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
        await vi.advanceTimersByTimeAsync(MINUTE);
      } finally {
        vi.useFakeTimers({ toFake: ['Date'], now });
      }
      expect(await result).toEqual({ ok: false, error: 'Google Drive did not answer in time.' });

      expect(await save(laptop)).toMatchObject({ ok: true });
      expect(titlesOnDrive()).toEqual(['From the laptop', 'From the phone']);
    });

    it('an edit whose upload failed still counts after an original was sent', async () => {
      await phone.addSong(testSong('s3', 'Phone again'));
      await save(phone);
      drive.cutConnection('before a write');
      expect(await sync(laptop)).toMatchObject({ ok: false });
      drive.reconnect();
      await phone.editSong('s1', { title: 'Phone title' });
      await save(phone);
      await laptop.encoreDb.originals.put({ ...createBlankOriginalSong(), id: 'o1', title: 'My own song' });
      await laptop.markDirtyRow('original', 'o1');
      wait(SECOND);
      expect(await laptop.pushOriginalsDirtyShards(TOKEN)).toBe(1);
      await sync(laptop);

      expect(await asked(laptop)).toEqual([['title', 'From the laptop', 'Phone title']]);
      expect(await titlesOn(laptop)).toEqual(['From the laptop', 'From the phone', 'Phone again']);
    });

    it('an edit whose upload arrived without an answer is not asked about', async () => {
      await sync(laptop);
      wait(MINUTE);
      await laptop.editSong('s1', { title: 'Draft' });
      drive.interruptAt(1, async () => drive.cutConnection('once the next request has landed'));
      expect(await save(laptop)).toMatchObject({ ok: false });
      expect(titlesOnDrive()).toContain('Draft');

      drive.reconnect();
      await laptop.editSong('s1', { title: 'Last words' });
      expect(await save(laptop)).toMatchObject({ ok: true });

      expect(await asked(laptop)).toEqual([]);
      expect(titles((await everywhere()).songs)).toEqual(['From the phone', 'Last words']);
    });

    it('a sync whose token has been replaced writes nothing more, here or on Drive', async () => {
      const before = drive.libraryVersion();
      for (const request of [0, 1, 2]) {
        let isCurrent = true;
        drive.interruptAt(request, async () => void (isCurrent = false), 'before its answer arrives');
        await laptop.syncRepertoire(TOKEN, { isCurrent: () => isCurrent });
        expect(drive.libraryVersion(), `after request ${request}`).toBe(before);
        if (request < 2) expect(await titlesOn(laptop), `after request ${request}`).toEqual(['From the laptop']);
      }
      expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone']);
    });

    it('the first backup of a device asks about no account: its songs have not been in one yet', async () => {
      await laptop.forgetEverything();
      await laptop.addSong(testSong('first', 'First song'));
      drive.files.files.delete(LIBRARY_FILE_ID);

      expect(await laptop.syncRepertoire(TOKEN, { account: 'one@example.com' })).toMatchObject({ ok: true });
      expect(titlesOnDrive()).toEqual(['First song']);
    });

    it.each(['in the trash', 'gone for good'])('a library file that is %s: every song goes into a new one', async (where) => {
      if (where === 'in the trash') drive.files.trash(LIBRARY_FILE_ID);
      else drive.files.files.delete(LIBRARY_FILE_ID);

      expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone']);
      expect(drive.libraryFile().id).not.toBe(LIBRARY_FILE_ID);
    });

    describe('a file that arrives whole and makes no sense', () => {
      beforeEach(() => void drive.files.putFile(LIBRARY_FILE_ID, 'Not a library'));

      it('is a question, and until its answer nothing is written', async () => {
        const before = drive.libraryVersion();
        for (let i = 0; i < 2; i++) expect(await sync(laptop)).toEqual({ ok: false, ask: 'file cannot be read' });
        expect(drive.libraryVersion()).toBe(before);
        expect(await titlesOn(laptop)).toEqual(['From the laptop']);
      });

      it('gives way to the library of this device when somebody says so', async () => {
        await laptop.syncRepertoire(TOKEN, { answer: 'replace the file' });
        expect(titlesOnDrive()).toEqual(['From the laptop']);

        // What only the phone still has comes back with its next sync.
        expect(titles((await everywhere()).songs)).toEqual(['From the laptop', 'From the phone']);
      });

      it('is merged after all when another device has written a good one, whatever the answer was', async () => {
        await sync(laptop);
        drive.writeLibrary([testSong('s1', 'Start'), testSong('s3', 'From a tablet')]);
        await laptop.syncRepertoire(TOKEN, { answer: 'replace the file' });

        expect(titlesOnDrive()).toEqual(['From a tablet', 'From the laptop']);
      });
    });
  });

  describe('another Google account', () => {
    const one = { account: 'one@example.com' };
    const two = { account: 'two@example.com' };
    const add = 'add to this account';
    const askFirst = { ok: false, ask: 'another account' };
    /** Each account has a Drive of its own. */
    function signIn(own = openTestDrive(etagReadable, () => now)) {
      drive = own;
      vi.stubGlobal('fetch', own.fetch);
    }
    let first: typeof drive;
    beforeEach(async () => {
      first = drive;
      drive.writeLibrary([testSong('s1', 'Valerie'), testSong('s2', 'Creep')], [testPerformance('s1', 'First show')]);
      await sync(laptop, one);
    });

    it('is asked about before anything is read or written', async () => {
      signIn();

      expect(await sync(laptop, two)).toEqual(askFirst);
      expect(drive.requests).toEqual([]);

      expect(await sync(laptop, { ...two, answer: add })).toMatchObject({ ok: true });
      expect(titlesOnDrive()).toEqual(['Creep', 'Valerie']);
      expect(await sync(laptop, two)).toEqual({ ok: true });
    });

    it('what somebody deletes or changes there takes nothing away in the first one', async () => {
      signIn();
      await sync(laptop, { ...two, answer: add });
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await laptop.editSong('s2', { artist: 'From the second account' });
      await sync(laptop, two);
      expect(titlesOnDrive()).toEqual(['Creep']);

      signIn(first);
      expect(await sync(laptop, one)).toEqual(askFirst);
      expect(await sync(laptop, { ...one, answer: add })).toMatchObject({ ok: true });

      expect(titlesOnDrive()).toEqual(['Creep', 'Valerie']);
      expect(drive.readLibrary().performances).toMatchObject([{ notes: 'First show' }]);
      expect(await asked(laptop)).toEqual([['artist', 'From the second account', 'Someone']]);
    });

    it('still has the questions that wait for an answer', async () => {
      await phone.syncRepertoire(TOKEN);
      await phone.editSong('s1', { title: 'Phone title' });
      await save(phone);
      await laptop.editSong('s1', { title: 'Laptop title' });
      await sync(laptop, one);
      signIn();
      await sync(laptop, { ...two, answer: add });

      expect(await asked(laptop)).toEqual([['title', 'Laptop title', 'Phone title']]);
    });

    it('that sees the same file, because its address is new, goes on where this device was', async () => {
      await phone.syncRepertoire(TOKEN);
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await laptop.editSong('s2', { artist: 'Radiohead' });

      expect(await sync(laptop, { ...two, answer: add })).toEqual({ ok: true });

      expect(await asked(laptop)).toEqual([]);
      expect((await everywhere()).songs).toMatchObject([{ title: 'Creep', artist: 'Radiohead' }]);
      expect(await sync(laptop, two)).toEqual({ ok: true });
    });

    it('is asked about right after the update too, when no account is on record', async () => {
      await updateLaptop({ songs: drive.readLibrary().songs, performances: drive.readLibrary().performances });
      signIn();

      expect(await sync(laptop, two)).toEqual(askFirst);
      expect(drive.files.list('trashed=false').map((file) => file.name)).not.toContain('repertoire_data.json');
    });

    it('is asked about in a tab that was in the middle of a sync with the first one', async () => {
      first.writeLibrary([testSong('s1', 'Valerie'), testSong('s2', 'Creep'), testSong('s3', 'From the phone')]);
      first.interruptAt(1, async () => {
        signIn();
        await laptopTab2.syncRepertoire(TOKEN, { ...two, answer: add });
        await laptopTab2.addSong(testSong('s4', 'For the second account'));
        signIn(first);
      });

      expect(await sync(laptop, one)).toEqual(askFirst);
      expect(titlesOnDrive()).toEqual(['Creep', 'From the phone', 'Valerie']);
    });
  });

  describe('work that is not needed', () => {
    beforeEach(() => startWith([testSong('s1', 'One'), testSong('s2', 'Two'), testSong('s3', 'Three')]));

    it('a save that changes nothing sends nothing', async () => {
      const before = drive.libraryVersion();
      await laptop.editSong('s1', { title: 'One' });
      await laptop.saveRepertoireSettings({}, { venueCatalog: [] });
      await save(laptop);
      await sync(laptop);

      expect(drive.libraryVersion()).toBe(before);
    });

    it('a merge writes only the rows that it changed', async () => {
      await phone.editSong('s2', { title: 'Changed on the phone' });
      await save(phone);
      const written: string[] = [];
      const { songs } = laptop.encoreDb;
      const onCreate = (id: string) => void written.push(id);
      const onUpdate = (_change: object, id: string) => void written.push(id);
      songs.hook('creating', onCreate);
      songs.hook('updating', onUpdate);
      try {
        await sync(laptop);
      } finally {
        songs.hook('creating').unsubscribe(onCreate);
        songs.hook('updating').unsubscribe(onUpdate);
      }

      expect(written).toEqual(['s2']);
    });

    it('a merge can be taken back, and small saves do not push the older copies out', async () => {
      const newLaptop = await openEncoreTab();
      await newLaptop.forgetEverything();
      await sync(newLaptop);
      const before = await newLaptop.readEncoreDriveUndoSnapshots();
      for (let i = 0; i < 12; i++) {
        await phone.editSong('s1', { title: `Phone ${i}` });
        await save(phone);
        await newLaptop.editSong('s2', { title: `Laptop ${i}` });
        await save(newLaptop);
        wait(MINUTE);
      }
      wait(24 * HOUR);
      await phone.editSong('s1', { title: 'The next day' });
      await save(phone);
      await save(newLaptop);

      const [newest, ...older] = await newLaptop.readEncoreDriveUndoSnapshots();
      expect(older).toEqual(before);
      expect(titles(JSON.parse(newest!.wireJson).songs)).toEqual(['Laptop 11', 'Phone 11', 'Three']);
    });

    it('an original that waits to be sent still waits after a merge', async () => {
      await laptop.markDirtyRow('original', 'o1');
      await phone.editSong('s1', { title: 'Changed on the phone' });
      await save(phone);
      await sync(laptop);

      expect(await laptop.takeDirtyRows()).toMatchObject([{ id: 'original:o1' }]);
    });
  });

  describe('a file that older code has written', () => {
    beforeEach(() =>
      startWith(
        [testSong('s1', 'Start', { practiceExerciseRuns: [exercise('r1', 'My answer')] }), testSong('s2', 'Unwanted')],
        [testPerformance('s1', 'First show', { videos: [video('v1')] })],
      ),
    );

    it('takes no exercise answer and no video away, though its copies are newer', async () => {
      drive.writeLibrary(
        [testSong('s1', 'Newer', { practiceExerciseRuns: [exercise('r1', '')] }), testSong('s2', 'Unwanted')],
        [testPerformance('s1', 'Newer', { videos: [video('v2')] })],
      );

      const { songs, performances } = await everywhere();
      expect(songs[0]).toMatchObject({ title: 'Newer', practiceExerciseRuns: [{ id: 'r1', answers: ['My answer'] }] });
      expect(performances[0]).toMatchObject({ notes: 'Newer' });
      expect(performances[0]!.videos?.map(({ id }) => id).sort()).toEqual(['v1', 'v2']);
    });

    it('does not bring back an exercise that a device cleared which joined after the update', async () => {
      const { songs, performances } = drive.readLibrary();
      await laptop.addSong(testSong('s3', 'New'));
      await save(laptop);
      // So the phone has never read a file by older code, and cannot tell what an old page started from.
      await phone.forgetEverything();
      await sync(phone);
      await phone.editSong('s1', { practiceExerciseRuns: [] });
      await save(phone);
      drive.writeLibrary(songs, performances);
      await sync(phone);

      expect((await everywhere()).songs[0]!.practiceExerciseRuns).toEqual([]);
    });

    describe('and that another device has saved on top of', () => {
      let tablet: EncoreTab;
      beforeAll(async () => void (tablet = await openEncoreTab()));
      beforeEach(async () => {
        await tablet.forgetEverything();
        await sync(tablet);
      });

      /** Older code reads the file and saves it with a change. It drops what it does not know. */
      function saveWithOlderFile(change: (file: RepertoireWirePayload) => Partial<RepertoireWirePayload>, file = drive.readLibrary()) {
        wait(SECOND);
        const { songs, performances, ...settings } = { ...file, ...change(file) };
        drive.writeLibrary(songs, performances, { ...settings, saves: undefined, exportedAt: new Date().toISOString() });
      }
      const change = <T extends { id: string }>(rows: T[], id: string, to: Partial<T>) =>
        rows.map((row) => (row.id === id ? { ...row, ...to, updatedAt: new Date().toISOString() } : row));
      async function saveOnTop() {
        await sync(tablet);
        await tablet.addSong(testSong('s3', 'From the tablet'));
        await save(tablet);
      }

      it('takes what older code changed and deleted, and asks about words that both changed', async () => {
        await phone.editSong('s1', { journalMarkdown: 'Went wel' });
        await phone.editPerformance('s1:show', { notes: 'Tonight' });
        await save(phone);
        saveWithOlderFile(({ songs }) => ({
          songs: change(songs, 's1', { journalMarkdown: 'Went well', performanceKey: 'Eb' }),
          performances: [],
          deletedPerformanceIds: { 's1:show': new Date().toISOString() },
        }));
        await saveOnTop();
        await sync(phone);

        // Older code may have corrected the words, or never have read them. It does not say.
        expect(await asked(phone)).toEqual([['journalMarkdown', 'Went wel', 'Went well']]);
        await choose(phone, 'drive');
        const { songs, performances } = await everywhere();
        expect(songs).toContainEqual(expect.objectContaining({ journalMarkdown: 'Went well', performanceKey: 'Eb' }));
        expect(performances).toEqual([]);
      });

      it('from a page that had not read it: a new device lets go of none of it, and asks', async () => {
        const page = drive.readLibrary();
        await phone.editSong('s1', { title: 'New title', journalMarkdown: 'An hour of notes' });
        await save(phone);
        await tablet.forgetEverything();
        await sync(tablet);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's1', { performanceKey: 'Eb' }) }), page);
        await sync(tablet);

        expect(await tablet.song('s1')).toMatchObject({ title: 'New title', journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
        expect(await asked(tablet)).toEqual([['title', 'New title', 'Start']]);
      });

      it('takes what this device changed after older code had read it, and asks nothing', async () => {
        await phone.editSong('s1', { journalMarkdown: 'First words', tags: ['Wrong'] });
        await phone.addSong(testSong('s4', 'Added by mistake'));
        await save(phone);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }));
        await saveOnTop();
        await phone.editSong('s1', { journalMarkdown: 'Better words', tags: [] });
        await phone.deleteLibraryRows({ songIds: ['s4'] });
        await sync(phone);

        expect(await asked(phone)).toEqual([]);
        const { songs } = await everywhere();
        expect(titles(songs)).toEqual(['From the tablet', 'Start', 'Unwanted']);
        expect(songs).toContainEqual(expect.objectContaining({ journalMarkdown: 'Better words', tags: [] }));
      });

      it('takes what another device changed and deleted after both had read what older code saved', async () => {
        await phone.addSong(testSong('s4', 'Unwanted'));
        await save(phone);
        await sync(tablet);
        for (const id of ['s1', 's4']) await tablet.editSong(id, { title: 'New title' });
        await save(tablet);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }));
        await sync(phone);
        await sync(tablet);
        await tablet.editSong('s1', { title: 'Better title' });
        await tablet.deleteLibraryRows({ songIds: ['s4'] });
        await save(tablet);
        await sync(phone);

        expect(await asked(phone)).toEqual([]);
        expect(titles((await everywhere()).songs)).toEqual(['Better title', 'Unwanted']);
      });

      it('takes what another device deleted, after one that had seen neither saved on top of older code', async () => {
        await phone.addSong(testSong('s4', 'Unwanted'));
        await save(phone);
        await sync(laptop);
        await laptop.editSong('s4', { title: 'New title' });
        await save(laptop);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }));
        await saveOnTop();
        await sync(phone);
        await sync(laptop);
        await laptop.deleteLibraryRows({ songIds: ['s4'] });
        await save(laptop);
        await sync(phone);

        expect(await asked(phone)).toEqual([]);
        expect(titles((await everywhere()).songs)).toEqual(['From the tablet', 'Start', 'Unwanted']);
      });

      it('takes what one device wrote that had missed a save of another, before older code came between', async () => {
        await laptop.addSong(testSong('s4', 'New song'));
        await save(laptop);
        await sync(phone);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }));
        await sync(phone);
        await sync(tablet);
        await tablet.editSong('s4', { title: 'New title' });
        await save(tablet);
        await sync(phone);
        await tablet.editSong('s4', { title: 'Better title' });
        await save(tablet);
        await laptop.editSong('s2', { artist: 'From the laptop' });
        await save(laptop);
        await sync(phone);

        expect(await asked(phone)).toEqual([]);
        expect(titles((await everywhere()).songs)).toEqual(['Better title', 'Start', 'Unwanted']);
      });

      it('takes what another device wrote after both had put back a title that older code wrote over', async () => {
        const before = drive.readLibrary();
        await phone.editSong('s1', { title: 'Phone title' });
        await save(phone);
        await sync(tablet);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }), before);
        drive.cutConnection('before a write');
        await sync(phone);
        drive.reconnect();
        await sync(tablet);
        await tablet.editSong('s1', { title: 'Tablet title' });
        await save(tablet);
        await sync(phone);

        expect(await asked(phone)).toEqual([]);
        expect(titles((await everywhere()).songs)).toEqual(['Tablet title', 'Unwanted']);
      });

      it('does not cost the notes that this device had sent with older code', async () => {
        const before = drive.readLibrary();
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's1', { journalMarkdown: 'An hour of notes' }) }));
        await sync(laptop);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }), before);
        await saveOnTop();
        await sync(laptop);

        expect(await asked(laptop)).toEqual([]);
        const { songs } = await everywhere();
        expect(songs).toContainEqual(expect.objectContaining({ title: 'Start', journalMarkdown: 'An hour of notes' }));
        expect(songs).toContainEqual(expect.objectContaining({ title: 'Unwanted', performanceKey: 'Eb' }));
      });

      it('gets back the words that older code wrote over without having read them', async () => {
        const before = drive.readLibrary();
        await phone.editSong('s1', { journalMarkdown: 'An hour of notes' });
        await save(phone);
        saveWithOlderFile(({ songs }) => ({ songs: change(songs, 's2', { performanceKey: 'Eb' }) }), before);
        await sync(tablet);
        await tablet.editSong('s1', { title: 'New title' });
        await save(tablet);
        await sync(phone);

        const { songs } = await everywhere();
        expect(songs).toContainEqual(expect.objectContaining({ title: 'New title', journalMarkdown: 'An hour of notes' }));
        expect(await asked(phone)).toEqual([]);
      });
    });

    describe('from an old page that has read nothing since it started', () => {
      /** Older code writes all that it has, with a change to one song. */
      function saveOldPage({ songs, performances, ...settings }: RepertoireWirePayload, change: Partial<EncoreSong>, id = 's1') {
        wait(MINUTE);
        const at = new Date().toISOString();
        const changed = songs.map((song) => (song.id === id ? { ...song, ...change, updatedAt: at } : song));
        drive.writeLibrary(changed, performances, { ...settings, saves: undefined, exportedAt: at });
      }

      it.each([1, 15])('keeps what this device has changed in the same song, in %i saves', async (saves) => {
        const page = drive.readLibrary();
        const milestoneTemplate = [{ id: 'm1', label: 'Memorized', sortOrder: 0 }];
        await laptop.saveRepertoireSettings({ milestoneTemplate: [] }, { milestoneTemplate });
        for (let n = 1; n <= saves; n += 1) {
          wait(5 * MINUTE);
          await laptop.editSong('s1', { title: `Start ${n}`, journalMarkdown: `${n} hours of notes` });
          await save(laptop);
        }
        saveOldPage(page, { performanceKey: 'Eb' });

        const { songs, settings } = await everywhere();
        expect(songs[0]).toMatchObject({ title: `Start ${saves}`, journalMarkdown: `${saves} hours of notes`, performanceKey: 'Eb' });
        expect(settings).toMatchObject({ milestoneTemplate });
        expect([await asked(laptop), await asked(phone)]).toEqual([[], []]);
      });

      it('takes no notes away when it saves the song again as it was, and asks about the title', async () => {
        const page = drive.readLibrary();
        await laptop.editSong('s1', { title: 'New title', journalMarkdown: 'An hour of notes' });
        await save(laptop);
        saveOldPage(page, {});
        await sync(laptop);

        expect(await laptop.song('s1')).toMatchObject({ title: 'New title', journalMarkdown: 'An hour of notes' });
        expect(await asked(laptop)).toEqual([['title', 'New title', 'Start']]);
        await sync(phone);
        expect(await phone.song('s1')).toMatchObject({ title: 'Start', journalMarkdown: 'An hour of notes' });
      });

      it('asks nothing when it sends words again that it had read from here', async () => {
        await laptop.editSong('s1', { title: 'First words' });
        await save(laptop);
        const page = drive.readLibrary();
        await laptop.editSong('s1', { title: 'Last words' });
        await save(laptop);
        saveOldPage(page, { title: 'Other title' }, 's2');
        await sync(laptop);

        expect(await titlesOn(laptop)).toEqual(['Last words', 'Other title']);
        expect(await asked(laptop)).toEqual([]);
      });

      it('brings nothing back that was changed here and then deleted', async () => {
        await laptop.editSong('s2', { performanceKey: 'Eb' });
        await laptop.editPerformance('s1:show', { venueTag: 'The Cellar' });
        await save(laptop);
        const page = drive.readLibrary();
        wait(MINUTE);
        await laptop.deleteLibraryRows({ songIds: ['s2'], performanceIds: ['s1:show'] });
        await save(laptop);
        saveOldPage(page, { title: 'From the old page' });

        const { songs, performances } = await everywhere();
        expect(titles(songs)).toEqual(['From the old page']);
        expect(performances).toEqual([]);
      });

      it.each(['here', 'in the old page'])('leaves an exercise cleared that was made here and cleared %s', async (where) => {
        await laptop.editSong('s2', { practiceExerciseRuns: [exercise('r2', 'Answer')] });
        await save(laptop);
        const page = drive.readLibrary();
        if (where === 'here') {
          await laptop.editSong('s2', { practiceExerciseRuns: [] });
          await save(laptop);
          // So many saves that this device keeps no version with the exercise in it.
          for (let n = 1; n <= 12; n += 1) {
            await laptop.editSong('s1', { title: `Start ${n}` });
            await save(laptop);
          }
          saveOldPage(page, { performanceKey: 'Eb' });
        } else {
          saveOldPage({ ...page, deletedExerciseRunIds: ['r2'] }, { practiceExerciseRuns: [] }, 's2');
        }

        expect((await everywhere()).songs[1]!.practiceExerciseRuns).toEqual([]);
      });

      it('takes no exercise away that was cleared and brought back here', async () => {
        const { undo } = await laptop.editSong('s1', { practiceExerciseRuns: [] });
        await save(laptop);
        const page = drive.readLibrary();
        await undo();
        await save(laptop);
        saveOldPage(page, { performanceKey: 'Eb' });

        const practiceExerciseRuns = [{ id: 'r1', answers: ['My answer'] }];
        expect((await everywhere()).songs[0]).toMatchObject({ performanceKey: 'Eb', practiceExerciseRuns });
      });

      it('does not bring back words that somebody has put right here since', async () => {
        const page = drive.readLibrary();
        saveOldPage(page, { title: 'Typo' });
        await sync(laptop);
        await laptop.editSong('s1', { title: 'Start' });
        await save(laptop);
        saveOldPage(page, { title: 'Typo', performanceKey: 'Eb' });

        expect((await everywhere()).songs[0]).toMatchObject({ title: 'Start', performanceKey: 'Eb' });
        expect(await asked(laptop)).toEqual([]);
      });

      it('asks about words that both have changed', async () => {
        const page = drive.readLibrary();
        await laptop.editSong('s1', { journalMarkdown: 'Notes from the laptop' });
        await save(laptop);
        saveOldPage(page, { journalMarkdown: 'Notes from the old page' });
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['journalMarkdown', 'Notes from the laptop', 'Notes from the old page']]);
      });
    });

    it('brings nothing back that was deleted here: songs, performances and originals', async () => {
      const older = drive.readLibrary();
      await laptop.deleteLibraryRows({ songIds: ['s2'], performanceIds: ['s1:show'] });
      await laptop.recordDeletedOriginalIds(['o1']);
      await save(laptop);
      // The other device never saw those delete records, and has one of its own.
      const deletedPerformanceIds = { another: new Date().toISOString() };
      drive.writeLibrary(older.songs, older.performances, { deletedPerformanceIds });

      const { songs, performances, settings } = await everywhere();
      expect(titles(songs)).toEqual(['Start']);
      expect(performances).toEqual([]);
      expect(Object.keys(settings.deletedPerformanceIds ?? {}).sort()).toEqual(['another', 's1:show']);
      expect(Object.keys(settings.deletedOriginalIds ?? {})).toEqual(['o1']);
    });
  });

  describe('what older code saves on this device after the update, and cannot send', () => {
    beforeEach(async () => {
      const practiceExerciseRuns = [exercise('r1', 'Cleared')];
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Unwanted'), testSong('s3', 'Other', { practiceExerciseRuns })];
      const shows = [testPerformance('s2', 'Unwanted show')];
      drive.writeLibrary(songs, shows, { ownerDisplayName: 'Old name' });
      await updateLaptop({ songs, performances: shows, settings: { ownerDisplayName: 'Old name' } });
      await sync(phone);
    });
    const typeWithOlderCode = (songId: string, change: Partial<EncoreSong>) =>
      saveWithOlderCode(async (older) => {
        await older.table('songs').update(songId, { ...change, updatedAt: new Date().toISOString() });
        await older.table('dirtySync').put(mark('song', songId));
      });
    const deleteWithOlderCode = (songId: string, showId: string) =>
      saveWithOlderCode(async (older) => {
        const at = new Date().toISOString();
        await older.table('songs').delete(songId);
        await older.table('performances').delete(showId);
        await older.table('dirtySync').bulkPut([mark('song', songId, 'delete'), mark('performance', showId, 'delete')]);
        const settings = await older.table('repertoireExtras').get('default');
        await older.table('repertoireExtras').put({ ...settings, deletedSongIds: { [songId]: at }, deletedPerformanceIds: { [showId]: at }, updatedAt: at });
      });

    it.each(['has synced', 'has not synced yet'])('comes over at the next start, when this code %s', async (when) => {
      if (when === 'has synced') await sync(laptop);
      await laptop.editSong('s1', { performanceKey: 'Eb' });
      await typeWithOlderCode('s1', { journalMarkdown: 'An hour of notes', title: 'Better title' });
      await deleteWithOlderCode('s2', 's2:show');
      await saveWithOlderCode(async (older) => {
        const updatedAt = new Date().toISOString();
        await older.table('songs').put(testSong('s4', 'New song'));
        await older.table('songs').update('s3', { practiceExerciseRuns: [], updatedAt });
        await older.table('repertoireExtras').update('default', { ownerDisplayName: 'New name', deletedExerciseRunIds: ['r1'], updatedAt });
        await older.table('dirtySync').bulkPut([mark('song', 's3'), mark('song', 's4'), mark('extras', 'default')]);
      });

      expect(await titlesOn(laptop)).toEqual(['Better title', 'New song', 'Other']);
      expect(await laptop.song('s1')).toMatchObject({ journalMarkdown: 'An hour of notes', performanceKey: 'Eb' });
      expect((await laptop.song('s3'))!.practiceExerciseRuns).toEqual([]);
      expect(await laptop.encoreDb.performances.toArray()).toEqual([]);

      expect(await everywhere()).toMatchObject({ settings: { ownerDisplayName: 'New name' } });
      expect(await titlesOn(phone)).toEqual(['Better title', 'New song', 'Other']);
      expect([await asked(laptop), await asked(phone)]).toEqual([[], []]);
    });

    it('is not backed up until the next sync', async () => {
      await sync(laptop);
      await typeWithOlderCode('s1', { title: 'Better title' });

      const { edits, sentEdits } = await laptop.getLibraryState();
      expect(edits).toBeGreaterThan(sentEdits);
    });

    it('comes over once: what somebody then changes or brings back here stays', async () => {
      await typeWithOlderCode('s1', { title: 'From older code' });
      await deleteWithOlderCode('s2', 's2:show');
      await laptop.editSong('s1', { title: 'From this code' });
      await laptop.addSong(testSong('s2', 'Brought back'));
      const state = await laptop.getLibraryState();
      await saveWithOlderCode(async () => {});
      expect(await laptop.getLibraryState()).toEqual(state);

      await typeWithOlderCode('s3', { title: 'From older code' });
      expect(await titlesOn(laptop)).toEqual(['Brought back', 'From older code', 'From this code']);
      expect(await asked(laptop)).toEqual([]);
    });

    it('is only what it could not send: the rest is on Drive, where others may have changed it since', async () => {
      await sync(laptop);
      await saveWithOlderCode(async (older) => {
        const updatedAt = new Date().toISOString();
        await older.table('songs').update('s1', { title: 'Read from Drive', updatedAt });
        await older.table('syncMeta').update('default', { lastSyncedLocalMaxUpdatedAt: updatedAt });
      });

      expect(await titlesOn(laptop)).toEqual(['Other', 'Start', 'Unwanted']);
    });

    describe('counts at the next sync though it says "sent"', () => {
      /** Drive refused what the old tab had to send. "Retry sync" then only read the file, and forgot the rest. */
      const typeAndRetry = (change: (older: Dexie, at: string) => Promise<unknown>) =>
        saveWithOlderCode(async (older) => {
          await change(older, new Date().toISOString());
          wait(MINUTE);
          const at = new Date().toISOString();
          await older.table('dirtySync').clear();
          await older.table('syncMeta').update('default', { lastSyncedLocalMaxUpdatedAt: at, lastSuccessfulPullAt: at });
        });

      it('and comes over: notes, a name, a new song and a deleted one', async () => {
        await sync(laptop);
        await typeAndRetry(async (older, at) => {
          await older.table('songs').update('s1', { journalMarkdown: 'An hour of notes', updatedAt: at });
          await older.table('songs').put(testSong('s4', 'New song'));
          await older.table('songs').delete('s2');
          await older.table('performances').delete('s2:show');
          await older.table('repertoireExtras').update('default', {
            ownerDisplayName: 'New name', deletedSongIds: { s2: at }, deletedPerformanceIds: { 's2:show': at }, updatedAt: at,
          });
        });

        const { songs, performances, settings } = await everywhere();
        expect(settings).toMatchObject({ ownerDisplayName: 'New name' });
        expect(titles(songs)).toEqual(['New song', 'Other', 'Start']);
        expect(songs).toContainEqual(expect.objectContaining({ title: 'Start', journalMarkdown: 'An hour of notes' }));
        expect(performances).toEqual([]);
        expect([await asked(laptop), await asked(phone)]).toEqual([[], []]);
      });

      it('and stays here with a question when the phone has changed the same song since', async () => {
        await sync(laptop);
        await typeAndRetry((older, at) => older.table('songs').update('s1', { journalMarkdown: 'An hour of notes', updatedAt: at }));
        await phone.editSong('s1', { performanceKey: 'Eb', journalMarkdown: 'From the phone' });
        await save(phone);
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['journalMarkdown', 'An hour of notes', 'From the phone']]);
        await sync(phone);
        expect(await phone.song('s1')).toMatchObject({ performanceKey: 'Eb', journalMarkdown: 'From the phone' });
      });
    });

    it('does not come back once it was sent and somebody has put it right here, though the old tab saves again', async () => {
      await sync(laptop);
      await saveInOldTab(async (older) => {
        const at = new Date().toISOString();
        await older.table('songs').update('s1', { title: 'Typo', updatedAt: at });
        const [songs, performances] = [await older.table('songs').toArray(), await older.table('performances').toArray()];
        drive.writeLibrary(songs, performances, { ownerDisplayName: 'Old name', exportedAt: at });
        await older.table('syncMeta').update('default', { lastSyncedLocalMaxUpdatedAt: at, lastSuccessfulPushAt: at });
      });
      await sync(laptop);
      await laptop.editSong('s1', { title: 'Start' });
      await save(laptop);
      await typeWithOlderCode('s1', { performanceKey: 'Eb' });

      const { songs } = await everywhere();
      expect(songs).toContainEqual(expect.objectContaining({ title: 'Start', performanceKey: 'Eb' }));
      expect(await asked(laptop)).toEqual([]);
    });

    it('does not put a name that older code had only read over a later one from the phone', async () => {
      await sync(laptop);
      await phone.saveRepertoireSettings({ ownerDisplayName: 'Old name' }, { ownerDisplayName: 'Typo' });
      await save(phone);
      await saveWithOlderCode(async (older) => {
        const at = new Date().toISOString();
        await older.table('repertoireExtras').update('default', { ownerDisplayName: 'Typo', updatedAt: at });
        await older.table('syncMeta').update('default', { lastSyncedLocalMaxUpdatedAt: at, lastSuccessfulPullAt: at });
      });
      await phone.saveRepertoireSettings({ ownerDisplayName: 'Typo' }, { ownerDisplayName: 'New name' });
      await save(phone);

      expect(await everywhere()).toMatchObject({ settings: { ownerDisplayName: 'New name' } });
    });

    it('does not bring back a name that older code had only read, and that somebody has put right here', async () => {
      await sync(laptop);
      await phone.saveRepertoireSettings({ ownerDisplayName: 'Old name' }, { ownerDisplayName: 'Typo' });
      await save(phone);
      await sync(laptop);
      await laptop.saveRepertoireSettings({ ownerDisplayName: 'Typo' }, { ownerDisplayName: 'Old name' });
      await save(laptop);
      wait(HOUR);
      await saveInOldTab(async (older) => {
        const at = new Date().toISOString();
        await older.table('repertoireExtras').update('default', { ownerDisplayName: 'Typo', updatedAt: at });
        await older.table('syncMeta').update('default', { lastSyncedLocalMaxUpdatedAt: at, lastSuccessfulPullAt: at });
      });

      expect(await everywhere()).toMatchObject({ settings: { ownerDisplayName: 'Old name' } });
    });

    it('goes together with what this code had changed in the same performance before a rollback', async () => {
      await sync(laptop);
      await laptop.editPerformance('s2:show', { notes: 'From this code' });
      await save(laptop);
      await saveWithOlderCode(async (older) => {
        await older.table('performances').update('s2:show', { venueTag: 'Blue Room', updatedAt: new Date().toISOString() });
        await older.table('dirtySync').put(mark('performance', 's2:show'));
      });

      expect((await everywhere()).performances[0]).toMatchObject({ notes: 'From this code', venueTag: 'Blue Room' });
      expect(await asked(laptop)).toEqual([]);
    });

    it('is asked about when this code has changed the same words', async () => {
      await laptop.editSong('s1', { title: 'From this code' });
      await typeWithOlderCode('s1', { title: 'From older code' });

      expect(await asked(laptop)).toEqual([['title', 'From this code', 'From older code']]);
    });

    it('takes no original away that somebody has brought back here', async () => {
      const deleteOriginal = (...ids: string[]) =>
        saveWithOlderCode(async (older) => {
          const at = new Date().toISOString();
          const deletedOriginalIds = Object.fromEntries(ids.map((id) => [id, at]));
          await older.table('repertoireExtras').update('default', { deletedOriginalIds, updatedAt: at });
        });
      await deleteOriginal('o1');
      expect((await laptop.settings()).deletedOriginalIds).toHaveProperty('o1');
      await laptop.encoreDb.repertoireExtras.update('default', { deletedOriginalIds: undefined });
      await deleteOriginal('o1', 'o2');

      expect(Object.keys((await laptop.settings()).deletedOriginalIds ?? {})).toEqual(['o2']);
    });
  });

  describe('the first sync after the update to `saves`', () => {
    it('brings in a song that the older code took for merged', async () => {
      drive.writeLibrary([testSong('s1', 'Start'), testSong('s2', 'From the phone')]);
      await updateLaptop({ songs: [testSong('s1', 'Start')] });

      expect(titles((await everywhere()).songs)).toEqual(['From the phone', 'Start']);
    });

    it('keeps the later songs and asks nothing when an old page had saved its earlier library over them', async () => {
      const [first, second] = [testSong('s1', 'Start'), testSong('s2', 'Second')];
      wait(HOUR);
      const updatedAt = new Date().toISOString();
      const sent = [{ ...first, title: 'New title', journalMarkdown: 'An hour of notes', updatedAt }, second];
      wait(MINUTE);
      const syncedAt = new Date().toISOString();
      wait(HOUR);
      drive.writeLibrary([first, { ...second, title: 'Typed on the old page', updatedAt: new Date().toISOString() }]);
      await updateLaptop({ songs: sent, syncedAt });
      await sync(laptop);
      expect(await asked(laptop)).toEqual([]);

      const { songs } = await everywhere();
      expect(titles(songs)).toEqual(['New title', 'Typed on the old page']);
      expect(songs.find(({ id }) => id === 's1')).toMatchObject({ journalMarkdown: 'An hour of notes' });
    });

    it('asks about an exercise answer that is later on Drive than here, though its song is not', async () => {
      const start = testSong('s1', 'Start', { practiceExerciseRuns: [exercise('r1', 'Draft')] });
      wait(HOUR);
      const updatedAt = new Date().toISOString();
      const onPhone = { ...start, practiceExerciseRuns: [exercise('r1', 'Better words')], updatedAt };
      wait(HOUR);
      const syncedAt = new Date().toISOString();
      const sent = { ...start, title: 'New title', updatedAt: syncedAt };
      wait(HOUR);
      drive.writeLibrary([onPhone, testSong('s2', 'From the phone')]);
      await updateLaptop({ songs: [sent], syncedAt });
      await sync(laptop);

      expect(await asked(laptop)).toContainEqual(['#1', 'Draft', 'Better words']);
      expect((await laptop.song('s1'))!.title).toBe('New title');
      expect(drive.readLibrary().songs[0]!.practiceExerciseRuns).toMatchObject([{ answers: ['Better words'] }]);
    });

    it.each([
      ['takes a clear', false],
      ['takes the undo of a clear', true],
    ])('%s from a device that updated first, though the song has the same clock there', async (_, isUndone) => {
      const withRun = testSong('s1', 'Start', { practiceExerciseRuns: [exercise('r1', 'My answer')] });
      const without = { ...withRun, practiceExerciseRuns: [] };
      const syncedAt = new Date().toISOString();
      wait(HOUR);
      const saves = { phone: 1 };
      // Older code here left the exercise out by its own record, and never heard of the undo.
      if (isUndone) drive.writeLibrary([withRun], [], { saves });
      else drive.writeLibrary([without], [], { saves, deletedExerciseRunIds: ['r1'] });
      await updateLaptop({
        songs: [isUndone ? without : withRun],
        settings: isUndone ? { deletedExerciseRunIds: ['r1'], updatedAt: syncedAt } : {},
        syncedAt,
      });

      const { songs } = await everywhere();
      expect(songs[0]!.practiceExerciseRuns?.map(({ id }) => id)).toEqual(isUndone ? ['r1'] : []);
    });

    it('sends a song that the older code had left behind', async () => {
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Left behind')];
      wait(HOUR);
      drive.writeLibrary([songs[0]!]);
      await updateLaptop({ songs });

      expect(titles((await everywhere()).songs)).toEqual(['Left behind', 'Start']);
    });

    it('keeps a new song that undo and redo had left with a delete record', async () => {
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Undone and redone')];
      wait(HOUR);
      const deletedSongIds = { s2: new Date().toISOString() };
      drive.writeLibrary([...songs, testSong('s3', 'From the phone')], [], { deletedSongIds });
      await updateLaptop({ songs, settings: { deletedSongIds }, fileSeen: '2025-12-31T00:00:00.000Z' });

      expect(titles((await everywhere()).songs)).toEqual(['From the phone', 'Start', 'Undone and redone']);
    });

    it.each(['here', 'on the phone'])('brings a song back with its performances when it was deleted %s and changed on the other side', async (where) => {
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Other')];
      const shows = [
        testPerformance('s1', 'First show'),
        testPerformance('s1', 'Second show', { id: 'p2' }),
        testPerformance('s1', 'Deleted by itself before', { id: 'p3' }),
      ];
      const syncedAt = new Date().toISOString();
      drive.writeLibrary(songs, shows);
      const fileSeen = drive.libraryFile().modifiedTime;
      wait(HOUR);
      const before = new Date().toISOString();
      wait(HOUR);
      const at = new Date().toISOString();
      const deleted = { deletedSongIds: { s1: at }, deletedPerformanceIds: { 's1:show': at, p2: at, p3: before } };
      const changed = [{ ...songs[0]!, performanceKey: 'Eb', updatedAt: at.replace('T12', 'T13') }, songs[1]!];
      if (where === 'here') {
        const marks = [
          mark('song', 's1', 'delete', at),
          ...Object.entries(deleted.deletedPerformanceIds).map(([id, when]) => mark('performance', id, 'delete', when)),
        ];
        drive.writeLibrary(changed, shows);
        await updateLaptop({ songs: [songs[1]!], settings: deleted, marks, syncedAt, fileSeen });
      } else {
        drive.writeLibrary([songs[1]!], [], { ...deleted, exportedAt: at });
        await updateLaptop({ songs: changed, performances: shows, marks: [mark('song', 's1')], syncedAt, fileSeen });
      }

      const library = await everywhere();
      expect(titles(library.songs)).toEqual(['Other', 'Start']);
      expect(library.performances.map(({ notes }) => notes)).toEqual(['Second show', 'First show']);
    });

    describe('when a video link was corrected, and older code let each device keep its own', () => {
      const show = (link: string, notes = 'First show') => testPerformance('s1', notes, { videos: [video('v1', link)] });
      const linksOnDrive = () => drive.readLibrary().performances.map((row) => row.videos![0]!.externalVideoUrl);

      it.each([
        ['here', 'https://example.com/new', 'https://example.com/old'],
        ['on the phone', 'https://example.com/old', 'https://example.com/new'],
      ])('%s: asks which one is right', async (_where, here, there) => {
        const songs = [testSong('s1', 'Start')];
        drive.writeLibrary(songs, [show(there)]);
        await updateLaptop({ songs, performances: [show(here)] });
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['externalVideoUrl', here, there]]);
        expect(linksOnDrive()).toEqual([there]);
      });

      it('here: asks too when the phone has changed the notes of that performance since', async () => {
        const songs = [testSong('s1', 'Start')];
        await updateLaptop({ songs, performances: [show('https://example.com/new')], fileSeen: 'an earlier one' });
        drive.writeLibrary(songs, [show('https://example.com/old', 'Notes from the phone')]);
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['externalVideoUrl', 'https://example.com/new', 'https://example.com/old']]);
        expect(await laptop.encoreDb.performances.toArray()).toMatchObject([{ notes: 'Notes from the phone' }]);
      });

      it('later on the phone: takes the new link without a question', async () => {
        const songs = [testSong('s1', 'Start')];
        drive.writeLibrary(songs, [show('https://example.com/old')]);
        await updateLaptop({ songs, performances: [show('https://example.com/old')] });
        await sync(laptop);
        await sync(phone);
        await phone.editPerformance('s1:show', { videos: [video('v1', 'https://example.com/new')] });
        await save(phone);
        await sync(laptop);

        expect(await asked(laptop)).toEqual([]);
        expect((await laptop.performance('s1:show'))!.videos).toMatchObject([{ externalVideoUrl: 'https://example.com/new' }]);
      });

      it.each(['nobody', 'the phone'])('nowhere: asks nothing about 200 songs when %s has saved since', async (who) => {
        const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
        const songs = ids.map((id) => testSong(id, id, { practiceExerciseRuns: [exercise(`r-${id}`, 'Answer')] }));
        const performances = ids.map((id) => testPerformance(id, id, { videos: [video(`v-${id}`)] }));
        drive.writeLibrary(songs, performances);
        const fileSeen = drive.libraryFile().modifiedTime;
        if (who === 'the phone') {
          await sync(phone);
          await phone.editPerformance('s7:show', { notes: 'From the phone' });
          await save(phone);
        }
        await updateLaptop({ songs, performances, fileSeen });
        await sync(laptop);

        expect(await asked(laptop)).toEqual([]);
      });
    });

    it("does not let last month's settings win over today's, though they still count as not sent", async () => {
      const lastMonth = '2025-12-01T00:00:00.000Z';
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Unwanted')];
      const milestoneTemplate = [{ id: 'm1', label: 'Perform it', sortOrder: 0 }];
      drive.writeLibrary(songs, [], { ownerDisplayName: 'Today', milestoneTemplate });
      await updateLaptop({
        songs,
        settings: { ownerDisplayName: 'Last month', updatedAt: lastMonth },
        marks: [mark('extras', 'default', 'upsert', lastMonth)],
        fileSeen: lastMonth,
      });
      await laptop.deleteLibraryRows({ songIds: ['s2'] });

      expect(await everywhere()).toMatchObject({
        songs: [{ title: 'Start' }],
        settings: { ownerDisplayName: 'Today', milestoneTemplate },
      });
    });

    it('sends the main video that somebody had picked, though the older code gave it no new clock', async () => {
      const songs = [testSong('s1', 'Start')];
      const show = testPerformance('s1', 'First show', { videos: [video('v1'), video('v2')], primaryVideoId: 'v1' });
      const fileSeen = new Date().toISOString();
      wait(HOUR);
      drive.writeLibrary([...songs, testSong('s2', 'From the phone')], [show]);
      await updateLaptop({
        songs,
        performances: [{ ...show, primaryVideoId: 'v2' }],
        marks: [mark('performance', 's1:show', 'upsert', '2099-01-01T00:00:00.000Z')],
        fileSeen,
      });

      expect((await everywhere()).performances).toMatchObject([{ primaryVideoId: 'v2' }]);
    });

    it('goes well with songs that have no clock', async () => {
      const withoutClock = (id: string, title: string) => {
        const song: Partial<EncoreSong> = testSong(id, title);
        delete song.updatedAt;
        return song as EncoreSong;
      };
      drive.writeLibrary([withoutClock('s1', 'Both'), withoutClock('s2', 'On Drive')]);
      await updateLaptop({ songs: [withoutClock('s1', 'Both'), withoutClock('s3', 'Here')], fileSeen: '2025-12-31T00:00:00.000Z' });

      expect(titles((await everywhere()).songs)).toEqual(['Both', 'Here', 'On Drive']);
    });

    describe('when the phone saved while the older code asked Drive for the time of the file', () => {
      let syncedAt = '';
      let songs: EncoreSong[];
      let shows: EncorePerformance[];
      const settings = { ownerDisplayName: 'Old name' };
      beforeEach(() => {
        songs = [testSong('s1', 'Start', { journalMarkdown: 'Old notes' }), testSong('s2', 'Fever')];
        shows = [testPerformance('s1', 'First show'), testPerformance('s2', 'Fever live')];
        wait(MINUTE);
        syncedAt = new Date().toISOString();
        wait(MINUTE);
      });

      it.each<[string, () => Parameters<typeof drive.writeLibrary>]>([
        ['words in a song', () => [[{ ...songs[0]!, journalMarkdown: 'An hour of notes', updatedAt: new Date().toISOString() }, songs[1]!], shows, settings]],
        ['words in a performance', () => [songs, [{ ...shows[0]!, notes: 'Went very well', updatedAt: new Date().toISOString() }, shows[1]!], settings]],
        ['a new song', () => [[...songs, testSong('s3', 'From the phone')], shows, settings]],
        ['a deleted song', () => {
          const at = new Date().toISOString();
          return [[songs[0]!], [shows[0]!], { ...settings, deletedSongIds: { s2: at }, deletedPerformanceIds: { 's2:show': at } }];
        }],
        ['a deleted performance', () => [songs, [shows[0]!], { ...settings, deletedPerformanceIds: { 's2:show': new Date().toISOString() } }]],
        ['a setting', () => [songs, shows, { ownerDisplayName: 'New name' }]],
      ])('takes %s, and asks nothing', async (_name, fromPhone) => {
        // The clock that dates the file runs behind. So the news has to show by itself.
        drive.writeLibrary(...[...fromPhone(), {}].slice(0, 2) as [EncoreSong[], EncorePerformance[]], { ...fromPhone()[2], exportedAt: syncedAt });
        const saved = drive.readLibrary();
        await updateLaptop({ songs, performances: shows, settings, syncedAt });

        expect(await sync(laptop)).toMatchObject({ ok: true });

        expect(await asked(laptop)).toEqual([]);
        const now = drive.readLibrary();
        expect([contentOf(now.songs), contentOf(now.performances), now.ownerDisplayName]).toEqual(
          [contentOf(saved.songs), contentOf(saved.performances), saved.ownerDisplayName],
        );
        expect(await everywhere()).toMatchObject({ songs: contentOf(saved.songs), performances: contentOf(saved.performances) });
      });

      it('asks when the phone changed a song that was not sent here either, though its clock is an older one', async () => {
        drive.writeLibrary([{ ...songs[0]!, journalMarkdown: 'From the phone', updatedAt: syncedAt }, songs[1]!], shows, settings);
        await updateLaptop({
          songs: [{ ...songs[0]!, journalMarkdown: 'From the laptop', updatedAt: new Date().toISOString() }, songs[1]!],
          performances: shows,
          marks: [mark('song', 's1')],
          settings,
          syncedAt,
        });
        await sync(laptop);

        expect(await asked(laptop)).toEqual([['journalMarkdown', 'From the laptop', 'From the phone']]);
      });
    });

    it('sends what was not sent, and asks nothing when nobody else has saved', async () => {
      const [start, unwanted] = [testSong('s1', 'Start', { tags: ['Slow'] }), testSong('s2', 'Unwanted')];
      const search = { id: 'q', name: 'Slow ones', updatedAt: '', searchQuery: '', visibleFieldIds: [], filterValues: {} };
      drive.writeLibrary([start, unwanted], [], { repertoireSavedSearches: [search] });
      wait(MINUTE);
      const syncedAt = new Date().toISOString();
      wait(MINUTE);
      const updatedAt = new Date().toISOString();
      await updateLaptop({
        songs: [{ ...start, title: 'Better title', tags: [], updatedAt }],
        settings: { deletedSongIds: { s2: updatedAt }, ownerDisplayName: 'My name', updatedAt },
        marks: [mark('song', 's1'), mark('song', 's2', 'delete'), mark('extras', 'default')],
        syncedAt,
      });

      const { songs, settings } = await everywhere();
      expect(await asked(laptop)).toEqual([]);
      expect(songs).toMatchObject([{ title: 'Better title', tags: [] }]);
      expect(settings).toMatchObject({ ownerDisplayName: 'My name' });
      expect(settings.repertoireSavedSearches).toBeUndefined();
    });

    it('sends a setting that was not sent, though the phone has saved a song since', async () => {
      const songs = [testSong('s1', 'Start')];
      const syncedAt = new Date().toISOString();
      const fileSeen = syncedAt;
      wait(MINUTE);
      const updatedAt = new Date().toISOString();
      const marks = [mark('extras', 'default')];
      wait(MINUTE);
      drive.writeLibrary([...songs, testSong('s2', 'From the phone')], [], { ownerDisplayName: 'Old name' });
      await updateLaptop({ songs, settings: { ownerDisplayName: 'New name', updatedAt }, marks, fileSeen, syncedAt });

      expect((await everywhere()).settings).toMatchObject({ ownerDisplayName: 'New name' });
    });

    it('takes a newer setting from the phone over one that older code had sent, though its mark is still there', async () => {
      const songs = [testSong('s1', 'Start')];
      const syncedAt = new Date().toISOString();
      const marks = [mark('extras', 'default')];
      wait(MINUTE);
      drive.writeLibrary([...songs, testSong('s2', 'From the phone')], [], { ownerDisplayName: 'New name' });
      await updateLaptop({ songs, settings: { ownerDisplayName: 'Old name' }, marks, fileSeen: syncedAt, syncedAt });

      expect((await everywhere()).settings).toMatchObject({ ownerDisplayName: 'New name' });
    });

    it('sends such a setting beside one from a phone whose clock is behind', async () => {
      const songs = [testSong('s1', 'Start')];
      const syncedAt = new Date().toISOString();
      const anHourAgo = new Date(now - HOUR).toISOString();
      wait(MINUTE);
      const marks = [mark('extras', 'default')];
      const venueCatalog = ['From the phone'];
      drive.writeLibrary(songs, [], { ownerDisplayName: 'Old name', venueCatalog, exportedAt: anHourAgo });
      await updateLaptop({ songs, settings: { ownerDisplayName: 'New name' }, marks, fileSeen: anHourAgo, syncedAt });

      expect((await everywhere()).settings).toMatchObject({ ownerDisplayName: 'New name', venueCatalog });
    });

    it('keeps an exercise cleared that was cleared and not sent, though the phone has saved a song since', async () => {
      const start = testSong('s1', 'Start', { practiceExerciseRuns: [exercise('r1', 'Cleared'), exercise('r2', 'Kept')] });
      const syncedAt = new Date().toISOString();
      wait(MINUTE);
      const updatedAt = new Date().toISOString();
      const marks = [mark('song', 's1')];
      wait(MINUTE);
      drive.writeLibrary([start, testSong('s2', 'From the phone')]);
      await updateLaptop({
        songs: [{ ...start, practiceExerciseRuns: [start.practiceExerciseRuns![1]!], updatedAt }],
        settings: { deletedExerciseRunIds: ['r1'], updatedAt },
        marks,
        fileSeen: syncedAt,
        syncedAt,
      });

      expect((await everywhere()).songs[0]!.practiceExerciseRuns).toMatchObject([{ id: 'r2' }]);
    });

    it('sends the delete record of an original that older code had written over', async () => {
      const deletedOriginalIds = { o1: new Date().toISOString() };
      wait(HOUR);
      drive.writeLibrary([testSong('s1', 'Start')]);
      await updateLaptop({ songs: [testSong('s1', 'Start')], settings: { deletedOriginalIds } });

      expect((await everywhere()).settings).toMatchObject({ deletedOriginalIds });
    });
  });
});
