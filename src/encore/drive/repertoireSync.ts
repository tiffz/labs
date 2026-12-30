import { maybePinDailyDriveFileRevision } from '../../shared/drive/driveRevisionPinning';
import { reportRowsPutBack } from '../../shared/drive/labsDriveKeepEveryRow';
import { assertLabsDriveWriteAllowed } from '../../shared/drive/labsDriveSyncGuard';
import {
  LabsDriveRemoteChangedError,
  LabsDriveRemoteNeedsReviewError,
  labsDriveBaselineAt,
  labsDriveRemoteMovedSinceBaseline,
  runLabsDriveWriteWithReconcile,
} from '../../shared/drive/labsDriveWriteBaseline';
import {
  clearDirtyRows,
  clearRepertoireDirtyRows,
  encoreDb,
  getSyncMeta,
  markDirtyRows,
  patchSyncMeta,
} from '../db/encoreDb';
import { inLibraryTransaction } from '../db/libraryWrites';
import { ensureEncoreDriveLayout } from './bootstrapFolders';
import { driveGetFileMetadata, driveGetMedia, drivePatchJsonMedia } from './driveFetch';
import { snapshotEncoreRepertoireBeforeSync } from './encoreDriveUndoSnapshots';
import type { RowChoices } from './encoreRepertoireMerge';
import { rowsNotYetAsked, type ConflictAnalysis, type SyncCheckResult } from './repertoireConflictAnalysis';
import {
  compareWithDrive,
  hasUnsentChanges,
  mergeLibraryWithDrive,
  type LocalLibrary,
} from './repertoireLibraryMerge';
import { isShardedSyncEnabled, pullChangedShards } from './repertoireSharded';
import {
  buildWireFromTables,
  defaultRepertoireExtrasRow,
  maxRepertoireClock,
  parseRepertoireWire,
  serializeRepertoireWire,
} from './repertoireWire';

/*
 * The library is one file on Drive that every device reads and writes whole. Three rules keep a change
 * from staying behind on the device that made it:
 *
 * 1. A device writes only over the version of the file that it has merged (`lastRemoteModified`). When
 *    Drive has moved on, it pulls, merges and writes once more.
 * 2. A change keeps its push mark until this device has seen it on Drive.
 * 3. A merge compares contents with Drive's copy, so whatever Drive lacks is sent again, marked or not.
 *
 * Two devices can still write in the same moment, and then the later write replaces the earlier one.
 * Rules 2 and 3 bring the earlier one back at that device's next sync.
 */

export type RepertoireSyncProgress = (p: number | null) => void;

/** A version of the library file, as Drive describes it. */
type DriveFileVersion = { modifiedTime?: string; etag?: string };

export interface RepertoireSyncResult {
  ok: boolean;
  /** Both sides changed. Nothing was written, here or on Drive. */
  conflict?: SyncCheckResult;
  /** Which rows changed where. Missing when Drive's copy could not be read. */
  analysis?: ConflictAnalysis;
  error?: string;
  /** Set when both sides had changed, but never the same row, so that the app merged without asking. */
  autoMerged?: { localOnlyCount: number; remoteOnlyCount: number };
  /** With an `error`: this device already holds what was on Drive, and only sending its own changes failed. */
  reconciled?: boolean;
}

/** Human-readable app-folder name used in the error copy of the shared write guards. */
const ENCORE_DRIVE_FOLDER_NAME = 'Encore';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Report one step's own progress as a stretch of the whole. */
function stretch(
  onProgress: RepertoireSyncProgress | undefined,
  from: number,
  length: number,
): RepertoireSyncProgress {
  return (p) => onProgress?.(p == null ? null : from + p * length);
}

function readLibrary(): Promise<LocalLibrary> {
  return inLibraryTransaction(async () => ({
    songs: await encoreDb.songs.toArray(),
    performances: await encoreDb.performances.toArray(),
    extras: (await encoreDb.repertoireExtras.get('default')) ?? defaultRepertoireExtrasRow(''),
    // Originals have a push of their own, which keeps their marks.
    marks: (await encoreDb.dirtySync.toArray()).filter((mark) => mark.kind !== 'original'),
    meta: await getSyncMeta(),
  }));
}

