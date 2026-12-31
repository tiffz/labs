import { useLiveQuery } from 'dexie-react-hooks';
import { encoreDb } from '../db/encoreDb';

export interface DriveBackup {
  rootFolderId?: string;
  /**
   * True when the last account got all that is here, and no field waits for an answer. Whether Encore
   * waits to ask about the account or the file on Drive, only `syncState` knows.
   */
  isBackedUp: boolean;
  /** When Drive last held all that this device had to send. Undefined before the first sync. */
  lastSyncAt?: string;
}

const UNKNOWN: DriveBackup = { isBackedUp: false };

/** What the account menu can say about the backup. It looks only while the menu shows it. */
export function useDriveBackup(isShown: boolean): DriveBackup {
  return useLiveQuery(
    async () => {
      if (!isShown) return UNKNOWN;
      const [state, meta, unsentOriginals] = await Promise.all([
        encoreDb.libraryState.get('default'),
        encoreDb.syncMeta.get('default'),
        encoreDb.dirtySync.where('kind').equals('original').count(),
      ]);
      const isLibrarySent = state?.syncedAt !== undefined && state.edits === state.sentEdits && state.questions.length === 0;
      return {
        rootFolderId: meta?.rootFolderId,
        isBackedUp: isLibrarySent && unsentOriginals === 0,
        lastSyncAt: [state?.syncedAt, meta?.lastOriginalsPushAt].filter((at) => at !== undefined).sort().at(-1),
      };
    },
    [isShown],
    UNKNOWN,
  );
}
