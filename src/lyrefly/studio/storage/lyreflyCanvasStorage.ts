/**
 * Dexie v8 storage helpers for Lyrefly 2.0 tiled canvases, loose sketches,
 * custom studio textures, imported brushes, and live composite previews.
 *
 * Uses `ArrayBuffer + mimeType` in IndexedDB to stay safe on iPadOS Safari WebKit
 * (ADR 0033 B6) and keeps canvas composites separate from immutable legacy PageRevisions (B1).
 */
import { artworkDimensionsWithBleed, convertPrintUnits, pixelsAtDpi } from '../../../shared/zine/bleedConfig';
import { notifyLyreflyLocalChange } from '../../db/lyreflyChangeBus';
import { lyreflyDb, markLyreflyDirtyRow } from '../../db/lyreflyDb';
import { createPageNode, createVisualDevAsset } from '../../db/lyreflyProjectMutations';
import { putSketchbookSeed } from '../../db/sketchbookMutations';
import type { ComicProject, PageNode, SketchbookSeed } from '../../types';
import {
  bleedConfigForPrintSpec,
  resolveLyreflyPrintSpec,
  trimSizeFromPrintSpec,
} from '../../utils/lyreflyPrintSpec';
import type {
  CanvasTileLoader,
  DirtyTileExport,
  SerializedImageBytes,
} from '../engine/canvasEnginePort';
import { hashBytesHex } from '../engine/contentHash';
import type { ImportedBrushResult } from '../engine/brushImporters';
import {
  createBlankCanvasDoc,
  type BrushPreset,
  type LyreflyCanvasDoc,
  type RawInkStroke,
  type StudioTextureAsset,
} from '../types';

/** Safari iPadOS safe single-canvas ceiling (12 MP leaves headroom below WebKit's 16.7 MP limit). */
const MAX_WEB_CANVAS_PIXELS = 12_000_000;
const SKETCH_PAGE_PREFIX = 'sketch:';

export function sketchCanvasPageId(seedId: string): string {
  return `${SKETCH_PAGE_PREFIX}${seedId}`;
}

export function isSketchCanvasPageId(pageNodeId: string): boolean {
  return pageNodeId.startsWith(SKETCH_PAGE_PREFIX);
}

export function seedIdFromSketchCanvasPageId(pageNodeId: string): string | null {
  return isSketchCanvasPageId(pageNodeId) ? pageNodeId.slice(SKETCH_PAGE_PREFIX.length) : null;
}

export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Compute pixel dimensions for a comic page or double-page spread from its print spec.
 * Defaults to 300 DPI and scales proportionally if needed to stay under WebKit's pixel ceiling.
 */
export function computeSafeCanvasDimensions(
  project: ComicProject,
  isSpread: boolean,
): { width: number; height: number; dpi: number } {
  const spec = resolveLyreflyPrintSpec(project);
  const trim = trimSizeFromPrintSpec(spec);
  const bleed = bleedConfigForPrintSpec(spec);
  const single = artworkDimensionsWithBleed(trim, bleed);
  const effectiveDpi = Math.min(spec.dpi || 300, 300);
  const widthIn = convertPrintUnits(single.width, single.unit, 'in') * (isSpread ? 2 : 1);
  const heightIn = convertPrintUnits(single.height, single.unit, 'in');
  let width = Math.max(600, pixelsAtDpi(widthIn, effectiveDpi));
  let height = Math.max(600, pixelsAtDpi(heightIn, effectiveDpi));
  const totalPixels = width * height;
  if (totalPixels > MAX_WEB_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_WEB_CANVAS_PIXELS / totalPixels);
    width = Math.max(600, Math.round(width * scale));
    height = Math.max(600, Math.round(height * scale));
  }
  return { width, height, dpi: effectiveDpi };
}

export function tileBlobRowId(pageNodeId: string, layerId: string, tileKey: string): string {
  return `${pageNodeId}:${layerId}:${tileKey}`;
}