function describeConflict(library: LocalLibrary, version: DriveFileVersion): SyncCheckResult {
  const { songs, performances, extras, meta } = library;
  return {
    conflict: true,
    reason: 'local_and_remote_changed',
    remoteModified: version.modifiedTime,
    remoteEtag: version.etag,
    localMaxUpdatedAt: maxRepertoireClock(songs, performances, extras.updatedAt),
    lastSyncedLocalMaxUpdatedAt: meta.lastSyncedLocalMaxUpdatedAt,
    lastKnownRemoteModified: meta.lastRemoteModified,
  };
}

export type PullRepertoireOptions = {
  /** Optional 0–1 progress within the pull operation (for determinate UI). */
  onProgress?: RepertoireSyncProgress;
  /** The version now on Drive, when the caller has just looked. */
  version?: DriveFileVersion;
  /**
   * The person's answers, by row id. With them the pull no longer stops for a row that both sides
   * changed: a row without an answer goes to the newer copy.
   */
  choices?: RowChoices;
  /** The question behind `choices`. The pull does stop for a row that has changed since it was asked. */
  question?: ConflictAnalysis;
};

export interface PullRepertoireResult {
  /** Both sides changed the same row, so somebody has to choose. This device is as it was. */
  conflict?: SyncCheckResult;
  analysis?: ConflictAnalysis;
  /** True when this device now holds something that Drive lacks. */
  driveIsBehind: boolean;
  /** The version of the file that this pull read. */
  version: DriveFileVersion;
}

/** Merge Drive's copy into this device, and mark what Drive still lacks. */
export async function pullRepertoireFromDrive(
  accessToken: string,
  repertoireFileId: string,
  opts: PullRepertoireOptions = {},
): Promise<PullRepertoireResult> {
  const { onProgress, choices, question } = opts;
  onProgress?.(0.05);
  // The version first, then the content. A save that lands in between is then newer than the version on
  // record, so the next write looks again. The other way round it would count as merged.
  const version = opts.version ?? (await driveGetFileMetadata(accessToken, repertoireFileId));
  const onDrive = parseRepertoireWire(await driveGetMedia(accessToken, repertoireFileId));
  onProgress?.(0.32);

  const findConflict = (library: LocalLibrary): PullRepertoireResult | undefined => {
    if (!library.meta.lastRemoteModified || (choices && !question)) return undefined;
    const analysis = compareWithDrive(library, onDrive);
    const toAsk = question ? rowsNotYetAsked(analysis, question) : analysis.bothEdited;
    if (toAsk.length === 0) return undefined;
    return { conflict: describeConflict(library, version), analysis, driveIsBehind: false, version };
  };
  // Asked before the snapshot too: a save that has to stop must not push an old snapshot out.
  const conflict = findConflict(await readLibrary());
  if (conflict) return conflict;
  await snapshotEncoreRepertoireBeforeSync(choices ? 'pre-merge' : 'pre-pull');
  onProgress?.(0.48);

  let putBack = 0;
  const result = await inLibraryTransaction(async (): Promise<PullRepertoireResult> => {
    // Read again, in the transaction that writes: a change made meanwhile must be in the merge.
    const library = await readLibrary();
    const newConflict = findConflict(library);
    if (newConflict) return newConflict;
    const merge = mergeLibraryWithDrive(library, onDrive, choices);
    putBack = merge.putBack;
    await encoreDb.songs.clear();
    await encoreDb.performances.clear();
    await encoreDb.songs.bulkPut(merge.songs);
    await encoreDb.performances.bulkPut(merge.performances);
    await encoreDb.repertoireExtras.put(merge.extras);
    // Scoped: `kind: 'original'` dirty rows belong to the originals pusher, not this merge.
    // Clearing them here used to strand an unpushed original for the originals pull to delete.
    await clearRepertoireDirtyRows();
    await markDirtyRows(merge.unsent);
    await patchSyncMeta({
      lastRemoteModified: version.modifiedTime,
      lastSyncedLocalMaxUpdatedAt: merge.driveClock,
      lastSuccessfulPullAt: new Date().toISOString(),
    });
    return { driveIsBehind: merge.driveIsBehind, version };
  });
  reportRowsPutBack('encore', putBack);
  onProgress?.(1);
  return result;
}

