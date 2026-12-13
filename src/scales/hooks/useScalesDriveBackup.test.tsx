// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildScalesDriveEnvelope,
  serializeScalesDriveEnvelope,
  type ScalesDriveEnvelopeV1,
} from '../drive/scalesDriveEnvelope';
import type { ExerciseProgress, ScalesProgressData } from '../progress/types';
import { useScalesDriveBackup } from './useScalesDriveBackup';

/** Drive as the test sees it: one head version of `progress.json`, which another device can replace. */
const cloud = vi.hoisted(() => {
  const state = { head: { modifiedTime: 't-1', etag: 'etag-1', json: '' }, saves: 0 };
  return {
    state,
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
  ensureLabsDrivePortfolioProgressLayout: async () => ({
    rootFolderId: 'root',
    appFolderId: 'app-folder',
    progressFileId: 'progress-file',
  }),
  getLabsDriveProgressFileMeta: cloud.getMeta,
  readLabsDriveProgressJson: cloud.read,
  writeLabsDriveProgressJson: cloud.write,
}));
vi.mock('../../shared/google/labsGoogleDriveAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/google/labsGoogleDriveAccess')>()),
  ensureLabsGoogleAccessTokenForDrive: vi.fn(async () => 'token'),
}));
// Not a tester: auto-sync stays off, so only the calls in the test touch Drive.
vi.mock('../../shared/google/labsDriveTesterGate', () => ({
  isEmailAllowedLabsDriveBackup: async () => false,
}));
// Run the lock body inline: Web Locks are not deterministic in jsdom and not under test here.
vi.mock('../../shared/drive/labsDriveSyncLock', () => ({
  withLabsDriveSyncLock: (_name: string, fn: () => unknown) => fn(),
}));
vi.mock('../../shared/jobs/LabsBlockingJobContext', () => ({
  useLabsBlockingJobs: () => ({
    withBlockingJob: async (_label: string, fn: () => unknown) => fn(),
    startBlockingJob: () => ({ updateLabel: () => {}, end: () => {} }),
  }),
  useLabsBlockingJobsVisible: () => false,
  labsBlockingJobsActive: () => false,
}));

function exercise(exerciseId: string): ExerciseProgress {
  return {
    exerciseId,
    completedStageId: null,
    currentStageId: `${exerciseId}-p1`,
    history: [],
    needsReview: false,
    reviewStageId: null,
    lastPracticedAt: null,
  };
}

function progressWith(...exerciseIds: string[]): ScalesProgressData {
  return {
    version: 4,
    exercises: Object.fromEntries(exerciseIds.map((id) => [id, exercise(id)])),
    currentTierId: 'beginner',
    seenOnboarding: true,
    introducedConcepts: {},
    introducedExerciseHands: {},
    progressUpdatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function envelopeJson(progress: ScalesProgressData): string {
  return serializeScalesDriveEnvelope(buildScalesDriveEnvelope(progress));
}

/** The app keeps progress in React state, as the Scales store does. */
function useScalesHost(initial: ScalesProgressData) {
  const [progress, setProgress] = useState(initial);
  return { progress, backup: useScalesDriveBackup({ progress, onMergeProgress: setProgress }) };
}

beforeEach(() => {
  cloud.state.saves = 0;
  cloud.state.head = { modifiedTime: 't-1', etag: 'etag-1', json: envelopeJson(progressWith('C-pentascale-major')) };
  cloud.write.mockClear();
});

afterEach(() => {
  localStorage.clear();
});

describe('useScalesDriveBackup flushDriveWrite', () => {
  it("writes the phone's exercise back after merging it, not the progress from before the merge (red-team #10)", async () => {
    const { result } = renderHook(() => useScalesHost(progressWith('C-pentascale-major')));
    await act(async () => {
      await result.current.backup.retryPullFromDrive();
    });

    // The phone practises another exercise and saves.
    cloud.state.head = {
      modifiedTime: 't-5',
      etag: 'etag-5',
      json: envelopeJson(progressWith('C-pentascale-major', 'G-pentascale-major')),
    };
    await act(async () => {
      await result.current.backup.flushDriveWrite({ silent: true });
    });

    expect(Object.keys(result.current.progress.exercises).sort()).toEqual([
      'C-pentascale-major',
      'G-pentascale-major',
    ]);
    expect(cloud.write).toHaveBeenCalledTimes(1);
    const written = JSON.parse(cloud.write.mock.calls[0][2]) as ScalesDriveEnvelopeV1;
    expect(Object.keys(written.payload.exercises).sort()).toEqual([
      'C-pentascale-major',
      'G-pentascale-major',
    ]);
  });
});
