// @vitest-environment jsdom
/**
 * Every change to the library, its undo and its redo have to reach the other device. The provider, the
 * undo stack, the sync and the databases are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import { act, render } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { LabsUndoContextValue } from '../../shared/undo/LabsUndoContext';
import type { LabsUndoCommit } from '../../shared/undo/labsUndoStack';
import { openEncoreTab, openTestDrive, testPerformance, testSong, TOKEN, type EncoreTab } from '../drive/test/encoreSyncTab';
import type { EncorePerformance, EncoreSong } from '../types';
import type { EncoreActionsContextValue } from './EncoreActionsContext';

const mocks = vi.hoisted(() => ({ scheduleBackgroundSync: vi.fn(), showNotice: vi.fn() }));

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

/** A song or a performance as a screen shows it, and what somebody makes of it there. */
async function edited(id: string, change: Partial<EncoreSong>) {
  const from = (await laptop.song(id))!;
  return { from, to: { ...from, ...change } };
}
async function editedShow(id: string, change: Partial<EncorePerformance>) {
  const from = (await laptop.performance(id))!;
  return { from, to: { ...from, ...change } };
}
async function saveSong(id: string, change: Partial<EncoreSong>): Promise<void> {
  const { from, to } = await edited(id, change);
  await actions.saveSong(from, to);
}
async function savePerformance(id: string, change: Partial<EncorePerformance>): Promise<void> {
  const { from, to } = await editedShow(id, change);
  await actions.savePerformance(from, to);
}

const addedShow = testPerformance('s1', 'Added', { id: 'new' });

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
    await tab.syncRepertoire(TOKEN);
  }
  mocks.scheduleBackgroundSync.mockClear();
  mocks.showNotice.mockClear();
  aSecondPasses();
  openApp();
});

it.each<[string, () => Promise<void>]>([
  ['editing a song', () => saveSong('s1', { title: 'Edited' })],
  ['adding a song', async () => void (await actions.saveSong(null, testSong('s3', 'Added')))],
  ['deleting a song and its performance', () => actions.deleteSong('s1')],
  ['editing a performance', () => savePerformance('s1:show', { notes: 'Edited' })],
  ['adding a performance', async () => void (await actions.savePerformance(null, addedShow))],
  ['deleting a performance', () => actions.deletePerformance('s1:show')],
  [
    'saving many songs',
    async () => actions.bulkSaveSongs([await edited('s1', { title: 'Edited' }), { from: null, to: testSong('s3', 'Added') }]),
  ],
  ['deleting many songs', () => actions.bulkDeleteSongs(['s1', 's2'])],
  [
    'saving many performances',
    async () => actions.bulkSavePerformances([await editedShow('s1:show', { notes: 'Edited' }), { from: null, to: addedShow }]),
  ],
  ['deleting many performances', () => actions.bulkDeletePerformances(['s1:show', 's2:show'])],
  ['changing a setting', () => actions.saveRepertoireExtras({ ownerDisplayName: 'Old name' }, { ownerDisplayName: 'New name' })],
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
    expect(await laptop.syncRepertoire(TOKEN)).toMatchObject({ ok: true });
    expect(await phone.syncRepertoire(TOKEN)).toMatchObject({ ok: true });
    expect(await phone.questions()).toEqual([]);
    expect({ step, ...(await contentOf(phone)) }).toEqual({ step, ...expected });
  }
  expect(mocks.showNotice).not.toHaveBeenCalled();
});

it('undo leaves what somebody has changed since, and says which', async () => {
  await act(() => saveSong('s1', { performanceKey: 'Eb' }));
  await laptop.editSong('s1', { performanceKey: 'F' });
  await act(() => undoStack.undo());

  expect((await laptop.song('s1'))?.performanceKey).toBe('F');
  expect(mocks.showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'Kept a newer change to One.', severity: 'info' });
});

it('says that a change could not be saved, until one is', async () => {
  vi.spyOn(laptop.encoreDb, 'transaction').mockRejectedValueOnce(new Error('No room'));
  await expect(act(() => saveSong('s1', { title: 'Edited' }))).rejects.toThrow('No room');
  expect(mocks.showNotice).toHaveBeenCalledExactlyOnceWith({
    text: 'Encore could not save your last change. Keep this page open and try again.',
    severity: 'warning',
    stays: true,
  });
  expect(undoStack.canUndo).toBe(false);

  await act(() => saveSong('s1', { title: 'Edited' }));
  expect(mocks.showNotice).toHaveBeenLastCalledWith(null);
  expect((await laptop.song('s1'))?.title).toBe('Edited');
});

it('sends nothing and makes no undo step when nothing changed', async () => {
  await act(() => saveSong('s1', { title: 'One' }));
  await act(async () => actions.saveRepertoireExtras(await laptop.settings(), { ownerDisplayName: 'Old name' }));
  await act(() => actions.deleteSong('gone'));
  await act(() => actions.deletePerformance('gone'));

  expect(undoStack.canUndo).toBe(false);
  expect(mocks.scheduleBackgroundSync).not.toHaveBeenCalled();
});

it('hands the undo step over to a caller that makes one step out of many saves', async () => {
  const steps: LabsUndoCommit[] = [];
  const { from, to } = await edited('s1', { title: 'Autosaved' });
  await act(async () => void (await actions.saveSong(from, to, { takeUndo: (step) => steps.push(step) })));

  expect(undoStack.canUndo).toBe(false);
  await act(async () => steps[0]!.undo());
  expect((await laptop.song('s1'))?.title).toBe('One');
});
