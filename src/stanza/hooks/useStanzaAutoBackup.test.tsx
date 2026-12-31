// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS,
  LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS,
} from '../../shared/drive/labsDrivePortfolioBackupConstants';
import { LabsBlockingJobProvider } from '../../shared/jobs/LabsBlockingJobContext';
import { stanzaDb } from '../db/stanzaDb';
import { updateStanzaSongRow } from '../db/updateStanzaSongRow';
import { STANZA_DRIVE_APP_ID, type StanzaDriveEnvelopeV1 } from '../drive/stanzaDriveEnvelope';
import { recordStanzaSongRemoved, stanzaGoneIds } from '../drive/stanzaDriveTombstones';
import { useStanzaDriveBackup } from './useStanzaDriveBackup';

/**
 * Longest we wait for Drive to hold an edit. It only bounds the test: it is far above the
 * product's own quiet period, so it neither checks that number nor fails on a slow machine.
 */
const DRIVE_WAIT_MS = 30_000;

/** `progress.json` on the stubbed Drive. Everything above the Drive calls is the real app code. */
const drive = vi.hoisted(() => ({ body: '', version: 1, writes: 0, uploads: 0 }));
vi.mock('../../shared/drive/labsDrivePortfolioLayout', async (importOriginal) => {
  const head = () => ({
    etag: `e${drive.version}`,
    modifiedTime: new Date(Date.UTC(2026, 0, 1) + drive.version * 1000).toISOString(),
  });
  return {
    ...(await importOriginal<typeof import('../../shared/drive/labsDrivePortfolioLayout')>()),
    ensureLabsDrivePortfolioProgressLayout: async () => ({
      rootFolderId: 'root',
      appFolderId: 'app',
      progressFileId: 'progress',
    }),
    getLabsDriveProgressFileMeta: async () => head(),
    readLabsDriveProgressJson: async () => drive.body,
    writeLabsDriveProgressJson: async (_token: string, _id: string, body: string) => {
      drive.body = body;
      drive.version += 1;
      drive.writes += 1;
      return head();
    },
  };
});
vi.mock('../../shared/google/labsGoogleDriveAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/google/labsGoogleDriveAccess')>()),
  ensureLabsGoogleAccessTokenForDrive: async () => 'token',
}));
vi.mock('../../shared/google/labsDriveTesterGate', () => ({ isEmailAllowedLabsDriveBackup: async () => true }));
vi.mock('../../shared/google/useLabsEncoreGoogleSession', () => {
  const identity = { email: 'e2e@test.example' };
  return { useLabsEncoreGoogleIdentity: () => identity };
});
vi.mock('../drive/stanzaDriveMainMediaSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaDriveMainMediaSync')>()),
  syncStanzaLibraryMainMediaToDrive: async () => {
    drive.uploads += 1;
    return 0;
  },
}));
vi.mock('../drive/stanzaDriveStemSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaDriveStemSync')>()),
  syncStanzaLibraryStemsToDrive: async () => 0,
}));
vi.mock('../drive/stanzaPracticeOverlaySync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaPracticeOverlaySync')>()),
  resolveEncoreAppFolderId: async () => null,
}));

/** Well past the moment a push for this change would have written. */
const PAST_THE_PUSH_MS = LABS_DRIVE_AUTO_PUSH_MIN_INTERVAL_MS + LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS * 2;

const song = { id: 's1', ytId: 'yt-s1', title: 'As opened', markers: [], stats: {}, updatedAt: 1 };
const titleOnDrive = () => (JSON.parse(drive.body) as StanzaDriveEnvelopeV1).songs[0]?.title;

beforeEach(async () => {
  localStorage.clear();
  await stanzaDb.songs.clear();
  await stanzaDb.songs.put(song);
  drive.writes = 0;
  drive.uploads = 0;
  drive.body = JSON.stringify({
    schemaVersion: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    app: STANZA_DRIVE_APP_ID,
    songs: [song],
  } satisfies StanzaDriveEnvelopeV1);
});
afterEach(async () => {
  await stanzaDb.songs.clear();
});

it(
  'sends each lone song edit to Drive, once, while the viewer keeps rendering',
  async () => {
    const view = renderHook(() => useStanzaDriveBackup(), { wrapper: LabsBlockingJobProvider });
    await waitFor(() => expect(view.result.current.latestRemoteEnvelope).not.toBeNull());
    // The viewer renders on every playback tick.
    const ticks = window.setInterval(() => act(() => view.rerender()), 250);
    try {
      for (const [n, title] of ['First edit', 'Second edit'].entries()) {
        await updateStanzaSongRow(song.id, (row) => ({ ...row, title, updatedAt: Date.now() }));
        await waitFor(() => expect(titleOnDrive()).toBe(title), { timeout: DRIVE_WAIT_MS });
        expect(drive.writes).toBe(n + 1);
      }
    } finally {
      window.clearInterval(ticks);
      view.unmount();
    }
  },
  DRIVE_WAIT_MS * 3,
);

