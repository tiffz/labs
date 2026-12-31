/**
 * Module fakes for the conflict-pick suite (`conflictPickSuite.tsx`): one `progress.json` on Drive,
 * a signed-in token, and a hold on auto-sync so a test decides when each device pulls and pushes.
 *
 * `vi.mock` only hoists inside a test file, so each app's test mocks the real modules with these.
 */
import { DriveHttpError } from '../driveFetchErrors';

type PullAndPush = {
  pullFromDriveAndMerge: (opts?: { silent?: boolean }) => Promise<unknown>;
  flushDriveWrite: (opts?: { silent?: boolean }) => Promise<unknown>;
};

export const conflictPickDrive = {
  json: '',
  version: 0,
  modifiedMs: 0,
  autoSync: null as PullAndPush | null,
  /** When set, the next token request waits for it, so a test can act in the middle of an apply. */
  holdToken: null as Promise<void> | null,
  /** Runs once, in the middle of the next upload. Throw to fail it. */
  duringUpload: null as (() => Promise<void>) | null,
  save(json: string): void {
    this.json = json;
    this.version += 1;
    this.modifiedMs = Math.max(Date.now(), this.modifiedMs + 1);
  },
  reset(): void {
    this.json = '';
    this.version = 0;
    this.modifiedMs = 0;
    this.autoSync = null;
    this.holdToken = null;
    this.duringUpload = null;
  },
  meta(): { etag: string; modifiedTime: string } {
    return { etag: `"v${this.version}"`, modifiedTime: new Date(this.modifiedMs).toISOString() };
  },
};

export const conflictPickLayoutFake = {
  ensureLabsDrivePortfolioProgressLayout: async () => ({
    rootFolderId: 'root',
    appFolderId: 'app-folder',
    progressFileId: 'progress-file',
  }),
  getLabsDriveProgressFileMeta: async () => conflictPickDrive.meta(),
  isLabsDrivePortfolioProgressPlaceholder: (json: string) => json === '',
  readLabsDriveProgressJson: async () => conflictPickDrive.json,
  writeLabsDriveProgressJson: async (_token: string, _fileId: string, body: string, ifMatch?: string) => {
    const during = conflictPickDrive.duringUpload;
    conflictPickDrive.duringUpload = null;
    if (during) await during();
    if (ifMatch && ifMatch !== conflictPickDrive.meta().etag) throw new DriveHttpError('412', 412, '');
    conflictPickDrive.save(body);
    return conflictPickDrive.meta();
  },
};

export const conflictPickAutoSyncFake = {
  useLabsDrivePortfolioAutoSync: (options: PullAndPush) => {
    conflictPickDrive.autoSync = options;
    return { notifyAutoPushCompleted: () => {}, scheduleAutoPush: () => {}, resumeAutoPush: () => {} };
  },
  readPersistedNeedsPush: () => false,
};

export async function conflictPickToken(): Promise<string> {
  if (conflictPickDrive.holdToken) await conflictPickDrive.holdToken;
  return 'token';
}
