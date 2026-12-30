import 'fake-indexeddb/auto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { openEncoreTab, openTestDrive, testPerformance, testSong, TOKEN, type EncoreTab } from './test/encoreSyncTab';

/*
 * The last check before a merge is saved, here or on Drive (`labsDriveKeepEveryRow.ts`). To see it work,
 * this merge is broken: it forgets every song and performance.
 */
vi.mock('./encoreRepertoireMerge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./encoreRepertoireMerge')>()),
  mergeSongRecords: () => [],
  mergePerformanceRecords: () => [],
}));

let tab: EncoreTab;

beforeAll(async () => {
  tab = await openEncoreTab();
});

afterAll(() => vi.unstubAllGlobals());

it('a merge that forgets rows loses none, brings no deleted one back, and tells the crash alarm how many', async () => {
  const drive = openTestDrive(false);
  await tab.forgetEverything();
  await tab.saveLibraryRows({ songs: [testSong('s1', 'Only here'), testSong('s2', 'Deleted here')] });
  await tab.deleteLibraryRows({ songIds: ['s2'] });
  drive.writeLibrary(
    [testSong('s2', 'Deleted here', { updatedAt: '2020-01-01T00:00:00.000Z' }), testSong('s3', 'Only on Drive')],
    [testPerformance('s3', 'Only on Drive')],
  );

  expect(await tab.syncRepertoire(TOKEN)).toMatchObject({ ok: true });

  const titles = ['Only here', 'Only on Drive'];
  expect(drive.readLibrary().songs.map((s) => s.title).sort()).toEqual(titles);
  expect((await tab.encoreDb.songs.toArray()).map((s) => s.title).sort()).toEqual(titles);
  expect(await tab.encoreDb.performances.count()).toBe(1);

  const { readLabsCrashLogEntries } = await import('../../shared/utils/labsCrashLog');
  await vi.waitFor(async () =>
    expect(await readLabsCrashLogEntries()).toMatchObject([
      { appId: 'encore', message: 'A Drive merge dropped 3 rows that nobody deleted. They were kept.' },
    ]),
  );
});