export function strokeLogRowId(pageNodeId: string, layerId: string): string {
  return `${pageNodeId}:${layerId}`;
}

/**
 * Read existing `pageCanvasDoc`, or construct an in-memory blank doc without writing to Dexie
 * until the artist actually draws/edits (ADR 0033 B1 — legacy pages stay untouched on view).
 */
export async function getOrCreatePageCanvasDoc(
  project: ComicProject,
  pageNode: PageNode,
  defaultPaperColor?: string,
): Promise<LyreflyCanvasDoc> {
  const existing = await lyreflyDb.pageCanvasDocs.get(pageNode.id);
  if (existing) return existing;
  const dims = computeSafeCanvasDimensions(project, pageNode.isSpread);
  return createBlankCanvasDoc({
    pageNodeId: pageNode.id,
    projectId: project.id,
    width: dims.width,
    height: dims.height,
    dpi: dims.dpi,
    isSpread: pageNode.isSpread,
    paperColor: defaultPaperColor,
  });
}

/**
 * Read existing sketch `pageCanvasDoc`, or construct an in-memory blank doc without writing to
 * Dexie until edited (ADR 0033 B4 — preserves legacy sketchbook seeds on open/close).
 */
export async function getOrCreateSketchCanvasDoc(
  seedId: string,
  dims = { width: 1600, height: 2200 },
): Promise<LyreflyCanvasDoc> {
  const pageNodeId = sketchCanvasPageId(seedId);
  const existing = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
  if (existing) return existing;
  return createBlankCanvasDoc({
    pageNodeId,
    width: dims.width,
    height: dims.height,
    dpi: 300,
    isSpread: false,
  });
}

export function createDexieCanvasTileLoader(opts?: {
  onFetchMissingDriveTile?: (
    pageNodeId: string,
    layerId: string,
    tileKey: string,
    driveFileId: string,
  ) => Promise<SerializedImageBytes | null>;
}): CanvasTileLoader {
  return {
    async loadTile(pageNodeId, layerId, tileKey, expectedContentHash) {
      const id = tileBlobRowId(pageNodeId, layerId, tileKey);
      const row = await lyreflyDb.canvasTileBlobs.get(id);
      const cacheFresh =
        row &&
        row.bytes.byteLength > 0 &&
        (!expectedContentHash || !row.contentHash || row.contentHash === expectedContentHash);
      if (cacheFresh) {
        await lyreflyDb.canvasTileBlobs.update(id, { lastAccessedAt: new Date().toISOString() });
        return { bytes: new Uint8Array(row.bytes), mimeType: row.mimeType };
      }
      if (!opts?.onFetchMissingDriveTile) return null;
      const doc = await lyreflyDb.pageCanvasDocs.get(pageNodeId);
      const layer = doc?.layers.find((l) => l.id === layerId);
      const ref = layer?.tileRefs?.[tileKey];
      if (!ref?.driveFileId || ref.empty) return null;
      const fetched = await opts.onFetchMissingDriveTile(pageNodeId, layerId, tileKey, ref.driveFileId);
      if (fetched && fetched.bytes.byteLength > 0) {
        await lyreflyDb.canvasTileBlobs.put({
          id,
          pageNodeId,
          layerId,
          tileKey,
          projectId: doc?.projectId,
          version: ref.version,
          contentHash: ref.contentHash,
          bytes: toExactArrayBuffer(fetched.bytes),
          mimeType: fetched.mimeType,
          dirty: 0,
          lastAccessedAt: new Date().toISOString(),
        });
      }
      return fetched;
    },

    async loadLinkedRevision(revisionId) {
      const row = await lyreflyDb.revisionBlobs.get(revisionId);
      if (!row?.blob) return null;
      const buf = await row.blob.arrayBuffer();
      return { bytes: new Uint8Array(buf), mimeType: row.blob.type || 'image/png' };
    },

    async loadTextureBytes(textureAssetId) {
      const row = await lyreflyDb.studioTextureBlobs.get(textureAssetId);
      if (!row) return null;
      return { bytes: new Uint8Array(row.bytes), mimeType: row.mimeType };
    },

    async loadBrushBytes(blobId) {
      const row = await lyreflyDb.studioBrushBlobs.get(blobId);
      if (!row) return null;
      return { bytes: new Uint8Array(row.bytes), mimeType: row.mimeType };
    },
  };
}

