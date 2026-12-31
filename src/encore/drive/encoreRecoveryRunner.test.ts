/**
 * Recovering lost data must add to what is on Drive now, never replace it. The sync, the database and
 * `driveFetch.ts` are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncorePracticeExerciseRun, EncoreSong } from '../types';
import { buildDataRecoveryPlan, type RecoveryCategory, type SongRecoveryEntry } from './encoreDataRecovery';
import type { RecoveryApplyResult } from './encoreRecoveryRunner';
import {
  openEncoreTab,
  openTestDrive,
  testPerformance,
  testSong,
  TOKEN,
  type EncoreTab,
} from './test/encoreSyncTab';

const HOUR = 3_600_000;
const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);
const link = (id: string) => ({ id, source: 'youtube' as const, youtubeVideoId: id });
const linkIds = (song: EncoreSong | undefined) => song?.referenceLinks?.map((l) => l.id).sort();

let laptop: EncoreTab;
let phone: EncoreTab;
/** Restore what is ticked, or else all that was found. Then comes the save that follows in the app. */
let recover: (found: SongRecoveryEntry[], ticked?: RecoveryCategory[]) => Promise<RecoveryApplyResult>;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  laptop = await openEncoreTab();
  const { applyDataRecovery } = await import('./encoreRecoveryRunner');
  recover = async (found, ticked) => {
    const selection = Object.fromEntries(found.map((e) => [e.songId, ticked ?? e.deltas.map((d) => d.category)]));
    const result = await applyDataRecovery(TOKEN, found, selection);
    await laptop.syncRepertoire(TOKEN, { isSmallSave: true });
    return result;
  };
  phone = await openEncoreTab();
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([true, false])('Encore data recovery (Drive ETag readable: %s)', (etagReadable) => {
  let drive: ReturnType<typeof openTestDrive>;
  const titlesOnDrive = () => drive.readLibrary().songs.map((s) => s.title).sort();
  const titlesOn = async (tab: EncoreTab) => (await tab.encoreDb.songs.toArray()).map((s) => s.title).sort();
  const lost = () => testSong('lost', 'Lost song', { journalMarkdown: 'Practice notes' });

  /** What a scan offers when `tab` lacks something that an old version of the file still has. */
  async function scan(tab: EncoreTab, songs: EncoreSong[], performances = [testPerformance('lost', 'Went well')]) {
    const now = { songs: await tab.encoreDb.songs.toArray(), performances: await tab.encoreDb.performances.toArray() };
    return buildDataRecoveryPlan(now, [{ sourceId: 'rev:1', songs, performances }]);
  }

  beforeEach(async () => {
    vi.setSystemTime(Date.parse('2026-01-01T10:00:00.000Z'));
    drive = openTestDrive(etagReadable, () => Date.now());
    await laptop.forgetEverything();
    await phone.forgetEverything();
  });

  it('keeps a song that another device saved after the scan', async () => {
    drive.writeLibrary([testSong('s1', 'Start')]);
    await laptop.syncRepertoire(TOKEN);
    const found = await scan(laptop, [lost()]);
    await phone.syncRepertoire(TOKEN);
    await phone.addSong(testSong('s2', 'From the phone'));
    await phone.syncRepertoire(TOKEN);

    await recover(found);

    expect(titlesOnDrive()).toEqual(['From the phone', 'Lost song', 'Start']);
    expect(await titlesOn(laptop)).toEqual(titlesOnDrive());
    expect(drive.readLibrary().performances.map((p) => p.notes)).toEqual(['Went well']);
  });

  it('keeps what is on Drive when this browser has not synced yet', async () => {
    const old = [testSong('s1', 'Start', { journalMarkdown: 'First try' })];
    const oldPerformances = [testPerformance('s1', 'Old notes')];
    wait(HOUR);
    drive.writeLibrary([testSong('s1', 'New title'), testSong('s2', 'Other')], [testPerformance('s1', 'New notes')], {
      venueCatalog: ['The Cellar'],
    });

    await recover(await scan(laptop, old, oldPerformances));

    expect(titlesOnDrive()).toEqual(['New title', 'Other']);
    const { songs, performances, venueCatalog } = drive.readLibrary();
    expect(songs.find((s) => s.id === 's1')?.journalMarkdown).toBe('First try');
    expect(performances.map((p) => p.notes)).toEqual(['New notes']);
    expect(venueCatalog).toEqual(['The Cellar']);
  });

  it('adds to a song that another device changed after the scan', async () => {
    const start = testSong('s1', 'Start');
    drive.writeLibrary([start]);
    await laptop.syncRepertoire(TOKEN);
    const found = await scan(laptop, [{ ...start, referenceLinks: [link('found')] }], []);
    wait(HOUR);
    drive.writeLibrary([testSong('s1', 'Start', { referenceLinks: [link('from-the-phone')] })]);

    await recover(found);

    expect(linkIds(drive.readLibrary().songs[0])).toEqual(['found', 'from-the-phone']);
    expect(linkIds(await laptop.encoreDb.songs.get('s1'))).toEqual(['found', 'from-the-phone']);
  });

  it('reaches Drive though another song waits for an answer', async () => {
    drive.writeLibrary([testSong('s1', 'Start')]);
    await laptop.syncRepertoire(TOKEN);
    wait(HOUR);
    await laptop.editSong('s1', { title: 'Laptop title' });
    wait(HOUR);
    drive.writeLibrary([testSong('s1', 'Phone title')]);

    await recover(await scan(laptop, [lost()]));

    expect(await laptop.questions()).toMatchObject([{ here: 'Laptop title', question: { others: ['Phone title'] } }]);
    expect(await titlesOn(laptop)).toEqual(['Laptop title', 'Lost song']);
    expect(titlesOnDrive()).toEqual(['Lost song', 'Phone title']);
  });

  it('brings cleared exercise answers back for good, on every device', async () => {
    const at = '2026-01-01T00:00:00.000Z';
    const run: EncorePracticeExerciseRun = {
      id: 'r1',
      kind: 'characterNineQuestions',
      status: 'draft',
      startedAt: at,
      updatedAt: at,
      answers: ['An answer'],
    };
    const before = testSong('s1', 'Start', { practiceExerciseRuns: [run] });
    drive.writeLibrary([before]);
    await laptop.syncRepertoire(TOKEN);
    await phone.syncRepertoire(TOKEN);
    wait(HOUR);
    await laptop.editSong('s1', { practiceExerciseRuns: [] });
    for (const tab of [laptop, phone]) await tab.syncRepertoire(TOKEN);
    expect((await phone.song('s1'))?.practiceExerciseRuns ?? []).toEqual([]);

    await recover(await scan(laptop, [before], []));

    for (const tab of [phone, laptop]) await tab.syncRepertoire(TOKEN);
    expect((await phone.song('s1'))?.practiceExerciseRuns).toMatchObject([{ answers: ['An answer'] }]);
    expect((await laptop.song('s1'))?.practiceExerciseRuns).toMatchObject([{ answers: ['An answer'] }]);
  });

  it('brings a deleted song back for good, though the clock of the device that deleted it runs fast', async () => {
    drive.writeLibrary([testSong('s1', 'Start'), lost()], [testPerformance('lost', 'Went well')]);
    await laptop.syncRepertoire(TOKEN);
    await phone.syncRepertoire(TOKEN);
    wait(HOUR);
    await phone.deleteLibraryRows({ songIds: ['lost'] });
    await phone.syncRepertoire(TOKEN);
    wait(-HOUR / 2);
    await laptop.syncRepertoire(TOKEN);
    expect(await titlesOn(laptop)).toEqual(['Start']);

    await recover(await scan(laptop, [lost()]));

    for (const tab of [laptop, phone, laptop]) await tab.syncRepertoire(TOKEN);
    expect(titlesOnDrive()).toEqual(['Lost song', 'Start']);
    expect(await titlesOn(phone)).toEqual(['Lost song', 'Start']);
    expect(await titlesOn(laptop)).toEqual(['Lost song', 'Start']);
    expect(await phone.encoreDb.performances.count()).toBe(1);
  });

  it('brings a deleted song that holds only performances back with them, on every device', async () => {
    const bare = testSong('lost', 'Lost song');
    drive.writeLibrary([testSong('s1', 'Start'), bare], [testPerformance('lost', 'Went well')]);
    await laptop.syncRepertoire(TOKEN);
    await phone.syncRepertoire(TOKEN);
    wait(HOUR);
    await laptop.deleteLibraryRows({ songIds: ['lost'] });
    for (const tab of [laptop, phone]) await tab.syncRepertoire(TOKEN);
    expect(titlesOnDrive()).toEqual(['Start']);

    const found = await scan(laptop, [bare]);
    expect(await recover(found, ['deletedPerformances'])).toEqual({ songsRestored: 1, performancesRestored: 1 });

    for (const tab of [phone, laptop]) await tab.syncRepertoire(TOKEN);
    expect(titlesOnDrive()).toEqual(['Lost song', 'Start']);
    for (const tab of [phone, laptop]) {
      expect(await titlesOn(tab)).toEqual(['Lost song', 'Start']);
      expect(await tab.encoreDb.performances.toArray()).toMatchObject([{ songId: 'lost', notes: 'Went well' }]);
    }
    expect(await scan(laptop, [bare])).toEqual([]);
  });
});
