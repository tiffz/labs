/**
 * Shared portfolio Drive backup hook factory — auto pull/push, merge, conflict, optional undo.
 * App hooks supply envelope/merge/sync-meta callbacks via {@link LabsPortfolioDriveBackupConfig}.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labsDriveFolderUrl } from './labsDriveFolderUrl';
import {
  assertLabsDriveWriteAllowed,
  labsDriveAutoPushAllowed,
} from './labsDriveSyncGuard';
import { createLabsDriveRowBase } from './labsDriveRowBase';
import { labsDriveSyncRunsHere, withLabsDriveSyncLock } from './labsDriveSyncLock';
import {
  LabsDriveRemoteChangedError,
  labsDriveAlreadyHolds,
  labsDriveBaselineAt,
  labsDriveRemoteMovedSinceBaseline,
  mergeLabsDriveIntoLocal,
  runLabsDriveWriteWithReconcile,
  type LabsDriveWriteBaseline,
} from './labsDriveWriteBaseline';
import {
  formatLabsDriveSyncError,
  LABS_DRIVE_SYNC_PAUSED_IDLE_MESSAGE,
} from './labsDriveSyncMessages';
import {
  ensureLabsDrivePortfolioProgressLayout,
  getLabsDriveProgressFileMeta,
  isLabsDrivePortfolioProgressPlaceholder,
  readLabsDriveProgressJson,
  writeLabsDriveProgressJson,
} from './labsDrivePortfolioLayout';
import type {
  LabsPortfolioDriveBackupConfig,
  LabsPortfolioDriveBackupConflictBase,
  LabsPortfolioDriveSyncMeta,
} from './labsPortfolioDriveBackupTypes';
import {
  conflictPicksStillHold,
  labsPortfolioConflictKey,
  type LabsPortfolioConflictChoices,
  type LabsPortfolioConflictRow,
} from './labsPortfolioConflictAnalysis';
import { useLabsDrivePortfolioAutoSync } from './useLabsDrivePortfolioAutoSync';
import {
  assessPortfolioHistoryRecovery,
  pickNewestHistoryEntitySlice,
  scanPortfolioProgressRevisions,
  type PortfolioProgressRevisionSnapshot,
} from './labsPortfolioDriveHistoryRecovery';
import { isEmailAllowedLabsDriveBackup } from '../google/labsDriveTesterGate';
import { useLabsEncoreGoogleIdentity } from '../google/useLabsEncoreGoogleSession';
import {
  labsBlockingJobsActive,
  useLabsBlockingJobs,
  useLabsBlockingJobsVisible,
} from '../jobs/LabsBlockingJobContext';

/**
 * The Drive progress file exists but cannot be parsed (corrupt JSON, unsupported
 * schema, wrong app). Treating this as "empty cloud" would let the next auto-push
 * overwrite the only good copy on Drive — so pull fails loudly instead and
 * auto-push stays gated (ADR 0020).
 */
export class LabsDriveProgressUnreadableError extends Error {
  constructor(appFolderName: string, cause: unknown) {
    const detail = cause instanceof Error && cause.message.trim() ? ` (${cause.message.trim()})` : '';
    super(
      `Drive backup for ${appFolderName} could not be read${detail}. Sync is paused so the copy on Drive is not overwritten — check the file in Drive or contact support.`,
    );
    this.name = 'LabsDriveProgressUnreadableError';
  }
}

export type UseLabsPortfolioDriveBackupOptions<TPayload> = {
  /**
   * Must make `config.readLocalPayload` return `payload` by the time it resolves. A write
   * that follows a reconciling pull reads local straight away, before React re-renders; a
   * store that updates only on render makes that write send the pre-merge payload.
   *
   * `basedOn` is what the merge read. Refuse with `assertLabsDriveLocalUnchanged` when the store
   * holds something else by now; the merge then runs again on the newer library.
   */
  onMergePayload: (payload: TPayload, basedOn: TPayload) => Promise<void>;
  /** When true, skip silent auto-pull (e.g. active practice session). */
  shouldDeferAutoPull?: () => boolean;
};

export function createLabsPortfolioDriveBackup<
  TEnvelope extends { exportedAt: string },
  TPayload,
  TMergeReport,
  TConflictReason,
  TConflictState extends LabsPortfolioDriveBackupConflictBase<TEnvelope>,
  TUndoSnapshot = never,
