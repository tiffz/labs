import { encoreDb, getSyncMeta } from '../db/encoreDb';
import { inLibraryTransaction, saveLibraryRows } from '../db/libraryWrites';
import type { EncorePerformance, EncoreSong } from '../types';
import { sameJson } from '../utils/sameJson';
import {
  driveGetRevisionMedia,
  driveListRevisions,
  type DriveRevisionRow,
} from './driveFetch';
import { ensureEncoreDriveLayout } from './bootstrapFolders';
import {
  readEncoreDriveUndoSnapshots,
  snapshotEncoreRepertoireBeforeSync,
} from './encoreDriveUndoSnapshots';
import {
  buildDataRecoveryPlan,
  buildSongRestore,
  type RecoveryCategory,
  type RepertoireHistorySnapshot,
  type SongRecoveryEntry,
} from './encoreDataRecovery';
import { parseRepertoireWire } from './repertoireWire';
import { pullRepertoireFromDrive, saveRepertoire } from './repertoireSync';

export type RecoveryScanResult = {
  /** Songs with recoverable lost content (richest/most-recoverable first). */
  entries: SongRecoveryEntry[];
  /** How many Drive revisions were scanned (for "scanned N versions" copy). */
  revisionsScanned: number;
  /** Revisions that failed to parse (corrupt / non-repertoire content) — skipped, not fatal. */
  revisionsSkipped: number;
  /** Local pre-sync undo snapshots also folded into the scan (Drive-pruned content may survive here). */
  localSnapshotsScanned: number;
};

/** Per-song restore selection: which recoverable categories the user ticked for this song. */
export type RecoverySelection = Record<string, RecoveryCategory[]>;

async function resolveRepertoireFileId(accessToken: string): Promise<string> {
  const meta = await getSyncMeta();
  if (meta.repertoireFileId) return meta.repertoireFileId;
  const layout = await ensureEncoreDriveLayout(accessToken);
  return layout.repertoireFileId;
}

/** Parse local undo snapshots into recovery sources. Drive prunes old revisions; these may not be. */
async function readLocalSnapshots(): Promise<RepertoireHistorySnapshot[]> {
  const snapshots: RepertoireHistorySnapshot[] = [];
  for (const snap of await readEncoreDriveUndoSnapshots()) {
    try {
      const wire = parseRepertoireWire(snap.wireJson);
      snapshots.push({
        sourceId: `local:${snap.createdAt}`,
        modifiedTime: new Date(snap.createdAt).toISOString(),
        songs: wire.songs,
        performances: wire.performances,
      });
    } catch {
      /* skip corrupt snapshot */
    }
  }
  return snapshots;
}

/**
 * Scan the revision history of `repertoire_data.json` (plus local pre-sync snapshots) and
 * reconstruct, per song, the richest copy of every entity. Returns only content the current library
 * is missing (deleted songs, lost media/resources/lyrics/journal, deleted performances), so the user
 * is never offered a no-op or a downgrade.
 */
export async function scanRepertoireHistoryForRecovery(
  accessToken: string,
): Promise<RecoveryScanResult> {
  const fileId = await resolveRepertoireFileId(accessToken);
  const revisionRows: DriveRevisionRow[] = await driveListRevisions(accessToken, fileId);

  const snapshots: RepertoireHistorySnapshot[] = [];
  let revisionsSkipped = 0;
  for (const row of revisionRows) {
    if (!row.id) continue;
    try {
      const raw = await driveGetRevisionMedia(accessToken, fileId, row.id);
      const wire = parseRepertoireWire(raw);
      snapshots.push({
        sourceId: `rev:${row.id}`,
        modifiedTime: row.modifiedTime,
        songs: wire.songs,
        performances: wire.performances,
      });
    } catch {
      revisionsSkipped += 1;
    }
  }

  const localSnapshots = await readLocalSnapshots();
  snapshots.push(...localSnapshots);

  const current = {
    songs: await encoreDb.songs.toArray(),
    performances: await encoreDb.performances.toArray(),
  };
  const entries = buildDataRecoveryPlan(current, snapshots);
  return {
    entries,
    revisionsScanned: revisionRows.length,
    revisionsSkipped,
    localSnapshotsScanned: localSnapshots.length,
  };
}

export type RecoveryApplyResult = {
  songsRestored: number;
  performancesRestored: number;
};

/**
 * Apply the selected recovery categories per song: add only the chosen categories' fields from the
 * recovered superset to the live row (or recreate a deleted song), recreate any selected deleted
 * performances, and send the result like any other change.
 */
export async function applyDataRecovery(
  accessToken: string,
  entries: SongRecoveryEntry[],
  selection: RecoverySelection,
): Promise<RecoveryApplyResult> {
  const hasWork = Object.values(selection).some((cats) => cats.length > 0);
  if (!hasWork) return { songsRestored: 0, performancesRestored: 0 };

  // Drive's copy first. Then what comes back is added to what other devices saved since the scan, and
  // is newer than any delete record of it.
  await pullRepertoireFromDrive(accessToken, await resolveRepertoireFileId(accessToken));
  await snapshotEncoreRepertoireBeforeSync('pre-merge');

  const restored = await inLibraryTransaction(async () => {
    const updatedAt = new Date().toISOString();
    const songs: EncoreSong[] = [];
    const performances: EncorePerformance[] = [];
    for (const entry of entries) {
      const categories = selection[entry.songId] ?? [];
      const liveSong = await encoreDb.songs.get(entry.songId);
      const song = buildSongRestore(entry, liveSong, categories);
      if (song && !sameJson(song, liveSong)) songs.push({ ...song, updatedAt });

      if (!categories.includes('deletedPerformances')) continue;
      for (const performance of entry.recoveredPerformances) {
        const isBack = await encoreDb.performances.get(performance.id);
        if (!isBack) performances.push({ ...performance, updatedAt });
      }
    }
    await saveLibraryRows({ songs, performances });
    return { songsRestored: songs.length, performancesRestored: performances.length };
  });

  // A song that both sides changed still has to be asked about. Then the next full sync sends this.
  const { error } = await saveRepertoire(accessToken, { autoPushAllowed: true });
  if (error) throw new Error(error);
  return restored;
}