export type PushRepertoireOptions = {
  onProgress?: RepertoireSyncProgress;
  /** The version now on Drive, when the caller has just looked. */
  version?: DriveFileVersion;
  /**
   * Auto-push data-loss gate (P0). The push refuses to run unless a reconciling pull has succeeded
   * this session (`autoPushAllowed`) or the caller is an explicit user-confirmed replace
   * (`intentionalReplace`). The gate is **fail-closed**: a caller that omits `writeGuard` is treated
   * as `{autoPushAllowed:false, intentionalReplace:false}` and blocked, so "no sparse push before a
   * reconciling pull" is structural — a forgotten guard cannot silently bypass Layer 2
   * (DRIVE_SYNC_DATA_LOSS_PREVENTION Layer 2; labsDriveSyncGuard).
   */
  writeGuard?: { autoPushAllowed: boolean; intentionalReplace?: boolean };
};

/**
 * Write this device's library over the version of the file that it has merged.
 *
 * Throws `LabsDriveRemoteChangedError` when Drive holds another version, before or just after the
 * write. The push marks then stay, and {@link sendLibrary} merges and tries once more. An intentional
 * replace writes over any version.
 */
export async function pushRepertoireToDrive(
  accessToken: string,
  repertoireFileId: string,
  opts: PushRepertoireOptions = {},
): Promise<void> {
  // Fail-closed: omitting writeGuard means neither condition holds, so the write is blocked. Every
  // caller must consciously declare autoPushAllowed (post-pull) or intentionalReplace (user action).
  const intentionalReplace = opts.writeGuard?.intentionalReplace ?? false;
  assertLabsDriveWriteAllowed({
    appFolderName: ENCORE_DRIVE_FOLDER_NAME,
    autoPushAllowed: opts.writeGuard?.autoPushAllowed ?? false,
    intentionalReplace,
  });
  const { onProgress } = opts;
  onProgress?.(0.12);
  const readAt = new Date().toISOString();
  const { songs, performances, extras, marks, meta } = await readLibrary();
  onProgress?.(0.28);

  let ifMatch: string | undefined;
  if (!intentionalReplace) {
    const onDrive = opts.version ?? (await driveGetFileMetadata(accessToken, repertoireFileId));
    if (labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(meta.lastRemoteModified), onDrive)) {
      throw new LabsDriveRemoteChangedError(ENCORE_DRIVE_FOLDER_NAME);
    }
    // An extra: with it, Drive itself refuses a write over another version. The sync works with or
    // without the ETag; it is not known whether Drive sends one to a page.
    ifMatch = onDrive.etag;
  }
  const body = serializeRepertoireWire(buildWireFromTables(songs, performances, extras));
  onProgress?.(0.52);
  const written = await drivePatchJsonMedia(accessToken, repertoireFileId, body, ifMatch);
  onProgress?.(0.78);

  // Look again before calling anything sent: another device may have written over it already.
  const nowOnDrive = await driveGetFileMetadata(accessToken, repertoireFileId);
  const isOnDrive =
    !labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(written.modifiedTime), nowOnDrive) &&
    (await inLibraryTransaction(async () => {
      // Another tab may have merged a newer version meanwhile, and this write does not hold that.
      if ((await getSyncMeta()).lastRemoteModified !== meta.lastRemoteModified) return false;
      await patchSyncMeta({
        lastRemoteModified: written.modifiedTime,
        lastSuccessfulPushAt: readAt,
        lastSyncedLocalMaxUpdatedAt: maxRepertoireClock(songs, performances, extras.updatedAt),
      });
      // Only the marks read above. A row changed since then has a newer mark, which stays.
      // The sharded push clears its own marks.
      if (!isShardedSyncEnabled()) await clearDirtyRows(marks);
      return true;
    }));
  void maybePinDailyDriveFileRevision(accessToken, repertoireFileId);
  if (!isOnDrive && !intentionalReplace) throw new LabsDriveRemoteChangedError(ENCORE_DRIVE_FOLDER_NAME);
  onProgress?.(1);
}