>(config: LabsPortfolioDriveBackupConfig<TEnvelope, TPayload, TMergeReport, TConflictReason, TConflictState, TUndoSnapshot>) {
  const rowBase = createLabsDriveRowBase({
    appFolderName: config.appFolderName,
    lists: [],
    lastSyncedAt: () => config.readSyncMeta().lastCloudModifiedTime,
    ...config.rowBase,
  });
  /** A pulled file, with what is needed to settle it against the library. */
  type Pulled = { json: string; modifiedTime: string | undefined; envelope: TEnvelope };
  /** Leave a difference only where this device and Drive both changed a field since they last agreed. */
  const settle = (local: TPayload, { json, modifiedTime, envelope }: Pulled) =>
    rowBase.settle({ json, modifiedTime, local, saved: config.buildEnvelope(local), remote: envelope });

  return function useLabsPortfolioDriveBackup({
    onMergePayload,
    shouldDeferAutoPull,
  }: UseLabsPortfolioDriveBackupOptions<TPayload>) {
    const identity = useLabsEncoreGoogleIdentity();
    const { withBlockingJob, startBlockingJob } = useLabsBlockingJobs();
    const blockingVisible = useLabsBlockingJobsVisible();
    const [testerOk, setTesterOk] = useState(false);
    const [testerResolved, setTesterResolved] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [conflict, setConflict] = useState<TConflictState | null>(null);
    const [restoreOpen, setRestoreOpen] = useState(false);
    const [undoSnapshots, setUndoSnapshots] = useState<TUndoSnapshot[]>([]);
    const [syncMetaTick, setSyncMetaTick] = useState(0);
    const [latestRemoteEnvelope, setLatestRemoteEnvelope] = useState<TEnvelope | null>(null);
    const [syncPaused, setSyncPaused] = useState(false);
    const [historyRecoverOpen, setHistoryRecoverOpen] = useState(false);

    const sessionPullSucceededRef = useRef(false);
    const manualBackupSucceededRef = useRef(false);
    /**
     * A pull found rows that need the person's choice, and no pull has merged since. Pushes wait,
     * also after "Decide later": a push would only pull again and reopen the dialog.
     */
    const questionWaitsRef = useRef(false);
    /** The last answer, until Drive has it: the same dispute, met again, needs no second question. */
    const answerRef = useRef<{ choices: LabsPortfolioConflictChoices; seen: LabsPortfolioConflictRow[] } | null>(null);
    const pullFromDriveAndMergeRef = useRef<
      (opts?: { silent?: boolean }) => Promise<boolean>
    >(async () => false);
    const historySnapshotsRef = useRef<PortfolioProgressRevisionSnapshot<TEnvelope>[]>([]);
    /** The Drive version local state includes; a write over any other version pulls first. */
    const writeBaselineRef = useRef<LabsDriveWriteBaseline>(null);
    /** `progress.json` as of `writeBaselineRef`; null when unknown, and the next push then writes. */
    const baselineJsonRef = useRef<string | null>(null);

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
      questionWaitsRef.current = false;
      setSyncPaused(false);
    }, []);

    const undoMountedRef = useRef(true);
    useEffect(() => {
      undoMountedRef.current = true;
      return () => {
        undoMountedRef.current = false;
      };
    }, []);

    const refreshUndoSnapshots = useCallback(async () => {
      if (!config.undo) {
        if (undoMountedRef.current) setUndoSnapshots([]);
        return;
      }
      const snaps = await config.undo.listSnapshots();
      if (undoMountedRef.current) setUndoSnapshots(snaps);
    }, []);

    useEffect(() => {
      void refreshUndoSnapshots();
    }, [refreshUndoSnapshots, syncMetaTick]);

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

    const snapshotBeforeMerge = useCallback(
      async (trigger: string) => {
        if (!config.undo) return;
        try {
          const local = await config.readLocalPayload();
          const envelope = config.buildEnvelope(local);
          await config.undo.pushSnapshot(envelope, trigger);
          setSyncMetaTick((n) => n + 1);
        } catch (e) {
          // Snapshot failure (usually storage quota) must not block sync, but
          // silently losing the undo safety net is worth a visible warning.
          console.warn(`[drive-backup] ${config.appFolderName}: pre-sync undo snapshot failed`, e);
        }
      },
      [],
    );

    const mergeIntoLocal = useCallback(
      <R extends { payload: TPayload } | null>(merge: (local: TPayload) => R, write = onMergePayload) =>
        mergeLabsDriveIntoLocal({ read: config.readLocalPayload, merge, write }),
      [onMergePayload],
    );

    const flushDriveWrite = useCallback(
      async (opts?: {
        silent?: boolean;
        /**
         * User-confirmed "replace Drive with local" (e.g. {@link confirmReplaceDriveOnly}).
         * The ONLY way to write before a reconciling pull this session — every other
         * caller must pull first. Do not thread from any silent/auto path.
         */
        intentionalReplace?: boolean;
        onUploadLabel?: (label: string) => void;
      }) => {
        // Choke-point gate: refuse to overwrite cloud before a reconciling pull this
        // session unless the user explicitly confirmed a replace. Fail closed BEFORE
        // acquiring the sync lock or an OAuth token — a never-pulled/sparse device must
        // not push over richer cloud (ADR 0020; red-team #9/#10/#11/#18).
        assertLabsDriveWriteAllowed({
          appFolderName: config.appFolderName,
          autoPushAllowed: allowAutoPush(),
          intentionalReplace: opts?.intentionalReplace ?? false,
        });
        return withLabsDriveSyncLock(config.appFolderName, async () => {
        const token = await config.ensureAccess({ interactive: !opts?.silent });
        const refs = await ensureLabsDrivePortfolioProgressLayout(token, config.appFolderName);
        const writeOnce = async () => {
          const metaBefore = await getLabsDriveProgressFileMeta(token, refs.progressFileId);
          // Write only over the version local already includes (red-team #10). A device
          // that pulled an hour ago must merge what another device saved since, not
          // overwrite it. A confirmed replace is the one write that may skip this.
          // Checked before any sidecar upload: an app's sidecars may rely on progress.json
          // being the version this device merged (Lyrefly adopts package files on that basis).
          if (
            !opts?.intentionalReplace &&
            labsDriveRemoteMovedSinceBaseline(writeBaselineRef.current, metaBefore)
          ) {
            throw new LabsDriveRemoteChangedError(config.appFolderName);
          }
          const localBeforeUpload = await config.readLocalPayload();
          if (config.uploadSidecars) {
            await config.uploadSidecars(
              token,
              refs.appFolderId,
              localBeforeUpload,
              (label) => {
                opts?.onUploadLabel?.(label);
              },
              { intentionalReplace: opts?.intentionalReplace ?? false },
            );
          }
          const local = await config.readLocalPayload();
          const envelope = config.buildEnvelope(local);
          const body = config.serializeEnvelope(envelope);
          if (
            opts?.silent &&
            !opts.intentionalReplace &&
            labsDriveAlreadyHolds(baselineJsonRef.current, body, config.selfMovingFields)
          ) {
            answerRef.current = null;
            return;
          }
          // If-Match pins the write to the version just checked.
          const written = await writeLabsDriveProgressJson(
            token,
            refs.progressFileId,
            rowBase.beforeWrite(body),
            metaBefore.etag,
          );
          rowBase.written(written.modifiedTime);
          answerRef.current = null;
          // The PATCH response names the version this device wrote. Record it at once: a page that
          // closes first would ask about its own save. A metadata read could already see another
          // device's save, which local has never seen.
          writeBaselineRef.current = labsDriveBaselineAt(written.modifiedTime);
          config.writeSyncMeta({
            lastCloudModifiedTime: written.modifiedTime,
            lastBackupExportedAt: envelope.exportedAt,
            driveAppFolderId: refs.appFolderId,
          });
          baselineJsonRef.current = body;
          setSyncMetaTick((n) => n + 1);
          setLatestRemoteEnvelope(envelope);
          if (!opts?.silent) {
            setMessage(config.messages.saved);
          }
        };
        await runLabsDriveWriteWithReconcile({
          appFolderName: config.appFolderName,
          writeOnce,
          reconcile: async () => {
            const merged = await pullFromDriveAndMergeRef.current({ silent: true });
            // A confirmed replace writes whatever the pull found. Every other write
            // needs the pull to have merged, not stopped for a conflict.
            return opts?.intentionalReplace === true || merged;
          },
        });
        });
      },
      [allowAutoPush],
    );

    /** Resolves true when it merged Drive into local, false when it stopped to ask. */
    const pullFromDriveAndMerge = useCallback(
      async (opts?: { silent?: boolean }) =>
        withLabsDriveSyncLock(config.appFolderName, async () => {
        const token = await config.ensureAccess({ interactive: !opts?.silent });
        const refs = await ensureLabsDrivePortfolioProgressLayout(token, config.appFolderName);
        const meta = await getLabsDriveProgressFileMeta(token, refs.progressFileId);
        let remoteEnvelope: TEnvelope | null = null;
        // Read/parse failures must NOT degrade to "empty cloud": a null envelope
        // unlocks auto-push, which would overwrite the Drive copy with local-only
        // state. Network errors propagate as-is; parse errors get a loud message.
        const json = await readLabsDriveProgressJson(token, refs.progressFileId);
        if (!isLabsDrivePortfolioProgressPlaceholder(json)) {
          try {
            remoteEnvelope = config.parseEnvelope(json);
          } catch (cause) {
            throw new LabsDriveProgressUnreadableError(config.appFolderName, cause);
          }
        }
        const syncMetaBefore = config.readSyncMeta();
        const recordSeen = () => {
          config.writeSyncMeta({
            ...syncMetaBefore,
            driveAppFolderId: refs.appFolderId,
            lastCloudModifiedTime: meta.modifiedTime,
            lastBackupExportedAt: remoteEnvelope?.exportedAt,
          });
          setSyncMetaTick((n) => n + 1);
        };
        // `meta` was read before the content, so if Drive moved in between, this baseline
        // is older than what merged and the next write pulls again. Never the reverse.
        const pulledBaseline: LabsDriveWriteBaseline = { modifiedTime: meta.modifiedTime };
        if (!remoteEnvelope) {
          recordSeen();
          writeBaselineRef.current = pulledBaseline;
          baselineJsonRef.current = null;
          markPullSucceeded();
          if (!opts?.silent) setMessage(config.messages.emptyPull);
          return true;
        }
        const pulled: Pulled = { json, modifiedTime: meta.modifiedTime, envelope: remoteEnvelope };
        const compare = (local: TPayload) => {
          const settled = settle(local, pulled);
          const analyze = (syncMeta: LabsPortfolioDriveSyncMeta) =>
            config.analyzeConflict?.({ syncMeta, local: settled.local, remoteEnvelope: settled.remote });
          const analysis = analyze(syncMetaBefore);
          const disputed = analysis?.needsReview ?? [];
          if (settled.clashes.size > 0) {
            // An edit that met an earlier pull and is not on Drive yet counts as old by the clocks.
            const known = new Set(disputed.map((row) => row.id));
            const all = analyze({})?.needsReview ?? [];
            disputed.push(...all.filter((row) => settled.clashes.has(row.id) && !known.has(row.id)));
          }
          const answer = answerRef.current;
          const picks: LabsPortfolioConflictChoices = new Map();
          if (answer && conflictPicksStillHold(answer.choices, answer.seen, disputed)) {
            for (const row of disputed) {
              const key = labsPortfolioConflictKey(row.kind, row.id);
              picks.set(key, answer.choices.get(key)!);
            }
          }
          return { local, settled, disputed, picks, question: picks.size < disputed.length ? analysis : undefined };
        };
        const ask = ({ local, disputed, question }: ReturnType<typeof compare>) => {
          questionWaitsRef.current = true;
          answerRef.current = null;
          setLatestRemoteEnvelope(pulled.envelope);
          setConflict(
            config.buildConflictState({
              meta,
              refs,
              remoteEnvelope: pulled.envelope,
              local,
              reasons: config.assessConflict({
                syncMeta: syncMetaBefore,
                cloudModifiedTime: meta.modifiedTime,
                remoteEnvelope: pulled.envelope,
              }).reasons,
              analysis: question,
            }),
          );
          if (opts?.silent) {
            const n = disputed.length;
            setMessage(
              `Drive has changes that need a choice (${n} item${n === 1 ? '' : 's'}). Open your account menu to resolve.`,
            );
          }
          return false;
        };
        let look = compare(await config.readLocalPayload());
        if (look.question) return ask(look);
        setLatestRemoteEnvelope(remoteEnvelope);
        await snapshotBeforeMerge(look.picks.size > 0 ? 'pre-merge' : 'pre-pull');
        const write = (merged: TPayload, basedOn: TPayload) =>
          rowBase.whileMerging(() => onMergePayload(merged, basedOn));
        const result = await mergeIntoLocal((current) => {
          // An edit may have landed since, and may need a question of its own.
          look = compare(current);
          if (look.question) return null;
          const { local, remote } = look.settled;
          return look.picks.size > 0 && config.resolveConflictChoices
            ? config.resolveConflictChoices({ local, remoteEnvelope: remote, choices: look.picks })
            : config.mergePayload(local, config.envelopeToPayload(remote), { remoteEnvelope: remote });
        }, write);
        if (!result) return ask(look);
        const { payload: merged, report } = result;
        const pickedIds = new Set(look.disputed.map((row) => row.id));
        rowBase.pulled(json, meta.modifiedTime, config.buildEnvelope(merged), pickedIds);
        // After a pick, the save records it. If that save never happens, an app without a row base
        // has to ask again, or its merge would undo the pick.
        if (pickedIds.size === 0) recordSeen();
        const reportText = config.formatMergeReport(report);
        const userMessage =
          pickedIds.size > 0
            ? `Merged library (${reportText}), then saved to Drive.`
            : opts?.silent
              ? config.mergeReportHasRemoteChanges(report)
                ? `${config.messages.silentSyncedPrefix} (${reportText}).`
                : null
              : reportText
                ? `Synced from Drive (${reportText}).`
                : config.messages.alreadyInSync;

        const needsDownload = config.needsSidecarDownload?.(merged) ?? false;
        const job =
          needsDownload && !opts?.silent
            ? startBlockingJob('Syncing with Google Drive…')
            : needsDownload
              ? startBlockingJob('Syncing…', { silent: true })
              : null;
        try {
          await config.downloadSidecars?.(token, merged, (label) => job?.updateLabel(label));
        } finally {
          job?.end();
        }
        if (userMessage) setMessage(userMessage);
        writeBaselineRef.current = pulledBaseline;
        baselineJsonRef.current = json;
        markPullSucceeded();
        return true;
        }),
      [markPullSucceeded, mergeIntoLocal, onMergePayload, snapshotBeforeMerge, startBlockingJob],
    );
    pullFromDriveAndMergeRef.current = pullFromDriveAndMerge;

    const deferPullRef = useRef(shouldDeferAutoPull);
    deferPullRef.current = shouldDeferAutoPull;

    const handleAutoPullError = useCallback((msg: string) => {
      setMessage(msg);
      setSyncPaused(true);
    }, []);

    const { scheduleAutoPush, resumeAutoPush } = useLabsDrivePortfolioAutoSync({
      enabled: testerResolved && testerOk,
      persistKey: config.appFolderName,
      allowAutoPush: () => allowAutoPush() && !questionWaitsRef.current,
      pullFromDriveAndMerge,
      flushDriveWrite,
      isMergeInProgress: () => labsDriveSyncRunsHere(config.appFolderName) || labsBlockingJobsActive(),
      onAutoPullError: handleAutoPullError,
      onAutoSyncRecovered: (error) => setMessage((shown) => (shown === error ? null : shown)),
      onAutoPushError: (msg) => setMessage(msg),
      shouldDeferAutoPull: () => deferPullRef.current?.() ?? false,
      subscribeLocalChanges: config.subscribeLocalChanges,
    });

    const onSignIn = useCallback(async () => {
      setMessage(null);
      try {
        await withBlockingJob('Syncing with Google Drive…', async () => {
          await config.signIn();
          await pullFromDriveAndMerge({ silent: false });
        });
        resumeAutoPush();
      } catch (e) {
        setMessage(formatLabsDriveSyncError(e, 'pull'));
        setSyncPaused(true);
      }
    }, [pullFromDriveAndMerge, resumeAutoPush, withBlockingJob]);

    const onBackup = useCallback(async () => {
      setMessage(null);
      const job = startBlockingJob('Backing up to Google Drive…');
      try {
        await config.ensureAccess({ interactive: true });
        await snapshotBeforeMerge('manual-backup');
        await pullFromDriveAndMerge({ silent: true });
        await flushDriveWrite({ silent: false, onUploadLabel: (label) => job.updateLabel(label) });
        markManualBackupSucceeded();
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Backup failed.');
      } finally {
        job.end();
      }
    }, [flushDriveWrite, markManualBackupSucceeded, pullFromDriveAndMerge, snapshotBeforeMerge, startBlockingJob]);

    const cancelConflict = useCallback(() => setConflict(null), []);

    const dismissMessage = useCallback(() => setMessage(null), []);

    const confirmReplaceDriveOnly = useCallback(async () => {
      if (!conflict) return;
      const job = startBlockingJob('Backing up to Google Drive…');
      try {
        // The one legitimate replace path: the user chose "replace Drive with local"
        // in the conflict dialog. Thread intentionalReplace so the choke-point gate
        // permits the write even though this session has not completed a pull.
        await flushDriveWrite({ intentionalReplace: true, onUploadLabel: (label) => job.updateLabel(label) });
        markManualBackupSucceeded();
        setConflict(null);
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Backup failed.');
      } finally {
        job.end();
      }
    }, [conflict, flushDriveWrite, markManualBackupSucceeded, startBlockingJob]);

    const resolveConflictWithChoices = useCallback(
      async (choices: LabsPortfolioConflictChoices) => {
        if (!conflict) return;
        const job = startBlockingJob('Applying sync choices…');
        try {
          await config.ensureAccess({ interactive: true });
          // Pull again: Drive or this device may have moved while the dialog was open. The answer
          // counts if the disputed rows still say the same; if not, the pull asks about the new ones.
          answerRef.current = { choices, seen: conflict.analysis?.needsReview ?? [] };
          if (!(await pullFromDriveAndMerge({ silent: true }))) return;
          setConflict(null);
          // If the flush below fails, the merged library still has to reach Drive.
          scheduleAutoPush();
          await flushDriveWrite({ silent: true, onUploadLabel: (label) => job.updateLabel(label) });
        } catch (e) {
          setMessage(e instanceof Error ? e.message : 'Merge or backup failed.');
        } finally {
          job.end();
        }
        resumeAutoPush();
      },
      [
        conflict,
        flushDriveWrite,
        pullFromDriveAndMerge,
        resumeAutoPush,
        scheduleAutoPush,
        startBlockingJob,
      ],
    );

    const applyUndoSnapshot = useCallback(
      async (snap: TUndoSnapshot) => {
        if (!config.undo) return;
        try {
          await withBlockingJob('Restoring snapshot…', async () => {
            await snapshotBeforeMerge('pre-restore');
            const env = config.undo!.parseSnapshotEnvelope(snap);
            const token = await config.ensureAccess({ interactive: true });
            // Pass the envelope so tombstone-aware merges apply on snapshot restores too.
            const { payload: merged, report } = await mergeIntoLocal((local) =>
              config.mergePayload(local, config.envelopeToPayload(env), { remoteEnvelope: env, restoring: true }),
            );
            scheduleAutoPush();
            await config.downloadSidecars?.(token, merged, () => {});
            const snapLabel =
              typeof snap === 'object' && snap != null && 'label' in snap && typeof snap.label === 'string'
                ? snap.label
                : 'snapshot';
            setMessage(`Restored snapshot from ${snapLabel} (${config.formatMergeReport(report)}).`);
            setRestoreOpen(false);
          });
        } catch (e) {
          setMessage(e instanceof Error ? e.message : 'Restore failed.');
        }
      },
      [mergeIntoLocal, scheduleAutoPush, snapshotBeforeMerge, withBlockingJob],
    );

    const restoreLatestPrePullSnapshot = useCallback(async () => {
      if (!config.undo) return;
      const snap = await config.undo.findLatestPrePull();
      if (!snap) {
        setMessage('No undo-last-sync snapshot yet. Snapshots are saved before each Drive sync.');
        return;
      }
      await applyUndoSnapshot(snap);
    }, [applyUndoSnapshot]);

    const restoreLatestFromDrive = useCallback(async () => {
      try {
        await withBlockingJob('Restoring from Google Drive…', async () => {
          await pullFromDriveAndMerge({ silent: false });
          setRestoreOpen(false);
        });
        resumeAutoPush();
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Restore from Drive failed.');
      }
    }, [pullFromDriveAndMerge, resumeAutoPush, withBlockingJob]);

    const retryPullFromDrive = useCallback(async () => {
      setMessage(null);
      try {
        await withBlockingJob('Syncing with Google Drive…', async () => {
          await pullFromDriveAndMerge({ silent: false });
        });
        resumeAutoPush();
      } catch (e) {
        setMessage(formatLabsDriveSyncError(e, 'pull'));
        setSyncPaused(true);
      }
    }, [pullFromDriveAndMerge, resumeAutoPush, withBlockingJob]);

    const lastMeta = useMemo(() => {
      void syncMetaTick;
      return config.readSyncMeta();
    }, [syncMetaTick]);

    const undoApi = config.undo;
    const historyRecovery = config.historyRecovery;

    const scanHistoryForRecovery = useCallback(async () => {
      if (!historyRecovery) {
        return { entries: [], revisionsScanned: 0, revisionsSkipped: 0 };
      }
      const token = await config.ensureAccess({ interactive: true });
      const refs = await ensureLabsDrivePortfolioProgressLayout(token, config.appFolderName);
      const local = await config.readLocalPayload();
      const scan = await scanPortfolioProgressRevisions(token, refs.progressFileId, (json) =>
        config.parseEnvelope(json),
      );
      historySnapshotsRef.current = scan.snapshots;
      const entries = assessPortfolioHistoryRecovery({
        current: local,
        snapshots: scan.snapshots,
        listEntityIds: historyRecovery.listEntityIds,
        envelopeToPayload: config.envelopeToPayload,
        getEntityLabel: historyRecovery.getEntityLabel,
      });
      return {
        entries,
        revisionsScanned: scan.revisionsScanned,
        revisionsSkipped: scan.revisionsSkipped,
      };
    }, [historyRecovery]);

    const restoreFromHistory = useCallback(
      async (ids: string[]) => {
        if (!historyRecovery || ids.length === 0) return { restoredCount: 0 };
        await snapshotBeforeMerge('history-recovery');
        let restoredCount = 0;
        await mergeLabsDriveIntoLocal({
          read: config.readLocalPayload,
          merge: (current) => {
            restoredCount = 0;
            let payload = current;
            for (const id of ids) {
              const remoteSlice = pickNewestHistoryEntitySlice({
                id,
                snapshots: historySnapshotsRef.current,
                envelopeToPayload: config.envelopeToPayload,
                payloadWithEntity: historyRecovery.payloadWithEntity,
              });
              if (!remoteSlice) continue;
              const had = historyRecovery.listEntityIds(payload).includes(id);
              payload = config.mergePayload(payload, remoteSlice, { restoring: true }).payload;
              if (!had && historyRecovery.listEntityIds(payload).includes(id)) restoredCount += 1;
            }
            return { payload };
          },
          write: async (merged, basedOn) => {
            if (restoredCount > 0) await onMergePayload(merged, basedOn);
          },
        });
        if (restoredCount > 0) await flushDriveWrite({ silent: true });
        return { restoredCount };
      },
      [flushDriveWrite, historyRecovery, onMergePayload, snapshotBeforeMerge],
    );

    return {
      identity,
      testerOk,
      testerResolved,
      busy: blockingVisible,
      message: syncPaused && !message ? LABS_DRIVE_SYNC_PAUSED_IDLE_MESSAGE : message,
      dismissMessage,
      syncPaused,
      onBackup,
      onSignIn,
      retryPullFromDrive,
      lastMeta,
      driveFolderUrl: labsDriveFolderUrl(lastMeta.driveAppFolderId),
      conflict,
      cancelConflict,
      resolveConflictWithChoices,
      confirmReplaceDriveOnly,
      restoreOpen,
      openRestorePicker: () => setRestoreOpen(true),
      closeRestorePicker: () => setRestoreOpen(false),
      undoSnapshots,
      applyUndoSnapshot: undoApi ? applyUndoSnapshot : undefined,
      restoreLatestPrePullSnapshot: undoApi ? restoreLatestPrePullSnapshot : undefined,
      canUndoLastSync: undoApi ? undoSnapshots.some((s) => (s as { trigger?: string }).trigger === 'pre-pull') : false,
      canRestore: undoApi
        ? undoApi.canRestore({
            testerOk,
            latestRemoteEnvelope,
            lastMeta,
            undoSnapshots,
          })
        : false,
      latestRemoteEnvelope,
      restoreLatestFromDrive: undoApi ? restoreLatestFromDrive : undefined,
      formatUndoSnapshotTrigger: undoApi?.formatSnapshotTrigger,
      flushDriveWrite,
      historyRecovery: historyRecovery
        ? {
            entityNoun: historyRecovery.entityNoun,
            openHistoryRecover: () => setHistoryRecoverOpen(true),
            closeHistoryRecover: () => setHistoryRecoverOpen(false),
            historyRecoverOpen,
            scanHistoryForRecovery,
            restoreFromHistory,
          }
        : undefined,
    };
  };
}