/**
 * Persist dirty 512x512 tiles, canvas doc manifest, and flattened composite PNG.
 * Bumps `ComicProject.updatedAt` and records `'page_canvas'` dirty row so Drive sync
 * pushes only the changed page without touching immutable legacy `PageRevision` rows.
 */
export async function savePageCanvasState(
  doc: LyreflyCanvasDoc,
  dirtyTiles: DirtyTileExport[],
  compositePng: SerializedImageBytes | null,
  options?: { notifySync?: boolean },
): Promise<LyreflyCanvasDoc> {
  const now = new Date().toISOString();
  const compositeHash = compositePng ? hashBytesHex(compositePng.bytes) : doc.compositeHash;
  const nextDoc: LyreflyCanvasDoc = {
    ...doc,
    compositeHash,
    compositeDriveFileId: compositePng && compositeHash !== doc.compositeHash
      ? undefined
      : doc.compositeDriveFileId,
    compositeUpdatedAt: compositePng ? now : doc.compositeUpdatedAt,
    updatedAt: now,
  };

  await lyreflyDb.transaction(
    'rw',
    [
      lyreflyDb.pageCanvasDocs,
      lyreflyDb.canvasTileBlobs,
      lyreflyDb.canvasCompositeBlobs,
      lyreflyDb.projects,
      lyreflyDb.dirtySync,
    ],
    async () => {
      for (const tile of dirtyTiles) {
        const id = tileBlobRowId(doc.pageNodeId, tile.layerId, tile.tileKey);
        if (tile.empty) {
          await lyreflyDb.canvasTileBlobs.delete(id);
        } else {
          await lyreflyDb.canvasTileBlobs.put({
            id,
            pageNodeId: doc.pageNodeId,
            layerId: tile.layerId,
            tileKey: tile.tileKey,
            projectId: doc.projectId,
            version: tile.version,
            contentHash: tile.contentHash,
            bytes: toExactArrayBuffer(tile.bytes),
            mimeType: tile.mimeType,
            dirty: 1,
            lastAccessedAt: now,
          });
        }
      }

      if (compositePng && compositeHash) {
        await lyreflyDb.canvasCompositeBlobs.put({
          pageNodeId: doc.pageNodeId,
          projectId: doc.projectId,
          contentHash: compositeHash,
          bytes: toExactArrayBuffer(compositePng.bytes),
          mimeType: compositePng.mimeType,
          updatedAt: now,
        });
      }

      await lyreflyDb.pageCanvasDocs.put(nextDoc);

      if (doc.projectId) {
        await lyreflyDb.projects.update(doc.projectId, { updatedAt: now });
        await markLyreflyDirtyRow('page_canvas', doc.pageNodeId, 'upsert', doc.projectId);
      }
    },
  );

  if (options?.notifySync !== false) {
    notifyLyreflyLocalChange();
  }
  return nextDoc;
}