/**
 * Push, and when Drive has moved on, pull, merge and push once more. When that pull finds a row that
 * both sides changed, nothing is written and the result carries the question.
 */
async function sendLibrary(
  accessToken: string,
  repertoireFileId: string,
  opts: PushRepertoireOptions,
): Promise<RepertoireSyncResult> {
  const reconcile: { pull?: PullRepertoireResult } = {};
  try {
    await runLabsDriveWriteWithReconcile({
      appFolderName: ENCORE_DRIVE_FOLDER_NAME,
      writeOnce: async () => {
        const { pull } = reconcile;
        if (pull && !pull.driveIsBehind) return;
        await pushRepertoireToDrive(accessToken, repertoireFileId, {
          ...opts,
          version: pull ? pull.version : opts.version,
        });
      },
      reconcile: async () => {
        reconcile.pull = await pullRepertoireFromDrive(accessToken, repertoireFileId);
        return !reconcile.pull.conflict;
      },
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof LabsDriveRemoteNeedsReviewError && reconcile.pull) {
      return { ok: false, conflict: reconcile.pull.conflict, analysis: reconcile.pull.analysis };
    }
    return { ok: false, error: messageOf(e), reconciled: true };
  }
}

/** Pull, then send what Drive lacks. */
async function pullThenSend(
  accessToken: string,
  repertoireFileId: string,
  { onProgress, version }: Pick<PullRepertoireOptions, 'onProgress' | 'version'> = {},
): Promise<RepertoireSyncResult> {
  const pull = await pullRepertoireFromDrive(accessToken, repertoireFileId, {
    version,
    onProgress: stretch(onProgress, 0, 0.6),
  });
  if (pull.conflict) return { ok: false, conflict: pull.conflict, analysis: pull.analysis };
  if (!pull.driveIsBehind) return { ok: true };
  return sendLibrary(accessToken, repertoireFileId, {
    version: pull.version,
    writeGuard: { autoPushAllowed: true },
    onProgress: stretch(onProgress, 0.6, 0.4),
  });
}

export type RunInitialSyncOptions = {
  onProgress?: RepertoireSyncProgress;
};

/**
 * Bring this device and Drive in step. When both changed, it writes nothing and returns which rows
 * changed where; {@link syncRepertoire} then merges, or the app asks.
 */
export async function runInitialSyncIfPossible(
  accessToken: string,
  options?: RunInitialSyncOptions,
): Promise<RepertoireSyncResult> {
  const onProgress = options?.onProgress;
  try {
    onProgress?.(0.06);
    const { repertoireFileId } = await ensureEncoreDriveLayout(accessToken);
    onProgress?.(0.24);
    const version = await driveGetFileMetadata(accessToken, repertoireFileId);
    const library = await readLibrary();
    const { lastRemoteModified } = library.meta;
    const driveMoved = labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(lastRemoteModified), version);
    const unsent = hasUnsentChanges(library);

    if (driveMoved && unsent && lastRemoteModified) {
      let analysis: ConflictAnalysis | undefined;
      try {
        const onDrive = parseRepertoireWire(await driveGetMedia(accessToken, repertoireFileId));
        analysis = compareWithDrive(library, onDrive);
      } catch {
        // If we cannot read remote, fall back to coarse conflict.
      }
      return { ok: false, conflict: describeConflict(library, version), analysis };
    }

    let result: RepertoireSyncResult = { ok: true };
    if (driveMoved) {
      result = await pullThenSend(accessToken, repertoireFileId, {
        version,
        onProgress: stretch(onProgress, 0.32, 0.62),
      });
      if (result.ok && isShardedSyncEnabled()) await pullChangedShards(accessToken);
    } else if (unsent) {
      result = await sendLibrary(accessToken, repertoireFileId, {
        version,
        // Drive still holds the version this device merged last, so the reconciling read has happened.
        writeGuard: { autoPushAllowed: true },
        onProgress: stretch(onProgress, 0.35, 0.62),
      });
    }
    onProgress?.(1);
    return result;
  } catch (e) {
    return { ok: false, error: messageOf(e) };
  }
}

