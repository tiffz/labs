/* eslint-disable react-refresh/only-export-components */
/**
 * Composer for the Encore provider stack.
 *
 * Encore used to hang every concern (auth, library, sync, mutations) off a single big context
 * value, so any save would re-render `EncoreMainShell`, `EncoreAccountMenu`, both list screens,
 * and SongPage in lockstep. The provider has been split into four focused sub-contexts:
 *
 *  - {@link EncoreAuthProvider}     — Google + Spotify session
 *  - {@link EncoreLibraryProvider}  — Dexie live queries split into tables vs extras contexts (see {@link useEncoreLibraryTables} / {@link useEncoreLibraryExtras})
 *  - {@link EncoreSyncProvider}     — sync state, open questions, debounced background push
 *  - {@link EncoreActionsProvider}  — saveSong / deleteSong / savePerformance / deletePerformance / publish / reorganize
 *
 * Components that only need one slice should call {@link useEncoreAuth}, {@link useEncoreLibrary},
 * {@link useEncoreSync}, or {@link useEncoreActions} directly. The legacy {@link useEncore}
 * façade is preserved for back-compat — it composes the others but pays the full re-render cost.
 */
import { useMemo, type ReactElement, type ReactNode } from 'react';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import { EncoreBlockingJobProvider } from './EncoreBlockingJobContext';
import { EncoreAuthProvider, useEncoreAuth, type EncoreAuthContextValue } from './EncoreAuthContext';
import { EncoreLibraryProvider, useEncoreLibrary, type EncoreLibraryContextValue } from './EncoreLibraryContext';
import { EncoreSyncProvider } from './EncoreSyncContext';
import { EncoreActionsProvider, type EncoreActionsContextValue } from './EncoreActionsContext';
import { EncoreDriveUploadDedupProvider } from './EncoreDriveUploadDedupContext';
import { EncoreRepertoirePlaylistProvider } from './EncoreRepertoirePlaylistContext';
import { EncoreOriginalsLibraryProvider } from './EncoreOriginalsLibraryContext';
import { EncoreOriginalsActionsProvider } from './EncoreOriginalsActionsContext';
import { EncoreMediaPlaybackProvider } from './EncoreMediaPlaybackContext';
import { useEncoreActions } from './useEncoreActions';

export type { SyncUiState } from './encoreSyncContextStore';
export type { EncoreSongLiveState } from './EncoreLibraryContext';
export { useEncoreAuth } from './EncoreAuthContext';
export {
  useEncoreLibrary,
  useEncoreLibraryExtras,
  useEncoreLibraryTables,
  useEncoreSong,
} from './EncoreLibraryContext';
export { useEncoreSync } from './useEncoreSync';
export { useEncoreActions } from './useEncoreActions';
export {
  EncoreRepertoirePlaylistProvider,
  useEncoreRepertoirePlaylist,
} from './EncoreRepertoirePlaylistContext';
export { useEncoreOriginalsActions } from './EncoreOriginalsActionsContext';
export { useEncoreOriginalsLibrary, useEncoreOriginal } from './EncoreOriginalsLibraryContext';

export function EncoreProvider({ children }: { children: ReactNode }): ReactElement {
  return (
    <LabsUndoProvider>
      <EncoreBlockingJobProvider>
        <EncoreAuthProvider>
          <EncoreLibraryProvider>
            <EncoreOriginalsLibraryProvider>
              <EncoreMediaPlaybackProvider>
                <EncoreSyncProvider>
                  <EncoreOriginalsActionsProvider>
                    <EncoreActionsProvider>
                      <EncoreDriveUploadDedupProvider>
                        <EncoreRepertoirePlaylistProvider>{children}</EncoreRepertoirePlaylistProvider>
                      </EncoreDriveUploadDedupProvider>
                    </EncoreActionsProvider>
                  </EncoreOriginalsActionsProvider>
                </EncoreSyncProvider>
              </EncoreMediaPlaybackProvider>
            </EncoreOriginalsLibraryProvider>
          </EncoreLibraryProvider>
        </EncoreAuthProvider>
      </EncoreBlockingJobProvider>
    </LabsUndoProvider>
  );
}

/**
 * Everything but the sync. New code should call the slice hooks directly so it only re-renders when the
 * slice it cares about changes.
 */
export function useEncore(): EncoreAuthContextValue & EncoreLibraryContextValue & EncoreActionsContextValue {
  const auth = useEncoreAuth();
  const library = useEncoreLibrary();
  const actions = useEncoreActions();
  return useMemo(() => ({ ...auth, ...library, ...actions }), [auth, library, actions]);
}