it(
  'does not write to Drive when only this device changed, as after it downloads a recording',
  async () => {
    const view = renderHook(() => useStanzaDriveBackup(), { wrapper: LabsBlockingJobProvider });
    await waitFor(() => expect(view.result.current.latestRemoteEnvelope).not.toBeNull());
    await updateStanzaSongRow(song.id, (row) => ({ ...row, localVideoThumbnailBlob: new Blob(['x']) }));
    expect(localStorage.getItem('labs_drive_needs_push_Stanza')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, PAST_THE_PUSH_MS));
    expect(drive.writes).toBe(0);
    expect(localStorage.getItem('labs_drive_needs_push_Stanza')).toBeNull();
    view.unmount();
  },
  DRIVE_WAIT_MS,
);

const openStanza = () => renderHook(() => useStanzaDriveBackup(), { wrapper: LabsBlockingJobProvider });

it('sends the songs made before the first sign-in to an empty Drive', async () => {
  drive.body = JSON.stringify({ _placeholder: true });
  const view = openStanza();
  await waitFor(() => expect(drive.writes).toBe(1), { timeout: DRIVE_WAIT_MS });
  expect(titleOnDrive()).toBe('As opened');
  view.unmount();
});

it(
  'sends a restored snapshot',
  async () => {
    const view = openStanza();
    await waitFor(() => expect(view.result.current.latestRemoteEnvelope).not.toBeNull());
    const snapshot = {
      id: 1,
      createdAt: 1,
      label: 'before',
      trigger: 'manual-backup' as const,
      envelopeJson: JSON.stringify({
        ...JSON.parse(drive.body),
        songs: [song, { ...song, id: 's2', ytId: 'yt-s2', title: 'Removed since' }],
      }),
    };
    recordStanzaSongRemoved({ id: 's2', ytId: 'yt-s2' });
    await act(() => view.result.current.applyUndoSnapshot(snapshot));
    expect(await stanzaDb.songs.count()).toBe(2);
    expect(stanzaGoneIds().youtubeTombstoneVideoIds).toEqual(new Set());
    await waitFor(() => expect(drive.body).toContain('Removed since'), { timeout: DRIVE_WAIT_MS });
    view.unmount();
  },
  DRIVE_WAIT_MS,
);

it(
  'uploads nothing and does not ask again for an edit made while a question waits',
  async () => {
    const view = openStanza();
    await waitFor(() => expect(drive.uploads).toBe(1));
    // The other device kept a section that this one deleted: only the person can choose.
    const section = (id: string) => ({ id, time: Number(id.slice(1)), label: id });
    const later = Date.now() + 60_000;
    const onDrive = { ...song, title: 'Theirs', markers: [section('m1'), section('m2')], updatedAt: later };
    drive.body = JSON.stringify({
      ...JSON.parse(drive.body),
      exportedAt: new Date(later).toISOString(),
      songs: [onDrive],
    });
    drive.version += 1;
    await updateStanzaSongRow(song.id, (row) => ({
      ...row,
      markers: [section('m1')],
      deletedMarkerIds: { m2: later + 1 },
      updatedAt: later + 1,
    }));
    await act(() => view.result.current.retryPullFromDrive());
    expect(view.result.current.conflict).not.toBeNull();
    act(() => view.result.current.cancelConflict());
    const uploads = drive.uploads;

    await updateStanzaSongRow(song.id, (row) => ({ ...row, title: 'After "Decide later"', updatedAt: later + 2 }));
    await act(() => new Promise((resolve) => setTimeout(resolve, PAST_THE_PUSH_MS)));
    expect(view.result.current.conflict).toBeNull();
    expect(drive.uploads).toBe(uploads);
    expect(drive.writes).toBe(0);
    view.unmount();
  },
  DRIVE_WAIT_MS,
);

it(
  'does not put an old value over a newer edit from another device',
  async () => {
    const calibrated = (bpm: number, updatedAt: number) => ({
      ...song,
      updatedAt,
      metronomeSongCalibration: { bpm, anchorMediaTime: 0, source: 'tap' as const },
    });
    await stanzaDb.songs.put(calibrated(111, 1));
    const onDrive = (bpm: number, updatedAt: number) =>
      JSON.stringify({ ...JSON.parse(drive.body), songs: [calibrated(bpm, updatedAt)] });
    // The other device corrected the tempo. This one only opens.
    drive.body = onDrive(112, 2);
    const view = openStanza();
    await waitFor(() => expect(view.result.current.latestRemoteEnvelope).not.toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, PAST_THE_PUSH_MS)));
    expect(drive.writes).toBe(0);
    expect(drive.body).toContain('"bpm":112');
    view.unmount();
  },
  DRIVE_WAIT_MS,
);

it(
  'sends a speed change made just before the app closed, though it does not make the song newer',
  async () => {
    const first = openStanza();
    await waitFor(() => expect(first.result.current.latestRemoteEnvelope).not.toBeNull());
    await updateStanzaSongRow(song.id, (row) => ({ ...row, playbackRate: 0.75 }));
    first.unmount();
    const next = openStanza();
    await waitFor(() => expect(drive.body).toContain('"playbackRate":0.75'), { timeout: DRIVE_WAIT_MS });
    next.unmount();
  },
  DRIVE_WAIT_MS,
);
