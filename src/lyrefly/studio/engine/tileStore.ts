/**
 * Sparse 512x512 tiled canvas layer store with low-RAM tile-diff undo/redo.
 *
 * Why tiled: a 600 DPI double-page spread with 6 full RGBA canvases easily blows
 * iPad Safari's tab memory ceiling and forces massive Drive re-uploads. Allocating
 * 512x512 tiles lazily only where ink/flats exist keeps RAM small and lets Drive
 * sync upload only the tiles touched since the last save.
 */
import { makeTileKey, parseTileKey, TILE_SIZE } from '../types';

export interface TileRect {
  minTx: number;
  maxTx: number;
  minTy: number;
  maxTy: number;
}

export interface TileCanvasEntry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  version: number;
  mutationEpoch: number;
  dirty: boolean;
}

interface TileUndoPatch {
  layerId: string;
  tileKey: string;
  before: ImageData | null;
  after: ImageData | null;
}

const MAX_UNDO_STEPS = 40;

function createTileCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas context unavailable.');
  return { canvas, ctx };
}

function cloneTileImageData(entry: TileCanvasEntry | undefined): ImageData | null {
  if (!entry) return null;
  return entry.ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
}

export class SparseTileStore {
  readonly width: number;
  readonly height: number;
  private layers = new Map<string, Map<string, TileCanvasEntry>>();
  private undoStack: TileUndoPatch[][] = [];
  private redoStack: TileUndoPatch[][] = [];
  private activeTxn: Map<string, { layerId: string; tileKey: string; before: ImageData | null }> | null = null;
  private tintCanvas: HTMLCanvasElement | null = null;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  ensureLayer(layerId: string): Map<string, TileCanvasEntry> {
    let layer = this.layers.get(layerId);
    if (!layer) {
      layer = new Map();
      this.layers.set(layerId, layer);
    }
    return layer;
  }

  getTile(layerId: string, tileKey: string): TileCanvasEntry | undefined {
    return this.layers.get(layerId)?.get(tileKey);
  }

  getOrCreateTile(layerId: string, tileKey: string): TileCanvasEntry {
    const layer = this.ensureLayer(layerId);
    let entry = layer.get(tileKey);
    if (!entry) {
      const { canvas, ctx } = createTileCanvas();
      entry = { canvas, ctx, version: 0, mutationEpoch: 0, dirty: false };
      layer.set(tileKey, entry);
    }
    return entry;
  }

  listLayerTileKeys(layerId: string): string[] {
    const layer = this.layers.get(layerId);
    return layer ? [...layer.keys()] : [];
  }

  tileRangeForBounds(minX: number, minY: number, maxX: number, maxY: number): TileRect {
    const maxTxLimit = Math.max(0, Math.ceil(this.width / TILE_SIZE) - 1);
    const maxTyLimit = Math.max(0, Math.ceil(this.height / TILE_SIZE) - 1);
    return {
      minTx: Math.max(0, Math.floor(minX / TILE_SIZE)),
      maxTx: Math.min(maxTxLimit, Math.floor(maxX / TILE_SIZE)),
      minTy: Math.max(0, Math.floor(minY / TILE_SIZE)),
      maxTy: Math.min(maxTyLimit, Math.floor(maxY / TILE_SIZE)),
    };
  }

  /** Begin recording tile deltas for a stroke, fill, or clear operation. */
  beginTransaction(): void {
    this.activeTxn = new Map();
  }

  /** Capture pre-edit tile state before mutating pixels inside a transaction. */
  touchTile(layerId: string, tileKey: string): TileCanvasEntry {
    const existing = this.getTile(layerId, tileKey);
    const txnKey = `${layerId}:${tileKey}`;
    if (this.activeTxn && !this.activeTxn.has(txnKey)) {
      this.activeTxn.set(txnKey, {
        layerId,
        tileKey,
        before: cloneTileImageData(existing),
      });
    }
    const entry = existing ?? this.getOrCreateTile(layerId, tileKey);
    entry.mutationEpoch += 1;
    entry.dirty = true;
    return entry;
  }

