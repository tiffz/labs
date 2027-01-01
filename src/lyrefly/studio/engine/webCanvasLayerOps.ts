/**
 * Atomic layer stack operations (Duplicate, Merge Down, Flatten, Reorder, Group,
 * and 40x40 thumbnail export) returning single-side CoW deltas for `CanvasHistoryStack`.
 */
import type { RasterTileSwapDelta } from './canvasHistoryStack';
import type { SparseTileStore } from './tileStore';
import {
  composePageToCanvas,
  releaseCanvas,
  renderSingleLayerCanvas,
  toCanvasCompositeOp,
  type CompositeDeps,
} from './webCanvasCompositor';
import { makeTileKey, TILE_SIZE, type CanvasLayerSpec, type LyreflyCanvasDoc } from '../types';

export interface LayerThumbnailItem {
  layerId: string;
  dataUrl: string;
}

export interface CompositeLayerOpResult {
  doc: LyreflyCanvasDoc;
  activeLayerId: string;
  deltas: RasterTileSwapDelta[];
  label: string;
}

/** True if a layer (or its parent group folder) is locked against pixel mutations. */
export function isLayerEffectivelyLocked(
  doc: LyreflyCanvasDoc,
  layer: CanvasLayerSpec | null | undefined,
): boolean {
  if (!layer) return false;
  if (layer.locked) return true;
  if (layer.groupId) {
    const grp = doc.layers.find((l) => l.id === layer.groupId && !l.deletedAt);
    if (grp?.locked) return true;
  }
  return false;
}

/** Duplicates a layer (and all its raster tiles) directly above itself as one atomic operation. */
export function duplicateLayerAtomic(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  layerId: string,
  now = new Date().toISOString(),
): CompositeLayerOpResult | null {
  const idx = doc.layers.findIndex((l) => l.id === layerId && !l.deletedAt);
  if (idx < 0) return null;
  const src = doc.layers[idx]!;
  if (src.kind === 'group') return null;

  const copyId = `layer-${crypto.randomUUID().slice(0, 8)}`;
  const copySpec: CanvasLayerSpec = {
    ...structuredClone(src),
    id: copyId,
    name: `${src.name} copy`,
    isReference: false,
    locked: false,
    tileRefs: src.kind === 'raster' ? {} : undefined,
    updatedAt: now,
  };

  let deltas: RasterTileSwapDelta[] = [];
  if (src.kind === 'raster') {
    tiles.beginTransaction();
    tiles.copyLayerTilesInsideTransaction(src.id, copyId);
    deltas = tiles.commitTransactionDelta();
  }

  const layers = [...doc.layers];
  layers.splice(idx + 1, 0, copySpec);
  return {
    doc: { ...doc, layers, updatedAt: now },
    activeLayerId: copyId,
    deltas,
    label: `Duplicate ${src.name}`,
  };
}

/**
 * Merges `layerId` down into the nearest visible non-deleted raster layer below it,
 * honoring blend mode, opacity, and clipping, and tombstones the upper layer.
 */
export function mergeLayerDownAtomic(
  deps: CompositeDeps,
  layerId: string,
  now = new Date().toISOString(),
): CompositeLayerOpResult | null {
  const { doc, tiles } = deps;
  const idx = doc.layers.findIndex((l) => l.id === layerId && !l.deletedAt);
  if (idx <= 0) return null;
  const upper = doc.layers[idx]!;
  if (upper.kind === 'group' || upper.locked) return null;

  let targetIdx = -1;
  for (let i = idx - 1; i >= 0; i -= 1) {
    const candidate = doc.layers[i]!;
    if (!candidate.deletedAt && candidate.kind === 'raster' && !candidate.locked) {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx < 0) return null;
  const lower = doc.layers[targetIdx]!;

  const upperCanvas = renderSingleLayerCanvas(deps, upper, true);
  let compositeSource: HTMLCanvasElement = upperCanvas;
  let clippedCanvas: HTMLCanvasElement | null = null;
  if (upper.clippedToBelow) {
    clippedCanvas = document.createElement('canvas');
    clippedCanvas.width = doc.width;
    clippedCanvas.height = doc.height;
    const cctx = clippedCanvas.getContext('2d');
    if (cctx) {
      cctx.drawImage(upperCanvas, 0, 0);
      cctx.globalCompositeOperation = 'destination-in';
      tiles.drawLayerToContext(lower.id, cctx);
    }
    compositeSource = clippedCanvas;
  }

  tiles.beginTransaction();
  const range = tiles.tileRangeForBounds(0, 0, doc.width - 1, doc.height - 1);
  for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
    for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
      const key = makeTileKey(tx, ty);
      const entry = tiles.touchTile(lower.id, key);
      entry.ctx.save();
      entry.ctx.globalAlpha = Math.max(0, Math.min(1, upper.opacity));
      entry.ctx.globalCompositeOperation = toCanvasCompositeOp(upper.blendMode);
      entry.ctx.drawImage(
        compositeSource,
        tx * TILE_SIZE,
        ty * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE,
        0,
        0,
        TILE_SIZE,
        TILE_SIZE,
      );
      entry.ctx.restore();
    }
  }
  const deltas = tiles.commitTransactionDelta();
  releaseCanvas(upperCanvas);
  if (clippedCanvas) releaseCanvas(clippedCanvas);

  const layers = doc.layers.map((l) =>
    l.id === upper.id
      ? { ...l, deletedAt: now, updatedAt: now }
      : l.id === lower.id
        ? { ...l, updatedAt: now }
        : l,
  );
  return {
    doc: { ...doc, layers, updatedAt: now },
    activeLayerId: lower.id,
    deltas,
    label: `Merge ${upper.name} down`,
  };
}

