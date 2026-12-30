import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeSavedSearchFilterValues } from '../repertoire/repertoireSavedSearchFilter';
import type { EncorePracticeExerciseRun } from '../types';
import type { RepertoireSyncResult } from './repertoireSync';
import {
  openEncoreTab,
  openTestDrive,
  saveNow,
  syncKeepingThisDevice,
  testPerformance,
  testSong,
  TOKEN,
  type EncoreTab,
} from './test/encoreSyncTab';

/*
 * One story per way a change used to stay behind on the device that made it, on a Drive whose ETag
 * the page can read and on one where it cannot. The sync and database code is real.
 * `repertoireSyncHistories.test.ts` plays random mixes of the same.
 */

const START = Date.parse('2026-01-01T10:00:00.000Z');
const HOUR = 3_600_000;

let drive: ReturnType<typeof openTestDrive>;
let laptop: EncoreTab;
let phone: EncoreTab;
/** The laptop's second tab: same browser, same database. */
let laptopTab2: EncoreTab;

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);
const titlesOnDrive = () => drive.readLibrary().songs.map((s) => s.title).sort();
const titlesOn = async (tab: EncoreTab) => (await tab.encoreDb.songs.toArray()).map((s) => s.title).sort();

async function retitle(tab: EncoreTab, id: string, title: string): Promise<void> {
  const song = await tab.encoreDb.songs.get(id);
  await tab.saveLibraryRows({ songs: [{ ...song!, title, updatedAt: new Date().toISOString() }] });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const laptopBrowser = new IDBFactory();
  laptop = await openEncoreTab(laptopBrowser);
  laptopTab2 = await openEncoreTab(laptopBrowser);
  phone = await openEncoreTab();
});