  /** Roll back an in-progress transaction (e.g. 2-finger pinch interrupting touch draw). */
  rollbackTransaction(): void {
    if (!this.activeTxn) return;
    for (const item of this.activeTxn.values()) {
      const entry = this.getTile(item.layerId, item.tileKey);
      if (!entry) continue;
      if (item.before) {
        entry.ctx.putImageData(item.before, 0, 0);
      } else {
        entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      }
      entry.mutationEpoch += 1;
    }
    this.activeTxn = null;
  }

  /** Finalize transaction, bumping touched tile versions and pushing one undo frame. */
  commitTransaction(): boolean {
    if (!this.activeTxn) return false;
    const patches: TileUndoPatch[] = [];
    for (const item of this.activeTxn.values()) {
      const entry = this.getTile(item.layerId, item.tileKey);
      if (entry) {
        entry.version += 1;
        entry.mutationEpoch += 1;
        entry.dirty = true;
      }
      patches.push({
        layerId: item.layerId,
        tileKey: item.tileKey,
        before: item.before,
        after: cloneTileImageData(entry),
      });
    }
    this.activeTxn = null;
    if (patches.length === 0) return false;

    this.undoStack.push(patches);
    if (this.undoStack.length > MAX_UNDO_STEPS) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return true;
  }

  /** Hydrate a tile loaded from Dexie/Drive without marking it dirty or pushing undo. */
  hydrateTileFromImage(
    layerId: string,
    tileKey: string,
    source: CanvasImageSource,
    version: number,
  ): void {
    const entry = this.getOrCreateTile(layerId, tileKey);
    entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    entry.ctx.drawImage(source, 0, 0);
    entry.version = version;
    entry.dirty = false;
  }

