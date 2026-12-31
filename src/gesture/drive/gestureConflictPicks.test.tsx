// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import { describeConflictPicks } from '../../shared/drive/test/conflictPickSuite';
import GestureAccountMenu from '../components/GestureAccountMenu';
import { GestureDriveBackupProvider } from '../context/GestureDriveBackupContext';
import { gestureDb } from '../db/gestureDb';
import { readGestureLocalPayload } from '../db/gestureLocalData';
import type { GestureSyncPayload } from '../types';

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
// Photo folders live in the user's own Drive; the reconcile steps after a merge are not under test.
vi.mock('./gestureReconcileDriveFolderMerges', () => ({ reconcileDriveFolderMerges: async () => {} }));
vi.mock('./gesturePackIndex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./gesturePackIndex')>()),
  reindexGesturePacksMissingPhotos: async () => ({ photoCount: 0 }),
}));
vi.mock('./reconcileStaleGestureUploadPacks', () => ({ reconcileStaleGestureUploadPacks: async () => {} }));

async function load(data: GestureSyncPayload): Promise<void> {
  await gestureDb.packs.clear();
  await gestureDb.packFiles.clear();
  await gestureDb.drawHistory.clear();
  await gestureDb.packs.bulkPut(data.packs);
  await gestureDb.packFiles.bulkPut(data.packFiles);
  await gestureDb.drawHistory.bulkPut(data.drawHistory);
}

describeConflictPicks<GestureSyncPayload>('Gesture Room', {
  ui: () => (
    <GestureDriveBackupProvider>
      <GestureAccountMenu />
    </GestureDriveBackupProvider>
  ),
  load,
  save: readGestureLocalPayload,
  base: () => ({
    packs: [
      {
        id: 'pack-1',
        driveFolderId: 'folder-1',
        name: 'Base',
        linkedAt: '2026-11-01T00:00:00.000Z',
        lastIndexedAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    packFiles: [],
    drawHistory: [],
  }),
  edit: (data, by) => ({
    ...data,
    packs: data.packs.map((p) => ({ ...p, name: `Pack ${by}`, lastIndexedAt: new Date().toISOString() })),
  }),
  value: (data) => data.packs[0]!.name,
  expected: { A: 'Pack A', B: 'Pack B', late: 'Pack late' },
});