/**
 * Flattens all visible non-skipExport artwork layers into a single crisp raster layer,
 * preserving draft/skipExport layers untouched and tombstoning the flattened layers.
 */
export function flattenVisibleLayersAtomic(
  deps: CompositeDeps,
  now = new Date().toISOString(),
): CompositeLayerOpResult | null {
  const { doc, tiles } = deps;
  const targets = doc.layers.filter(
    (l) => !l.deletedAt && l.visible && !l.skipExport && l.kind !== 'group',
  );
  if (targets.length < 2) return null;

  const flatCanvas = composePageToCanvas(deps, false);
  const flatId = `layer-flat-${crypto.randomUUID().slice(0, 6)}`;

  tiles.beginTransaction();
  const range = tiles.tileRangeForBounds(0, 0, doc.width - 1, doc.height - 1);
  for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
    for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
      const key = makeTileKey(tx, ty);
      const entry = tiles.touchTile(flatId, key);
      entry.ctx.drawImage(
        flatCanvas,
        tx * TILE_SIZE,
        ty * TILE_SIZE,
        TILE_SIZE,
        TILE_SIZE,
        0,
        0,
        TILE_SIZE,
        TILE_SIZE,
      );
    }
  }
  const deltas = tiles.commitTransactionDelta();
  releaseCanvas(flatCanvas);

  const targetIds = new Set(targets.map((t) => t.id));
  const flatSpec: CanvasLayerSpec = {
    id: flatId,
    name: 'Flattened Art',
    kind: 'raster',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    clippedToBelow: false,
    isReference: false,
    alphaLock: false,
    tileRefs: {},
    updatedAt: now,
  };
  const layers = [
    ...doc.layers.map((l) => (targetIds.has(l.id) ? { ...l, deletedAt: now, updatedAt: now } : l)),
    flatSpec,
  ];
  return {
    doc: { ...doc, layers, updatedAt: now },
    activeLayerId: flatId,
    deltas,
    label: 'Flatten visible',
  };
}

/** Reorders `sourceLayerId` to sit at `targetLayerId`'s visual position in the stack. */
export function reorderLayerInDoc(
  doc: LyreflyCanvasDoc,
  sourceLayerId: string,
  targetLayerId: string,
  now = new Date().toISOString(),
): LyreflyCanvasDoc {
  if (sourceLayerId === targetLayerId) return doc;
  const fromIdx = doc.layers.findIndex((l) => l.id === sourceLayerId && !l.deletedAt);
  const toIdx = doc.layers.findIndex((l) => l.id === targetLayerId && !l.deletedAt);
  if (fromIdx < 0 || toIdx < 0) return doc;
  const layers = [...doc.layers];
  const [moved] = layers.splice(fromIdx, 1);
  layers.splice(toIdx, 0, { ...moved!, updatedAt: now });
  return { ...doc, layers, updatedAt: now };
}

/** Renders crisp 40x40 thumbnail data URLs per live non-group layer for LayersPopover. */
export function renderLayerThumbnails(deps: CompositeDeps, thumbSize = 40): LayerThumbnailItem[] {
  const out: LayerThumbnailItem[] = [];
  const aspect = deps.doc.width / Math.max(1, deps.doc.height);
  const w = aspect >= 1 ? thumbSize : Math.max(16, Math.round(thumbSize * aspect));
  const h = aspect >= 1 ? Math.max(16, Math.round(thumbSize / aspect)) : thumbSize;
  const thumb = document.createElement('canvas');
  thumb.width = w;
  thumb.height = h;
  const tctx = thumb.getContext('2d');
  if (!tctx) return out;

  try {
    for (const layer of deps.doc.layers) {
      if (layer.deletedAt || layer.kind === 'group') continue;
      const full = renderSingleLayerCanvas(deps, layer, true);
      tctx.clearRect(0, 0, w, h);
      tctx.drawImage(full, 0, 0, w, h);
      releaseCanvas(full);
      out.push({ layerId: layer.id, dataUrl: thumb.toDataURL('image/png') });
    }
  } finally {
    releaseCanvas(thumb);
  }
  return out;
}
