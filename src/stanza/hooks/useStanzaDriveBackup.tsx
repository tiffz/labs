/**
 * useStanzaDriveBackup — Drive backup orchestration for the Stanza account menu.
 *
 * Responsibilities (all driven by the shared LabsAccountMenu chrome):
 *   1. Detect a tester-allowlisted Google identity inherited from Encore.
 *   2. Probe the Drive `progress.json` for this app to surface a conflict UI when
 *      the local library disagrees with the remote (see `stanzaDriveConflict`).
 *   3. Run the merge / replace / cancel paths the conflict dialog exposes,
 *      including capturing a local "undo snapshot" before any destructive write
 *      (see ADR 0006).
 *   4. Manage the busy + last-message state the menu renders.
 *
 * Read alongside:
 *   - ADR 0006 (`docs/adr/0006-stanza-drive-backup-merge-and-restore.md`)
 *   - ADR 0007 (Encore-owned practice resources, Stanza secondary client)
 *   - `src/stanza/drive/stanzaDriveEnvelope.ts` (on-disk schema)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DriveHttpError } from '../../shared/drive/driveFetch';
import { useLabsConfirm } from '../../shared/components/useLabsConfirm';
import {
  ensureLabsDrivePortfolioProgressLayout,
  getLabsDriveProgressFileMeta,
  isLabsDrivePortfolioProgressPlaceholder,
  LABS_DRIVE_APP_FOLDER_STANZA,
  readLabsDriveProgressJson,
  writeLabsDriveProgressJson,
} from '../../shared/drive/labsDrivePortfolioLayout';
import { LabsDriveProgressUnreadableError } from '../../shared/drive/createLabsPortfolioDriveBackup';
import { createLabsDriveRowBase } from '../../shared/drive/labsDriveRowBase';
import { labsDriveSyncRunsHere, withLabsDriveSyncLock } from '../../shared/drive/labsDriveSyncLock';
import {
  ensureLabsGoogleAccessTokenForDrive,
} from '../../shared/google/labsGoogleDriveAccess';
import {
  isEmailAllowedLabsDriveBackup,
} from '../../shared/google/labsDriveTesterGate';
import { useLabsEncoreGoogleIdentity } from '../../shared/google/useLabsEncoreGoogleSession';
import type { StanzaSong } from '../db/stanzaDb';
import { STANZA_SONG_MERGED_FIELDS } from '../utils/stanzaSongMergePolicy';
import { stanzaDb } from '../db/stanzaDb';
import { remapStanzaTakesForConsolidation } from '../db/stanzaConsolidateLocalLibrary';
import {
  analyzeStanzaConflict,
  shouldBlockSyncForConflict,
  type StanzaDriveConflictReason,
} from '../drive/stanzaDriveConflict';
import type { LabsPortfolioConflictAnalysis } from '../../shared/drive/labsPortfolioConflictAnalysis';
import type { LabsPortfolioConflictChoice } from '../../shared/google/LabsPortfolioConflictReviewDialog';
import {
  buildStanzaDriveEnvelope,
  stanzaSongsForDrive,
  parseStanzaDriveEnvelope,
  serializeStanzaDriveEnvelope,
  type StanzaDriveEnvelopeV1,
} from '../drive/stanzaDriveEnvelope';
import {
  applyStanzaConflictChoices,
  formatStanzaDriveMergeReport,
  mergeDriveRowsIntoLocalLibrary,
  restoreStanzaSnapshotRows,
  type StanzaDriveMergeReport,
} from '../drive/stanzaDriveMerge';
import {
  buildStanzaPracticeOverlayFromRows,
  mergeStanzaPracticeOverlayIntoRows,
  readStanzaPracticeOverlayFromDrive,
  resolveEncoreAppFolderId,
  writeStanzaPracticeOverlayToDrive,
} from '../drive/stanzaPracticeOverlaySync';
import {
  hydrateStanzaLibraryMainMediaFromDrive,
  syncStanzaLibraryMainMediaToDrive,
} from '../drive/stanzaDriveMainMediaSync';
import {
  hydrateStanzaLibraryStemsFromDrive,
  syncStanzaLibraryStemsToDrive,
} from '../drive/stanzaDriveStemSync';
import {
  patchStanzaDriveSyncMeta,
  readStanzaDriveSyncMeta,
  stanzaDriveFolderUrl,
} from '../drive/stanzaDriveSyncMeta';
import {
  removedDriveSongs,
  removedSongRows,
  restoreStanzaSong,
  stanzaGoneIds,
  STANZA_TOMBSTONES,
} from '../drive/stanzaDriveTombstones';
import {
  findLatestPrePullSnapshot,
  listStanzaDriveUndoSnapshots,
  parseSnapshotEnvelope,
  pushStanzaDriveUndoSnapshot,
  type StanzaDriveUndoSnapshot,
} from '../drive/stanzaDriveUndoSnapshots';
import { countSongsThatWouldGainMarkersFromSnapshot } from '../drive/stanzaDriveMarkerSummary';
import { planStanzaMergePersist } from '../drive/stanzaMergePersistPlan';
import {
  assertLabsDriveWriteAllowed,
  labsDriveAutoPushAllowed,
} from '../../shared/drive/labsDriveSyncGuard';
import {
  LabsDriveRemoteChangedError,
  labsDriveAlreadyHolds,
  labsDriveBaselineAt,
  labsDriveRemoteMovedSinceBaseline,
  runLabsDriveWriteWithReconcile,
  type LabsDriveWriteBaseline,
} from '../../shared/drive/labsDriveWriteBaseline';
import {
  formatLabsDriveSyncError,
  LABS_DRIVE_SYNC_PAUSED_IDLE_MESSAGE,
} from '../../shared/drive/labsDriveSyncMessages';
import { readPersistedNeedsPush, useLabsDrivePortfolioAutoSync } from '../../shared/drive/useLabsDrivePortfolioAutoSync';
import { useLabsPortfolioHistoryRecovery } from '../../shared/drive/useLabsPortfolioHistoryRecovery';
import { labsBlockingJobsActive, useLabsBlockingJobs } from '../../shared/jobs/LabsBlockingJobContext';

export function stanzaGoogleClientConfigured(): boolean {
  return Boolean((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim());
}

/** Row-level conflict review state (ADR 0020). Coarse whole-library dialogs are gone. */
export type StanzaDriveBackupConflictState = {
  driveModifiedTime: string;
  remoteEnvelope: StanzaDriveEnvelopeV1;
  analysis: LabsPortfolioConflictAnalysis;
  etag: string | undefined;
  progressFileId: string;
  /** @deprecated diagnostics only */
  reasons?: StanzaDriveConflictReason[];
};

