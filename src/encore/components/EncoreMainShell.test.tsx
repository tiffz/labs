// @vitest-environment jsdom
/**
 * The real app on a laptop, with its screens open, while a phone changes the same songs. Only Google and
 * Spotify are not real: sign-in is a fixed token, Drive is in memory, and so is the one playlist.
 */
import 'fake-indexeddb/auto';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncoreSyncContextValue } from '../context/encoreSyncContextStore';
import {
  openEncoreTab,
  openTestDrive,
  testPerformance,
  testSong,
  TOKEN,
  type EncoreTab,
} from '../drive/test/encoreSyncTab';
import type { SpotifyPlaylistTrackRow } from '../spotify/spotifyApi';
import type { EncoreSong } from '../types';

const spotify = vi.hoisted(() => ({ playlist: [] as SpotifyPlaylistTrackRow[] }));

vi.mock('../context/EncoreAuthContext', () => {
  const auth = {
    googleAuthReady: true,
    googleAccessToken: 'test-token',
    googleEmail: 'one@example.com',
    displayName: 'Test Person',
    spotifyLinked: true,
  };
  return { useEncoreAuth: () => auth, EncoreAuthProvider: ({ children }: { children: ReactNode }) => children };
});
vi.mock('../spotify/spotifyApi', async (original) => ({
  ...(await original<typeof import('../spotify/spotifyApi')>()),
  fetchSpotifyPlaylistTracks: async () => spotify.playlist,
}));
// The Drive in memory does not say what kind of file something is.
vi.mock('../drive/resolveDriveFolderFromUserInput', () => ({
  resolveDriveFolderFromUserInput: async (_token: string, id: string) => ({ ok: true, id, name: id }),
}));

// jsdom takes seconds to draw these screens, and several times that in the nightly run with coverage. So one
// wait gets longer too: a save that took five seconds there had only the four that small screens get.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });
configure({ asyncUtilTimeout: 20_000 });

let laptop: EncoreTab;
let phone: EncoreTab;
let drive: ReturnType<typeof openTestDrive>;
let sync: EncoreSyncContextValue;
let app: ReactElement;

const songOnDrive = (id: string) => drive.readLibrary().songs.find((song) => song.id === id);
const showOnDrive = (id: string) => drive.readLibrary().performances.find((show) => show.id === id);
/** Let the app sync until it has nothing more to do. */
const appSyncs = () => act(() => sync.retryDriveSync());
/** Longer than the pause before an edit is saved. A save that should not happen would come now. */
const aWhile = () => act(() => new Promise((resolve) => setTimeout(resolve, 700)));
const go = (hash: string) =>
  act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

async function openApp(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => void render(app));
  await waitFor(async () => expect(await laptop.song('s1')).toBeDefined());
  await appSyncs();
}

async function onPhone(change: () => Promise<unknown>): Promise<void> {
  await phone.syncRepertoire(TOKEN);
  await change();
  await phone.syncRepertoire(TOKEN);
}

const field = (label: string | RegExp) => screen.findByLabelText<HTMLInputElement>(label);
const TITLE = /^Title/;
const NOTES = 'Practice journal markdown';
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

beforeAll(async () => {
  phone = await openEncoreTab();
  laptop = await openEncoreTab();
  const { EncoreProvider } = await import('../context/EncoreContext');
  const { useEncoreSync } = await import('../context/useEncoreSync');
  const { EncoreMainShell } = await import('./EncoreMainShell');
  await Promise.all([import('./SongPage'), import('./PracticeScreen'), import('./PerformancesScreen')]);
  function Probe(): null {
    sync = useEncoreSync();
    return null;
  }
  app = (
    <EncoreProvider>
      <Probe />
      <EncoreMainShell />
    </EncoreProvider>
  );
});

beforeEach(async () => {
  vi.stubEnv('VITE_SPOTIFY_CLIENT_ID', 'client');
  vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0));
  vi.stubGlobal('cancelIdleCallback', clearTimeout);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  for (const observer of ['ResizeObserver', 'IntersectionObserver']) {
    vi.stubGlobal(observer, class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); });
  }
  Element.prototype.scrollIntoView = vi.fn();
  drive = openTestDrive(false);
  await phone.forgetEverything();
  await laptop.forgetEverything();
});

