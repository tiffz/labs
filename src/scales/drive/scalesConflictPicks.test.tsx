// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useEffect, type Dispatch } from 'react';
import { vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import { describeConflictPicks } from '../../shared/drive/test/conflictPickSuite';
import ScalesAccountMenu from '../components/ScalesAccountMenu';
import { ScalesDriveBackupProvider } from '../context/ScalesDriveBackupContext';
import type { ScalesProgressData } from '../progress/types';
import { ScalesProvider, useScales } from '../store';

vi.mock('../../shared/drive/labsDrivePortfolioLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/drive/labsDrivePortfolioLayout')>()),
  ...conflictPickLayoutFake,
}));
vi.mock('../../shared/drive/useLabsDrivePortfolioAutoSync', () => conflictPickAutoSyncFake);
vi.mock('../../shared/google/labsGoogleDriveAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/google/labsGoogleDriveAccess')>()),
  ensureLabsGoogleAccessTokenForDrive: conflictPickToken,
  ensureLabsGoogleAccessTokenForDriveImport: conflictPickToken,
}));

const PROGRESS_KEY = 'scales-progress';
/** Not in this build's curriculum, so no stage outranks another and the merge cannot decide. */
const RETIRED = 'retired-exercise';

let dispatch: Dispatch<{ type: 'REPLACE_PROGRESS_FROM_CLOUD'; progress: ScalesProgressData }> | null = null;

function progressAt(stage: string): ScalesProgressData {
  return {
    version: 4,
    exercises: {
      [RETIRED]: {
        exerciseId: RETIRED,
        completedStageId: stage,
        currentStageId: stage,
        history: [],
        needsReview: false,
        reviewStageId: null,
        lastPracticedAt: null,
      },
    },
    currentTierId: 'tier-0',
    seenOnboarding: true,
    introducedConcepts: {},
    introducedExerciseHands: {},
    progressUpdatedAt: new Date().toISOString(),
  };
}

describeConflictPicks<ScalesProgressData>('Learn Your Scales', {
  ui: () => {
    function StoreProbe() {
      const store = useScales();
      useEffect(() => {
        dispatch = store.dispatch;
        return () => {
          dispatch = null;
        };
      }, [store.dispatch]);
      return null;
    }
    return (
      <ScalesProvider>
        <ScalesDriveBackupProvider>
          <ScalesAccountMenu />
          <StoreProbe />
        </ScalesDriveBackupProvider>
      </ScalesProvider>
    );
  },
  load: async (data) => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(data));
    dispatch?.({ type: 'REPLACE_PROGRESS_FROM_CLOUD', progress: data });
  },
  save: async () => JSON.parse(localStorage.getItem(PROGRESS_KEY)!) as ScalesProgressData,
  base: () => progressAt('stage-base'),
  edit: (_data, by) => progressAt(`stage-${by}`),
  value: (data) => data.exercises[RETIRED]!.currentStageId,
  expected: { A: 'stage-A', B: 'stage-B', late: 'stage-late' },
  driveWinsNextPull: true,
});
