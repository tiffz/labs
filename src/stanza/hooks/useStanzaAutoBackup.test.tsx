// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS } from '../../shared/drive/labsDrivePortfolioBackupConstants';
import { LabsBlockingJobProvider } from '../../shared/jobs/LabsBlockingJobContext';
import { stanzaDb } from '../db/stanzaDb';
import { updateStanzaSongRow } from '../db/updateStanzaSongRow';
import { STANZA_DRIVE_APP_ID, type StanzaDriveEnvelopeV1 } from '../drive/stanzaDriveEnvelope';
import { useStanzaDriveBackup } from './useStanzaDriveBackup';

/**
 * Longest we wait for Drive to hold an edit. It only bounds the test: it is far above the
 * product's own quiet period, so it neither checks that number nor fails on a slow machine.
 */
const DRIVE_WAIT_MS = 30_000;

/** `progress.json` on the stubbed Drive. Everything above the Drive calls is the real app code. */
const drive = vi.hoisted(() => ({ body: '', version: 1, writes: 0 }));
vi.mock('../../shared/drive/labsDrivePortfolioLayout', async (importOriginal) => {
  const head = () => ({ etag: `e${drive.version}`, modifiedTime: `t${drive.version}` });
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
  syncStanzaLibraryMainMediaToDrive: async () => 0,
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
const PAST_THE_PUSH_MS = LABS_DRIVE_AUTO_PUSH_DEBOUNCE_MS * 2;

const song = { id: 's1', ytId: 'yt-s1', title: 'As opened', markers: [], stats: {}, updatedAt: 1 };
const titleOnDrive = () => (JSON.parse(drive.body) as StanzaDriveEnvelopeV1).songs[0]?.title;

beforeEach(async () => {
  localStorage.clear();
  await stanzaDb.songs.clear();
  await stanzaDb.songs.put(song);
  drive.writes = 0;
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
    expect(localStorage.getItem('labs_drive_needs_push_Stanza')).toBe('1');
    await new Promise((resolve) => setTimeout(resolve, PAST_THE_PUSH_MS));
    expect(drive.writes).toBe(0);
    expect(localStorage.getItem('labs_drive_needs_push_Stanza')).toBeNull();
    view.unmount();
  },
  DRIVE_WAIT_MS,
);