/** A pulled `progress.json`, with what is needed to settle it against the library. */
type PulledStanzaFile = { json: string; modifiedTime: string | undefined; envelope: StanzaDriveEnvelopeV1 };

const stanzaRowBase = createLabsDriveRowBase({
  appFolderName: LABS_DRIVE_APP_FOLDER_STANZA,
  lists: ['songs'],
  fieldCount: STANZA_SONG_MERGED_FIELDS.length,
  newestWins: { metronomeSongCalibration: 'value', metronomeBySegmentId: 'map' },
  lastSyncedAt: () => readStanzaDriveSyncMeta().lastCloudModifiedTime,
  deviceFields: ['stems', 'driveSourceFileId', 'driveMainMediaBytesFingerprint', 'localMediaFingerprint'],
});

/** Leave a difference only where this device and Drive both changed a field since they last agreed. */
function settleStanzaSongs(localRows: StanzaSong[], { json, modifiedTime, envelope }: PulledStanzaFile) {
  const { local, remote } = stanzaRowBase.settle({
    json,
    modifiedTime,
    local: { songs: localRows },
    saved: { songs: stanzaSongsForDrive(localRows) },
    remote: envelope,
  });
  return { localRows: local.songs, remoteSongs: remote.songs };
}

/** Set while a merge writes songs: those writes are no edits, so they start no push. */
let stanzaDriveMergeWriting = false;

/** Fields that a download, a thumbnail or an analysis writes on this device. None of it is an edit. */
const DEVICE_ONLY_SONG_FIELDS = new Set([
  'localAudioBlob',
  'localVideoThumbnailBlob',
  'localMediaFingerprint',
  'driveMainMediaBytesFingerprint',
  'analysisCache',
]);

/** Dexie names every list as changed on a `put`, so compare the values. */
function isStanzaSongEdit(changes: Record<string, unknown>, before: StanzaSong): boolean {
  return Object.entries(changes).some(
    ([field, value]) =>
      !DEVICE_ONLY_SONG_FIELDS.has(field) &&
      JSON.stringify(value) !== JSON.stringify(before[field as keyof StanzaSong]),
  );
}

/**
 * True when Drive has the same songs, none older than ours, and no edit waits.
 *
 * For the first pull, before this device knows what it last shared with Drive: the merge may then
 * keep our copy of a field, and sending that would put an old value over another device's edit.
 */
function stanzaHasNothingToSend(local: StanzaDriveEnvelopeV1, remote: StanzaDriveEnvelopeV1): boolean {
  const remoteClock = new Map(remote.songs.map((song) => [song.id, song.updatedAt]));
  return (
    local.songs.length === remote.songs.length &&
    // Removals and songs brought back.
    labsDriveAlreadyHolds(JSON.stringify(remote), JSON.stringify({ ...local, songs: remote.songs })) &&
    local.songs.every((song) => song.updatedAt <= (remoteClock.get(song.id) ?? -Infinity)) &&
    !readPersistedNeedsPush(LABS_DRIVE_APP_FOLDER_STANZA)
  );
}

/**
 * True when all this device has over Drive is songs that Drive lists as removed. It keeps them by
 * design (ADR 0006) but must not send them: the device that removed them would answer, and so on.
 */
function stanzaOnlyHoldsRemovedSongs(local: StanzaDriveEnvelopeV1, remote: StanzaDriveEnvelopeV1): boolean {
  const onDrive = new Set(remote.songs.map((song) => song.id));
  const removedKeys = new Set([
    ...(remote.deletedLocalSongIds ?? []).map((t) => t.songId),
    ...(remote.deletedYoutubeVideoIds ?? []).map((t) => t.videoId),
    ...(remote.deletedDriveSourceFileIds ?? []).map((t) => t.fileId),
  ]);
  const keysOf = (song: StanzaDriveEnvelopeV1['songs'][number]) => [song.id, song.ytId, song.driveSourceFileId];
  const held = local.songs.filter((s) => !onDrive.has(s.id) && keysOf(s).some((key) => key && removedKeys.has(key)));
  if (held.length === 0) return false;
  const heldKeys = new Set(held.flatMap(keysOf));
  // The merge forgets the removal of a song it keeps. Any other difference is news for Drive, such as
  // an undo here that is newer than the removal.
  const sameRemovals = STANZA_TOMBSTONES.every((store) => {
    const here = new Set(store.readEnvelope(local).map((t) => JSON.stringify(t)));
    const onlyOnDrive = store.readEnvelope(remote).filter((t) => !here.delete(JSON.stringify(t)));
    return here.size === 0 && onlyOnDrive.every((t) => Object.values(t).some((value) => heldKeys.has(value)));
  });
  const rest = local.songs.filter((song) => !held.includes(song));
  return sameRemovals && labsDriveAlreadyHolds(JSON.stringify(remote), JSON.stringify({ ...remote, songs: rest }));
}