async function startOver(etagReadable: boolean): Promise<void> {
  vi.setSystemTime(START);
  drive = openTestDrive(etagReadable);
  await laptop.forgetEverything();
  await phone.forgetEverything();
}

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([true, false])('Encore sync (Drive ETag readable: %s)', (etagReadable) => {
  beforeEach(() => startOver(etagReadable));

  describe('two tabs on one database', () => {
    it('a pull in one tab keeps the notes, the song and the performance the other tab saves meanwhile', async () => {
      const lost: string[] = [];
      // The saves start a little later each time, so that they land in every gap of the pull.
      for (let turns = 0; turns < 40; turns++) {
        await laptop.forgetEverything();
        const start = testSong('s1', 'Start');
        drive.writeLibrary([start]);
        await laptop.syncRepertoire(TOKEN);

        // The phone's clock runs fast, so only a push mark can say that the laptop's saves are unsent.
        wait(HOUR);
        drive.writeLibrary([start, testSong('s2', 'From the phone')]);
        wait(-HOUR / 2);

        let saves: Promise<void> | undefined;
        drive.interruptAt(1, async () => {
          saves = (async () => {
            for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
            const s1 = await laptopTab2.encoreDb.songs.get('s1');
            await laptopTab2.saveLibraryRows({ songs: [{ ...s1!, journalMarkdown: 'My notes' }] });
            await laptopTab2.saveLibraryRows({ songs: [testSong('s3', 'From tab 2')] });
            await laptopTab2.saveLibraryRows({ performances: [testPerformance('s1', 'Went well')] });
          })();
        });
        await laptop.syncRepertoire(TOKEN);
        await saves;

        wait(HOUR / 4);
        await laptop.syncRepertoire(TOKEN);
        const { songs, performances } = drive.readLibrary();
        if (songs.find((s) => s.id === 's1')?.journalMarkdown !== 'My notes') lost.push(`notes (${turns} turns)`);
        if (!songs.some((s) => s.id === 's2')) lost.push(`the phone's song (${turns} turns)`);
        if (!songs.some((s) => s.id === 's3')) lost.push(`song (${turns} turns)`);
        if (performances[0]?.notes !== 'Went well') lost.push(`performance (${turns} turns)`);
      }
      expect(lost).toEqual([]);
    });
  });

  describe('the first sync on a device', () => {
    it('sends songs added before signing in, and brings in the ones on Drive', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')]);
      await laptop.saveLibraryRows({ songs: [testSong('s2', 'Added before signing in')] });

      wait(HOUR);
      await laptop.syncRepertoire(TOKEN);

      expect(await titlesOn(laptop)).toEqual(['Added before signing in', 'From the phone']);
      expect(titlesOnDrive()).toEqual(['Added before signing in', 'From the phone']);
    });

    it('writes nothing from an empty device', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')], [], { milestoneTemplate: [{ id: 'm1', label: 'Memorized' }] });
      const before = drive.libraryVersion();
      // The app fills in empty settings when it starts, stamped later than the copy on Drive.
      wait(HOUR);
      await laptop.encoreDb.repertoireExtras.put({
        id: 'default',
        venueCatalog: [],
        milestoneTemplate: [],
        updatedAt: new Date().toISOString(),
      });

      await laptop.syncRepertoire(TOKEN);

      expect(drive.libraryVersion()).toBe(before);
      expect((await laptop.encoreDb.repertoireExtras.get('default'))?.milestoneTemplate).toHaveLength(1);
    });

    it('keeps the milestones set up before signing in when Drive has none', async () => {
      await laptop.saveRepertoireSettings({ milestoneTemplate: [{ id: 'm1', label: 'Memorized' }] });
      wait(HOUR);
      drive.writeLibrary([]);

      await laptop.syncRepertoire(TOKEN);

      expect((await laptop.encoreDb.repertoireExtras.get('default'))?.milestoneTemplate).toHaveLength(1);
      expect(drive.readLibrary().milestoneTemplate).toHaveLength(1);
    });

    it('sends what is left after a sync that Drive cut short', async () => {
      drive.writeLibrary([testSong('s1', 'From the phone')]);
      await laptop.saveLibraryRows({ songs: [testSong('s2', 'Added before signing in')] });
      drive.cutConnection('before a write');
      await laptop.syncRepertoire(TOKEN);
      expect(titlesOnDrive()).toEqual(['From the phone']);

      drive.reconnect();
      await laptop.syncRepertoire(TOKEN);

      expect(titlesOnDrive()).toEqual(['Added before signing in', 'From the phone']);
    });
  });

  describe('a small save after an edit', () => {
    beforeEach(async () => {
      drive.writeLibrary([testSong('s1', 'Start')]);
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      wait(HOUR);
    });

    it('merges what another device saved first, then writes once', async () => {
      await phone.saveLibraryRows({ songs: [testSong('s2', 'From the phone')] });
      await saveNow(phone);
      await laptop.saveLibraryRows({ songs: [testSong('s3', 'From the laptop')] });
      const before = drive.libraryVersion();

      expect(await saveNow(laptop)).toMatchObject({ ok: true });

      expect(titlesOnDrive()).toEqual(['From the laptop', 'From the phone', 'Start']);
      expect(await titlesOn(laptop)).toEqual(['From the laptop', 'From the phone', 'Start']);
      expect(drive.libraryVersion() - before).toBe(1);
    });

    it('still gets through when the other device saves again in the middle of it', async () => {
      const wanted = ['Start'];
      const add = async (tab: EncoreTab, title: string) => {
        wanted.push(title);
        await tab.saveLibraryRows({ songs: [testSong(title, title)] });
      };
      for (let request = 0; request < 6; request++) {
        await add(phone, `Phone ${request}`);
        await saveNow(phone);
        await add(laptop, `Laptop ${request}`);
        drive.interruptAt(request, async () => {
          wait(1000);
          await add(phone, `Phone again ${request}`);
          await saveNow(phone);
          wait(1000);
        });

        expect(await saveNow(laptop), `before request ${request}`).toMatchObject({ ok: true });
        drive.clearInterruption();
        wait(HOUR);
      }
      await phone.syncRepertoire(TOKEN);
      expect(titlesOnDrive()).toEqual(wanted.sort());
    });

    it('leaves a song that both devices changed for the next sync to ask about, and writes nothing', async () => {
      await retitle(phone, 's1', 'Phone title');
      await saveNow(phone);
      wait(1000);
      await retitle(laptop, 's1', 'Laptop title');
      const before = drive.libraryVersion();

      const save = await saveNow(laptop);
      const sync = await laptop.syncRepertoire(TOKEN);

      expect(save.analysis?.bothEdited.map((row) => row.id)).toEqual(['s1']);
      expect(sync.analysis?.bothEdited.map((row) => row.id)).toEqual(['s1']);
      expect(drive.libraryVersion()).toBe(before);
      expect(await titlesOn(laptop)).toEqual(['Laptop title']);
    });

    it('keeps a settings change that has not been sent when another device saves first', async () => {
      await laptop.saveRepertoireSettings({ ownerDisplayName: 'New name' });
      wait(HOUR);
      await phone.saveLibraryRows({ songs: [testSong('s2', 'From the phone')] });
      await saveNow(phone);

      await saveNow(laptop);
      await phone.syncRepertoire(TOKEN);

      expect(drive.readLibrary().ownerDisplayName).toBe('New name');
      expect((await phone.encoreDb.repertoireExtras.get('default'))?.ownerDisplayName).toBe('New name');
    });
  });

  describe('the answer to a question', () => {
    beforeEach(async () => {
      drive.writeLibrary([testSong('s1', 'Start')], [testPerformance('s1', 'Start')]);
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      wait(HOUR);
      await retitle(phone, 's1', 'Phone title');
      await saveNow(phone);
      wait(HOUR);
      await retitle(laptop, 's1', 'Laptop title');
      wait(HOUR);
    });

    it('beats what the other device did before it, a delete included', async () => {
      await phone.deleteLibraryRows({ songIds: ['s1'] });
      wait(HOUR);
      expect((await syncKeepingThisDevice(laptop)).asked).toEqual(['s1']);

      wait(HOUR);
      await phone.syncRepertoire(TOKEN);

      expect(titlesOnDrive()).toEqual(['Laptop title']);
      expect(await titlesOn(phone)).toEqual(['Laptop title']);
    });

    it('counts only for the copy that the question showed', async () => {
      const question = await laptop.syncRepertoire(TOKEN);
      await retitle(phone, 's1', 'Newer phone title');
      await saveNow(phone);
      const before = drive.libraryVersion();

      const keepThisDevice = new Map([['s1', 'local' as const]]);
      const next = await laptop.resolveConflictWithChoices(TOKEN, keepThisDevice, question.analysis);

      expect(next.analysis?.bothEdited.map((row) => row.id)).toEqual(['s1']);
      expect(drive.libraryVersion()).toBe(before);
      expect(await titlesOn(laptop)).toEqual(['Laptop title']);
    });
  });

  describe('a merge with a newer copy from Drive', () => {
    const exercise = (answer: string): EncorePracticeExerciseRun => {
      const now = new Date().toISOString();
      return { id: 'r1', kind: 'characterNineQuestions', status: 'draft', startedAt: now, updatedAt: now, answers: [answer] };
    };

    it('keeps the exercise answers that the newer copy lacks', async () => {
      drive.writeLibrary([testSong('s1', 'Start', { practiceExerciseRuns: [exercise('My answer')] })]);
      await laptop.syncRepertoire(TOKEN);
      wait(HOUR);
      drive.writeLibrary([testSong('s1', 'Newer', { practiceExerciseRuns: [exercise('')] })]);

      await laptop.syncRepertoire(TOKEN);

      const merged = { title: 'Newer', practiceExerciseRuns: [{ id: 'r1', answers: ['My answer'] }] };
      expect(await laptop.encoreDb.songs.get('s1')).toMatchObject(merged);
      expect(drive.readLibrary().songs).toMatchObject([merged]);
    });

    it('does not bring back an exercise that was cleared on one of the devices', async () => {
      drive.writeLibrary([testSong('s1', 'Start', { practiceExerciseRuns: [exercise('My answer')] })]);
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      wait(HOUR);
      const song = (await laptop.encoreDb.songs.get('s1'))!;
      await laptop.recordDeletedExerciseRunIds(['r1']);
      await laptop.saveLibraryRows({ songs: [{ ...song, practiceExerciseRuns: [] }] });
      await saveNow(laptop);

      wait(HOUR);
      await retitle(phone, 's1', 'Phone title');
      for (const tab of [phone, laptop, phone]) await syncKeepingThisDevice(tab);

      expect(drive.readLibrary().songs[0]?.practiceExerciseRuns ?? []).toEqual([]);
      expect((await phone.encoreDb.songs.get('s1'))?.practiceExerciseRuns ?? []).toEqual([]);
      expect((await laptop.encoreDb.songs.get('s1'))?.practiceExerciseRuns ?? []).toEqual([]);
    });

    it('can be taken back: a copy of the library from before it is kept', async () => {
      const newLaptop = await openEncoreTab();
      await newLaptop.forgetEverything();
      drive.writeLibrary([testSong('s1', 'Before')]);
      await newLaptop.syncRepertoire(TOKEN);
      wait(HOUR);
      drive.writeLibrary([testSong('s1', 'After')]);
      await newLaptop.syncRepertoire(TOKEN);

      const [snapshot] = await newLaptop.readEncoreDriveUndoSnapshots();
      expect(JSON.parse(snapshot!.wireJson).songs).toMatchObject([{ title: 'Before' }]);
    });
  });

  describe('two devices that save at the same moment', () => {
    it.each(['laptop', 'phone'])('lose nothing once both have synced again, the %s first', async (first) => {
      const [one, other] = first === 'laptop' ? [laptop, phone] : [phone, laptop];
      drive.writeLibrary([testSong('s1', 'Start'), testSong('s2', 'Unwanted'), testSong('s3', 'Kept')]);
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      wait(HOUR);
      await retitle(phone, 's1', 'Phone title');
      await phone.deleteLibraryRows({ songIds: ['s2'] });
      await phone.saveLibraryRows({ songs: [testSong('s4', 'From the phone')] });
      await laptop.saveLibraryRows({ songs: [testSong('s5', 'From the laptop')] });

      // Both have checked that Drive has nothing new. Then the phone writes, and the laptop writes over it.
      drive.interruptAt(1, async () => void (await saveNow(phone)));
      await saveNow(laptop);

      wait(HOUR);
      await one.syncRepertoire(TOKEN);
      await other.syncRepertoire(TOKEN);
      expect(titlesOnDrive()).toEqual(['From the laptop', 'From the phone', 'Kept', 'Phone title']);
      await one.syncRepertoire(TOKEN);
      expect(await titlesOn(laptop)).toEqual(titlesOnDrive());
      expect(await titlesOn(phone)).toEqual(titlesOnDrive());
    });

    describe('and the phone writes over the laptop at once', () => {
      beforeEach(async () => {
        drive.writeLibrary([testSong('s1', 'Start')]);
        await laptop.syncRepertoire(TOKEN);
        await phone.syncRepertoire(TOKEN);
        wait(HOUR);
      });

      /** Both look at Drive. Then the laptop writes, the phone writes over it, and the laptop looks again. */
      function saveOnBoth(): Promise<RepertoireSyncResult[]> {
        const laptopSave = new Promise<RepertoireSyncResult>((laptopSaves) => {
          const letLaptopGoFirst = () =>
            new Promise<void>((letPhoneWrite) => {
              drive.interruptAt(2, async () => {
                letPhoneWrite();
                await phoneSave;
              });
              laptopSaves(saveNow(laptop));
            });
          drive.interruptAt(1, letLaptopGoFirst);
        });
        const phoneSave = saveNow(phone);
        return Promise.all([laptopSave, phoneSave]);
      }

      it('a settings change on the laptop is not lost', async () => {
        await laptop.saveRepertoireSettings({ ownerDisplayName: 'New name' });
        await phone.saveLibraryRows({ songs: [testSong('s2', 'From the phone')] });

        await saveOnBoth();
        wait(HOUR);
        await phone.syncRepertoire(TOKEN);
        await laptop.syncRepertoire(TOKEN);

        expect(drive.readLibrary().ownerDisplayName).toBe('New name');
        expect((await laptop.encoreDb.repertoireExtras.get('default'))?.ownerDisplayName).toBe('New name');
        expect(titlesOnDrive()).toEqual(['From the phone', 'Start']);
      });

      it('one of them still asks about a song that both changed', async () => {
        await retitle(laptop, 's1', 'Laptop title');
        wait(1000);
        await retitle(phone, 's1', 'Phone title');

        const saves = await saveOnBoth();

        expect(saves.flatMap((save) => save.analysis?.bothEdited.map((row) => row.id) ?? [])).toEqual(['s1']);
        expect(await titlesOn(laptop)).toEqual(['Laptop title']);
        expect(await titlesOn(phone)).toEqual(['Phone title']);
      });
    });
  });

  describe('a device whose clock runs behind', () => {
    beforeEach(async () => {
      wait(2 * HOUR);
      drive.writeLibrary([testSong('s1', 'Start')], [testPerformance('s1', 'Start')]);
      wait(-2 * HOUR);
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
    });

    it('still sends its edits, and they replace the copy it edited', async () => {
      await retitle(laptop, 's1', 'Edited');
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      expect(await titlesOn(phone)).toEqual(['Edited']);
    });

    it('still deletes for good', async () => {
      await laptop.deleteLibraryRows({ songIds: ['s1'] });
      await laptop.syncRepertoire(TOKEN);
      await phone.syncRepertoire(TOKEN);
      await laptop.syncRepertoire(TOKEN);
      expect(await titlesOn(phone)).toEqual([]);
      expect(await titlesOn(laptop)).toEqual([]);
      expect(drive.readLibrary().performances).toEqual([]);
    });
  });

  describe('two devices with nothing left to do', () => {
    it('agree on every field and stop writing, whatever each held before', async () => {
      const updatedAt = new Date().toISOString();
      const search = { searchQuery: '', visibleFieldIds: [], filterValues: normalizeSavedSearchFilterValues({}) };
      const devices = [
        { tab: laptop, name: 'laptop', venues: ['Bar', 'bar'], searchAt: '2026-01-01T09:00:00.000Z' },
        { tab: phone, name: 'phone', venues: ['bar', 'Cafe', 'Bar'], searchAt: '2026-01-01T09:30:00.000Z' },
      ];
      drive.writeLibrary([]);
      for (const { tab, name, venues, searchAt } of devices) {
        // The same clock and the same ids, but not the same contents.
        const video = (id: string) => ({ id, externalVideoUrl: `https://example.com/${name}`, createdAt: updatedAt });
        await tab.encoreDb.songs.put(testSong('s1', `From the ${name}`, { updatedAt }));
        await tab.encoreDb.performances.put(
          testPerformance('s1', `From the ${name}`, { updatedAt, videos: [video('v1'), video(`v-${name}`)] }),
        );
        await tab.encoreDb.repertoireExtras.put({
          id: 'default',
          venueCatalog: venues,
          milestoneTemplate: [{ id: 'm1', label: `From the ${name}` }],
          repertoireSavedSearches: [
            { ...search, id: 'search-1', name: `From the ${name}`, updatedAt: searchAt },
            { ...search, id: `search-${name}`, name, updatedAt: searchAt },
          ],
          driveUploadFolderOverrides: { charts: `folder-${name}` },
          driveUploadFolderOverrideLabels: { charts: name },
          lastSyncedLearningPlaylistTrackIds: [name, 'shared-track'],
          updatedAt,
        });
      }

      for (let round = 0; round < 3; round++) {
        for (const { tab } of devices) {
          wait(HOUR);
          await syncKeepingThisDevice(tab);
        }
      }
      const before = drive.libraryVersion();
      for (let round = 0; round < 2; round++) {
        for (const { tab } of devices) {
          wait(HOUR);
          await syncKeepingThisDevice(tab);
        }
      }

      expect(drive.libraryVersion()).toBe(before);
      const [onLaptop, onPhone] = await Promise.all(
        [laptop, phone].map(async (tab) => {
          // Only their clock may differ.
          const settings = { ...(await tab.encoreDb.repertoireExtras.get('default'))!, updatedAt: '' };
          const byId = <T extends { id: string }>(rows: T[]) => rows.sort((a, b) => a.id.localeCompare(b.id));
          return {
            settings,
            songs: byId(await tab.encoreDb.songs.toArray()),
            performances: byId(await tab.encoreDb.performances.toArray()),
          };
        }),
      );
      expect(onLaptop).toEqual(onPhone);
      // Nothing that only one device had is gone, and the newer copy of the shared search won.
      expect(onPhone!.performances[0]!.videos?.map((v) => v.id).sort()).toEqual(['v-laptop', 'v-phone', 'v1']);
      expect(onPhone!.settings.repertoireSavedSearches?.map((s) => s.name).sort()).toEqual([
        'From the phone',
        'laptop',
        'phone',
      ]);
    });
  });
});
