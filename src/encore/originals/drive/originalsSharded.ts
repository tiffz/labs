/**
 * Sharded Drive layout for Encore Originals under `Encore_App/Originals/`.
 */
import {
  clearDirtyRows,
  encoreDb,
  getSyncMeta,
  markDirtyRow,
  patchSyncMeta,
  takeDirtyRows,
  type DirtySyncRow,
} from '../../db/encoreDb';
import {
  driveCreateFolder,
  driveCreateJsonFile,
  driveGetFileMetadata,
  driveGetMedia,
  driveListFiles,
  drivePatchJsonMedia,
  driveTrashFile,
} from '../../drive/driveFetch';
import { ensureEncoreDriveLayout } from '../../drive/bootstrapFolders';
import {
  deleteOriginalTakeBlobsForSong,
  pruneOrphanedOriginalTakeBlobs,
} from '../originalTakeLocalAudio';
import {
  ENCORE_ORIGINALS_AUDIO_FOLDER,
  ENCORE_ORIGINALS_FOLDER,
  ENCORE_ORIGINALS_MANIFEST_FILE,
  ENCORE_ORIGINALS_REFERENCES_FOLDER,
  ENCORE_ORIGINALS_SHARD_SONG_FOLDER,
} from '../../drive/constants';
import { normalizeEncoreOriginalSong, type EncoreOriginalSong } from '../types';
import { mergeOriginalSongPreservingContent } from './encoreOriginalsMerge';
import { maxOriginalsClock } from './originalsWire';
import { escapeDriveQueryLiteral } from '../../../shared/drive/escapeDriveQueryLiteral';
import { DriveHttpError } from '../../../shared/drive/driveFetchErrors';
import {
  LabsDriveRemoteChangedError,
  runLabsDriveWriteWithReconcile,
} from '../../../shared/drive/labsDriveWriteBaseline';

export interface OriginalsShardEntry {
  fileId: string;
  updatedAt: string;
}

export interface OriginalsManifest {
  version: 1;
  exportedAt: string;
  originals: Record<string, OriginalsShardEntry>;
}

export interface OriginalsDriveLayout {
  originalsFolderId: string;
  songFolderId: string;
  audioFolderId: string;
  referencesFolderId: string;
  manifestFileId: string;
}

function emptyManifest(): OriginalsManifest {
  return { version: 1, exportedAt: new Date().toISOString(), originals: {} };
}

function parseManifest(json: string): OriginalsManifest {
  const data = JSON.parse(json) as Partial<OriginalsManifest>;
  if (data.version !== 1) throw new Error('Invalid originals manifest');
  return {
    version: 1,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    originals: (data.originals && typeof data.originals === 'object'
      ? data.originals
      : {}) as Record<string, OriginalsShardEntry>,
  };
}

function qFolderInParent(name: string, parentId: string): string {
  return `name='${escapeDriveQueryLiteral(name)}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`;
}

function qJsonInParent(name: string, parentId: string): string {
  return `name='${escapeDriveQueryLiteral(name)}' and mimeType='application/json' and '${parentId}' in parents and trashed=false`;
}

async function ensureSubfolder(accessToken: string, name: string, parentId: string): Promise<string> {
  const list = await driveListFiles(accessToken, qFolderInParent(name, parentId));
  const existing = (list.files?.[0] as { id?: string } | undefined)?.id;
  if (existing) return existing;
  const created = await driveCreateFolder(accessToken, name, parentId);
  return created.id;
}

