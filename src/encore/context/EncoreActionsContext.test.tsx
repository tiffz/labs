// @vitest-environment jsdom
/**
 * Every change to the library, its undo and its redo have to reach the other device. The provider, the
 * undo stack, the sync and the databases are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import { act, render } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { LabsUndoContextValue } from '../../shared/undo/LabsUndoContext';
import {
  openEncoreTab,
  openTestDrive,
  saveNow,
  syncKeepingThisDevice,
  testPerformance,
  testSong,
  type EncoreTab,
} from '../drive/test/encoreSyncTab';
import type { EncoreActionsContextValue } from './EncoreActionsContext';

const mocks = vi.hoisted(() => ({ scheduleBackgroundSync: vi.fn() }));

vi.mock('./EncoreAuthContext', () => ({ useEncoreAuth: () => ({ googleAccessToken: null }) }));
vi.mock('./EncoreLibraryContext', () => ({
  useEncoreLibraryExtras: () => ({ effectiveDisplayName: null, repertoireExtras: {} }),
}));
vi.mock('./useEncoreSync', () => ({ useEncoreSync: () => mocks }));
vi.mock('./EncoreBlockingJobContext', () => ({ useEncoreBlockingJobs: () => ({}) }));

const aSecondPasses = () => vi.setSystemTime(Date.now() + 1000);

let laptop: EncoreTab;
let phone: EncoreTab;
let actions: EncoreActionsContextValue;
let undoStack: LabsUndoContextValue;
let openApp: () => void;

async function contentOf(tab: EncoreTab) {
  const { songs, performances, repertoireExtras } = tab.encoreDb;
  return {
    songs: (await songs.toArray()).map((s) => s.title).sort(),
    performances: (await performances.toArray()).map((p) => p.notes).sort(),
    owner: (await repertoireExtras.get('default'))?.ownerDisplayName,
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  laptop = await openEncoreTab();
  const { EncoreActionsContext, EncoreActionsProvider } = await import('./EncoreActionsContext');
  const { LabsUndoProvider, useLabsUndo } = await import('../../shared/undo/LabsUndoContext');
  const { useContext } = await import('react');
  phone = await openEncoreTab();
  function Capture() {
    actions = useContext(EncoreActionsContext)!;
    undoStack = useLabsUndo();
    return null;
  }
  openApp = () =>
    void render(
      <LabsUndoProvider>
        <EncoreActionsProvider>
          <Capture />
        </EncoreActionsProvider>
      </LabsUndoProvider>,
    );
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  vi.setSystemTime(Date.parse('2026-01-01T10:00:00.000Z'));
  const drive = openTestDrive(false);
  drive.writeLibrary(
    [testSong('s1', 'One'), testSong('s2', 'Two')],
    [testPerformance('s1', 'First'), testPerformance('s2', 'Second')],
    { ownerDisplayName: 'Old name' },
  );
  for (const tab of [laptop, phone]) {
    await tab.forgetEverything();
    await syncKeepingThisDevice(tab);
  }
  aSecondPasses();
  openApp();
});

it.each<[string, () => Promise<void>]>([
  ['editing a song', () => actions.saveSong(testSong('s1', 'Edited'))],
  ['adding a song', () => actions.saveSong(testSong('s3', 'Added'))],
  ['deleting a song and its performance', () => actions.deleteSong('s1')],
  ['editing a performance', () => actions.savePerformance(testPerformance('s1', 'Edited'))],
  ['adding a performance', () => actions.savePerformance(testPerformance('s3', 'Added'))],
  ['deleting a performance', () => actions.deletePerformance('s1:show')],
  ['saving many songs', () => actions.bulkSaveSongs([testSong('s1', 'Edited'), testSong('s3', 'Added')])],
  ['deleting many songs', () => actions.bulkDeleteSongs(['s1', 's2'])],
  ['saving many performances', () => actions.bulkSavePerformances([testPerformance('s1', 'Edited'), testPerformance('s3', 'Added')])],
  ['deleting many performances', () => actions.bulkDeletePerformances(['s1:show', 's2:show'])],
  ['changing a setting', () => actions.saveRepertoireExtras({ ownerDisplayName: 'New name' })],
])('%s reaches the other device, and so do its undo and redo', async (_change, change) => {
  const before = await contentOf(laptop);
  await act(change);
  const after = await contentOf(laptop);
  expect(after).not.toEqual(before);

  const steps = [
    { step: 'change', run: async () => undefined, expected: after },
    { step: 'undo', run: () => undoStack.undo(), expected: before },
    { step: 'redo', run: () => undoStack.redo(), expected: after },
  ];
  for (const { step, run, expected } of steps) {
    aSecondPasses();
    await act(run);
    expect({ step, ...(await contentOf(laptop)) }).toEqual({ step, ...expected });
    expect(mocks.scheduleBackgroundSync, step).toHaveBeenCalledOnce();
    mocks.scheduleBackgroundSync.mockClear();
    expect(await saveNow(laptop)).toMatchObject({ ok: true });
    expect((await syncKeepingThisDevice(phone)).asked).toEqual([]);
    expect({ step, ...(await contentOf(phone)) }).toEqual({ step, ...expected });
  }
});

it('makes no undo step for a silent save, and does nothing for a row that is gone', async () => {
  await act(() => actions.saveSong(testSong('s1', 'Autosaved'), { silentUndo: true }));
  await act(() => actions.deleteSong('gone'));
  await act(() => actions.deletePerformance('gone'));
  expect(undoStack.canUndo).toBe(false);
  expect(mocks.scheduleBackgroundSync).toHaveBeenCalledOnce();
});
