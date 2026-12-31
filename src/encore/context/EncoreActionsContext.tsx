/* eslint-disable react-refresh/only-export-components -- Provider + context only; useEncoreActions is in useEncoreActions.ts for Vite Fast Refresh */
import {
  createContext,
  useCallback,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  deleteLibraryRows,
  saveLibraryRows,
  saveRepertoireSettings,
  type LibraryWrite,
  type RepertoireSettings,
} from '../db/libraryWrites';
import type { EncorePerformance, EncoreSong } from '../types';
import { syncSongLegacyMediaIds } from '../repertoire/songMediaLinks';
import { publishSnapshotToDrive, type BuildPublicSnapshotOptions } from '../drive/publicSnapshot';
import { reorganizeAllDriveUploads, type ReorganizeDriveUploadsResult } from '../drive/driveReorganize';
import {
  renameSongPerformanceVideoShortcuts,
  syncSavedPerformanceVideoShortcuts,
} from '../drive/performanceVideoSideEffects';
import {
  normalizeEncorePerformance,
  syncPerformanceLegacyVideoFields,
} from '../utils/performanceVideoModel';
import { useEncoreAuth } from './EncoreAuthContext';
import { useEncoreLibraryExtras } from './EncoreLibraryContext';
import { useEncoreSync } from './useEncoreSync';
import { useEncoreBlockingJobs } from './EncoreBlockingJobContext';
import { useLabsUndo, type LabsUndoCommit } from '../../shared/undo/LabsUndoContext';

/** What a screen made of a row. `from` is the row that the screen started with, or null for a new one. */
export interface RowChange<T> {
  from: T | null;
  to: T;
}

export interface SaveOptions {
  /** Takes the undo step, to make one out of many. Without it, each save is an undo step of its own. */
  takeUndo?: (step: LabsUndoCommit) => void;
}

/**
 * Mutation surface: every Encore-data write goes through here. Only the difference between `from` and
 * `to` is written, over the row as it is now: somebody may have changed it since the screen read it.
 * The live query in {@link EncoreLibraryContext} re-emits the change.
 */
export interface EncoreActionsContextValue {
  /** Returns the song as it is stored now, with what others have changed meanwhile. */
  saveSong: (from: EncoreSong | null, to: EncoreSong, options?: SaveOptions) => Promise<EncoreSong>;
  deleteSong: (id: string) => Promise<void>;
  savePerformance: (from: EncorePerformance | null, to: EncorePerformance) => Promise<EncorePerformance>;
  deletePerformance: (id: string) => Promise<void>;
  /** Many songs in one transaction, as one undo step: "set practicing on N", "add tag to N", imports. */
  bulkSaveSongs: (changes: RowChange<EncoreSong>[]) => Promise<void>;
  /** Atomic bulk delete for songs (also removes their performances). */
  bulkDeleteSongs: (ids: string[]) => Promise<void>;
  bulkSavePerformances: (changes: RowChange<EncorePerformance>[]) => Promise<void>;
  /** Atomic bulk delete for performances. */
  bulkDeletePerformances: (ids: string[]) => Promise<void>;
  /** Change the settings named in `to`. `from` holds them as the screen showed them. */
  saveRepertoireExtras: (from: RepertoireSettings, to: RepertoireSettings) => Promise<void>;
  setOwnerDisplayName: (name: string) => Promise<void>;
  publishPublicSnapshot: (options?: BuildPublicSnapshotOptions) => Promise<{
    fileId: string;
    generatedAt: string;
    driveModifiedTime?: string;
    publiclyReadable: boolean;
    warning?: string;
    publicVideoCount: number;
    privateVideoCount: number;
  }>;
  reorganizeDriveUploads: () => Promise<ReorganizeDriveUploadsResult>;
}

export const EncoreActionsContext = createContext<EncoreActionsContextValue | null>(null);

function keptText([first, ...others]: string[]): string {
  return others.length > 0
    ? `Kept newer changes to ${first} and ${others.length} more.`
    : `Kept a newer change to ${first}.`;
}