afterEach(async () => {
  // A sync that is still under way would go on in the next story.
  await appSyncs();
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function startWith(song: Partial<EncoreSong> = {}): void {
  drive.writeLibrary(
    [testSong('s1', 'Start', song), testSong('s2', 'Other')],
    [testPerformance('s1', 'First show')],
    { milestoneTemplate: [{ id: 'memorize', label: 'Memorize', sortOrder: 0 }] },
  );
}

describe('a song page that stays open', () => {
  it('shows what the phone saves meanwhile, and saves only what the person changes on it', async () => {
    startWith();
    await openApp('#/song/s1');
    type(await field(TITLE), 'First title');
    await waitFor(() => expect(songOnDrive('s1')).toMatchObject({ title: 'First title' }));
    expect(songOnDrive('s1')).not.toHaveProperty('milestoneProgress');

    const fromPhone = { journalMarkdown: 'A page of notes', performanceKey: 'Eb' };
    await onPhone(() => phone.editSong('s1', fromPhone));
    await appSyncs();
    const notes = await field(NOTES);
    await waitFor(() => expect(notes).toHaveValue('A page of notes'));
    await aWhile();
    await appSyncs();
    expect(songOnDrive('s1')).toMatchObject({ title: 'First title', ...fromPhone });

    type(await field(TITLE), 'Second title');
    await waitFor(() => expect(songOnDrive('s1')).toMatchObject({ title: 'Second title', ...fromPhone }));
  });

  it('saves nothing when the person only looks at an old song', async () => {
    startWith({ spotifyTrackId: 'track' });
    await openApp('#/song/s1');
    const [before, row] = [drive.libraryVersion(), await laptop.song('s1')];
    await field(TITLE);
    await aWhile();
    await go('#/library');
    await aWhile();

    expect(await laptop.song('s1')).toEqual(row);
    expect(drive.libraryVersion()).toBe(before);
  });
});

describe('the Practice screen', () => {
  it('goes on from the title and the notes that the person saved on the song page', async () => {
    startWith({ practicing: true });
    await openApp('#/practice');
    await field('Mark "Memorize" as done');
    await go('#/song/s1');
    type(await field(TITLE), 'A longer title');
    type(await field(NOTES), 'A page of notes');
    fireEvent.click(screen.getByText('Save notes', { selector: 'button' }));
    const saved = { title: 'A longer title', journalMarkdown: 'A page of notes' };
    await waitFor(async () => expect(await laptop.song('s1')).toMatchObject(saved));

    await go('#/practice');
    fireEvent.click(await field('Mark "Memorize" as done'));
    const ticked = { milestoneProgress: { memorize: { state: 'done' } } };
    await waitFor(async () => expect(await laptop.song('s1')).toMatchObject(ticked));
    expect(await laptop.song('s1')).toMatchObject(saved);
  });
});

describe('a possible match from the Spotify playlist', () => {
  async function syncPlaylist(song: Partial<EncoreSong>, trackIds: string[]): Promise<void> {
    spotify.playlist = trackIds.map((trackId) => ({ trackId, title: `Valerie ${trackId} session`, artist: 'Amy' }));
    drive.writeLibrary([testSong('s1', 'Valerie', { artist: 'Amy Winehouse', ...song })], [], {
      currentlyLearningSpotifyPlaylistId: 'playlist',
      lastSyncedLearningPlaylistTrackIds: ['studio'],
    });
    await openApp('#/practice');
    fireEvent.click(await field('Cancel editing playlist'));
    fireEvent.click(await field('Sync playlist'));
  }
  const merge = async () => fireEvent.click((await screen.findAllByText('Merge into library song'))[0]!);

  it('goes back into Practice, after its other version has left the playlist', async () => {
    await syncPlaylist({ spotifyTrackId: 'studio', practicing: true }, ['jazz']);
    await waitFor(async () => expect(await laptop.song('s1')).toMatchObject({ practicing: false }));
    await merge();
    await waitFor(async () => expect(await laptop.song('s1')).toMatchObject({ practicing: true }));
  });

  it('is merged into the song as the match before it has left it', async () => {
    await syncPlaylist({}, ['jazz', 'radio']);
    await merge();
    await waitFor(async () => expect(await laptop.song('s1')).toMatchObject({ spotifyTrackId: 'jazz' }));
    await merge();
    await waitFor(async () => expect((await laptop.song('s1'))?.referenceLinks).toHaveLength(2));

    const { spotifyTrackId, referenceLinks = [] } = (await laptop.song('s1'))!;
    expect(spotifyTrackId).toBe('jazz');
    expect(referenceLinks.filter((link) => link.isPrimaryReference)).toHaveLength(1);
    expect(await laptop.questions()).toEqual([]);
  });
});

describe('the performance editor', () => {
  it('saves the date that the person changes, and leaves alone the notes that the phone has saved since', async () => {
    startWith();
    await openApp('#/song/s1');
    fireEvent.click(await screen.findByText('Edit'));
    const date = await field('Date');
    await onPhone(() => phone.editPerformance('s1:show', { notes: 'Notes from the phone' }));
    await appSyncs();
    type(date, '2026-01-02');
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(showOnDrive('s1:show')).toMatchObject({ date: '2026-01-02' }));
    expect(showOnDrive('s1:show')).toMatchObject({ notes: 'Notes from the phone' });
  });
});

describe('the table of performances', () => {
  it('saves nothing when it opens', async () => {
    startWith();
    await openApp('#/library');
    await aWhile();
    const before = drive.libraryVersion();
    await go('#/performances');
    await field('Performances sections');
    await aWhile();
    await appSyncs();

    expect(drive.libraryVersion()).toBe(before);
  });
});

describe('the import of a folder with videos', () => {
  it('makes one change of a video and the shortcut to it, which belong to one performance', async () => {
    drive.writeLibrary(
      [testSong('s1', 'Start')],
      [testPerformance('s1', 'First show', { videoTargetDriveFileId: 'video', videoShortcutDriveFileId: 'shortcut' })],
    );
    drive.files.addFile('Start.mp4', 'folder', 'video/mp4', '', 0, 'video');
    drive.files.addFile('2026-01-01 Start.mp4', 'folder', 'application/vnd.google-apps.shortcut', '', 0, 'shortcut');
    await openApp('#/performances');
    fireEvent.click(await screen.findByText('Import'));
    fireEvent.click(await screen.findByText('Bulk import videos'));
    type(await field('Drive folder URL or id'), 'folder');
    fireEvent.click(await screen.findByText('Scan folder'));
    fireEvent.click(await screen.findByText('Save 2 rows'));

    const notes = 'First show\nImported: Start.mp4\nImported: 2026-01-01 Start.mp4';
    await waitFor(async () => expect(await laptop.performance('s1:show')).toMatchObject({ notes }));
    expect(await laptop.questions()).toEqual([]);
  });
});
