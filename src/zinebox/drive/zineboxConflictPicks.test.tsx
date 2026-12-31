// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import { describeConflictPicks } from '../../shared/drive/test/conflictPickSuite';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import ZineboxAccountMenu from '../components/ZineboxAccountMenu';
import { ZineboxDriveBackupProvider } from '../context/ZineboxDriveBackupContext';
import type { ZineboxSyncPayload } from './zineboxDriveEnvelope';
import { readZineboxLocalPayload, writeZineboxLocalPayload } from './zineboxLocalData';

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
// PDF bytes are not under test.
vi.mock('./zineboxDrivePdfSync', () => ({
  uploadZineboxPdfsForBackup: async () => {},
  downloadMissingZineboxPdfs: async () => {},
}));

describeConflictPicks<ZineboxSyncPayload>('Zine Box', {
  ui: () => (
    <LabsUndoProvider>
      <ZineboxDriveBackupProvider>
        <ZineboxAccountMenu />
        </ZineboxDriveBackupProvider>
    </LabsUndoProvider>
  ),
  load: writeZineboxLocalPayload,
  save: readZineboxLocalPayload,
  base: () => ({
    comics: [
      {
        id: 'comic-1',
        title: 'Base',
        source: 'test',
        fileId: 'file-1',
        coverThumbnailBase64: '',
        readStatus: 'in_progress',
        progressPercentage: 40,
      },
    ],
    collections: [],
  }),
  edit: (data, by) => ({
    ...data,
    comics: data.comics.map((c) => ({ ...c, title: `Comic ${by}`, titleUpdatedAt: new Date().toISOString() })),
  }),
  value: (data) => data.comics[0]!.title,
  expected: { A: 'Comic A', B: 'Comic B', late: 'Comic late' },
});
