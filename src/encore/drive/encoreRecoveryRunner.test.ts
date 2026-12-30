/**
 * Recovering lost data must add to what is on Drive now, never replace it. The sync, the database and
 * `driveFetch.ts` are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncoreSong } from '../types';
import { buildDataRecoveryPlan, type SongRecoveryEntry } from './encoreDataRecovery';
import {
  openEncoreTab,
  openTestDrive,
  syncKeepingThisDevice,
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
let recover: (found: SongRecoveryEntry[]) => Promise<unknown>;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  laptop = await openEncoreTab();
  const { applyDataRecovery } = await import('./encoreRecoveryRunner');
  // Everything that was found is ticked, as when the dialog opens.
  recover = (found) =>
    applyDataRecovery(TOKEN, found, Object.fromEntries(found.map((e) => [e.songId, e.deltas.map((d) => d.category)])));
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
    drive = openTestDrive(etagReadable);
    await laptop.forgetEverything();
    await phone.forgetEverything();
  });

  it('keeps a song that another device saved after the scan', async () => {
    drive.writeLibrary([testSong('s1', 'Start')]);
    await laptop.syncRepertoire(TOKEN);
    const found = await scan(laptop, [lost()]);
    await phone.syncRepertoire(TOKEN);
    await phone.saveLibraryRows({ songs: [testSong('s2', 'From the phone')] });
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

  it('writes over no song that both devices changed, and is sent once somebody has chosen', async () => {
    drive.writeLibrary([testSong('s1', 'Start')]);
    await laptop.syncRepertoire(TOKEN);
    wait(HOUR);
    await laptop.saveLibraryRows({ songs: [testSong('s1', 'Laptop title')] });
    wait(HOUR);
    drive.writeLibrary([testSong('s1', 'Phone title')]);

    await recover(await scan(laptop, [lost()]));
    expect(titlesOnDrive()).toEqual(['Phone title']);
    expect(await titlesOn(laptop)).toEqual(['Laptop title', 'Lost song']);

    expect((await syncKeepingThisDevice(laptop)).asked).toEqual(['s1']);
    expect(titlesOnDrive()).toEqual(['Laptop title', 'Lost song']);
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

    for (const tab of [laptop, phone, laptop]) await syncKeepingThisDevice(tab);
    expect(titlesOnDrive()).toEqual(['Lost song', 'Start']);
    expect(await titlesOn(phone)).toEqual(['Lost song', 'Start']);
    expect(await titlesOn(laptop)).toEqual(['Lost song', 'Start']);
    expect(await phone.encoreDb.performances.count()).toBe(1);
  });
});