/**
 * Write a merge result back, without destroying work done while the merge was running.
 *
 * `basedOn` is the library snapshot the merge actually read. It is required, because the sweep
 * below cannot otherwise tell a row the merge deliberately dropped from one that did not exist
 * when the merge started — and the pull holds that gap open for a long time (it writes a full
 * pre-merge undo snapshot, blobs and all, in between). Opening `/stanza/?v=<id>` mints a row
 * during exactly that gap. Policy and the failing cases: `../drive/stanzaMergePersistPlan.ts`.
 */
async function persistMergedSongs(
  nextRows: StanzaSong[],
  basedOn: readonly StanzaSong[],
): Promise<void> {
  await stanzaDb.transaction('rw', stanzaDb.songs, async () => {
    const live = await stanzaDb.songs.toArray();
    const plan = planStanzaMergePersist({ live, nextRows, basedOn });
    // Only now: before the transaction starts, another edit may still write.
    stanzaDriveMergeWriting = true;
    try {
      for (const id of plan.deleteIds) {
        await stanzaDb.songs.delete(id);
      }
      for (const r of plan.puts) {
        await stanzaDb.songs.put(r);
      }
    } finally {
      stanzaDriveMergeWriting = false;
    }
  });
}

/**
 * Perform a non-destructive merge of `remoteEnvelope.songs` into the local library and update
 * sync meta. Used by both the manual "Merge then upload" path and the silent auto-pull path.
 * Returns the merge report for messaging.
 *
 * After persisting, any `remappedIds` produced by `consolidateStanzaSongDuplicates` (called
 * inside `mergeDriveRowsIntoLocalLibrary`) are forwarded to `remapStanzaTakesForConsolidation`
 * so practice takes don't dangle on rows that were just collapsed.
 *
 * **Deletion tombstones** (ADR 0006):
 *   - Remote tombstones from `remoteEnvelope.deletedDriveSourceFileIds` are unioned into the
 *     local store **before** the merge runs, so a deletion that originated on another device
 *     suppresses re-adding the corresponding remote row on this device.
 *   - The merged tombstone set is passed into `mergeDriveRowsIntoLocalLibrary`. Stale entries
 *     (where a local row still has that `driveSourceFileId`) are cleared from the local store
 *     so subsequent pushes don't re-broadcast a reversed deletion.
 */
async function snapshotLocalLibraryBeforeMerge(
  trigger: Parameters<typeof pushStanzaDriveUndoSnapshot>[1],
): Promise<void> {
  try {
    const envelope = await buildStanzaDriveEnvelope();
    await pushStanzaDriveUndoSnapshot(envelope, trigger);
  } catch (e) {
    // Quota / private mode — merge still proceeds, but silently losing the
    // undo safety net is worth a visible warning.
    console.warn('[drive-backup] stanza: pre-sync undo snapshot failed', e);
  }
}

async function tryHydrateLibraryFromDrive(opts?: {
  interactive?: boolean;
  accessToken?: string;
  /** When true, rely on per-song lazy hydrate on open (avoids OOM during merge+upload). */
  skip?: boolean;
}): Promise<{ mainMediaSongs: number; stemSongs: number }> {
  if (opts?.skip) return { mainMediaSongs: 0, stemSongs: 0 };
  try {
    const token =
      opts?.accessToken ??
      (await ensureLabsGoogleAccessTokenForDrive({ interactive: opts?.interactive !== false }));
    const mainMediaSongs = await hydrateStanzaLibraryMainMediaFromDrive(token);
    const stemSongs = await hydrateStanzaLibraryStemsFromDrive(token);
    return { mainMediaSongs, stemSongs };
  } catch (e) {
    // Per-song lazy hydrate covers the gap on open; still worth a trace.
    console.warn('[drive-backup] stanza: bulk media hydrate failed', e);
    return { mainMediaSongs: 0, stemSongs: 0 };
  }
}

async function mergeRemoteEnvelopeIntoLocal(
  pulled: PulledStanzaFile,
  opts?: { accessToken?: string; hydrateInteractive?: boolean; skipBulkHydrate?: boolean },
): Promise<{
  added: number;
  updatedFromRemote: number;
  keptLocal: number;
  collapsedDupes: number;
  skippedTombstoned: number;
  markersRecoveredFromLocal: number;
  report: StanzaDriveMergeReport;
}> {
  const remoteEnvelope = pulled.envelope;
  const localRows = await stanzaDb.songs.toArray();
  const settled = settleStanzaSongs(localRows, pulled);
  const { nextRows, remappedIds, report, staleTombstoneFileIds, staleLocalSongTombstoneIds } =
    mergeDriveRowsIntoLocalLibrary(settled.localRows, settled.remoteSongs, stanzaGoneIds(remoteEnvelope));
  await stanzaRowBase.whileMerging(() => persistMergedSongs(nextRows, localRows));
  stanzaRowBase.pulled(pulled.json, pulled.modifiedTime, { songs: stanzaSongsForDrive(nextRows) });
  await remapStanzaTakesForConsolidation(remappedIds);
  removedDriveSongs.forget(staleTombstoneFileIds);
  removedSongRows.forget(staleLocalSongTombstoneIds);
  await tryHydrateLibraryFromDrive({
    accessToken: opts?.accessToken,
    interactive: opts?.hydrateInteractive,
    skip: opts?.skipBulkHydrate,
  });
  if (opts?.accessToken) {
    const encoreRootId = await resolveEncoreAppFolderId(opts.accessToken);
    if (encoreRootId) {
      const overlay = await readStanzaPracticeOverlayFromDrive(opts.accessToken, encoreRootId);
      if (overlay) {
        // Skip what `progress.json` just brought: merged again here, without the base, it would put the
        // other device's old mix and tempo over an edit made on this one.
        const brought = buildStanzaPracticeOverlayFromRows(remoteEnvelope.songs as StanzaSong[]).entries;
        overlay.entries = Object.fromEntries(
          Object.entries(overlay.entries).filter(([key, entry]) => entry.updatedAt > (brought[key]?.updatedAt ?? -1)),
        );
        const overlayRows = await stanzaDb.songs.toArray();
        const mergedOverlay = mergeStanzaPracticeOverlayIntoRows(overlayRows, overlay);
        await persistMergedSongs(mergedOverlay, overlayRows);
      }
    }
  }
  return {
    added: report.addedFromRemote,
    updatedFromRemote: report.mergedPreferRemote,
    keptLocal: report.keptLocalOnly + report.mergedPreferLocal,
    collapsedDupes: report.collapsedByContentKey,
    skippedTombstoned: report.skippedTombstoned,
    markersRecoveredFromLocal: report.markersRecoveredFromLocal,
    report,
  };
}