export async function ensureOriginalsDriveLayout(accessToken: string): Promise<OriginalsDriveLayout> {
  const meta = await getSyncMeta();
  if (meta.originalsFolderId && meta.originalsManifestFileId) {
    const songFolderId = await ensureSubfolder(
      accessToken,
      ENCORE_ORIGINALS_SHARD_SONG_FOLDER,
      meta.originalsFolderId,
    );
    const audioFolderId = await ensureSubfolder(
      accessToken,
      ENCORE_ORIGINALS_AUDIO_FOLDER,
      meta.originalsFolderId,
    );
    const referencesFolderId = await ensureSubfolder(
      accessToken,
      ENCORE_ORIGINALS_REFERENCES_FOLDER,
      meta.originalsFolderId,
    );
    return {
      originalsFolderId: meta.originalsFolderId,
      songFolderId,
      audioFolderId,
      referencesFolderId,
      manifestFileId: meta.originalsManifestFileId,
    };
  }

  const base = await ensureEncoreDriveLayout(accessToken);
  const originalsFolderId = await ensureSubfolder(
    accessToken,
    ENCORE_ORIGINALS_FOLDER,
    base.rootFolderId,
  );
  const [songFolderId, audioFolderId, referencesFolderId] = await Promise.all([
    ensureSubfolder(accessToken, ENCORE_ORIGINALS_SHARD_SONG_FOLDER, originalsFolderId),
    ensureSubfolder(accessToken, ENCORE_ORIGINALS_AUDIO_FOLDER, originalsFolderId),
    ensureSubfolder(accessToken, ENCORE_ORIGINALS_REFERENCES_FOLDER, originalsFolderId),
  ]);

  const manifestList = await driveListFiles(
    accessToken,
    qJsonInParent(ENCORE_ORIGINALS_MANIFEST_FILE, originalsFolderId),
  );
  let manifestFileId = (manifestList.files?.[0] as { id?: string } | undefined)?.id;
  if (!manifestFileId) {
    const created = await driveCreateJsonFile(
      accessToken,
      JSON.stringify(emptyManifest()),
      ENCORE_ORIGINALS_MANIFEST_FILE,
      [originalsFolderId],
    );
    manifestFileId = created.id;
  }

  await patchSyncMeta({
    originalsFolderId,
    originalsManifestFileId: manifestFileId,
  });

  return { originalsFolderId, songFolderId, audioFolderId, referencesFolderId, manifestFileId };
}

async function readManifest(accessToken: string, manifestFileId: string): Promise<OriginalsManifest> {
  const raw = await driveGetMedia(accessToken, manifestFileId);
  if (!raw.trim()) return emptyManifest();
  return parseManifest(raw);
}

async function writeManifest(
  accessToken: string,
  manifestFileId: string,
  manifest: OriginalsManifest,
  ifMatch: string | undefined,
): Promise<{ modifiedTime?: string }> {
  return drivePatchJsonMedia(
    accessToken,
    manifestFileId,
    JSON.stringify({ ...manifest, exportedAt: new Date().toISOString() }),
    ifMatch,
  );
}

function isOriginalDirty(row: DirtySyncRow): boolean {
  return row.kind === 'original';
}

/** Names the Originals sync in the write-baseline errors. */
const ORIGINALS_DRIVE_WRITE_LABEL = 'Encore Originals';

/**
 * Push dirty `original` rows to Drive shards.
 *
 * Writes only over shard versions this device already merged. When another device has saved a
 * row since (or this device never recorded which version it holds), the push pulls and merges
 * that row first, then writes once more. The manifest write is pinned with If-Match, so a manifest
 * save that lands mid-push is pulled, not overwritten. Shard writes carry no If-Match: two devices
 * pushing the same song within seconds can still overwrite each other's shard (PROCESS_BACKLOG).
 */
export async function pushOriginalsDirtyShards(accessToken: string): Promise<number> {
  if ((await takeDirtyRows()).filter(isOriginalDirty).length === 0) return 0;
  const layout = await ensureOriginalsDriveLayout(accessToken);
  let drained = 0;
  await runLabsDriveWriteWithReconcile({
    appFolderName: ORIGINALS_DRIVE_WRITE_LABEL,
    writeOnce: async () => {
      drained = await pushOriginalsShardsOnce(accessToken, layout);
    },
    reconcile: async () => {
      await pullChangedOriginalsShards(accessToken);
      return true;
    },
  });
  return drained;
}

