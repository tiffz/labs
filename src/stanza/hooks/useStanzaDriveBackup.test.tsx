// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabsDriveAutoPushBlockedError } from '../../shared/drive/labsDriveSyncGuard';
import { stanzaDb, type StanzaSong } from '../db/stanzaDb';
import { STANZA_DRIVE_APP_ID, type StanzaDriveEnvelopeV1 } from '../drive/stanzaDriveEnvelope';
import { useStanzaDriveBackup } from './useStanzaDriveBackup';

/** Drive as the tests see it: one head version of `progress.json`, which another device can replace. */
const cloud = vi.hoisted(() => {
  type Head = { modifiedTime: string; etag: string; json: string };
  const state: { head: Head; saves: number } = {
    head: { modifiedTime: 't-1', etag: 'etag-1', json: '' },
    saves: 0,
  };
  return {
    state,
    ensureLayout: vi.fn(async () => ({
      rootFolderId: 'root',
      appFolderId: 'app-folder',
      progressFileId: 'progress-file',
    })),
    getMeta: vi.fn(async () => ({ etag: state.head.etag, modifiedTime: state.head.modifiedTime })),
    read: vi.fn(async () => state.head.json),
    write: vi.fn<
      (
        token: string,
        fileId: string,
        body: string,
        ifMatch: string | undefined,
      ) => Promise<{ etag: string; modifiedTime: string }>
    >(async (_token, _fileId, body) => {
      state.saves += 1;
      state.head = { modifiedTime: `t-saved-${state.saves}`, etag: `etag-saved-${state.saves}`, json: body };
      return { etag: state.head.etag, modifiedTime: state.head.modifiedTime };
    }),
  };
});

vi.mock('../../shared/drive/labsDrivePortfolioLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/drive/labsDrivePortfolioLayout')>()),
  ensureLabsDrivePortfolioProgressLayout: cloud.ensureLayout,
  getLabsDriveProgressFileMeta: cloud.getMeta,
  readLabsDriveProgressJson: cloud.read,
  writeLabsDriveProgressJson: cloud.write,
}));
vi.mock('../../shared/google/labsGoogleDriveAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/google/labsGoogleDriveAccess')>()),
  ensureLabsGoogleAccessTokenForDrive: vi.fn(async () => 'token'),
}));
// Not a tester: auto-sync stays off, so only the calls in each test touch Drive.
vi.mock('../../shared/google/labsDriveTesterGate', () => ({
  isEmailAllowedLabsDriveBackup: async () => false,
}));
vi.mock('../drive/stanzaDriveMainMediaSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaDriveMainMediaSync')>()),
  syncStanzaLibraryMainMediaToDrive: vi.fn(async () => {}),
  hydrateStanzaLibraryMainMediaFromDrive: vi.fn(async () => 0),
}));
vi.mock('../drive/stanzaDriveStemSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaDriveStemSync')>()),
  syncStanzaLibraryStemsToDrive: vi.fn(async () => {}),
  hydrateStanzaLibraryStemsFromDrive: vi.fn(async () => 0),
}));
vi.mock('../drive/stanzaPracticeOverlaySync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../drive/stanzaPracticeOverlaySync')>()),
  resolveEncoreAppFolderId: vi.fn(async () => null),
}));
// The auto-push path is the caller that writes without a user in the loop, so the tests
// drive the exact `flushDriveWrite` Stanza hands to it.
const autoSync = vi.hoisted(() => ({
  flushDriveWrite: null as null | ((opts?: { silent?: boolean }) => Promise<unknown>),
}));
vi.mock('../../shared/drive/useLabsDrivePortfolioAutoSync', () => ({
  useLabsDrivePortfolioAutoSync: (opts: { flushDriveWrite: (o?: { silent?: boolean }) => Promise<unknown> }) => {
    autoSync.flushDriveWrite = opts.flushDriveWrite;
    return { notifyAutoPushCompleted: () => {} };
  },
}));
// Run the lock body inline: Web Locks are not deterministic in jsdom and not under test here.
vi.mock('../../shared/drive/labsDriveSyncLock', () => ({
  withLabsDriveSyncLock: (_name: string, fn: () => unknown) => fn(),
}));
/** Holds a blocking job before it starts, so a test can land a pull in the middle of a resolve. */
const blockingJob = vi.hoisted(() => ({ hold: null as Promise<void> | null }));
vi.mock('../../shared/jobs/LabsBlockingJobContext', () => ({
  useLabsBlockingJobs: () => ({
    withBlockingJob: async (_label: string, fn: () => unknown) => {
      if (blockingJob.hold) await blockingJob.hold;
      return fn();
    },
    startBlockingJob: () => ({ updateLabel: () => {}, end: () => {} }),
  }),
  useLabsBlockingJobsVisible: () => false,
  labsBlockingJobsActive: () => false,
}));

