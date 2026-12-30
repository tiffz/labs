// @vitest-environment jsdom
/**
 * When the app saves by itself, and what it does with an answer. The provider, the dialog, the sync and
 * the database are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openEncoreTab, openTestDrive, testSong, TOKEN, type EncoreTab } from '../drive/test/encoreSyncTab';
import type { EncoreSyncContextValue } from './encoreSyncContextStore';

const mocks = vi.hoisted(() => ({ pushOriginals: vi.fn(async () => undefined) }));

vi.mock('./EncoreAuthContext', () => ({ useEncoreAuth: () => ({ googleAccessToken: TOKEN }) }));
vi.mock('./EncoreLibraryContext', () => ({ useEncoreLibraryReady: () => true }));
vi.mock('../originals/drive/originalsSharded', () => ({
  pushOriginalsDirtyShards: mocks.pushOriginals,
  pullChangedOriginalsShards: async () => undefined,
}));

let tab: EncoreTab;
let drive: ReturnType<typeof openTestDrive>;
let sync: EncoreSyncContextValue;
let openApp: () => void;

const titlesOnDrive = () => drive.readLibrary().songs.map((s) => s.title).sort();
const reads = () => drive.requests.filter((r) => r.method === 'GET' && r.content).length;

beforeAll(async () => {
  tab = await openEncoreTab();
  const { EncoreBlockingJobProvider } = await import('./EncoreBlockingJobContext');
  const { EncoreSyncProvider } = await import('./EncoreSyncContext');
  const { useEncoreSync } = await import('./useEncoreSync');
  const { SyncConflictReviewDialog } = await import('../components/SyncConflictReviewDialog');
  function Shell() {
    sync = useEncoreSync();
    return (
      <SyncConflictReviewDialog
        open={Boolean(sync.conflict)}
        analysis={sync.conflictAnalysis}
        onApply={(choices) => void sync.resolveConflictWithChoices(choices)}
        onDismiss={sync.dismissConflict}
      />
    );
  }
  openApp = () =>
    void render(
      <EncoreBlockingJobProvider>
        <EncoreSyncProvider>
          <Shell />
        </EncoreSyncProvider>
      </EncoreBlockingJobProvider>,
    );
});

beforeEach(async () => {
  // jsdom has none, and without it the app waits a while before its first sync.
  vi.stubGlobal('requestIdleCallback', (run: () => void) => void setTimeout(run, 0));
  drive = openTestDrive(false);
  await tab.forgetEverything();
  drive.writeLibrary([testSong('s1', 'Start')]);
  mocks.pushOriginals.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** As a browser does: once a tab is hidden, it gets no more animation frames. */
function hideTab(): void {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
}

/** The short wait before a save never ends here, because a tab that closes runs no more timers. */
async function editAndHideTab(title: string): Promise<void> {
  const song = await tab.encoreDb.songs.get('s1');
  await tab.saveLibraryRows({ songs: [{ ...song!, title, updatedAt: new Date().toISOString() }] });
  await act(async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout').mockReturnValueOnce(-1 as never);
    sync.scheduleBackgroundSync();
    expect(timers).toHaveBeenCalledTimes(1);
    timers.mockRestore();
    hideTab();
  });
}

describe('EncoreSyncProvider', () => {
  it('sends an edit when the tab is hidden right after it', async () => {
    openApp();
    await waitFor(() => expect(mocks.pushOriginals).toHaveBeenCalled());

    await editAndHideTab('Edited');

    await waitFor(() => expect(titlesOnDrive()).toEqual(['Edited']));
  });

  it('holds an edit back until the first pull is done, then sends it', async () => {
    let writesBeforePull = -1;
    drive.interruptAt(1, async () => {
      await tab.saveLibraryRows({ songs: [testSong('s2', 'Added while opening')] });
      sync.scheduleBackgroundSync();
      window.dispatchEvent(new Event('pagehide'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      writesBeforePull = drive.libraryVersion() - 1;
    });
    openApp();

    await waitFor(() => expect(titlesOnDrive()).toEqual(['Added while opening', 'Start']));
    expect(writesBeforePull).toBe(0);
  });

  it('says "not backed up" and writes nothing when a save finds a song that both devices changed', async () => {
    openApp();
    await waitFor(() => expect(mocks.pushOriginals).toHaveBeenCalled());
    mocks.pushOriginals.mockClear();
    const later = new Date(Date.now() + 1000).toISOString();
    drive.writeLibrary([testSong('s1', 'From the phone', { updatedAt: later })]);
    const before = drive.libraryVersion();

    await editAndHideTab('From the laptop');

    await waitFor(() => expect(sync.syncState).toBe('deferred'));
    expect(sync.conflict).toBeNull();
    expect(drive.libraryVersion()).toBe(before);
    expect(mocks.pushOriginals).toHaveBeenCalled();

    // The full sync asks, and "Decide later" leaves it at "not backed up".
    await act(() => sync.retryDriveSync());
    expect(sync.syncState).toBe('conflict');
    expect(sync.conflictAnalysis?.bothEdited.map((row) => row.id)).toEqual(['s1']);
    act(() => sync.dismissConflict());
    expect(sync.syncState).toBe('deferred');
    expect(reads()).toBeGreaterThan(1);
  });

  it.each([
    ['Keep this device', 'From the laptop'],
    ['Use Drive', 'From the phone'],
  ])('keeps the copy that the person picked: %s', async (pick, kept) => {
    openApp();
    await waitFor(() => expect(mocks.pushOriginals).toHaveBeenCalled());
    // The copy that was not picked is always the newer one.
    const [laptopAt, phoneAt] = pick === 'Use Drive' ? [2000, 1000] : [1000, 2000];
    const at = (ms: number) => ({ updatedAt: new Date(Date.now() + ms).toISOString() });
    drive.writeLibrary([testSong('s1', 'From the phone', at(phoneAt))]);
    await tab.encoreDb.songs.put(testSong('s1', 'From the laptop', at(laptopAt)));
    await act(() => sync.retryDriveSync());

    fireEvent.click(await screen.findByRole('button', { name: new RegExp(pick) }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(sync.syncState).toBe('idle'));
    expect(titlesOnDrive()).toEqual([kept]);
    expect((await tab.encoreDb.songs.toArray()).map((s) => s.title)).toEqual([kept]);
  });

  it('asks again when the other device saves the song while the question is open', async () => {
    openApp();
    await waitFor(() => expect(mocks.pushOriginals).toHaveBeenCalled());
    const at = (ms: number) => ({ updatedAt: new Date(Date.now() + ms).toISOString() });
    drive.writeLibrary([testSong('s1', 'From the phone', at(1000))]);
    await tab.encoreDb.songs.put(testSong('s1', 'From the laptop', at(2000)));
    await act(() => sync.retryDriveSync());
    const newer = at(3000);
    drive.writeLibrary([testSong('s1', 'From the phone, newer', newer)]);

    fireEvent.click(await screen.findByRole('button', { name: /Keep this device/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(sync.conflictAnalysis?.bothEdited[0]?.remoteUpdatedAt).toBe(newer.updatedAt));
    expect(titlesOnDrive()).toEqual(['From the phone, newer']);
    expect(screen.getByRole('button', { name: /Keep this device/ }).getAttribute('aria-pressed')).toBe('false');
  });
});