export function EncoreActionsProvider({ children }: { children: ReactNode }): ReactElement {
  const { googleAccessToken } = useEncoreAuth();
  const { effectiveDisplayName, repertoireExtras } = useEncoreLibraryExtras();
  const driveUploadFolderOverridesRef = useRef(repertoireExtras.driveUploadFolderOverrides);
  driveUploadFolderOverridesRef.current = repertoireExtras.driveUploadFolderOverrides;
  const { scheduleBackgroundSync, showNotice } = useEncoreSync();
  const { withBlockingJob } = useEncoreBlockingJobs();
  const { push: pushUndo, isReplayingRef } = useLabsUndo();

  const hasFailedRef = useRef(false);

  /** Finish a change to the library: send it to Drive soon, and make it one undo step. */
  const commit = useCallback(
    async <Write extends LibraryWrite>(write: Promise<Write>, { takeUndo }: SaveOptions = {}): Promise<Write> => {
      // Read before the wait: what a running undo saves must not become an undo step of its own.
      const isReplaying = isReplayingRef.current;
      const done = await write.catch((e: unknown) => {
        hasFailedRef.current = true;
        const text = 'Encore could not save your last change. Keep this page open and try again.';
        showNotice({ text, severity: 'warning', stays: true });
        throw e;
      });
      if (hasFailedRef.current) showNotice(null);
      hasFailedRef.current = false;
      if (!done.isChange) return done;
      scheduleBackgroundSync();
      const thenSync = (step: () => Promise<string[]>) => async () => {
        const kept = await step();
        if (kept.length > 0) showNotice({ text: keptText(kept), severity: 'info' });
        scheduleBackgroundSync();
      };
      const step = { undo: thenSync(done.undo), redo: thenSync(done.redo) };
      if (takeUndo) takeUndo(step);
      else if (!isReplaying) pushUndo(step);
      return done;
    },
    [isReplayingRef, pushUndo, scheduleBackgroundSync, showNotice],
  );

  const saveSong = useCallback(
    async (from: EncoreSong | null, to: EncoreSong, options?: SaveOptions) => {
      const { songs } = await commit(saveLibraryRows({ songs: [{ from, to: syncSongLegacyMediaIds(to) }] }), options);
      const stored = songs[0]!;
      if (googleAccessToken && from && from.title !== stored.title) {
        renameSongPerformanceVideoShortcuts(googleAccessToken, stored, driveUploadFolderOverridesRef.current);
      }
      return stored;
    },
    [commit, googleAccessToken],
  );

  const savePerformance = useCallback(
    async (from: EncorePerformance | null, to: EncorePerformance) => {
      const tidied = syncPerformanceLegacyVideoFields(normalizeEncorePerformance(to));
      const { performances } = await commit(saveLibraryRows({ performances: [{ from, to: tidied }] }));
      const stored = performances[0]!;
      if (googleAccessToken) {
        syncSavedPerformanceVideoShortcuts({
          accessToken: googleAccessToken,
          performance: stored,
          driveUploadFolderOverrides: driveUploadFolderOverridesRef.current,
          onUpdated: scheduleBackgroundSync,
        });
      }
      return stored;
    },
    [commit, googleAccessToken, scheduleBackgroundSync],
  );

  const bulkSaveSongs = useCallback(
    async (changes: RowChange<EncoreSong>[]) => {
      await commit(saveLibraryRows({ songs: changes.map(({ from, to }) => ({ from, to: syncSongLegacyMediaIds(to) })) }));
    },
    [commit],
  );

  const bulkSavePerformances = useCallback(
    async (changes: RowChange<EncorePerformance>[]) => {
      await commit(saveLibraryRows({ performances: changes }));
    },
    [commit],
  );

  const bulkDeleteSongs = useCallback(
    async (ids: string[]) => {
      await commit(deleteLibraryRows({ songIds: ids }));
    },
    [commit],
  );

  const bulkDeletePerformances = useCallback(
    async (ids: string[]) => {
      await commit(deleteLibraryRows({ performanceIds: ids }));
    },
    [commit],
  );

  const deleteSong = useCallback((id: string) => bulkDeleteSongs([id]), [bulkDeleteSongs]);
  const deletePerformance = useCallback((id: string) => bulkDeletePerformances([id]), [bulkDeletePerformances]);

  const saveRepertoireExtras = useCallback(
    async (from: RepertoireSettings, to: RepertoireSettings) => {
      await commit(saveRepertoireSettings(from, to));
    },
    [commit],
  );

  const setOwnerDisplayName = useCallback(
    async (name: string) => {
      await saveRepertoireExtras(repertoireExtras, { ownerDisplayName: name.trim() || undefined });
    },
    [repertoireExtras, saveRepertoireExtras],
  );

  const publishPublicSnapshot = useCallback(
    async (options?: BuildPublicSnapshotOptions) => {
      if (!googleAccessToken) throw new Error('Not signed in');
      return withBlockingJob('Publishing guest snapshot…', () =>
        publishSnapshotToDrive(googleAccessToken, options, effectiveDisplayName),
      );
    },
    [googleAccessToken, effectiveDisplayName, withBlockingJob],
  );

  const reorganizeDriveUploads = useCallback(async () => {
    if (!googleAccessToken) throw new Error('Not signed in');
    return withBlockingJob('Organizing files in Google Drive…', () =>
      reorganizeAllDriveUploads(googleAccessToken),
    ).finally(scheduleBackgroundSync);
  }, [googleAccessToken, scheduleBackgroundSync, withBlockingJob]);

  const value = useMemo<EncoreActionsContextValue>(
    () => ({
      saveSong,
      deleteSong,
      savePerformance,
      deletePerformance,
      bulkSaveSongs,
      bulkDeleteSongs,
      bulkSavePerformances,
      bulkDeletePerformances,
      saveRepertoireExtras,
      setOwnerDisplayName,
      publishPublicSnapshot,
      reorganizeDriveUploads,
    }),
    [
      saveSong,
      deleteSong,
      savePerformance,
      deletePerformance,
      bulkSaveSongs,
      bulkDeleteSongs,
      bulkSavePerformances,
      bulkDeletePerformances,
      saveRepertoireExtras,
      setOwnerDisplayName,
      publishPublicSnapshot,
      reorganizeDriveUploads,
    ],
  );

  return <EncoreActionsContext.Provider value={value}>{children}</EncoreActionsContext.Provider>;
}