async function pushOriginalsShardsOnce(accessToken: string, layout: OriginalsDriveLayout): Promise<number> {
  const dirty = (await takeDirtyRows()).filter(isOriginalDirty);
  if (dirty.length === 0) return 0;

  // Version before content: if the manifest moves between the two reads, the If-Match on the
  // write below fails instead of writing over the newer copy.
  const manifestMeta = await driveGetFileMetadata(accessToken, layout.manifestFileId, 'id,modifiedTime');
  const manifest = await readManifest(accessToken, layout.manifestFileId);
  const syncedClocks = { ...((await getSyncMeta()).originalsSyncedClocks ?? {}) };
  for (const entry of dirty) {
    const onDrive = manifest.originals[entry.rowId];
    if (onDrive && onDrive.updatedAt !== syncedClocks[entry.rowId]) {
      throw new LabsDriveRemoteChangedError(ORIGINALS_DRIVE_WRITE_LABEL);
    }
  }
  const drainedIds: string[] = [];

  for (const entry of dirty) {
    // A delete whose row is back locally was superseded: the pull found an edit made on another
    // device after the delete, which outranks it (see the tombstone rule in the pull).
    const supersededDelete = entry.op === 'delete' && (await encoreDb.originals.get(entry.rowId)) !== undefined;
    if (entry.op === 'delete' && !supersededDelete) {
      const existing = manifest.originals[entry.rowId];
      if (existing?.fileId) {
        try {
          await driveTrashFile(accessToken, existing.fileId);
        } catch (e) {
          // Manifest entry is removed either way; an orphaned shard file on
          // Drive is harmless but worth a trace for support.
          console.warn('[encore-originals] failed to trash deleted original shard', e);
        }
      }
      delete manifest.originals[entry.rowId];
      delete syncedClocks[entry.rowId];
      drainedIds.push(entry.id);
      continue;
    }
    const row = await encoreDb.originals.get(entry.rowId);
    if (!row) {
      const existing = manifest.originals[entry.rowId];
      if (existing?.fileId) {
        try {
          await driveTrashFile(accessToken, existing.fileId);
        } catch {
          /* ignore */
        }
      }
      delete manifest.originals[entry.rowId];
      delete syncedClocks[entry.rowId];
      drainedIds.push(entry.id);
      continue;
    }
    const body = JSON.stringify(row);
    const existing = manifest.originals[row.id];
    if (existing?.fileId) {
      try {
        await drivePatchJsonMedia(accessToken, existing.fileId, body, undefined);
        manifest.originals[row.id] = { fileId: existing.fileId, updatedAt: row.updatedAt };
      } catch {
        const created = await driveCreateJsonFile(
          accessToken,
          body,
          `${row.id}.json`,
          [layout.songFolderId],
        );
        manifest.originals[row.id] = { fileId: created.id, updatedAt: row.updatedAt };
      }
    } else {
      const created = await driveCreateJsonFile(
        accessToken,
        body,
        `${row.id}.json`,
        [layout.songFolderId],
      );
      manifest.originals[row.id] = { fileId: created.id, updatedAt: row.updatedAt };
    }
    syncedClocks[row.id] = row.updatedAt;
    drainedIds.push(entry.id);
  }

  const written = await writeManifest(accessToken, layout.manifestFileId, manifest, manifestMeta.etag);
  await clearDirtyRows(drainedIds);

  const localMax = maxOriginalsClock(await encoreDb.originals.toArray());
  await patchSyncMeta({
    // The PATCH response names the version this device wrote; a read after it could be newer.
    originalsManifestRevision: written.modifiedTime,
    originalsSyncedClocks: syncedClocks,
    lastSyncedOriginalsMaxUpdatedAt: localMax,
    lastSuccessfulPushAt: new Date().toISOString(),
  });

  return drainedIds.length;
}

/** Drive no longer has the shard, or it is not JSON. Retrying cannot help; other errors can. */
function isUnreadableShard(e: unknown): boolean {
  return (e instanceof DriveHttpError && e.status === 404) || e instanceof SyntaxError;
}

