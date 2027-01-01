/**
 * Tiled canvas Drive sync for Lyrefly 2.0 (ADR 0033 B2, B3, B4).
 *
 * - Uploads ONLY dirty `'page_canvas'` pages (or all project pages on intentionalReplace).
 * - Content-addressed immutable tile uploads (`{layerId}__{tx}_{ty}__{hash8}.png`)
 *   and composite preview (`composite__{hash8}.png`), verified before writing `canvas/page.json`.
 * - Preserves pre-sync `baseContentHash` until AFTER fetching and 3-way merging remote
 *   `canvas/page.json` with ETag (`If-Match`) protection + single 412 retry.
 * - Re-checks local `updatedAt` after network upload so edits made mid-sync are never clobbered
 *   or prematurely unmarked dirty.
 * - Eagerly downloads `canvas/page.json` + composite preview for comic pages AND loose sketches;
 *   hydrates 512x512 tiles lazily on page open via `hydrateTileFromDriveIfMissing`.
 */
import {
  DriveHttpError,
  driveCreateJsonFile,
  driveGetFileMetadata,
  driveGetMedia,
  driveGetMediaArrayBuffer,
  driveListFiles,
  drivePatchJsonMedia,
  driveUploadFileResumable,
  type DriveFileListRow,
} from '../../shared/drive/driveFetch';
import { escapeDriveQueryLiteral } from '../../shared/drive/escapeDriveQueryLiteral';
import { LABS_DRIVE_APP_FOLDER_LYREFLY } from '../../shared/drive/labsDrivePortfolioLayout';
import { formatMissingSidecarsMessage, runSidecarBatch } from '../../shared/drive/sidecarBatchTolerance';
import { verifyUploadedSidecarSize } from '../../shared/drive/verifyUploadedSidecarSize';
import { lyreflyDb } from '../db/lyreflyDb';
import {
  LYREFLY_PAGES_FOLDER,
  LYREFLY_PAGE_CANVAS_DOC_FILE,
  LYREFLY_PAGE_CANVAS_FOLDER,
  LYREFLY_PAGE_CANVAS_TILES_FOLDER,
  LYREFLY_SKETCH_CANVASES_FOLDER,
} from './constants';
import type { SerializedImageBytes } from '../studio/engine/canvasEnginePort';
import { mergeLyreflyCanvasDoc } from '../studio/storage/lyreflyCanvasMerge';
import {
  seedIdFromSketchCanvasPageId,
  sketchCanvasPageId,
  tileBlobRowId,
  toExactArrayBuffer,
} from '../studio/storage/lyreflyCanvasStorage';
import type { LyreflyCanvasDoc } from '../studio/types';

export type ResolveDriveFolderFn = (segments: readonly string[]) => Promise<string>;

export interface CanvasUploadOutcome {
  ok: boolean;
  stillDirtyLocally: boolean;
}

export interface ProjectCanvasesUploadOutcome {
  allSucceeded: boolean;
  stillDirtyPageIds: Set<string>;
}

async function findFileByName(
  accessToken: string,
  parentId: string,
  fileName: string,
): Promise<DriveFileListRow | undefined> {
  const q = `name='${escapeDriveQueryLiteral(fileName)}' and '${parentId}' in parents and trashed=false`;
  const list = await driveListFiles(accessToken, q, 'files(id,name,modifiedTime)');
  return list.files?.[0];
}

async function findChildFolder(
  accessToken: string,
  parentId: string | null,
  folderName: string,
): Promise<string | null> {
  const parentClause = parentId ? `'${parentId}' in parents and ` : '';
  const q = `name='${escapeDriveQueryLiteral(folderName)}' and mimeType='application/vnd.google-apps.folder' and ${parentClause}trashed=false`;
  const list = await driveListFiles(accessToken, q, 'files(id,name)');
  return list.files?.[0]?.id ?? null;
}

/** Stamp `baseContentHash = contentHash` on all synced/empty tiles AFTER merge succeeds. */
function stampSyncedTileAncestors(doc: LyreflyCanvasDoc): LyreflyCanvasDoc {
  return {
    ...doc,
    layers: doc.layers.map((layer) => {
      if (!layer.tileRefs || layer.deletedAt) return layer;
      const nextRefs = { ...layer.tileRefs };
      for (const [key, ref] of Object.entries(nextRefs)) {
        if (ref.empty || ref.driveFileId) {
          nextRefs[key] = { ...ref, baseContentHash: ref.contentHash };
        }
      }
      return { ...layer, tileRefs: nextRefs };
    }),
  };
}