export function useStanzaDriveBackup() {
  const identity = useLabsEncoreGoogleIdentity();
  const { withBlockingJob } = useLabsBlockingJobs();
  const { confirm: confirmRestoreSnapshot, dialog: confirmRestoreSnapshotDialog } = useLabsConfirm();
  const [testerOk, setTesterOk] = useState(false);
  const [testerResolved, setTesterResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<StanzaDriveBackupConflictState | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [undoSnapshots, setUndoSnapshots] = useState<StanzaDriveUndoSnapshot[]>([]);
  const [syncMetaTick, setSyncMetaTick] = useState(0);
  /**
   * `progress.json` we last pulled in this session — kept in memory so the Restore dialog can
   * show "Latest from Drive" even when the local snapshot store is empty (e.g. a brand-new
   * device that hasn't backed up yet). Refreshed on every successful auto-pull / explicit pull.
   */
  const [latestRemoteEnvelope, setLatestRemoteEnvelope] = useState<StanzaDriveEnvelopeV1 | null>(null);
  /**
   * Auto-push state. We treat any successful push or pull as "session-bound", so we don't try
   * to write back to Drive until we've at least seen the remote once and merged it (otherwise
   * a fresh device with empty IndexedDB would happily overwrite Drive on the first edit).
   */
  const refreshUndoSnapshots = useCallback(async () => {
    const rows = await listStanzaDriveUndoSnapshots();
    setUndoSnapshots(rows);
  }, []);

  useEffect(() => {
    void refreshUndoSnapshots();
  }, [refreshUndoSnapshots, syncMetaTick]);

  /** True after a successful session pull — gates debounced auto-push with manual backup. */
  const sessionPullSucceededRef = useRef(false);
  const manualBackupSucceededRef = useRef(false);
  const pullFromDriveAndMergeRef = useRef<(opts?: { silent?: boolean }) => Promise<unknown>>(async () => undefined);
  /**
   * Library rows the in-flight merge was computed from. Set in `mergePayload`, read in
   * `onMergePayload` — the harness runs them as separate steps, and the persist step must not
   * delete rows that appeared in between (see `persistMergedSongs`).
   */
  const lastMergeBasisRef = useRef<readonly StanzaSong[] | null>(null);
  /** The Drive version local state includes; a write over any other version pulls first. */
  const writeBaselineRef = useRef<LabsDriveWriteBaseline>(null);
  /**
   * What Drive holds as of `writeBaselineRef`, as this device would write it; null when unknown,
   * and the next push then writes.
   */
  const baselineJsonRef = useRef<string | null>(null);
  const [syncPaused, setSyncPaused] = useState(false);
  /**
   * A pull found songs that need the person's choice, and no pull has merged since. Pushes wait,
   * also after "Decide later": a push would only pull again and reopen the dialog.
   */
  const questionWaitsRef = useRef(false);
  /** The file the open question is about. */
  const questionPullRef = useRef<PulledStanzaFile | null>(null);

  const allowAutoPush = useCallback(
    () => labsDriveAutoPushAllowed(sessionPullSucceededRef.current, manualBackupSucceededRef.current),
    [],
  );

  const markPullSucceeded = useCallback(() => {
    sessionPullSucceededRef.current = true;
    questionWaitsRef.current = false;
    setSyncPaused(false);
  }, []);

  const markManualBackupSucceeded = useCallback(() => {
    manualBackupSucceededRef.current = true;
    setSyncPaused(false);
  }, []);

  const formatMergeUserMessage = useCallback((report: StanzaDriveMergeReport, intro: string) => {
    let msg = `${intro}${formatStanzaDriveMergeReport(report)}).`;
    if (report.markersRecoveredFromLocal > 0) {
      msg += ` Kept your section markers for ${report.markersRecoveredFromLocal} song${report.markersRecoveredFromLocal === 1 ? '' : 's'}.`;
    }
    return msg;
  }, []);

  useEffect(() => {
    if (!identity?.email) {
      setTesterOk(false);
      setTesterResolved(true);
      return;
    }
    setTesterResolved(false);
    let cancelled = false;
    void isEmailAllowedLabsDriveBackup(identity.email).then((ok) => {
      if (!cancelled) {
        setTesterOk(ok);
        setTesterResolved(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [identity?.email]);

  const flushDriveWrite = useCallback(async (opts?: { silent?: boolean }) => {
    // Same choke point as the portfolio factory: no write before this session has pulled,
    // so a fresh device cannot push its empty library over Drive (ADR 0020). Stanza has
    // no confirmed-replace path, so there is no token to pass.
    assertLabsDriveWriteAllowed({
      appFolderName: LABS_DRIVE_APP_FOLDER_STANZA,
      autoPushAllowed: allowAutoPush(),
      intentionalReplace: false,
    });
    return withLabsDriveSyncLock(LABS_DRIVE_APP_FOLDER_STANZA, async () => {
    const token = await ensureLabsGoogleAccessTokenForDrive({ interactive: !opts?.silent });
    const refs = await ensureLabsDrivePortfolioProgressLayout(token, LABS_DRIVE_APP_FOLDER_STANZA);
    const writeOnce = async () => {
      const metaBefore = await getLabsDriveProgressFileMeta(token, refs.progressFileId);
      // Write only over the version local already includes (red-team #10).
      if (labsDriveRemoteMovedSinceBaseline(writeBaselineRef.current, metaBefore)) {
        throw new LabsDriveRemoteChangedError(LABS_DRIVE_APP_FOLDER_STANZA);
      }
      await syncStanzaLibraryMainMediaToDrive(token, refs.appFolderId);
      await syncStanzaLibraryStemsToDrive(token, refs.appFolderId);
      const envelope = await buildStanzaDriveEnvelope();
      const body = serializeStanzaDriveEnvelope(envelope);
      if (opts?.silent && labsDriveAlreadyHolds(baselineJsonRef.current, body)) return;
      // If-Match pins the write to the version just checked.
      const written = await writeLabsDriveProgressJson(
        token,
        refs.progressFileId,
        stanzaRowBase.beforeWrite(body),
        metaBefore.etag,
      );
      stanzaRowBase.written(written.modifiedTime);
      // The PATCH response names the version this device wrote. Record it at once: a page that closes
      // first would ask about its own save. A later metadata read could already be another device's.
      writeBaselineRef.current = labsDriveBaselineAt(written.modifiedTime);
      baselineJsonRef.current = null;
      patchStanzaDriveSyncMeta({
        lastCloudModifiedTime: written.modifiedTime,
        lastBackupExportedAt: envelope.exportedAt,
        driveAppFolderId: refs.appFolderId,
        driveProgressFileId: refs.progressFileId,
        lastAutoPushAt: Date.now(),
      });
      const encoreRootId = await resolveEncoreAppFolderId(token);
      if (encoreRootId) {
        const rows = await stanzaDb.songs.toArray();
        const overlay = buildStanzaPracticeOverlayFromRows(rows);
        await writeStanzaPracticeOverlayToDrive(token, encoreRootId, overlay);
      }
      // Last, so a push that failed above runs again in full.
      baselineJsonRef.current = body;
      setSyncMetaTick((n) => n + 1);
      setLatestRemoteEnvelope(envelope);
      if (!opts?.silent) {
        setMessage('Saved to Drive.');
      }
    };
    await runLabsDriveWriteWithReconcile({
      appFolderName: LABS_DRIVE_APP_FOLDER_STANZA,
      writeOnce,
      reconcile: async () => {
        const pulled = await pullFromDriveAndMergeRef.current({ silent: true });
        // The pull returns `{ conflictPrompt }` when it stopped for a choice instead of merging.
        return !(pulled && typeof pulled === 'object' && 'conflictPrompt' in pulled);
      },
    });
    });
  }, [allowAutoPush]);

  /**
   * Pull the remote envelope and merge it into the local library, non-destructively. Used by:
   *   - The auto-pull effect on app open / when the user signs in.
   *   - The Restore dialog's "Latest from Drive" entry (re-runs the pull explicitly).
   *
   * `silent` skips the chrome message and the busy spinner — the auto-pull path uses it so
   * a typical session start doesn't spawn a "merged 0 songs" toast every time.
   */
  const pullFromDriveAndMerge = useCallback(
    async (opts?: { silent?: boolean }) =>
      withLabsDriveSyncLock(LABS_DRIVE_APP_FOLDER_STANZA, async () => {
      // See `flushDriveWrite` for the `silent` ↔ `interactive` mapping (ADR 0011).
      const token = await ensureLabsGoogleAccessTokenForDrive({ interactive: !opts?.silent });
      const refs = await ensureLabsDrivePortfolioProgressLayout(token, LABS_DRIVE_APP_FOLDER_STANZA);
      const meta = await getLabsDriveProgressFileMeta(token, refs.progressFileId);
      let remoteEnvelope: StanzaDriveEnvelopeV1 | null = null;
      // Read/parse failures must NOT degrade to "empty cloud" — that unlocks
      // auto-push and overwrites the Drive copy (ADR 0020).
      const json = await readLabsDriveProgressJson(token, refs.progressFileId);
      if (!isLabsDrivePortfolioProgressPlaceholder(json)) {
        try {
          remoteEnvelope = parseStanzaDriveEnvelope(json);
        } catch (cause) {
          throw new LabsDriveProgressUnreadableError(LABS_DRIVE_APP_FOLDER_STANZA, cause);
        }
      }
      const syncMetaBefore = readStanzaDriveSyncMeta();
      const localRows = await stanzaDb.songs.toArray();
      const pulled = remoteEnvelope && { json, modifiedTime: meta.modifiedTime, envelope: remoteEnvelope };
      if (remoteEnvelope && pulled) {
        const analysis = analyzeStanzaConflict({
          syncMeta: syncMetaBefore,
          ...settleStanzaSongs(localRows, pulled),
        });
        if (shouldBlockSyncForConflict(analysis)) {
          questionWaitsRef.current = true;
          questionPullRef.current = pulled;
          setLatestRemoteEnvelope(remoteEnvelope);
          setConflict({
            driveModifiedTime: meta.modifiedTime ?? '',
            remoteEnvelope,
            analysis,
            etag: meta.etag,
            progressFileId: refs.progressFileId,
          });
          if (opts?.silent) {
            const n = analysis.needsReview.length;
            setMessage(
              `Drive has changes that need a choice (${n} item${n === 1 ? '' : 's'}). Open your account menu to resolve.`,
            );
          }
          return { conflictPrompt: true as const };
        }
      }
      const recordSeen = () => {
        patchStanzaDriveSyncMeta({
          driveAppFolderId: refs.appFolderId,
          driveProgressFileId: refs.progressFileId,
          lastCloudModifiedTime: meta.modifiedTime,
          // Mark the local "last seen export" so subsequent auto-pushes don't trigger the
          // first-device conflict UI; we've now seen what's there.
          lastBackupExportedAt: remoteEnvelope?.exportedAt,
          lastAutoPullAt: Date.now(),
        });
        setSyncMetaTick((n) => n + 1);
      };
      // `meta` was read before the content, so if Drive moved in between, this baseline is
      // older than what merged and the next write pulls again. Never the reverse.
      const pulledBaseline: LabsDriveWriteBaseline = { modifiedTime: meta.modifiedTime };
      if (!remoteEnvelope || !pulled) {
        recordSeen();
        writeBaselineRef.current = pulledBaseline;
        baselineJsonRef.current = null;
        markPullSucceeded();
        if (!opts?.silent) setMessage('No Stanza backup on Drive yet.');
        return { added: 0, updatedFromRemote: 0, keptLocal: 0, collapsedDupes: 0 };
      }
      setLatestRemoteEnvelope(remoteEnvelope);
      await snapshotLocalLibraryBeforeMerge('pre-pull');
      const agreedBefore = stanzaRowBase.knows(json, meta.modifiedTime);
      const result = await mergeRemoteEnvelopeIntoLocal(pulled, {
        accessToken: token,
        hydrateInteractive: !opts?.silent,
      });
      recordSeen();
      writeBaselineRef.current = pulledBaseline;
      const localEnvelope = await buildStanzaDriveEnvelope();
      baselineJsonRef.current =
        stanzaOnlyHoldsRemovedSongs(localEnvelope, remoteEnvelope) ||
        (!agreedBefore && result.collapsedDupes === 0 && stanzaHasNothingToSend(localEnvelope, remoteEnvelope))
          ? serializeStanzaDriveEnvelope(localEnvelope)
          : json;
      markPullSucceeded();
      setSyncMetaTick((n) => n + 1);
      if (!opts?.silent) {
        const parts = [];
        if (result.added > 0) parts.push(`pulled ${result.added}`);
        if (result.updatedFromRemote > 0) parts.push(`updated ${result.updatedFromRemote}`);
        if (result.keptLocal > 0) parts.push(`kept ${result.keptLocal} local`);
        if (result.collapsedDupes > 0) {
          parts.push(`collapsed ${result.collapsedDupes} duplicate${result.collapsedDupes === 1 ? '' : 's'}`);
        }
        let msg =
          parts.length > 0 ? `Synced from Drive (${parts.join(', ')}).` : 'Already in sync with Drive.';
        if (result.markersRecoveredFromLocal > 0) {
          msg += ` Kept your section markers for ${result.markersRecoveredFromLocal} song${result.markersRecoveredFromLocal === 1 ? '' : 's'}.`;
        }
        setMessage(msg);
      }
      return result;
      }),
    [markPullSucceeded],
  );
  pullFromDriveAndMergeRef.current = pullFromDriveAndMerge;

  const handleAutoPullError = useCallback((msg: string) => {
    setMessage(msg);
    setSyncPaused(true);
  }, []);

  const handleAutoPushError = useCallback((msg: string) => {
    setMessage(msg);
  }, []);

  const { scheduleAutoPush, resumeAutoPush } = useLabsDrivePortfolioAutoSync({
    enabled: testerResolved && testerOk,
    persistKey: LABS_DRIVE_APP_FOLDER_STANZA,
    allowAutoPush: () => allowAutoPush() && !questionWaitsRef.current,
    pullFromDriveAndMerge,
    flushDriveWrite,
    isMergeInProgress: () => labsDriveSyncRunsHere(LABS_DRIVE_APP_FOLDER_STANZA) || labsBlockingJobsActive(),
    onAutoPullError: handleAutoPullError,
    onAutoSyncRecovered: (error) => setMessage((shown) => (shown === error ? null : shown)),
    onAutoPushError: handleAutoPushError,
    subscribeLocalChanges: (onChange) => {
      const dexieListener = () => {
        if (!stanzaDriveMergeWriting) onChange();
      };
      const updateListener = (changes: object, _id: string, before: StanzaSong) => {
        if (isStanzaSongEdit(changes as Record<string, unknown>, before)) dexieListener();
      };
      stanzaDb.songs.hook('creating', dexieListener);
      stanzaDb.songs.hook('updating', updateListener);
      stanzaDb.songs.hook('deleting', dexieListener);
      return () => {
        stanzaDb.songs.hook('creating').unsubscribe(dexieListener);
        stanzaDb.songs.hook('updating').unsubscribe(updateListener);
        stanzaDb.songs.hook('deleting').unsubscribe(dexieListener);
      };
    },
  });

  const onSignIn = useCallback(async () => {
    setMessage(null);
    setBusy(true);
    try {
      await ensureLabsGoogleAccessTokenForDrive({ interactive: true });
      await pullFromDriveAndMerge({ silent: false });
      resumeAutoPush();
    } catch (e) {
      const msg =
        e instanceof DriveHttpError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Google sign-in did not finish.';
      setMessage(msg);
    } finally {
      setBusy(false);
    }
  }, [pullFromDriveAndMerge, resumeAutoPush]);

  const onBackup = useCallback(async () => {
    setMessage(null);
    setBusy(true);
    try {
      await withBlockingJob('Backing up to Google Drive…', async () => {
        await ensureLabsGoogleAccessTokenForDrive({ interactive: true });
        const localEnvelope = await buildStanzaDriveEnvelope();
        await pushStanzaDriveUndoSnapshot(localEnvelope, 'manual-backup');
        setSyncMetaTick((n) => n + 1);
        const pullResult = await pullFromDriveAndMerge({ silent: true });
        if (pullResult && typeof pullResult === 'object' && 'conflictPrompt' in pullResult) {
          return;
        }
        await flushDriveWrite();
        markManualBackupSucceeded();
      });
    } catch (e) {
      const msg =
        e instanceof DriveHttpError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Backup failed.';
      setMessage(msg);
    } finally {
      setBusy(false);
    }
  }, [flushDriveWrite, markManualBackupSucceeded, pullFromDriveAndMerge, withBlockingJob]);

  const cancelConflict = useCallback(() => {
    setConflict(null);
  }, []);

  /** Apply per-row choices from {@link LabsPortfolioConflictReviewDialog} (ADR 0020). */
  const resolveConflictWithChoices = useCallback(
    async (choices: Map<string, LabsPortfolioConflictChoice>) => {
      if (!conflict) return;
      setBusy(true);
    try {
        await withBlockingJob('Applying sync choices…', async () => {
          await snapshotLocalLibraryBeforeMerge('pre-merge');
          const localRows = await stanzaDb.songs.toArray();
          const bySongId = new Map<string, LabsPortfolioConflictChoice>();
          for (const [key, choice] of choices) {
            const id = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
            bySongId.set(id, choice);
          }
          const asked = questionPullRef.current?.envelope === conflict.remoteEnvelope ? questionPullRef.current : null;
          const { nextRows, remappedIds, report } = applyStanzaConflictChoices({
            ...(asked ? settleStanzaSongs(localRows, asked) : { localRows, remoteSongs: conflict.remoteEnvelope.songs }),
            choices: bySongId,
            // Same tombstones the auto-pull merge honours; omitting them resurrected deleted songs.
            ...stanzaGoneIds(conflict.remoteEnvelope),
          });
          await stanzaRowBase.whileMerging(() => persistMergedSongs(nextRows, localRows));
          if (asked) {
            stanzaRowBase.pulled(asked.json, asked.modifiedTime, { songs: stanzaSongsForDrive(nextRows) }, new Set(bySongId.keys()));
          }
          await remapStanzaTakesForConsolidation(remappedIds);
          patchStanzaDriveSyncMeta({
            lastCloudModifiedTime: conflict.driveModifiedTime,
            lastBackupExportedAt: conflict.remoteEnvelope.exportedAt,
            lastAutoPullAt: Date.now(),
          });
          // Local now includes the version this dialog showed, and only that one: a pull
          // during the resolve may have found a newer conflict. If Drive moved since, the
          // flush below pulls first.
          writeBaselineRef.current = labsDriveBaselineAt(conflict.driveModifiedTime);
          baselineJsonRef.current = null;
          markPullSucceeded();
          setLatestRemoteEnvelope(conflict.remoteEnvelope);
          setMessage(`${formatMergeUserMessage(report, 'Merged library (')}, then saved to Drive.`);
          setSyncMetaTick((n) => n + 1);
          setConflict(null);
          // If the flush below fails, the merged library still has to reach Drive.
          scheduleAutoPush();
          await flushDriveWrite();
          markManualBackupSucceeded();
        });
      } catch (e) {
        const msg =
          e instanceof DriveHttpError
            ? e.message
            : e instanceof Error
              ? e.message
              : 'Merge or backup failed.';
        setMessage(msg);
      } finally {
        setBusy(false);
      }
      resumeAutoPush();
    },
    [
      conflict,
      flushDriveWrite,
      formatMergeUserMessage,
      markManualBackupSucceeded,
      markPullSucceeded,
      resumeAutoPush,
      scheduleAutoPush,
      withBlockingJob,
    ],
  );

  const openRestorePicker = useCallback(() => {
    setRestoreOpen(true);
  }, []);

  const closeRestorePicker = useCallback(() => {
    setRestoreOpen(false);
  }, []);

  const applyUndoSnapshot = useCallback(
    async (snap: StanzaDriveUndoSnapshot) => {
      setBusy(true);
      try {
        const env = parseSnapshotEnvelope(snap);
        const localRows = await stanzaDb.songs.toArray();
        const gainCount = countSongsThatWouldGainMarkersFromSnapshot(localRows, env.songs);
        if (gainCount > 0) {
          const ok = await confirmRestoreSnapshot({
            title: 'Restore this snapshot?',
            message: `This will bring back sections for ${gainCount} song${gainCount === 1 ? '' : 's'}.`,
            confirmLabel: 'Restore',
            destructive: false,
          });
          if (!ok) return;
        }
        await snapshotLocalLibraryBeforeMerge('pre-restore');
        // Snapshot restore is the user's explicit "go back to that state" intent — we do NOT
        // pass tombstones to the merge here, so previously-removed rows in the snapshot come
        // back, and `restoreStanzaSong` keeps them back on the next sync.
        const { nextRows, remappedIds, report } = restoreStanzaSnapshotRows(localRows, env.songs);
        await persistMergedSongs(nextRows, localRows);
        scheduleAutoPush();
        await remapStanzaTakesForConsolidation(remappedIds);
        env.songs.forEach(restoreStanzaSong);
        const token = await ensureLabsGoogleAccessTokenForDrive({ interactive: true });
        await tryHydrateLibraryFromDrive({
          accessToken: token,
          interactive: true,
          skip: true,
        });
        setRestoreOpen(false);
        setSyncMetaTick((n) => n + 1);
        setMessage(() => {
          let msg = `Restored snapshot from ${snap.label}. ${formatStanzaDriveMergeReport(report)}`;
          if (report.markersRecoveredFromLocal > 0) {
            msg += ` Kept your section markers for ${report.markersRecoveredFromLocal} song${report.markersRecoveredFromLocal === 1 ? '' : 's'}.`;
          }
          return msg;
        });
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Restore failed.');
      } finally {
        setBusy(false);
      }
    },
    [confirmRestoreSnapshot, scheduleAutoPush],
  );

  const restoreLatestPrePullSnapshot = useCallback(async () => {
    setBusy(true);
    try {
      const snap = await findLatestPrePullSnapshot();
      if (!snap) {
        setMessage('No undo-last-sync snapshot found yet. Snapshots are saved before each Drive sync.');
        return;
      }
      await applyUndoSnapshot(snap);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Undo last sync failed.');
    } finally {
      setBusy(false);
    }
  }, [applyUndoSnapshot]);

  /** Re-merge the latest envelope we already pulled from Drive in this session. */
  const restoreLatestFromDrive = useCallback(async () => {
    setBusy(true);
    try {
      await pullFromDriveAndMerge({ silent: false });
      resumeAutoPush();
      setRestoreOpen(false);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Restore from Drive failed.');
    } finally {
      setBusy(false);
    }
  }, [pullFromDriveAndMerge, resumeAutoPush]);

  const retryPullFromDrive = useCallback(async () => {
    setMessage(null);
    setBusy(true);
    try {
      await pullFromDriveAndMerge({ silent: false });
      resumeAutoPush();
    } catch (e) {
      setMessage(formatLabsDriveSyncError(e, 'pull'));
      setSyncPaused(true);
    } finally {
      setBusy(false);
    }
  }, [pullFromDriveAndMerge, resumeAutoPush]);

  // Re-read sync meta on every meaningful change so consumers see fresh `lastCloudModifiedTime`
  // / `lastAutoPullAt` without re-rendering for unrelated reasons.
  const lastMeta = useMemo(() => {
    void syncMetaTick;
    return readStanzaDriveSyncMeta();
  }, [syncMetaTick]);

  const historyRecovery = useLabsPortfolioHistoryRecovery<StanzaDriveEnvelopeV1, StanzaSong[]>({
    entityNoun: 'song',
    appFolderName: LABS_DRIVE_APP_FOLDER_STANZA,
    ensureAccess: ({ interactive }) => ensureLabsGoogleAccessTokenForDrive({ interactive }),
    parseEnvelope: parseStanzaDriveEnvelope,
    envelopeToPayload: (envelope) => envelope.songs as StanzaSong[],
    readLocalPayload: async () => stanzaDb.songs.toArray(),
    listEntityIds: (songs) => songs.map((s) => s.id),
    getEntityLabel: (id, songs) => songs.find((s) => s.id === id)?.title,
    payloadWithEntity: (source, id) => {
      const song = source.find((s) => s.id === id);
      return song ? [song] : null;
    },
    mergePayload: async (local, remote) => {
      // The harness runs `mergePayload` and `onMergePayload` as separate steps and writes a
      // pre-merge undo snapshot in between. `onMergePayload` needs the rows this merge was
      // computed from to know which rows it is entitled to delete, so hand them across.
      lastMergeBasisRef.current = local;
      const { nextRows, remappedIds } = restoreStanzaSnapshotRows(local, remote);
      remote.forEach(restoreStanzaSong);
      await remapStanzaTakesForConsolidation(remappedIds);
      return nextRows;
    },
    onMergePayload: async (songs) => {
      await persistMergedSongs(songs, lastMergeBasisRef.current ?? songs);
      await tryHydrateLibraryFromDrive({ interactive: true });
    },
    snapshotBeforeMerge: (trigger) =>
      snapshotLocalLibraryBeforeMerge(trigger as Parameters<typeof pushStanzaDriveUndoSnapshot>[1]),
    flushDriveWrite,
  });

  return {
    identity,
    testerOk,
    testerResolved,
    busy,
    message: syncPaused && !message ? LABS_DRIVE_SYNC_PAUSED_IDLE_MESSAGE : message,
    dismissMessage: () => setMessage(null),
    syncPaused,
    retryPullFromDrive,
    onBackup,
    onSignIn,
    lastMeta,
    driveFolderUrl: stanzaDriveFolderUrl(lastMeta.driveAppFolderId),
    conflict,
    cancelConflict,
    resolveConflictWithChoices,
    restoreOpen,
    openRestorePicker,
    closeRestorePicker,
    undoSnapshots,
    applyUndoSnapshot,
    restoreLatestPrePullSnapshot,
    confirmRestoreSnapshotDialog,
    canUndoLastSync: undoSnapshots.some((s) => s.trigger === 'pre-pull'),
    /**
     * True when the device has a Drive backup we can restore from (snapshot or fresh pull).
     * Drives the Restore button's disabled state.
     */
    canRestore:
      testerOk &&
      (latestRemoteEnvelope != null ||
        Boolean(lastMeta.lastBackupExportedAt) ||
        undoSnapshots.length > 0),
    /** In-memory copy of the most recently fetched Drive envelope; used by the Restore dialog. */
    latestRemoteEnvelope,
    restoreLatestFromDrive,
    historyRecovery,
  };
}