/** Save a loose sketch canvas and mirror its flattened preview into `sketchbookBlobs`. */
export async function saveSketchCanvasState(
  seedId: string,
  doc: LyreflyCanvasDoc,
  dirtyTiles: DirtyTileExport[],
  compositePng: SerializedImageBytes | null,
): Promise<LyreflyCanvasDoc> {
  const existingSeed = await lyreflyDb.sketchbookSeeds.get(seedId);
  // Guard ADR 0033 B4: never clobber legacy text/link/file sketchbook seeds into 'image'.
  if (existingSeed && existingSeed.kind !== 'image') {
    return doc;
  }
  const saved = await savePageCanvasState(doc, dirtyTiles, compositePng, { notifySync: false });
  if (compositePng) {
    const now = new Date().toISOString();
    const blob = new Blob([toExactArrayBuffer(compositePng.bytes)], { type: compositePng.mimeType });
    await lyreflyDb.sketchbookBlobs.put({ seedId, blob });
    if (existingSeed) {
      const nextDriveIds = { ...(existingSeed.blobDriveFileIds ?? {}) };
      delete nextDriveIds[seedId];
      await lyreflyDb.sketchbookSeeds.put({
        ...existingSeed,
        kind: 'image',
        fileName: existingSeed.fileName || 'sketch.png',
        mimeType: 'image/png',
        blobDriveFileIds: nextDriveIds,
        updatedAt: now,
      });
    }
    await markLyreflyDirtyRow('page_canvas', saved.pageNodeId, 'upsert');
  }
  notifyLyreflyLocalChange();
  return saved;
}

/** Create an instant blank Loose Sketch (zero modal ceremony, backed by SketchbookSeed + CanvasDoc). */
export async function createQuickSketch(options?: {
  title?: string;
  width?: number;
  height?: number;
}): Promise<{ seed: SketchbookSeed; doc: LyreflyCanvasDoc }> {
  const now = new Date().toISOString();
  const seed: SketchbookSeed = {
    id: crypto.randomUUID(),
    kind: 'image',
    title: options?.title?.trim() || '',
    fileName: 'sketch.png',
    mimeType: 'image/png',
    tags: [],
    status: 'active',
    sortOrder: Date.now(),
    createdAt: now,
    updatedAt: now,
  };
  await putSketchbookSeed(seed);
  const doc = createBlankCanvasDoc({
    pageNodeId: sketchCanvasPageId(seed.id),
    width: options?.width ?? 1600,
    height: options?.height ?? 2200,
    dpi: 300,
    isSpread: false,
  });
  await lyreflyDb.pageCanvasDocs.put(doc);
  return { seed, doc };
}

/** Copy a loose sketch into a comic either as a new page or a visual-dev reference sheet. */
export async function sendSketchToComic(
  seedId: string,
  targetProject: ComicProject,
  mode: 'page' | 'reference',
): Promise<{ pageNode?: PageNode; visualAssetId?: string }> {
  const sketchPageId = sketchCanvasPageId(seedId);
  const seed = await lyreflyDb.sketchbookSeeds.get(seedId);
  const title = seed?.title?.trim() || 'Sketch';

  if (mode === 'reference') {
    const composite = await lyreflyDb.canvasCompositeBlobs.get(sketchPageId);
    const fallback = await lyreflyDb.sketchbookBlobs.get(seedId);
    const blob = composite
      ? new Blob([composite.bytes], { type: composite.mimeType })
      : fallback?.blob;
    const file = blob ? new File([blob], `${title}.png`, { type: blob.type || 'image/png' }) : undefined;
    const asset = await createVisualDevAsset(targetProject.id, {
      kind: 'sketch',
      title,
      file,
    });
    return { visualAssetId: asset.id };
  }

  const pageNode = await createPageNode(targetProject, title);
  const sourceDoc = await lyreflyDb.pageCanvasDocs.get(sketchPageId);
  const now = new Date().toISOString();
  if (sourceDoc) {
    const tiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(sketchPageId).toArray();
    const localTileSet = new Set(tiles.map((t) => `${t.layerId}:${t.tileKey}`));
    const clonedLayers = sourceDoc.layers.map((layer) => ({
      ...layer,
      tileRefs: layer.tileRefs
        ? Object.fromEntries(
            Object.entries(layer.tileRefs).map(([key, ref]) => {
              // Keep driveFileId for any un-hydrated remote tile so Device B can still fetch it.
              const hasLocalBytes = localTileSet.has(`${layer.id}:${key}`);
              return [
                key,
                {
                  ...ref,
                  driveFileId: hasLocalBytes ? undefined : ref.driveFileId,
                  updatedAt: now,
                },
              ];
            }),
          )
        : undefined,
    }));
    const newDoc: LyreflyCanvasDoc = {
      ...sourceDoc,
      pageNodeId: pageNode.id,
      projectId: targetProject.id,
      layers: clonedLayers,
      compositeDriveFileId: undefined,
      updatedAt: now,
    };
    await lyreflyDb.pageCanvasDocs.put(newDoc);
    for (const tile of tiles) {
      await lyreflyDb.canvasTileBlobs.put({
        ...tile,
        id: tileBlobRowId(pageNode.id, tile.layerId, tile.tileKey),
        pageNodeId: pageNode.id,
        projectId: targetProject.id,
        dirty: 1,
        lastAccessedAt: now,
      });
    }
    const comp = await lyreflyDb.canvasCompositeBlobs.get(sketchPageId);
    if (comp) {
      await lyreflyDb.canvasCompositeBlobs.put({
        ...comp,
        pageNodeId: pageNode.id,
        projectId: targetProject.id,
        driveFileId: undefined,
        updatedAt: now,
      });
    }
    await markLyreflyDirtyRow('page_canvas', pageNode.id, 'upsert', targetProject.id);
    notifyLyreflyLocalChange({ immediate: true });
  }
  return { pageNode };
}