  /** Draw a full-page image onto a layer, splitting cleanly into sparse 512x512 tiles. */
  drawImageIntoLayer(layerId: string, image: CanvasImageSource, imgW: number, imgH: number): void {
    this.beginTransaction();
    const scale = Math.min(this.width / Math.max(1, imgW), this.height / Math.max(1, imgH));
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const offsetX = (this.width - drawW) * 0.5;
    const offsetY = (this.height - drawH) * 0.5;
    const range = this.tileRangeForBounds(offsetX, offsetY, offsetX + drawW, offsetY + drawH);
    for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
      for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
        const key = makeTileKey(tx, ty);
        const entry = this.touchTile(layerId, key);
        entry.ctx.drawImage(image, offsetX - tx * TILE_SIZE, offsetY - ty * TILE_SIZE, drawW, drawH);
      }
    }
    this.commitTransaction();
  }

  /** Clear every tile in a layer inside an already-open transaction (for atomic replay). */
  clearLayerInsideTransaction(layerId: string): void {
    const layer = this.layers.get(layerId);
    if (!layer || layer.size === 0) return;
    for (const tileKey of layer.keys()) {
      const entry = this.touchTile(layerId, tileKey);
      entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    }
  }

  clearLayer(layerId: string): void {
    const layer = this.layers.get(layerId);
    if (!layer || layer.size === 0) return;
    this.beginTransaction();
    this.clearLayerInsideTransaction(layerId);
    this.commitTransaction();
  }

  deleteLayer(layerId: string): void {
    this.layers.delete(layerId);
  }

  undo(): boolean {
    const patches = this.undoStack.pop();
    if (!patches) return false;
    for (const patch of patches) {
      this.applyPatchData(patch.layerId, patch.tileKey, patch.before);
    }
    this.redoStack.push(patches);
    return true;
  }

  redo(): boolean {
    const patches = this.redoStack.pop();
    if (!patches) return false;
    for (const patch of patches) {
      this.applyPatchData(patch.layerId, patch.tileKey, patch.after);
    }
    this.undoStack.push(patches);
    return true;
  }

  private applyPatchData(layerId: string, tileKey: string, data: ImageData | null): void {
    const entry = this.getOrCreateTile(layerId, tileKey);
    if (data) {
      entry.ctx.putImageData(data, 0, 0);
    } else {
      entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    }
    entry.version += 1;
    entry.mutationEpoch += 1;
    entry.dirty = true;
  }

  /** Renders one raster layer onto a destination context (optionally tinted non-photo blue). */
  drawLayerToContext(
    layerId: string,
    destCtx: CanvasRenderingContext2D,
    opts?: { nonPhotoBlue?: boolean },
  ): void {
    const layer = this.layers.get(layerId);
    if (!layer || layer.size === 0) return;
    if (opts?.nonPhotoBlue && !this.tintCanvas) {
      const tint = document.createElement('canvas');
      tint.width = TILE_SIZE;
      tint.height = TILE_SIZE;
      this.tintCanvas = tint;
    }
    const tctx = opts?.nonPhotoBlue ? this.tintCanvas?.getContext('2d') : null;
    for (const [key, entry] of layer.entries()) {
      const { tx, ty } = parseTileKey(key);
      if (opts?.nonPhotoBlue && this.tintCanvas && tctx) {
        // Reuse single 512x512 tint canvas — zero per-frame allocation (ADR 0033 B6).
        tctx.globalCompositeOperation = 'source-over';
        tctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
        tctx.drawImage(entry.canvas, 0, 0);
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = '#3b82f6';
        tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
        destCtx.drawImage(this.tintCanvas, tx * TILE_SIZE, ty * TILE_SIZE);
        continue;
      }
      destCtx.drawImage(entry.canvas, tx * TILE_SIZE, ty * TILE_SIZE);
    }
  }

  /** Materializes one full raster layer as an HTMLCanvasElement (for flatting / PSD export). */
  materializeLayerCanvas(layerId: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) this.drawLayerToContext(layerId, ctx);
    return canvas;
  }

  /** Writes a full-page canvas back into tiles inside a transaction (for flatting ops). */
  commitCanvasRegionToLayer(
    layerId: string,
    source: HTMLCanvasElement,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    compositeOp: GlobalCompositeOperation = 'source-over',
  ): void {
    this.beginTransaction();
    const range = this.tileRangeForBounds(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
    for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
      for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
        const key = makeTileKey(tx, ty);
        const entry = this.touchTile(layerId, key);
        entry.ctx.save();
        entry.ctx.globalCompositeOperation = compositeOp;
        entry.ctx.drawImage(
          source,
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
    this.commitTransaction();
  }

  /** Exports only tiles mutated since the last save; keeps dirty=true if mutated during async encode. */
  async exportDirtyTiles(): Promise<
    Array<{
      layerId: string;
      tileKey: string;
      version: number;
      contentHash: string;
      empty: boolean;
      bytes: Uint8Array;
      mimeType: 'image/png';
    }>
  > {
    const { hashBytesHex, isTileCanvasEmpty } = await import('./contentHash');
    const out: Array<{
      layerId: string;
      tileKey: string;
      version: number;
      contentHash: string;
      empty: boolean;
      bytes: Uint8Array;
      mimeType: 'image/png';
    }> = [];
    for (const [layerId, layer] of this.layers.entries()) {
      for (const [tileKey, entry] of layer.entries()) {
        if (!entry.dirty) continue;
        const capturedEpoch = entry.mutationEpoch;
        const empty = isTileCanvasEmpty(entry.canvas);
        const blob = await new Promise<Blob | null>((resolve) =>
          entry.canvas.toBlob((b) => resolve(b), 'image/png'),
        );
        if (blob) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const contentHash = empty ? 'empty0000000' : hashBytesHex(bytes, 12);
          out.push({
            layerId,
            tileKey,
            version: entry.version,
            contentHash,
            empty,
            bytes,
            mimeType: 'image/png',
          });
          if (entry.mutationEpoch === capturedEpoch) {
            entry.dirty = false;
          }
        }
      }
    }
    return out;
  }

  /** Releases all offscreen tile canvases cleanly for WebKit Jetsam safety. */
  dispose(): void {
    for (const layer of this.layers.values()) {
      for (const entry of layer.values()) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
      }
      layer.clear();
    }
    this.layers.clear();
    if (this.tintCanvas) {
      this.tintCanvas.width = 0;
      this.tintCanvas.height = 0;
      this.tintCanvas = null;
    }
    this.undoStack = [];
    this.redoStack = [];
    this.activeTxn = null;
  }

  hasDirtyTiles(): boolean {
    for (const layer of this.layers.values()) {
      for (const entry of layer.values()) {
        if (entry.dirty) return true;
      }
    }
    return false;
  }
}