function parseRemoteCanvasDoc(raw: string, pageNodeId: string): LyreflyCanvasDoc | null {
  try {
    const parsed = JSON.parse(raw) as LyreflyCanvasDoc;
    if (parsed && parsed.schemaVersion === 1 && parsed.pageNodeId === pageNodeId) {
      return parsed;
    }
    return null;
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}

async function writeMergedCanvasManifestWithEtag(
  accessToken: string,
  canvasFolderId: string,
  pageNodeId: string,
  localWithUploads: LyreflyCanvasDoc,
): Promise<LyreflyCanvasDoc> {
  const existingManifest = await findFileByName(accessToken, canvasFolderId, LYREFLY_PAGE_CANVAS_DOC_FILE);
  if (!existingManifest?.id) {
    const stamped = stampSyncedTileAncestors(localWithUploads);
    await driveCreateJsonFile(
      accessToken,
      JSON.stringify(stamped, null, 2),
      LYREFLY_PAGE_CANVAS_DOC_FILE,
      [canvasFolderId],
    );
    return stamped;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const meta = await driveGetFileMetadata(accessToken, existingManifest.id, 'id,modifiedTime');
    // Do NOT swallow network/HTTP errors on GET — abort rather than clobbering remote state.
    const rawRemote = await driveGetMedia(accessToken, existingManifest.id);
    const parsedRemote = parseRemoteCanvasDoc(rawRemote, pageNodeId);
    const merged = parsedRemote
      ? mergeLyreflyCanvasDoc(localWithUploads, parsedRemote).doc
      : localWithUploads;
    const stamped = stampSyncedTileAncestors(merged);
    try {
      await drivePatchJsonMedia(
        accessToken,
        existingManifest.id,
        JSON.stringify(stamped, null, 2),
        meta.etag,
      );
      return stamped;
    } catch (err) {
      if (err instanceof DriveHttpError && err.status === 412 && attempt === 0) {
        continue;
      }
      throw err;
    }
  }
  throw new Error(`[lyrefly-drive] canvas ${pageNodeId}: manifest conflict persisted after retry`);
}

async function uploadOneCanvasManifestAndTiles(
  accessToken: string,
  canvasFolderId: string,
  tilesFolderId: string,
  pageNodeId: string,
  onLabel: (label: string) => void,
): Promise<CanvasUploadOutcome> {
  const doc = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
  if (!doc) return { ok: true, stillDirtyLocally: false };
  const snapshotUpdatedAt = doc.updatedAt;

  const missingTiles: string[] = [];
  const nextLayers = doc.layers.map((layer) => ({
    ...layer,
    tileRefs: layer.tileRefs ? { ...layer.tileRefs } : undefined,
  }));

  for (const layer of nextLayers) {
    if (layer.deletedAt || !layer.tileRefs) continue;
    for (const [tileKey, ref] of Object.entries(layer.tileRefs)) {
      if (ref.empty || ref.driveFileId) continue;
      const rowId = tileBlobRowId(pageNodeId, layer.id, tileKey);
      const blobRow = await lyreflyDb.canvasTileBlobs.get(rowId);
      if (!blobRow || blobRow.bytes.byteLength <= 0) {
        missingTiles.push(`${layer.name} (${tileKey})`);
        continue;
      }
      onLabel(`Uploading canvas tile: ${layer.name}`);
      const hash8 = ref.contentHash.slice(0, 8) || 'tile';
      const fileName = `${layer.id}__${tileKey}__${hash8}.png`;
      const file = new File([blobRow.bytes], fileName, { type: blobRow.mimeType || 'image/png' });
      const { id } = await driveUploadFileResumable(accessToken, file, [tilesFolderId], fileName);
      await verifyUploadedSidecarSize(accessToken, id, file.size, `canvas tile ${fileName}`);
      // Keep original `baseContentHash` until AFTER 3-way merge against remote page.json!
      layer.tileRefs[tileKey] = {
        ...ref,
        driveFileId: id,
      };
      await lyreflyDb.canvasTileBlobs.update(rowId, { dirty: 0 });
    }
  }

  if (missingTiles.length > 0) {
    console.warn(
      `[lyrefly-drive] canvas ${pageNodeId}: skipped page.json write — missing dirty tiles ${missingTiles.join(', ')}`,
    );
    return { ok: false, stillDirtyLocally: true };
  }

  let compositeDriveFileId = doc.compositeDriveFileId;
  const compositeRow = await lyreflyDb.canvasCompositeBlobs.get(pageNodeId);
  if (compositeRow && compositeRow.bytes.byteLength > 0 && !compositeDriveFileId) {
    const hash8 = (doc.compositeHash ?? compositeRow.contentHash).slice(0, 8) || 'preview';
    const fileName = `composite__${hash8}.png`;
    onLabel('Uploading page preview');
    const file = new File([compositeRow.bytes], fileName, {
      type: compositeRow.mimeType || 'image/png',
    });
    const { id } = await driveUploadFileResumable(accessToken, file, [canvasFolderId], fileName);
    await verifyUploadedSidecarSize(accessToken, id, file.size, `page composite ${fileName}`);
    compositeDriveFileId = id;
    await lyreflyDb.canvasCompositeBlobs.update(pageNodeId, { driveFileId: id });
  }

  const localWithUploads: LyreflyCanvasDoc = {
    ...doc,
    layers: nextLayers,
    compositeDriveFileId,
  };

  const writtenDoc = await writeMergedCanvasManifestWithEtag(
    accessToken,
    canvasFolderId,
    pageNodeId,
    localWithUploads,
  );

  // Re-read Dexie: if the artist drew while network upload was in flight, merge rather than clobber
  // and keep the page marked dirty so the newer strokes push on the next pass.
  const latestLocal = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
  if (latestLocal && latestLocal.updatedAt > snapshotUpdatedAt) {
    const mergedWithFresh = mergeLyreflyCanvasDoc(latestLocal, writtenDoc).doc;
    await lyreflyDb.pageCanvasDocs.put(mergedWithFresh);
    return { ok: true, stillDirtyLocally: true };
  }

  await lyreflyDb.pageCanvasDocs.put(writtenDoc);
  return { ok: true, stillDirtyLocally: false };
}

/** Upload dirty tiled canvases for a comic project before package completion. */
export async function uploadDirtyProjectCanvases(
  accessToken: string,
  resolveProjectFolder: ResolveDriveFolderFn,
  dirtyPageNodeIds: readonly string[],
  onLabel: (label: string) => void,
): Promise<ProjectCanvasesUploadOutcome> {
  let allSucceeded = true;
  const stillDirtyPageIds = new Set<string>();
  for (const pageNodeId of dirtyPageNodeIds) {
    const exists = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
    if (!exists) continue;
    const canvasFolderId = await resolveProjectFolder([
      LYREFLY_PAGES_FOLDER,
      pageNodeId,
      LYREFLY_PAGE_CANVAS_FOLDER,
    ]);
    const tilesFolderId = await resolveProjectFolder([
      LYREFLY_PAGES_FOLDER,
      pageNodeId,
      LYREFLY_PAGE_CANVAS_FOLDER,
      LYREFLY_PAGE_CANVAS_TILES_FOLDER,
    ]);
    const outcome = await uploadOneCanvasManifestAndTiles(
      accessToken,
      canvasFolderId,
      tilesFolderId,
      pageNodeId,
      onLabel,
    );
    if (!outcome.ok) allSucceeded = false;
    if (outcome.stillDirtyLocally) stillDirtyPageIds.add(pageNodeId);
  }
  return { allSucceeded, stillDirtyPageIds };
}

/** Upload dirty standalone loose-sketch layered canvases under `Lyrefly/sketchbook/canvases/{seedId}/`. */
export async function uploadDirtySketchCanvases(
  accessToken: string,
  resolveAppFolder: ResolveDriveFolderFn,
  dirtySketchPageIds: readonly string[],
  onLabel: (label: string) => void,
): Promise<string[]> {
  const clearableIds: string[] = [];
  for (const pageNodeId of dirtySketchPageIds) {
    const seedId = seedIdFromSketchCanvasPageId(pageNodeId);
    if (!seedId) continue;
    const exists = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
    if (!exists) {
      clearableIds.push(pageNodeId);
      continue;
    }
    const canvasFolderId = await resolveAppFolder([
      'sketchbook',
      LYREFLY_SKETCH_CANVASES_FOLDER,
      seedId,
    ]);
    const tilesFolderId = await resolveAppFolder([
      'sketchbook',
      LYREFLY_SKETCH_CANVASES_FOLDER,
      seedId,
      LYREFLY_PAGE_CANVAS_TILES_FOLDER,
    ]);
    const outcome = await uploadOneCanvasManifestAndTiles(
      accessToken,
      canvasFolderId,
      tilesFolderId,
      pageNodeId,
      onLabel,
    );
    if (outcome.ok && !outcome.stillDirtyLocally) {
      clearableIds.push(pageNodeId);
    }
  }
  return clearableIds;
}

async function downloadCanvasFolderManifestAndComposite(
  accessToken: string,
  canvasFolderId: string,
  pageNodeId: string,
  projectId: string | undefined,
  onProgress: (label: string) => void,
): Promise<boolean> {
  const manifestFile = await findFileByName(accessToken, canvasFolderId, LYREFLY_PAGE_CANVAS_DOC_FILE);
  if (!manifestFile?.id) return false;

  const raw = await driveGetMedia(accessToken, manifestFile.id);
  const remoteDoc = parseRemoteCanvasDoc(raw, pageNodeId);
  if (!remoteDoc) return false;

  const localDoc = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
  const merged = localDoc ? mergeLyreflyCanvasDoc(localDoc, remoteDoc).doc : remoteDoc;
  await lyreflyDb.pageCanvasDocs.put({ ...merged, projectId: merged.projectId ?? projectId });

  if (merged.compositeDriveFileId && merged.compositeHash) {
    const existingComp = await lyreflyDb.canvasCompositeBlobs.get(pageNodeId);
    if (!existingComp || existingComp.contentHash !== merged.compositeHash) {
      onProgress('Downloading page preview');
      try {
        const buf = await driveGetMediaArrayBuffer(accessToken, merged.compositeDriveFileId);
        if (buf.byteLength > 0) {
          await lyreflyDb.canvasCompositeBlobs.put({
            pageNodeId,
            projectId,
            contentHash: merged.compositeHash,
            bytes: toExactArrayBuffer(new Uint8Array(buf)),
            mimeType: 'image/png',
            driveFileId: merged.compositeDriveFileId,
            updatedAt: merged.compositeUpdatedAt ?? new Date().toISOString(),
          });
        }
      } catch (err) {
        console.warn(`[lyrefly-drive] canvas ${pageNodeId}: composite preview unavailable`, err);
      }
    }
  }
  return true;
}

/**
 * Download `canvas/page.json` and composite preview for one page node on Drive.
 * Leaves 512x512 tiles lazy so initial sync stays fast and memory-light.
 */
export async function downloadPageCanvasManifestAndComposite(
  accessToken: string,
  pageFolderId: string,
  pageNodeId: string,
  projectId: string | undefined,
  onProgress: (label: string) => void,
): Promise<void> {
  const canvasFolderId = await findChildFolder(accessToken, pageFolderId, LYREFLY_PAGE_CANVAS_FOLDER);
  if (!canvasFolderId) return;
  await downloadCanvasFolderManifestAndComposite(
    accessToken,
    canvasFolderId,
    pageNodeId,
    projectId,
    onProgress,
  );
}

/**
 * Download layered loose-sketch canvas manifests + composites under `Lyrefly/sketchbook/canvases/{seedId}/`.
 * Mirrors updated composites into `sketchbookBlobs` so thumbnails stay current across devices (ADR 0033 B4).
 */
export async function downloadMissingSketchCanvases(
  accessToken: string,
  onProgress: (label: string) => void,
): Promise<void> {
  const activeSeeds = (await lyreflyDb.sketchbookSeeds.toArray()).filter(
    (s) => !s.deletedAt && s.kind === 'image',
  );
  if (activeSeeds.length === 0) return;

  const appFolderId = await findChildFolder(accessToken, null, LABS_DRIVE_APP_FOLDER_LYREFLY);
  if (!appFolderId) return;
  const sketchbookFolderId = await findChildFolder(accessToken, appFolderId, 'sketchbook');
  if (!sketchbookFolderId) return;
  const canvasesFolderId = await findChildFolder(
    accessToken,
    sketchbookFolderId,
    LYREFLY_SKETCH_CANVASES_FOLDER,
  );
  if (!canvasesFolderId) return;

  const seedFolders = await driveListFiles(
    accessToken,
    `'${canvasesFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    'files(id,name)',
    100,
  );
  const folderBySeedId = new Map<string, string>();
  for (const row of seedFolders.files ?? []) {
    if (row.id && row.name) folderBySeedId.set(row.name, row.id);
  }

  const seedsWithFolders = activeSeeds.filter((seed) => folderBySeedId.has(seed.id));
  const outcome = await runSidecarBatch(
    seedsWithFolders,
    async (seed) => {
      const folderId = folderBySeedId.get(seed.id);
      if (!folderId) return;
      const pageNodeId = sketchCanvasPageId(seed.id);
      const downloaded = await downloadCanvasFolderManifestAndComposite(
        accessToken,
        folderId,
        pageNodeId,
        undefined,
        onProgress,
      );
      if (downloaded) {
        const comp = await lyreflyDb.canvasCompositeBlobs.get(pageNodeId);
        if (comp && comp.bytes.byteLength > 0) {
          await lyreflyDb.sketchbookBlobs.put({
            seedId: seed.id,
            blob: new Blob([comp.bytes], { type: comp.mimeType || 'image/png' }),
          });
        }
      }
    },
    { labelOf: (seed) => seed.title || seed.id },
  );
  const missing = formatMissingSidecarsMessage(outcome);
  if (missing) onProgress(missing);
}

/** Lazily hydrate a single 512x512 tile from Drive when opened on another device. */
export async function hydrateTileFromDriveIfMissing(
  accessToken: string,
  driveFileId: string,
): Promise<SerializedImageBytes | null> {
  try {
    const buf = await driveGetMediaArrayBuffer(accessToken, driveFileId);
    if (buf.byteLength === 0) return null;
    return { bytes: new Uint8Array(buf), mimeType: 'image/png' };
  } catch {
    return null;
  }
}