async function requireLibraryFileId(): Promise<string> {
  const { repertoireFileId } = await getSyncMeta();
  if (!repertoireFileId) throw new Error('Not bootstrapped');
  return repertoireFileId;
}

/**
 * The full sync. When both sides changed, but never the same row, it merges without asking. It returns
 * a `conflict` only when somebody has to choose.
 */
export async function syncRepertoire(
  accessToken: string,
  options?: RunInitialSyncOptions,
): Promise<RepertoireSyncResult> {
  const result = await runInitialSyncIfPossible(accessToken, options);
  if (!result.analysis || result.analysis.bothEdited.length > 0) return result;
  const { localOnly, remoteOnly } = result.analysis;
  try {
    const merged = await pullThenSend(accessToken, await requireLibraryFileId());
    if (!merged.ok) return merged;
    return { ok: true, autoMerged: { localOnlyCount: localOnly.length, remoteOnlyCount: remoteOnly.length } };
  } catch (e) {
    return { ok: false, error: messageOf(e) };
  }
}

/** The small save after an edit. A row that both sides changed waits for the next full sync to ask. */
export async function saveRepertoire(
  accessToken: string,
  writeGuard: PushRepertoireOptions['writeGuard'],
): Promise<RepertoireSyncResult> {
  const { repertoireFileId, lastRemoteModified } = await getSyncMeta();
  if (!repertoireFileId) return { ok: true };
  try {
    const version = await driveGetFileMetadata(accessToken, repertoireFileId);
    // Merge first when another device has saved since. The one retry is then left for a save that lands
    // in the middle of this one.
    return labsDriveRemoteMovedSinceBaseline(labsDriveBaselineAt(lastRemoteModified), version)
      ? await pullThenSend(accessToken, repertoireFileId, { version })
      : await sendLibrary(accessToken, repertoireFileId, { version, writeGuard });
  } catch (e) {
    return { ok: false, error: messageOf(e) };
  }
}

/**
 * Resolve a conflict using per-row choices for the "both edited" rows. Non-conflicting rows are
 * always merged by `updatedAt` (newer wins).
 *
 * - choices entry `'local'`: keep this device's row, stamped now, so that it wins everywhere.
 * - choices entry `'remote'`: take the remote row. Exercise answers that only this device has stay.
 * - rows missing from `choices` default to whichever side is newer (auto-merge).
 *
 * The merge is saved here, then written over the version of the file that it was made from. When a row
 * has changed since `question` showed it, nothing is written and the result asks again.
 */
export async function resolveConflictWithChoices(
  accessToken: string,
  choices: RowChoices,
  question?: ConflictAnalysis,
): Promise<RepertoireSyncResult> {
  const repertoireFileId = await requireLibraryFileId();
  const pull = await pullRepertoireFromDrive(accessToken, repertoireFileId, { choices, question });
  if (pull.conflict) return { ok: false, conflict: pull.conflict, analysis: pull.analysis };
  return sendLibrary(accessToken, repertoireFileId, {
    version: pull.version,
    writeGuard: { autoPushAllowed: true },
  });
}

/** Merge Drive's copy without asking, the newer copy of each row winning, and write the result. */
export async function resolveConflictUseRemoteThenPush(accessToken: string): Promise<RepertoireSyncResult> {
  return resolveConflictWithChoices(accessToken, new Map());
}

export async function resolveConflictKeepLocal(accessToken: string): Promise<void> {
  // User explicitly chose "keep this device" — an intentional replace of the cloud copy.
  await pushRepertoireToDrive(accessToken, await requireLibraryFileId(), {
    writeGuard: { autoPushAllowed: false, intentionalReplace: true },
  });
}