/** Incremental pull for originals shards. */
export async function pullChangedOriginalsShards(accessToken: string): Promise<number> {
  const layout = await ensureOriginalsDriveLayout(accessToken);
  const manifest = await readManifest(accessToken, layout.manifestFileId);
  const local = new Map((await encoreDb.originals.toArray()).map((s) => [s.id, s] as const));
  const unpushedOps = new Map(
    (await takeDirtyRows()).filter(isOriginalDirty).map((d) => [d.rowId, d.op] as const),
  );
  const unpushed = new Set(unpushedOps.keys());
  const syncedClocks = { ...((await getSyncMeta()).originalsSyncedClocks ?? {}) };
  const tombstonesAtStart = (await encoreDb.repertoireExtras.get('default'))?.deletedOriginalIds ?? {};
  let pulled = 0;

  for (const [id, entry] of Object.entries(manifest.originals)) {
    const localRow = local.get(id);
    // A pending delete with no tombstone (undoing a create records none) has no clock for the
    // tombstone rule below to judge, so re-inserting the row would quietly undo it. It stands.
    if (!localRow && unpushedOps.get(id) === 'delete' && tombstonesAtStart[id] === undefined) {
      syncedClocks[id] = entry.updatedAt;
      continue;
    }
    if (localRow && unpushed.has(id)) {
      // Unpushed edits: the clocks cannot say whether local includes the shard. The local clock
      // is newer only because of this device's own edit, and older after an undo. What says so is
      // whether Drive still holds the version this device last merged. If it does, merging it
      // back would restore what the edit or undo removed; if not, the push would overwrite
      // another device's save, so merge it first.
      if (syncedClocks[id] === entry.updatedAt) continue;
    } else if (localRow && localRow.updatedAt >= entry.updatedAt) {
      // Skip network when local clock wins. Callers that bump `updatedAt` without user content
      // (e.g. remap heals) must use `preserveUpdatedAt` so richer remote shards stay pullable.
      syncedClocks[id] = entry.updatedAt;
      continue;
    }
    let remoteRow: EncoreOriginalSong;
    try {
      const raw = await driveGetMedia(accessToken, entry.fileId);
      remoteRow = normalizeEncoreOriginalSong(
        JSON.parse(raw) as EncoreOriginalSong & {
          tags?: string[];
          status?: string;
          brainstormMarkdown?: string;
        },
      );
    } catch (e) {
      if (!isUnreadableShard(e)) throw e;
      // One missing or corrupt shard must not stop every other song syncing. There is nothing to
      // merge, so record its version: the push then rewrites the shard from local.
      console.warn(`[encore-originals] shard for ${id} is missing or unreadable; kept the local copy`, e);
      if (localRow) syncedClocks[id] = entry.updatedAt;
      continue;
    }
    // Content-aware: newer sparse shard must not wipe richer local compound fields (ADR 0019).
    const row = localRow ? mergeOriginalSongPreservingContent(localRow, remoteRow) : remoteRow;
    await encoreDb.originals.put(row);
    // If merge preserved local-only content, push so Drive gets the healed shard.
    if (localRow && JSON.stringify(row) !== JSON.stringify(remoteRow)) {
      await markDirtyRow('original', row.id, 'upsert');
    }
    syncedClocks[id] = entry.updatedAt;
    pulled += 1;
  }
  await patchSyncMeta({ originalsSyncedClocks: syncedClocks });

  // Deletes are driven by tombstones, never by manifest absence.
  //
  // P0 data-loss fix: this loop used to delete every local original missing from the remote
  // manifest. Manifest absence cannot distinguish "deleted on another device" from "created here
  // and not pushed yet" — and a freshly-created Drive layout writes an *empty* manifest
  // (`ensureOriginalsDriveLayout`), so a first sign-in from a device holding local originals wiped
  // all of them. Now a local original is removed only when it carries a tombstone whose clock is at
  // or newer than the row's `updatedAt`, matching the song/performance semantics in
  // `filterTombstonedRows`. An original edited after its delete supersedes the tombstone and lives.
  const extras = await encoreDb.repertoireExtras.get('default');
  const tombstones = extras?.deletedOriginalIds;
  if (tombstones && Object.keys(tombstones).length > 0) {
    // Re-read AFTER the pull loop. Judging the pre-pull snapshot would compare a stale `updatedAt`
    // and delete a row this very pull had just refreshed from a newer remote shard — the
    // cross-device restore-after-delete case (B1) that clock supersede exists to protect.
    for (const row of await encoreDb.originals.toArray()) {
      const deletedAt = tombstones[row.id];
      if (deletedAt === undefined || deletedAt < row.updatedAt) continue;
      await encoreDb.originals.delete(row.id);
      await deleteOriginalTakeBlobsForSong(row.id);
      // Propagate the delete so the pusher trashes the shard and drops the manifest entry.
      // Local-only removal leaves the row in the manifest, and the next pull re-inserts it —
      // a deleted song flapping in and out on alternating syncs.
      await markDirtyRow('original', row.id, 'delete');
      pulled += 1;
    }
  }

  // Reclaim audio left behind by earlier local deletes (kept around for undo).
  await pruneOrphanedOriginalTakeBlobs();

  return pulled;
}