/** Prefer live canvas composite, falling back to legacy uploaded PageRevision blob. */
export async function loadPageDisplayBlob(
  pageNodeId: string,
  activeRevisionId?: string | null,
): Promise<Blob | null> {
  const composite = await lyreflyDb.canvasCompositeBlobs.get(pageNodeId);
  if (composite && composite.bytes.byteLength > 0) {
    return new Blob([composite.bytes], { type: composite.mimeType || 'image/png' });
  }
  if (activeRevisionId) {
    const rev = await lyreflyDb.revisionBlobs.get(activeRevisionId);
    if (rev?.blob) {
      if (typeof rev.blob.size !== 'number' || rev.blob.size > 0) return rev.blob;
    }
  }
  return null;
}

export async function loadPageDisplayBlobUrl(
  pageNodeId: string,
  activeRevisionId?: string | null,
): Promise<string | null> {
  const blob = await loadPageDisplayBlob(pageNodeId, activeRevisionId);
  return blob ? URL.createObjectURL(blob) : null;
}

/** Append a raw ink stroke to a layer's non-destructive re-tunable ink log (transacted). */
export async function appendCanvasStrokeLog(
  pageNodeId: string,
  layerId: string,
  stroke: RawInkStroke,
  projectId?: string,
): Promise<void> {
  const id = strokeLogRowId(pageNodeId, layerId);
  await lyreflyDb.transaction('rw', lyreflyDb.canvasStrokeLogs, async () => {
    const existing = await lyreflyDb.canvasStrokeLogs.get(id);
    const strokes = existing ? [...existing.strokes, stroke] : [stroke];
    // Cap per-layer stroke log at 600 strokes to bound IndexedDB size.
    const bounded = strokes.length > 600 ? strokes.slice(strokes.length - 600) : strokes;
    await lyreflyDb.canvasStrokeLogs.put({
      id,
      pageNodeId,
      layerId,
      projectId,
      strokes: bounded,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function loadCanvasStrokeLog(
  pageNodeId: string,
  layerId: string,
): Promise<RawInkStroke[]> {
  const row = await lyreflyDb.canvasStrokeLogs.get(strokeLogRowId(pageNodeId, layerId));
  return row?.strokes ?? [];
}

export async function clearCanvasStrokeLog(pageNodeId: string, layerId: string): Promise<void> {
  await lyreflyDb.canvasStrokeLogs.delete(strokeLogRowId(pageNodeId, layerId));
}

export async function saveCustomTextureFile(file: File): Promise<StudioTextureAsset> {
  const now = new Date().toISOString();
  const id = `tex-${crypto.randomUUID()}`;
  const bytes = await file.arrayBuffer();
  const asset: StudioTextureAsset = {
    id,
    name: file.name.replace(/\.[^.]+$/, '') || 'Texture',
    mimeType: file.type || 'image/png',
    width: 0,
    height: 0,
    createdAt: now,
    updatedAt: now,
  };
  await lyreflyDb.studioTextureBlobs.put({ id, bytes, mimeType: asset.mimeType, updatedAt: now });
  await lyreflyDb.studioTextures.put(asset);
  return asset;
}

export async function listStudioTextures(): Promise<StudioTextureAsset[]> {
  const all = await lyreflyDb.studioTextures.toArray();
  return all.filter((t) => !t.deletedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteStudioTexture(id: string): Promise<void> {
  const existing = await lyreflyDb.studioTextures.get(id);
  if (existing) {
    await lyreflyDb.studioTextures.put({ ...existing, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  await lyreflyDb.studioTextureBlobs.delete(id);
}

export async function saveImportedBrushes(imported: ImportedBrushResult[]): Promise<BrushPreset[]> {
  const now = new Date().toISOString();
  const saved: BrushPreset[] = [];
  for (const item of imported) {
    let tipBlobId: string | undefined;
    let grainBlobId: string | undefined;
    if (item.tipBlob && item.tipBlob.size > 0) {
      tipBlobId = `${item.preset.id}:tip`;
      await lyreflyDb.studioBrushBlobs.put({
        id: tipBlobId,
        bytes: await item.tipBlob.arrayBuffer(),
        mimeType: item.tipBlob.type || 'image/png',
        updatedAt: now,
      });
    }
    if (item.grainBlob && item.grainBlob.size > 0) {
      grainBlobId = `${item.preset.id}:grain`;
      await lyreflyDb.studioBrushBlobs.put({
        id: grainBlobId,
        bytes: await item.grainBlob.arrayBuffer(),
        mimeType: item.grainBlob.type || 'image/png',
        updatedAt: now,
      });
    }
    const preset: BrushPreset = {
      ...item.preset,
      tipBlobId,
      grainBlobId,
      updatedAt: now,
    };
    await lyreflyDb.studioBrushes.put(preset);
    saved.push(preset);
  }
  return saved;
}

export async function listStudioBrushes(): Promise<BrushPreset[]> {
  return lyreflyDb.studioBrushes.toArray();
}

export async function deleteStudioBrush(id: string): Promise<void> {
  const preset = await lyreflyDb.studioBrushes.get(id);
  if (preset?.tipBlobId) await lyreflyDb.studioBrushBlobs.delete(preset.tipBlobId);
  if (preset?.grainBlobId) await lyreflyDb.studioBrushBlobs.delete(preset.grainBlobId);
  await lyreflyDb.studioBrushes.delete(id);
}

/** Cascade delete all canvas rows for a single page (ADR 0033 B6). */
export async function deleteCanvasDataForPage(pageNodeId: string): Promise<void> {
  await lyreflyDb.pageCanvasDocs.delete(pageNodeId);
  await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(pageNodeId).delete();
  await lyreflyDb.canvasCompositeBlobs.delete(pageNodeId);
  await lyreflyDb.canvasStrokeLogs.where('pageNodeId').equals(pageNodeId).delete();
}

/** Cascade delete all canvas rows for a deleted comic project (ADR 0033 B6). */
export async function deleteCanvasDataForProject(
  projectId: string,
  pageNodeIds: string[],
): Promise<void> {
  await lyreflyDb.pageCanvasDocs.where('projectId').equals(projectId).delete();
  await lyreflyDb.canvasTileBlobs.where('projectId').equals(projectId).delete();
  await lyreflyDb.canvasCompositeBlobs.where('projectId').equals(projectId).delete();
  await lyreflyDb.canvasStrokeLogs.where('projectId').equals(projectId).delete();
  for (const nodeId of pageNodeIds) {
    await deleteCanvasDataForPage(nodeId);
  }
}