/** A YouTube song: the merge drops rows with no media source. */
// A song with this id on Drive needs a choice, so a pull raises the dialog instead of merging.
vi.mock('../drive/stanzaDriveConflict', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../drive/stanzaDriveConflict')>();
  return {
    ...actual,
    analyzeStanzaConflict: (params: Parameters<typeof actual.analyzeStanzaConflict>[0]) => ({
      localOnly: [],
      remoteOnly: [],
      autoResolved: [],
      needsReview: params.remoteSongs.some((s) => s.id === 'needs-choice')
        ? [{ id: 'needs-choice', label: 'Needs choice', kind: 'song' }]
        : [],
    }),
  };
});

function song(id: string, title: string): StanzaSong {
  return { id, ytId: `yt-${id}`, title, markers: [], stats: {}, updatedAt: 1 };
}

function envelope(songs: StanzaSong[]): string {
  const env: StanzaDriveEnvelopeV1 = {
    schemaVersion: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    app: STANZA_DRIVE_APP_ID,
    songs,
  };
  return JSON.stringify(env);
}

function flushDriveWrite(opts?: { silent?: boolean }): Promise<unknown> {
  if (!autoSync.flushDriveWrite) throw new Error('useStanzaDriveBackup did not wire auto-push');
  return autoSync.flushDriveWrite(opts);
}

function writtenSongIds(): string[] {
  const body = cloud.write.mock.calls.at(-1)?.[2];
  if (body === undefined) return [];
  return (JSON.parse(body) as StanzaDriveEnvelopeV1).songs.map((s) => s.id);
}

beforeEach(async () => {
  blockingJob.hold = null;
  await stanzaDb.songs.clear();
  cloud.state.saves = 0;
  cloud.state.head = { modifiedTime: 't-1', etag: 'etag-1', json: envelope([song('laptop-song', 'Laptop')]) };
  cloud.write.mockClear();
  cloud.read.mockClear();
});

afterEach(() => {
  localStorage.clear();
});

describe('useStanzaDriveBackup flushDriveWrite', () => {
  it('refuses to write before this session has pulled, so a fresh device cannot replace Drive', async () => {
    renderHook(() => useStanzaDriveBackup());

    await act(async () => {
      await expect(flushDriveWrite()).rejects.toBeInstanceOf(LabsDriveAutoPushBlockedError);
    });

    expect(cloud.write).not.toHaveBeenCalled();
  });

  it('merges what another device saved before writing over it (red-team #10)', async () => {
    const { result } = renderHook(() => useStanzaDriveBackup());
    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    expect((await stanzaDb.songs.toArray()).map((s) => s.id)).toEqual(['laptop-song']);

    // The phone adds a song and saves.
    cloud.state.head = {
      modifiedTime: 't-5',
      etag: 'etag-5',
      json: envelope([song('laptop-song', 'Laptop'), song('phone-song', 'Phone')]),
    };
    // This device has something of its own to send.
    await stanzaDb.songs.put(song('laptop-new-song', 'Laptop new'));
    await act(async () => {
      await flushDriveWrite({ silent: true });
    });

    expect(cloud.write).toHaveBeenCalledTimes(1);
    expect(writtenSongIds().sort()).toEqual(['laptop-new-song', 'laptop-song', 'phone-song']);
  });

  it('does not write over a newer conflict that a pull found while the user was resolving the old one', async () => {
    cloud.state.head = {
      modifiedTime: 't-1',
      etag: 'etag-1',
      json: envelope([song('laptop-song', 'Laptop'), song('needs-choice', 'Choice')]),
    };
    const { result } = renderHook(() => useStanzaDriveBackup());
    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    expect(result.current.conflict).not.toBeNull();

    // The user applies their choices for the version the dialog shows...
    let release: () => void = () => {};
    blockingJob.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let resolving: Promise<void> = Promise.resolve();
    await act(async () => {
      resolving = result.current.resolveConflictWithChoices(new Map());
    });
    // ...while the phone saves again and a pull finds that version still needs a choice.
    blockingJob.hold = null;
    cloud.state.head = {
      modifiedTime: 't-5',
      etag: 'etag-5',
      json: envelope([song('laptop-song', 'Laptop'), song('needs-choice', 'Choice'), song('phone-song', 'Phone')]),
    };
    await act(async () => {
      await result.current.retryPullFromDrive();
    });
    await act(async () => {
      release();
      await resolving;
    });

    expect(cloud.write).not.toHaveBeenCalled();
    expect((JSON.parse(cloud.state.head.json) as StanzaDriveEnvelopeV1).songs.map((s) => s.id)).toContain(
      'phone-song',
    );
  });
});
