/**
 * Real Drive upload/download for Lyrefly project packages (Phase 7).
 *
 * Layout on Drive: `Tiff Zhang Labs/Lyrefly/projects/{projectId}/` mirrors the flat-file tree from
 * {@link projectPackageToFiles} (`project.json`, `layout.json`, `script/`, `pages/{nodeId}/`,
 * `visual-dev/`, `archive/`, `snapshots/`) plus binary sidecars not covered by that map
 * (`pages/{nodeId}/revisions/{fileName}`, `visual-dev/assets/{fileName}`).
 *
 * Efficiency: uploads are driven by the `dirtySync` ledger (`listLyreflyDirtyRows`) so an idle
 * device with no local edits does no Drive work on auto-push.
 *
 * Every package text file is written only over the Drive version this device already merged
 * (`lyreflyPackageFileBaselines.ts`). A package that moved on Drive is refused whole, its pull is
 * marked pending, and the portfolio write path pulls, merges and writes again.
 */
import {
  driveCreateFolder,
  driveGetMedia,
  driveGetMediaArrayBuffer,
  driveListFiles,
  driveUploadFileResumable,
  type DriveFileListRow,
} from '../../shared/drive/driveFetch';
import { LABS_DRIVE_APP_FOLDER_LYREFLY } from '../../shared/drive/labsDrivePortfolioLayout';
import { LabsDriveRemoteChangedError } from '../../shared/drive/labsDriveWriteBaseline';
import type { LabsDriveSidecarUploadOptions } from '../../shared/drive/labsPortfolioDriveBackupTypes';
import { verifyUploadedSidecarSize } from '../../shared/drive/verifyUploadedSidecarSize';
import { lyreflyDb, listLyreflyDirtyRows, clearLyreflyDirtyRow } from '../db/lyreflyDb';
import type { ComicProjectSummary } from '../types';
import {
  LYREFLY_ARCHIVE_FILE,
  LYREFLY_ARCHIVE_FOLDER,
  LYREFLY_DRIVE_PROJECTS_FOLDER,
  LYREFLY_LAYOUT_FILE,
  LYREFLY_PAGES_FOLDER,
  LYREFLY_PAGE_NODE_FILE,
  LYREFLY_PAGE_REVISIONS_FILE,
  LYREFLY_PAGE_REVISIONS_FOLDER,
  LYREFLY_PROJECT_FILE,
  LYREFLY_SCRIPT_FOLDER,
  LYREFLY_SCRIPT_JSON_FILE,
  LYREFLY_SCRIPT_MD_FILE,
  LYREFLY_SNAPSHOTS_FOLDER,
  LYREFLY_VISUAL_DEV_ASSETS_FOLDER,
  LYREFLY_VISUAL_DEV_FOLDER,
  LYREFLY_VISUAL_DEV_INDEX_FILE,
} from './constants';
import type { LyreflySyncPayload } from './lyreflyDriveEnvelope';
import { applyLyreflyProjectPackageToDb, buildLyreflyProjectPackageFromDb } from './lyreflyProjectPackageDb';
import {
  downloadMissingSketchCanvases,
  downloadPageCanvasManifestAndComposite,
  uploadDirtyProjectCanvases,
  uploadDirtySketchCanvases,
} from './lyreflyCanvasDriveSync';
import { downloadMissingLyreflySketchbookBlobs, uploadLyreflySketchbookBlobs } from './lyreflySketchbookSync';
import { recordLyreflyPackageFileBaselines } from './lyreflyPackageFileBaselines';
import {
  isDriveMovedPastThisDevice,
  planPackageTextWrites,
  writePlannedPackageTextFiles,
} from './lyreflyPackageTextWrites';
import {
  backfillLyreflyPackagePullsOnce,
  clearLyreflyPackagePullPending,
  isLyreflyPackagePullPending,
  markLyreflyPackagePullPending,
} from './lyreflyPendingPackagePulls';
import { projectPackageFromFiles, projectPackageToFiles, type LyreflyProjectPackageFiles } from './projectPackage';
import { parseLayoutWire } from './projectPackageWire';
import { escapeDriveQueryLiteral } from '../../shared/drive/escapeDriveQueryLiteral';
import { formatMissingSidecarsMessage, runSidecarBatch } from '../../shared/drive/sidecarBatchTolerance';

