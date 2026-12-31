// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import { navigateEncore } from '../routes/encoreAppHash';
import type { EncoreSong } from '../types';
import { SongPage } from './SongPage';

const SONG: EncoreSong = {
  id: 'song-1',
  title: 'Old title',
  artist: 'Old artist',
  journalMarkdown: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const LIVE = { status: 'ok', song: SONG };
const saveSong = vi.fn<(song: EncoreSong) => Promise<void>>(async () => {});
const deleteSong = vi.fn(async () => {});
const encore = {
  songs: [SONG],
  saveSong,
  deleteSong,
  performances: [],
  repertoireExtras: { milestoneTemplate: [], venueCatalog: [] },
  googleAccessToken: null,
  spotifyLinked: false,
};

vi.mock('../context/EncoreContext', () => ({ useEncore: () => encore, useEncoreSong: () => LIVE }));
vi.mock('../context/EncoreBlockingJobContext', () => ({ useEncoreBlockingJobs: () => ({ withBlockingJob: vi.fn() }) }));
vi.mock('./song/useSongPageMediaHub', () => ({ useSongPageMediaHub: () => ({ saveFilesToMediaSlot: vi.fn() }) }));
vi.mock('./song/SongPerformancesPanel', () => ({ SongPerformancesPanel: () => null }));
vi.mock('./song/SongPageSongTopSection', () => ({
  SongPageSongTopSection: ({ blocks }: { blocks: Record<string, React.ReactNode> }) => (
    <>
      {blocks.titleField}
      {blocks.artistField}
    </>
  ),
}));
vi.mock('./practice/PracticeExercisesSection', () => ({ PracticeExercisesSection: () => null }));
vi.mock('./PerformanceEditorDialog', () => ({ PerformanceEditorDialog: () => null }));
vi.mock('../routes/encoreAppHash', async (load) => ({
  ...(await load<typeof import('../routes/encoreAppHash')>()),
  navigateEncore: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  saveSong.mockResolvedValue(undefined);
});

const open = (kind: 'song' | 'songNew' = 'song') =>
  render(<SongPage route={kind === 'song' ? { kind, id: 'song-1' } : { kind }} />, { wrapper: LabsUndoProvider });
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('SongPage unsaved edits', () => {
  it('saves the last edit when the page closes before the timer', () => {
    const { unmount } = open();
    type(/Artist/, 'New artist');
    unmount();
    expect(saveSong).toHaveBeenCalledTimes(1);
    expect(saveSong.mock.calls[0]?.[0]).toMatchObject({ id: 'song-1', artist: 'New artist' });
  });

  it('starts the save as the tab closes', () => {
    open();
    type(/Artist/, 'New artist');
    window.dispatchEvent(new Event('pagehide'));
    expect(saveSong).toHaveBeenCalledTimes(1);
  });

  it('saves nothing on leaving when nothing changed', async () => {
    const { unmount } = open();
    type(/Artist/, 'New artist');
    type(/Artist/, 'Old artist');
    unmount();
    await wait(1000);
    expect(saveSong).not.toHaveBeenCalled();
  });

  it('does not bring back a song deleted right after an edit', async () => {
    const { unmount } = open();
    type(/Artist/, 'New artist');
    fireEvent.click(screen.getByRole('button', { name: 'Song actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
    fireEvent.click(screen.getByRole('button', { name: /^(Delete|Confirm|OK)/ }));
    await act(async () => {});
    expect(deleteSong).toHaveBeenCalledWith('song-1');
    unmount();
    await wait(1000);
    expect(saveSong).not.toHaveBeenCalled();
  });

  it('keeps a new song on leaving without pulling the person back to it', async () => {
    const { unmount } = open('songNew');
    type(/Title/, 'Brand new');
    unmount();
    await wait(1000);
    expect(saveSong).toHaveBeenCalledTimes(1);
    expect(navigateEncore).not.toHaveBeenCalled();
  });

  it('says a save failed, tries again, and stops saying so once it works', async () => {
    saveSong.mockRejectedValueOnce(new Error('refused'));
    open();
    type(/Artist/, 'New artist');
    await wait(600);
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't save/);
    expect(screen.getByLabelText<HTMLInputElement>(/Artist/).value).toBe('New artist');
    await wait(5000);
    expect(saveSong).toHaveBeenCalledTimes(2);
    expect(saveSong.mock.calls[1]?.[0]).toMatchObject({ artist: 'New artist' });
    await wait(1000);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
