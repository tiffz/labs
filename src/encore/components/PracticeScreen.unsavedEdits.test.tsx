// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncoreSong } from '../types';
import { PracticeScreen } from './PracticeScreen';

const song = (id: string, patch: Partial<EncoreSong> = {}): EncoreSong => ({
  id,
  title: id,
  artist: 'Artist',
  journalMarkdown: '',
  practicing: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

const h = vi.hoisted(() => ({ songs: [] as unknown[] }));
const saveSong = vi.fn<(song: EncoreSong) => Promise<void>>(async () => {});
const actions = { saveSong };
const extras = { repertoireExtras: { milestoneTemplate: [], venueCatalog: [] }, effectiveDisplayName: null };
const NO_PERFORMANCES: never[] = [];

vi.mock('../context/EncoreContext', () => ({
  useEncoreLibraryTables: () => ({ songs: h.songs, songsHydrated: true, performances: NO_PERFORMANCES }),
  useEncoreLibraryExtras: () => extras,
}));
vi.mock('../context/useEncoreActions', () => ({ useEncoreActions: () => actions }));
vi.mock('../context/EncoreAuthContext', () => ({
  useEncoreAuth: () => ({ spotifyLinked: false, googleAccessToken: null }),
}));
vi.mock('../context/EncoreBlockingJobContext', () => ({ useEncoreBlockingJobs: () => ({}) }));
vi.mock('./practiceScreen/PracticeSongMediaResources', () => ({
  PracticeSongMediaResources: (p: { draft: EncoreSong; setDraft: (s: EncoreSong) => void }) => (
    <button type="button" onClick={() => p.setDraft({ ...p.draft, performanceKey: 'Eb' })}>
      Edit resource
    </button>
  ),
}));
vi.mock('./practice/PracticeExercisesSection', () => ({ PracticeExercisesSection: () => null }));
vi.mock('./song/SongPerformancesCompactPanel', () => ({ SongPerformancesCompactPanel: () => null }));
vi.mock('./PerformanceEditorDialog', () => ({ PerformanceEditorDialog: () => null }));
vi.mock('./AddToPracticeDialog', () => ({ AddToPracticeDialog: () => null }));
vi.mock('../ui/EncoreSynchronizableSpotifyPlaylistPanel', () => ({
  EncoreSynchronizableSpotifyPlaylistPanel: () => null,
}));

beforeEach(() => {
  vi.useFakeTimers();
  h.songs = [song('a'), song('b')];
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const at = (id: string, tab = true) => (
  <PracticeScreen practiceTabActive={tab} practiceHashActive={tab} songIdFromPracticeHash={tab ? id : undefined} />
);
const edit = () => fireEvent.click(screen.getByRole('button', { name: 'Edit resource' }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const saved = () => saveSong.mock.calls.map(([s]) => s);

describe('PracticeScreen unsaved edits', () => {
  it('saves the edit when another song opens before the timer, and leaves that song alone', async () => {
    const { rerender } = render(at('a'));
    edit();
    rerender(at('b'));
    await wait(2000);
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ id: 'a', performanceKey: 'Eb' });
  });

  it('starts the save as the tab closes', () => {
    render(at('a'));
    edit();
    window.dispatchEvent(new Event('pagehide'));
    expect(saved()).toHaveLength(1);
  });

  it('builds the next edit on changes made on the song page meanwhile', async () => {
    const { rerender } = render(at('a'));
    rerender(at('a', false));
    h.songs = [
      song('a', { artist: 'Fixed', journalMarkdown: 'New note', updatedAt: '2026-01-02T00:00:00.000Z' }),
      song('b'),
    ];
    rerender(at('a', false));
    rerender(at('a'));
    await wait(2000);
    expect(saved()).toHaveLength(0);
    edit();
    await wait(600);
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ artist: 'Fixed', journalMarkdown: 'New note', performanceKey: 'Eb' });
  });

  it('keeps a typed note when the song changes elsewhere', async () => {
    const { rerender } = render(at('a'));
    fireEvent.change(screen.getByLabelText('Practice journal for a'), { target: { value: 'Mine' } });
    h.songs = [song('a', { artist: 'Fixed', updatedAt: '2026-01-02T00:00:00.000Z' }), song('b')];
    rerender(at('a'));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Practice journal for a').value).toBe('Mine');
  });

  it('keeps the edit but not the song when Stop practicing follows at once', async () => {
    render(at('a'));
    edit();
    fireEvent.click(screen.getByRole('button', { name: 'Stop practicing' }));
    await wait(2000);
    expect(saved().at(-1)).toMatchObject({ id: 'a', practicing: false, performanceKey: 'Eb' });
  });

  it('keeps a typed note when Stop practicing follows at once', async () => {
    render(at('a'));
    fireEvent.change(screen.getByLabelText('Practice journal for a'), { target: { value: 'Mine' } });
    edit();
    fireEvent.click(screen.getByRole('button', { name: 'Stop practicing' }));
    await wait(2000);
    expect(saved().at(-1)).toMatchObject({ id: 'a', practicing: false, journalMarkdown: 'Mine' });
  });

  it('says a save failed and tries again', async () => {
    saveSong.mockRejectedValueOnce(new Error('refused'));
    render(at('a'));
    edit();
    await wait(600);
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't save/);
    await wait(5000);
    expect(saved()).toHaveLength(2);
  });
});
