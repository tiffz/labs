/** Drive takes a while to make a video shortcut. What happens to the performance meanwhile has to stay. */
import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { encoreDb } from '../db/encoreDb';
import { deleteLibraryRows, saveLibraryRows } from '../db/libraryWrites';
import { syncPerformanceVideo } from './performanceShortcut';
import { syncSavedPerformanceVideoShortcuts } from './performanceVideoSideEffects';
import { testPerformance } from './test/encoreSyncTab';

vi.mock('./performanceShortcut', () => ({ syncPerformanceVideo: vi.fn() }));

const saved = () => encoreDb.performances.get('s1:show');

beforeEach(async () => {
  await Promise.all([encoreDb.performances, encoreDb.repertoireExtras, encoreDb.dirtySync].map((t) => t.clear()));
  const videos = [
    { id: 'v1', videoTargetDriveFileId: 'target-1', createdAt: '' },
    { id: 'v2', videoTargetDriveFileId: 'target-2', createdAt: '' },
  ];
  await saveLibraryRows({ performances: [testPerformance('s1', 'Notes', { videos, primaryVideoId: 'v1' })] });
  await encoreDb.dirtySync.clear();
});

/** Make the shortcuts, with `meanwhile` happening before Drive answers for the first video. */
async function makeShortcuts(meanwhile: () => Promise<unknown>): Promise<void> {
  vi.mocked(syncPerformanceVideo)
    .mockImplementationOnce(async () => {
      await meanwhile();
      return { renamed: false, shortcutCreatedId: 'shortcut-1' };
    })
    .mockResolvedValueOnce({ renamed: false, shortcutCreatedId: 'shortcut-2' });
  const performance = (await saved())!;
  await new Promise<void>((resolve) =>
    syncSavedPerformanceVideoShortcuts({
      accessToken: 'token',
      performance,
      driveUploadFolderOverrides: undefined,
      onUpdated: resolve,
    }),
  );
}

it('adds the shortcuts to the performance as it is now, and marks it to be sent', async () => {
  await makeShortcuts(async () => {
    const now = (await saved())!;
    await saveLibraryRows({ performances: [{ ...now, notes: 'Edited', videos: now.videos!.slice(0, 1) }] });
    await encoreDb.dirtySync.clear();
  });

  const performance = await saved();
  expect(performance).toMatchObject({ notes: 'Edited', videoShortcutDriveFileId: 'shortcut-1' });
  expect(performance?.videos?.map((v) => v.videoShortcutDriveFileId)).toEqual(['shortcut-1']);
  expect(await encoreDb.dirtySync.count()).toBe(1);
});

it('does not bring back a performance that was deleted meanwhile', async () => {
  await makeShortcuts(() => deleteLibraryRows({ performanceIds: ['s1:show'] }));
  expect(await saved()).toBeUndefined();
});