/**
 * Comics whose Drive folder had no `project.json` on the last pull attempt. Kept in memory so the
 * reconcile retry can name the comic and point the user to confirmed replace instead of looping on
 * a generic "Drive changed again" message.
 */
const missingProjectJsonIds = new Set<string>();

type FolderCache = Map<string, Promise<string>>;

function escapeDriveQueryValue(value: string): string {
  return escapeDriveQueryLiteral(value);
}

async function findChildFolderId(
  accessToken: string,
  parentId: string,
  name: string,
): Promise<string | undefined> {
  const q = `name='${escapeDriveQueryValue(name)}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`;
  const list = await driveListFiles(accessToken, q);
  return (list.files?.[0] as DriveFileListRow | undefined)?.id;
}

async function ensureChildFolder(
  accessToken: string,
  cache: FolderCache,
  parentId: string,
  name: string,
): Promise<string> {
  const key = `${parentId}/${name}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = (async () => {
    const existingId = await findChildFolderId(accessToken, parentId, name);
    if (existingId) return existingId;
    const created = await driveCreateFolder(accessToken, name, parentId);
    return created.id;
  })();
  cache.set(key, promise);
  return promise;
}

async function resolveFolderPath(
  accessToken: string,
  cache: FolderCache,
  rootId: string,
  segments: readonly string[],
): Promise<string> {
  let currentId = rootId;
  for (const segment of segments) {
    currentId = await ensureChildFolder(accessToken, cache, currentId, segment);
  }
  return currentId;
}

async function uploadOneLyreflyProjectPackage(
  accessToken: string,
  cache: FolderCache,
  projectFolderId: string,
  projectId: string,
  dirtyCanvasPageIds: readonly string[],
  onLabel: (label: string) => void,
  options: LabsDriveSidecarUploadOptions,
  adoptUnrecorded: boolean,
): Promise<{ uploaded: boolean; stillDirtyCanvasPageIds: Set<string> }> {
  let pkg = await buildLyreflyProjectPackageFromDb(projectId);
  if (!pkg) return { uploaded: false, stillDirtyCanvasPageIds: new Set() };

  // Fail-closed: package JSON is only written after every sidecar this package
  // references has landed on Drive. A missing/empty local blob means we cannot
  // produce a complete package — skip the JSON write and keep the dirty ledger
  // so nothing on Drive claims content we did not upload.
  const missingSidecars: string[] = [];

  // Sidecars before envelope: upload blobs first so JSON serialized below carries their driveFileId.
  for (const entry of pkg.pageNodes.values()) {
    const revisionsNeedingUpload = entry.revisions.filter((r) => !r.driveFileId);
    if (revisionsNeedingUpload.length === 0) continue;
    const pageFolderId = await resolveFolderPath(accessToken, cache, projectFolderId, [
      LYREFLY_PAGES_FOLDER,
      entry.node.id,
    ]);
    const revisionsFolderId = await resolveFolderPath(accessToken, cache, pageFolderId, [
      LYREFLY_PAGE_REVISIONS_FOLDER,
    ]);
    for (const revision of revisionsNeedingUpload) {
      const blobRow = await lyreflyDb.revisionBlobs.get(revision.id);
      if (!blobRow?.blob || blobRow.blob.size <= 0) {
        missingSidecars.push(`page art “${revision.label}”`);
        continue;
      }
      onLabel(`Uploading page art: ${revision.label}`);
      const file = new File([blobRow.blob], revision.fileName, { type: revision.mimeType });
      const { id } = await driveUploadFileResumable(accessToken, file, [revisionsFolderId], revision.fileName);
      await verifyUploadedSidecarSize(accessToken, id, file.size, `page art “${revision.label}”`);
      await lyreflyDb.pageRevisions.update(revision.id, { driveFileId: id });
    }
  }

  const assetsNeedingUpload = pkg.visualDevAssets.filter((a) => !a.driveFileId && a.fileName);
  if (assetsNeedingUpload.length > 0) {
    const assetsFolderId = await resolveFolderPath(accessToken, cache, projectFolderId, [
      LYREFLY_VISUAL_DEV_FOLDER,
      LYREFLY_VISUAL_DEV_ASSETS_FOLDER,
    ]);
    for (const asset of assetsNeedingUpload) {
      const blobRow = await lyreflyDb.visualDevBlobs.get(asset.id);
      if (!blobRow?.blob || blobRow.blob.size <= 0) {
        missingSidecars.push(`visual dev “${asset.title}”`);
        continue;
      }
      onLabel(`Uploading visual dev: ${asset.title}`);
      const fileName = asset.fileName as string;
      const file = new File([blobRow.blob], fileName, { type: asset.mimeType ?? 'application/octet-stream' });
      const { id } = await driveUploadFileResumable(accessToken, file, [assetsFolderId], fileName);
      await verifyUploadedSidecarSize(accessToken, id, file.size, `visual dev “${asset.title}”`);
      await lyreflyDb.visualDevAssets.update(asset.id, { driveFileId: id });
    }
  }

  if (missingSidecars.length > 0) {
    console.warn(
      `[lyrefly-drive] project ${projectId}: skipped package JSON write — local blobs missing for ${missingSidecars.join(', ')}`,
    );
    return { uploaded: false, stillDirtyCanvasPageIds: new Set() };
  }

  let stillDirtyCanvasPageIds = new Set<string>();
  const allProjectPageIds = options.intentionalReplace
    ? (await lyreflyDb.pageCanvasDocs.where('projectId').equals(projectId).primaryKeys())
    : [];
  const targetCanvasPageIds = options.intentionalReplace
    ? [...new Set([...dirtyCanvasPageIds, ...allProjectPageIds])]
    : dirtyCanvasPageIds;
  if (targetCanvasPageIds.length > 0) {
    const resolveDir = (segments: readonly string[]) =>
      resolveFolderPath(accessToken, cache, projectFolderId, segments);
    const canvasOutcome = await uploadDirtyProjectCanvases(accessToken, resolveDir, targetCanvasPageIds, onLabel);
    if (!canvasOutcome.allSucceeded) {
      return { uploaded: false, stillDirtyCanvasPageIds: canvasOutcome.stillDirtyPageIds };
    }
    stillDirtyCanvasPageIds = canvasOutcome.stillDirtyPageIds;
  }

  // Re-read so JSON reflects driveFileIds set above.
  pkg = await buildLyreflyProjectPackageFromDb(projectId);
  if (!pkg) return { uploaded: false, stillDirtyCanvasPageIds };
  const plan = await planPackageTextWrites(
    accessToken,
    (segments) => resolveFolderPath(accessToken, cache, projectFolderId, segments),
    projectId,
    projectPackageToFiles(pkg),
    options,
    adoptUnrecorded,
  );
  await writePlannedPackageTextFiles(accessToken, projectId, plan);
  return { uploaded: true, stillDirtyCanvasPageIds };
}

/**
 * `uploadSidecars` for {@link lyreflyPortfolioDriveBackupConfig}.
 * Uploads dirty-ledger projects plus any local project that never received a Drive folder id
 * (create-before-dirty, pre-ledger work, or auto-push that never flushed).
 */
export async function uploadLyreflyProjectSidecars(
  accessToken: string,
  appFolderId: string,
  _local: LyreflySyncPayload,
  onLabel: (label: string) => void,
  options: LabsDriveSidecarUploadOptions = { intentionalReplace: false },
): Promise<void> {
  // Sketchbook files first: the envelope written after this names their Drive ids.
  const sketchbookCache: FolderCache = new Map();
  await uploadLyreflySketchbookBlobs(
    accessToken,
    (name) => resolveFolderPath(accessToken, sketchbookCache, appFolderId, [name]),
    onLabel,
  );

  const dirtyRows = await listLyreflyDirtyRows();
  const dirtySketchCanvasIds = dirtyRows
    .filter((r) => r.kind === 'page_canvas' && !r.projectId)
    .map((r) => r.rowId);
  if (dirtySketchCanvasIds.length > 0) {
    const syncedSketches = await uploadDirtySketchCanvases(
      accessToken,
      (segments) => resolveFolderPath(accessToken, sketchbookCache, appFolderId, segments),
      dirtySketchCanvasIds,
      onLabel,
    );
    for (const sketchPageId of syncedSketches) {
      await clearLyreflyDirtyRow('page_canvas', sketchPageId);
    }
  }

  const projectIds = new Set(
    dirtyRows.map((r) => r.projectId).filter((id): id is string => Boolean(id)),
  );
  const allProjects = await lyreflyDb.projects.toArray();
  for (const project of allProjects) {
    if (!project.projectFolderId || options.intentionalReplace) projectIds.add(project.id);
  }
  if (projectIds.size === 0) return;

  const cache: FolderCache = new Map();
  const projectsFolderId = await resolveFolderPath(accessToken, cache, appFolderId, [LYREFLY_DRIVE_PROJECTS_FOLDER]);
  const orderedIds = [...projectIds];
  // The first comic Drive refused. Every comic is still tried, so the one pull that follows
  // fetches all of them, not one per failed write.
  let refused: unknown = null;

  for (let i = 0; i < orderedIds.length; i += 1) {
    const projectId = orderedIds[i];
    if (!projectId) continue;
    const dirtyForProject = dirtyRows.filter((r) => r.projectId === projectId);
    const dirtyCanvasPageIds = dirtyForProject
      .filter((r) => r.kind === 'page_canvas' && r.action === 'upsert')
      .map((r) => r.rowId);
    const project = await lyreflyDb.projects.get(projectId);
    if (!project) {
      // Deleted locally before upload ran — nothing to push; drop the stale ledger entries.
      for (const row of dirtyForProject) await clearLyreflyDirtyRow(row.kind, row.rowId);
      continue;
    }
    onLabel(`Uploading project ${i + 1} of ${orderedIds.length}: ${project.title}`);
    // A comic with no folder id here was created here, or is a stub the gallery listed that has
    // not downloaded yet. Only a comic this device holds may adopt files it has no version for.
    const adoptUnrecorded = Boolean(project.projectFolderId) && !isLyreflyPackagePullPending(project.id);
    const projectFolderId = await resolveFolderPath(accessToken, cache, projectsFolderId, [project.id]);
    if (project.projectFolderId !== projectFolderId) {
      await lyreflyDb.projects.update(project.id, { projectFolderId });
    }
    let result: { uploaded: boolean; stillDirtyCanvasPageIds: Set<string> };
    try {
      result = await uploadOneLyreflyProjectPackage(
        accessToken,
        cache,
        projectFolderId,
        project.id,
        dirtyCanvasPageIds,
        onLabel,
        options,
        adoptUnrecorded,
      );
    } catch (e) {
      if (!isDriveMovedPastThisDevice(e)) throw e;
      // The pull that follows must download this package even when its gallery clock looks
      // current, or the retry would be refused again.
      markLyreflyPackagePullPending(project.id);
      if (missingProjectJsonIds.has(project.id)) {
        const label = project.title?.trim() || project.id;
        refused ??= new LabsDriveRemoteChangedError(
          LABS_DRIVE_APP_FOLDER_LYREFLY,
          `Cannot sync “${label}”: its Drive package is missing project.json. Open your account menu and choose “Replace Drive with this device” to rewrite it from this device.`,
        );
      } else {
        refused ??= e;
      }
      continue;
    }
    if (result.uploaded) {
      missingProjectJsonIds.delete(project.id);
      for (const row of dirtyForProject) {
        if (row.kind === 'page_canvas' && result.stillDirtyCanvasPageIds.has(row.rowId)) continue;
        await clearLyreflyDirtyRow(row.kind, row.rowId);
      }
    }
  }
  if (refused) throw refused;
}

async function listChildren(accessToken: string, parentId: string): Promise<DriveFileListRow[]> {
  const rows: DriveFileListRow[] = [];
  let pageToken: string | undefined;
  do {
    const list = await driveListFiles(
      accessToken,
      `'${parentId}' in parents and trashed=false`,
      'nextPageToken,files(id,name,mimeType,parents,modifiedTime)',
      100,
      pageToken,
    );
    rows.push(...(list.files ?? []));
    pageToken = list.nextPageToken;
  } while (pageToken);
  return rows;
}

/**
 * A downloaded package, plus the Drive version of each file in it. The listing's `modifiedTime`
 * is read before the content, so if a file moves in between, the recorded version is the older
 * one and the next write pulls again. Never the reverse.
 */
type DownloadedPackage = {
  files: LyreflyProjectPackageFiles;
  versions: Array<{ relativePath: string; fileId: string; modifiedTime: string | undefined }>;
  /** Page node id → page Drive folder id, only for pages that have a `canvas/` folder. */
  canvasPageFolders: Array<{ pageNodeId: string; pageFolderId: string }>;
};

async function readTextFile(
  accessToken: string,
  into: DownloadedPackage,
  row: DriveFileListRow,
  relativePath: string,
): Promise<void> {
  if (!row.id) return;
  into.files[relativePath] = await driveGetMedia(accessToken, row.id);
  into.versions.push({ relativePath, fileId: row.id, modifiedTime: row.modifiedTime });
}

async function readTextFilesInto(
  accessToken: string,
  into: DownloadedPackage,
  byName: Map<string, DriveFileListRow>,
  entries: Array<{ name: string; path: string }>,
): Promise<void> {
  for (const { name, path } of entries) {
    const row = byName.get(name);
    if (!row?.id) continue;
    await readTextFile(accessToken, into, row, path);
  }
}

async function fetchLyreflyProjectPackageFiles(
  accessToken: string,
  projectFolderId: string,
): Promise<DownloadedPackage> {
  const files: DownloadedPackage = { files: {}, versions: [], canvasPageFolders: [] };
  const root = await listChildren(accessToken, projectFolderId);
  const rootByName = new Map(root.filter((r) => r.name).map((r) => [r.name as string, r]));

  await readTextFilesInto(accessToken, files, rootByName, [
    { name: LYREFLY_PROJECT_FILE, path: 'project.json' },
    { name: LYREFLY_LAYOUT_FILE, path: 'layout.json' },
  ]);

  let listedPageIds: Set<string> | null = null;
  if (files.files['layout.json']) {
    try {
      listedPageIds = new Set(parseLayoutWire(files.files['layout.json']).order);
    } catch {
      listedPageIds = null;
    }
  }

  const scriptFolder = rootByName.get(LYREFLY_SCRIPT_FOLDER);
  if (scriptFolder?.id) {
    const scriptChildren = await listChildren(accessToken, scriptFolder.id);
    const scriptByName = new Map(scriptChildren.filter((r) => r.name).map((r) => [r.name as string, r]));
    await readTextFilesInto(accessToken, files, scriptByName, [
      { name: LYREFLY_SCRIPT_MD_FILE, path: 'script/script.md' },
      { name: LYREFLY_SCRIPT_JSON_FILE, path: 'script/script.json' },
    ]);
  }

  const pagesFolder = rootByName.get(LYREFLY_PAGES_FOLDER);
  if (pagesFolder?.id) {
    const pageNodeFolders = await listChildren(accessToken, pagesFolder.id);
    for (const nodeFolder of pageNodeFolders) {
      if (!nodeFolder.id || !nodeFolder.name) continue;
      // Deleted pages leave their old folder on Drive; skip folders that layout.json no longer lists.
      if (listedPageIds && !listedPageIds.has(nodeFolder.name)) continue;
      const nodeChildren = await listChildren(accessToken, nodeFolder.id);
      const nodeByName = new Map(nodeChildren.filter((r) => r.name).map((r) => [r.name as string, r]));
      await readTextFilesInto(accessToken, files, nodeByName, [
        { name: LYREFLY_PAGE_NODE_FILE, path: `pages/${nodeFolder.name}/node.json` },
        { name: LYREFLY_PAGE_REVISIONS_FILE, path: `pages/${nodeFolder.name}/revisions.json` },
      ]);
      if (nodeByName.get('canvas')?.id) {
        files.canvasPageFolders.push({
          pageNodeId: nodeFolder.name,
          pageFolderId: nodeFolder.id,
        });
      }
    }
  }

  const visualDevFolder = rootByName.get(LYREFLY_VISUAL_DEV_FOLDER);
  if (visualDevFolder?.id) {
    const vdChildren = await listChildren(accessToken, visualDevFolder.id);
    const vdByName = new Map(vdChildren.filter((r) => r.name).map((r) => [r.name as string, r]));
    await readTextFilesInto(accessToken, files, vdByName, [
      { name: LYREFLY_VISUAL_DEV_INDEX_FILE, path: 'visual-dev/index.json' },
    ]);
  }

  const archiveFolder = rootByName.get(LYREFLY_ARCHIVE_FOLDER);
  if (archiveFolder?.id) {
    const archiveChildren = await listChildren(accessToken, archiveFolder.id);
    const archiveByName = new Map(archiveChildren.filter((r) => r.name).map((r) => [r.name as string, r]));
    await readTextFilesInto(accessToken, files, archiveByName, [
      { name: LYREFLY_ARCHIVE_FILE, path: 'archive/archive.json' },
    ]);
  }

  const snapshotsFolder = rootByName.get(LYREFLY_SNAPSHOTS_FOLDER);
  if (snapshotsFolder?.id) {
    const snapshotChildren = await listChildren(accessToken, snapshotsFolder.id);
    for (const snap of snapshotChildren) {
      if (!snap.id || !snap.name?.endsWith('.json')) continue;
      await readTextFile(accessToken, files, snap, `snapshots/${snap.name}`);
    }
  }

  return files;
}

async function downloadOneLyreflyProjectPackage(
  accessToken: string,
  summary: ComicProjectSummary,
  onProgress: (label: string) => void,
): Promise<void> {
  const projectFolderId = summary.projectFolderId;
  if (!projectFolderId) return;
  const { files, versions, canvasPageFolders } = await fetchLyreflyProjectPackageFiles(
    accessToken,
    projectFolderId,
  );
  // Stays pending: an empty listing can be transient, and a comic cleared here would let the next
  // push adopt, and overwrite, a package this device never merged.
  if (!files['project.json']) {
    missingProjectJsonIds.add(summary.id);
    return;
  }
  missingProjectJsonIds.delete(summary.id);

  const pkg = projectPackageFromFiles(files);
  await applyLyreflyProjectPackageToDb(pkg);
  // Local now includes these versions, so this device may write over them. Replaces the comic's
  // older records, so files no longer on Drive drop out.
  recordLyreflyPackageFileBaselines(summary.id, versions, { replaceProject: true });
  clearLyreflyPackagePullPending(summary.id);
  // Summary carries the Drive folder id; package JSON may omit it.
  await lyreflyDb.projects.update(summary.id, { projectFolderId });

  for (const { pageNodeId, pageFolderId } of canvasPageFolders) {
    await downloadPageCanvasManifestAndComposite(accessToken, pageFolderId, pageNodeId, summary.id, onProgress);
  }

  for (const entry of pkg.pageNodes.values()) {
    for (const revision of entry.revisions) {
      if (!revision.driveFileId) continue;
      const existing = await lyreflyDb.revisionBlobs.get(revision.id);
      if (existing?.blob && existing.blob.size > 0) continue;
      onProgress(`Downloading page art: ${revision.label}`);
      const bytes = await driveGetMediaArrayBuffer(accessToken, revision.driveFileId);
      await lyreflyDb.revisionBlobs.put({
        revisionId: revision.id,
        blob: new Blob([bytes], { type: revision.mimeType }),
      });
    }
  }

  for (const asset of pkg.visualDevAssets) {
    if (!asset.driveFileId) continue;
    const existing = await lyreflyDb.visualDevBlobs.get(asset.id);
    if (existing?.blob && existing.blob.size > 0) continue;
    onProgress(`Downloading visual dev: ${asset.title}`);
    const bytes = await driveGetMediaArrayBuffer(accessToken, asset.driveFileId);
    await lyreflyDb.visualDevBlobs.put({
      assetId: asset.id,
      blob: new Blob([bytes], { type: asset.mimeType ?? 'application/octet-stream' }),
    });
  }
}

/**
 * `downloadSidecars` for {@link lyreflyPortfolioDriveBackupConfig}. Skips projects that already
 * look fully hydrated, are not behind the gallery summary clock, *and* have no pending pull, so
 * steady-state devices avoid re-listing Drive folders. The pending flag is what lets same-row
 * remote edits (script, captions, publish log) through: the gallery merge has already stamped the
 * remote clock onto the local row by the time this runs, so the clock check alone always passes.
 */
export async function downloadMissingLyreflyProjectSidecars(
  accessToken: string,
  merged: LyreflySyncPayload,
  onProgress: (label: string) => void,
): Promise<void> {
  await downloadMissingLyreflySketchbookBlobs(accessToken, onProgress);
  await downloadMissingSketchCanvases(accessToken, onProgress);

  const candidates = merged.projects.filter((p) => Boolean(p.projectFolderId));
  if (candidates.length === 0) return;
  backfillLyreflyPackagePullsOnce(candidates.map((p) => p.id));

  // One project folder trashed on Drive used to abort this loop, leaving every later project in the
  // library unfetched on every subsequent sync.
  const outcome = await runSidecarBatch(
    candidates,
    async (summary, i) => {
      const localProject = await lyreflyDb.projects.get(summary.id);
      const localPageCount = await lyreflyDb.pageNodes.where('projectId').equals(summary.id).count();
      const remotePageCount = summary.pageCount ?? 0;
      // Never treat an empty local workbench as hydrated (stubs used to copy projectFolderId and
      // skip download when pageCount was 0/undefined). Require local pages when remote has any.
      const pagesCaughtUp =
        localPageCount > 0 && (remotePageCount === 0 || localPageCount >= remotePageCount);
      const clockCaughtUp =
        localProject != null && localProject.updatedAt >= (summary.updatedAt || '');
      if (pagesCaughtUp && clockCaughtUp && !isLyreflyPackagePullPending(summary.id)) return;
      onProgress(`Downloading project ${i + 1} of ${candidates.length}: ${summary.title}`);
      await downloadOneLyreflyProjectPackage(accessToken, summary, onProgress);
    },
    { labelOf: (summary) => summary.title || summary.id },
  );

  const missing = formatMissingSidecarsMessage(outcome);
  if (missing) onProgress(missing);
}

/** `needsSidecarDownload` for {@link lyreflyPortfolioDriveBackupConfig} — synchronous by contract. */
export function lyreflyNeedsSidecarDownload(merged: LyreflySyncPayload): boolean {
  return (
    merged.projects.some((p) => Boolean(p.projectFolderId)) ||
    (merged.sketchbook ?? []).some(
      (s) => !s.deletedAt && (s.kind === 'image' || Object.keys(s.blobDriveFileIds ?? {}).length > 0),
    )
  );
}
