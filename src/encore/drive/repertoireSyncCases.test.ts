import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
/** The small one after an edit. */
const save = (tab: EncoreTab) => sync(tab, { isSmallSave: true });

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

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const laptopBrowser = new IDBFactory();
  laptop = await openEncoreTab(laptopBrowser);
  laptopTab2 = await openEncoreTab(laptopBrowser);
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

    it('of a deleted song brings it back on the phone, which knew of the delete', async () => {
      const { undo } = await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await save(laptop);
      await sync(phone);
      expect(await titlesOn(phone)).toEqual([]);
      await undo();

      expect(await everywhere()).toMatchObject({ songs: [{ title: 'Start' }], performances: [{ notes: 'First show' }] });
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

    it('another account: asks before it reads or writes anything', async () => {
      await laptop.syncRepertoire(TOKEN, { account: 'one@example.com' });
      await laptop.editSong('s1', { title: 'Still mine' });
      const requests = drive.requests.length;

      expect(await laptop.syncRepertoire(TOKEN, { account: 'two@example.com' })).toEqual({ ok: false, ask: 'another account' });
      expect(drive.requests).toHaveLength(requests);

      const answer = 'add to this account';
      expect(await laptop.syncRepertoire(TOKEN, { account: 'two@example.com', answer })).toMatchObject({ ok: true });
      expect(titlesOnDrive()).toContain('Still mine');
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

  describe('the first sync after the update to `saves`', () => {
    const tabs = () => [laptop, laptopTab2] as const;
    let before: ReturnType<typeof tabs>;
    beforeEach(() => void (before = tabs()));
    afterEach(() => void ([laptop, laptopTab2] = before));

    /** The laptop as the older code left it, sure that it was in step with the file on Drive. */
    async function updateLaptop(left: {
      songs: EncoreSong[];
      performances?: EncorePerformance[];
      settings?: Partial<RepertoireExtrasRow>;
      marks?: Pick<DirtySyncRow, 'id' | 'kind' | 'rowId' | 'markedAt'>[];
      fileSeen?: string;
    }): Promise<void> {
      const browser = new IDBFactory();
      const older = await openOlderDatabase(browser);
      const at = new Date().toISOString();
      await older.table('songs').bulkPut(left.songs);
      await older.table('performances').bulkPut(left.performances ?? []);
      await older.table('repertoireExtras').put({ id: 'default', venueCatalog: [], milestoneTemplate: [], updatedAt: at, ...left.settings });
      await older.table('dirtySync').bulkPut((left.marks ?? []).map((mark) => ({ op: 'upsert', ...mark })));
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
      laptop = await openEncoreTab(browser);
      wait(HOUR);
    }

    it('brings in a song that the older code took for merged', async () => {
      drive.writeLibrary([testSong('s1', 'Start'), testSong('s2', 'From the phone')]);
      await updateLaptop({ songs: [testSong('s1', 'Start')] });

      expect(titles((await everywhere()).songs)).toEqual(['From the phone', 'Start']);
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

    it("does not let last month's settings win over today's, though they still count as not sent", async () => {
      const lastMonth = '2025-12-01T00:00:00.000Z';
      const songs = [testSong('s1', 'Start'), testSong('s2', 'Unwanted')];
      const milestoneTemplate = [{ id: 'm1', label: 'Perform it', sortOrder: 0 }];
      drive.writeLibrary(songs, [], { ownerDisplayName: 'Today', milestoneTemplate });
      await updateLaptop({
        songs,
        settings: { ownerDisplayName: 'Last month', updatedAt: lastMonth },
        marks: [{ id: 'extras:default', kind: 'extras', rowId: 'default', markedAt: lastMonth }],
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
        marks: [{ id: 'performance:s1:show', kind: 'performance', rowId: 's1:show', markedAt: '2099-01-01T00:00:00.000Z' }],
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

    it('sends the delete record of an original that older code had written over', async () => {
      const deletedOriginalIds = { o1: new Date().toISOString() };
      wait(HOUR);
      drive.writeLibrary([testSong('s1', 'Start')]);
      await updateLaptop({ songs: [testSong('s1', 'Start')], settings: { deletedOriginalIds } });

      expect((await everywhere()).settings).toMatchObject({ deletedOriginalIds });
    });
  });
});
