/* eslint-disable react-refresh/only-export-components -- Provider + context only; useEncoreActions is in useEncoreActions.ts for Vite Fast Refresh */
import {
  createContext,
  useCallback,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { encoreDb } from '../db/encoreDb';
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
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';

/**
 * Mutation surface: every Encore-data write goes through here. Writes touch only the affected
 * Dexie row; the live query in {@link EncoreLibraryContext} re-emits the change. We no longer
 * `refreshLibrary()` the entire library after each save.
 */
export interface EncoreActionsContextValue {
  /**
   * Persist a song.
   *
   * Pass `silentUndo: true` for autosave-driven writes that should not push a per-tick undo entry
   * (e.g. SongPage debounced autosave). When silent, the caller is responsible for pushing a
   * single combined undo at the explicit commit boundary (e.g. on navigate-away).
   */
  saveSong: (song: EncoreSong, options?: { silentUndo?: boolean }) => Promise<void>;
  deleteSong: (id: string) => Promise<void>;
  savePerformance: (p: EncorePerformance, options?: { silentUndo?: boolean }) => Promise<void>;
  deletePerformance: (id: string) => Promise<void>;
  /**
   * Atomic bulk write for songs. All rows are persisted in one Dexie transaction, one undo entry
   * is pushed, and the debounced Drive push is triggered once. Use this for "set practicing on N",
   * "add tag to N", row import flows.
   */
  bulkSaveSongs: (songs: EncoreSong[]) => Promise<void>;
  /** Atomic bulk delete for songs (also removes their performances). */
  bulkDeleteSongs: (ids: string[]) => Promise<void>;
  /** Atomic bulk write for performances. */
  bulkSavePerformances: (performances: EncorePerformance[]) => Promise<void>;
  /** Atomic bulk delete for performances. */
  bulkDeletePerformances: (ids: string[]) => Promise<void>;
  saveRepertoireExtras: (patch: RepertoireSettings) => Promise<void>;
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

export function EncoreActionsProvider({ children }: { children: ReactNode }): ReactElement {
  const { googleAccessToken } = useEncoreAuth();
  const { effectiveDisplayName, repertoireExtras } = useEncoreLibraryExtras();
  const driveUploadFolderOverridesRef = useRef(repertoireExtras.driveUploadFolderOverrides);
  driveUploadFolderOverridesRef.current = repertoireExtras.driveUploadFolderOverrides;
  const { scheduleBackgroundSync } = useEncoreSync();
  const { withBlockingJob } = useEncoreBlockingJobs();
  const { push: pushUndo, isReplayingRef } = useLabsUndo();

  /** Finish a change to the library: send it to Drive soon, and make it one undo step. */
  const commit = useCallback(
    async (write: Promise<LibraryWrite>, options?: { silentUndo?: boolean }) => {
      // Read before the wait: what a running undo saves must not become an undo step of its own.
      const canUndo = !isReplayingRef.current && !options?.silentUndo;
      const { undo, redo } = await write;
      scheduleBackgroundSync();
      if (!canUndo) return;
      const thenSync = (step: () => Promise<void>) => async () => {
        await step();
        scheduleBackgroundSync();
      };
      pushUndo({ undo: thenSync(undo), redo: thenSync(redo) });
    },
    [isReplayingRef, pushUndo, scheduleBackgroundSync],
  );

  const saveSong = useCallback(
    async (song: EncoreSong, options?: { silentUndo?: boolean }) => {
      const previous = await encoreDb.songs.get(song.id);
      const synced = syncSongLegacyMediaIds(song);
      await commit(saveLibraryRows({ songs: [synced] }), options);
      if (googleAccessToken && previous && previous.title !== synced.title) {
        renameSongPerformanceVideoShortcuts(googleAccessToken, synced, driveUploadFolderOverridesRef.current);
      }
    },
    [commit, googleAccessToken],
  );

  const deleteSong = useCallback(
    async (id: string) => {
      if (!(await encoreDb.songs.get(id))) return;
      await commit(deleteLibraryRows({ songIds: [id] }));
    },
    [commit],
  );

  const savePerformance = useCallback(
    async (p: EncorePerformance, options?: { silentUndo?: boolean }) => {
      const toSave = syncPerformanceLegacyVideoFields(normalizeEncorePerformance(p));
      await commit(saveLibraryRows({ performances: [toSave] }), options);
      if (googleAccessToken) {
        syncSavedPerformanceVideoShortcuts({
          accessToken: googleAccessToken,
          performance: toSave,
          driveUploadFolderOverrides: driveUploadFolderOverridesRef.current,
          onUpdated: scheduleBackgroundSync,
        });
      }
    },
    [commit, googleAccessToken, scheduleBackgroundSync],
  );

  const deletePerformance = useCallback(
    async (id: string) => {
      if (!(await encoreDb.performances.get(id))) return;
      await commit(deleteLibraryRows({ performanceIds: [id] }));
    },
    [commit],
  );

  const bulkSaveSongs = useCallback(
    async (songs: EncoreSong[]) => {
      if (songs.length === 0) return;
      await commit(saveLibraryRows({ songs: songs.map((s) => syncSongLegacyMediaIds(s)) }));
    },
    [commit],
  );

  const bulkDeleteSongs = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      await commit(deleteLibraryRows({ songIds: ids }));
    },
    [commit],
  );

  const bulkSavePerformances = useCallback(
    async (performances: EncorePerformance[]) => {
      if (performances.length === 0) return;
      await commit(saveLibraryRows({ performances }));
    },
    [commit],
  );

  const bulkDeletePerformances = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      await commit(deleteLibraryRows({ performanceIds: ids }));
    },
    [commit],
  );

  const saveRepertoireExtras = useCallback(
    (patch: RepertoireSettings) => commit(saveRepertoireSettings(patch)),
    [commit],
  );

  const setOwnerDisplayName = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      await saveRepertoireExtras({ ownerDisplayName: trimmed || undefined });
    },
    [saveRepertoireExtras],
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
    );
  }, [googleAccessToken, withBlockingJob]);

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
