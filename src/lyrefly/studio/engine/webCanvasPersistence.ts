/**
 * Hydration and IPC-safe PNG export helpers for WebCanvasEngine.
 */
import type {
  CanvasTileLoader,
  DirtyTileExport,
  LayerPngExport,
  SerializedImageBytes,
} from './canvasEnginePort';
import type { SparseTileStore } from './tileStore';
import {
  bytesToImage,
  canvasToPngBytes,
  composePageToCanvas,
  releaseCanvas,
  renderSingleLayerCanvas,
  type CompositeDeps,
} from './webCanvasCompositor';
import type { LyreflyCanvasDoc } from '../types';

export async function hydrateDocumentAssets(
  doc: LyreflyCanvasDoc,
  loader: CanvasTileLoader,
  tiles: SparseTileStore,
  linkedRevisionImages: Map<string, HTMLImageElement>,
  textureImageCache: Map<string, HTMLImageElement>,
  unhydratedTiles: Set<string>,
  isStale: () => boolean,
): Promise<void> {
  for (const layer of doc.layers) {
    if (isStale()) return;
    if (layer.deletedAt) continue;
    if (layer.kind === 'raster' && layer.tileRefs) {
      for (const [tileKey, ref] of Object.entries(layer.tileRefs)) {
        if (isStale()) return;
        if (ref.empty) continue;
        const bytes = await loader.loadTile(doc.pageNodeId, layer.id, tileKey, ref.contentHash);
        if (isStale()) return;
        if (!bytes) {
          unhydratedTiles.add(`${layer.id}:${tileKey}`);
          continue;
        }
        const img = await bytesToImage(bytes);
        if (isStale()) return;
        if (img) {
          tiles.hydrateTileFromImage(layer.id, tileKey, img, ref.version);
        } else {
          unhydratedTiles.add(`${layer.id}:${tileKey}`);
        }
      }
    }
    if (layer.kind === 'linked-revision' && layer.linkedRevisionId && loader.loadLinkedRevision) {
      const bytes = await loader.loadLinkedRevision(layer.linkedRevisionId);
      if (isStale()) return;
      if (bytes) {
        const img = await bytesToImage(bytes);
        if (isStale()) return;
        if (img) linkedRevisionImages.set(layer.linkedRevisionId, img);
      }
    }
    if (layer.kind === 'live-texture' && layer.textureConfig?.textureAssetId && loader.loadTextureBytes) {
      const bytes = await loader.loadTextureBytes(layer.textureConfig.textureAssetId);
      if (isStale()) return;
      if (bytes) {
        const img = await bytesToImage(bytes);
        if (isStale()) return;
        if (img) textureImageCache.set(layer.textureConfig.textureAssetId, img);
      }
    }
  }
}

export async function flushDirtyTilesIntoDoc(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  unhydratedTiles: Set<string>,
): Promise<DirtyTileExport[]> {
  const exported = await tiles.exportDirtyTiles();
  if (exported.length === 0) return exported;
  const now = new Date().toISOString();
  for (const item of exported) {
    const layer = doc.layers.find((l) => l.id === item.layerId);
    if (!layer) continue;
    const prev = layer.tileRefs?.[item.tileKey];
    const wasUnhydrated = unhydratedTiles.has(`${item.layerId}:${item.tileKey}`);
    const canAdvanceAncestor = !wasUnhydrated && Boolean(prev?.driveFileId || prev?.empty);
    layer.tileRefs = {
      ...(layer.tileRefs ?? {}),
      [item.tileKey]: {
        version: item.version,
        contentHash: item.contentHash,
        baseContentHash: canAdvanceAncestor ? prev?.contentHash : prev?.baseContentHash,
        driveFileId: undefined,
        empty: item.empty || undefined,
        updatedAt: now,
      },
    };
    layer.updatedAt = now;
  }
  doc.updatedAt = now;
  return exported;
}

export async function exportCompositePngBytes(
  deps: CompositeDeps,
  opts?: { includeSkipExportLayers?: boolean; maxEdge?: number },
): Promise<SerializedImageBytes> {
  const full = composePageToCanvas(deps, Boolean(opts?.includeSkipExportLayers));
  let outCanvas = full;
  if (opts?.maxEdge && Math.max(full.width, full.height) > opts.maxEdge) {
    const ratio = opts.maxEdge / Math.max(full.width, full.height);
    const scaled = document.createElement('canvas');
    scaled.width = Math.max(1, Math.round(full.width * ratio));
    scaled.height = Math.max(1, Math.round(full.height * ratio));
    scaled.getContext('2d')?.drawImage(full, 0, 0, scaled.width, scaled.height);
    releaseCanvas(full);
    outCanvas = scaled;
  }
  const bytes = await canvasToPngBytes(outCanvas);
  releaseCanvas(outCanvas);
  return { bytes, mimeType: 'image/png' };
}

export async function exportLayerPngBytes(deps: CompositeDeps): Promise<LayerPngExport[]> {
  const out: LayerPngExport[] = [];
  for (const layer of deps.doc.layers) {
    if (layer.deletedAt) continue;
    const c = renderSingleLayerCanvas(deps, layer, false);
    const bytes = await canvasToPngBytes(c);
    releaseCanvas(c);
    out.push({ layerId: layer.id, bytes, mimeType: 'image/png' });
  }
  return out;
}

export async function preloadDocumentTextures(
  doc: LyreflyCanvasDoc,
  loader: CanvasTileLoader | null,
  cache: Map<string, HTMLImageElement>,
  onLoaded: () => void,
): Promise<void> {
  if (!loader?.loadTextureBytes) return;
  for (const layer of doc.layers) {
    const assetId = layer.textureConfig?.textureAssetId;
    if (assetId && !cache.has(assetId)) {
      const bytes = await loader.loadTextureBytes(assetId);
      const img = bytes ? await bytesToImage(bytes) : null;
      if (img) {
        cache.set(assetId, img);
        onLoaded();
      }
    }
  }
}

export function preloadBrushPresetImages(
  blobIds: Array<string | undefined>,
  loader: CanvasTileLoader | null,
  cache: Map<string, HTMLImageElement>,
): void {
  if (!loader?.loadBrushBytes) return;
  for (const blobId of blobIds) {
    if (blobId && !cache.has(blobId)) {
      void loader.loadBrushBytes(blobId).then(async (bytes) => {
        const img = bytes ? await bytesToImage(bytes) : null;
        if (img) cache.set(blobId, img);
      });
    }
  }
}
