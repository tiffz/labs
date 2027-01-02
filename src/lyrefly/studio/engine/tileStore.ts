/**
 * Sparse 512x512 tiled canvas layer store with per-stroke scratch accumulation
 * (eliminates alpha self-compounding / caterpillar beading) and tile-diff undo/redo.
 *
 * Why tiled: a 600 DPI double-page spread with 6 full RGBA canvases easily blows
 * iPad Safari's tab memory ceiling and forces massive Drive re-uploads. Allocating
 * 512x512 tiles lazily only where ink/flats exist keeps RAM small and lets Drive
 * sync upload only the tiles touched since the last save.
 */
import type { RasterTileSwapDelta } from './canvasHistoryStack';
import { applyPanelsClipPath } from './vectorComicLayer';
import { makeTileKey, parseTileKey, TILE_SIZE, type ComicPanelFrame } from '../types';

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

interface ActiveStrokeTile {
  beforeCanvas: HTMLCanvasElement | null;
  scratchCanvas: HTMLCanvasElement;
  scratchCtx: CanvasRenderingContext2D;
}

interface ActiveStrokeSession {
  layerId: string;
  opacity: number;
  compositeOp: GlobalCompositeOperation;
  clipRect: { x: number; y: number; width: number; height: number } | null;
  clipPanels: readonly ComicPanelFrame[] | null;
  tiles: Map<string, ActiveStrokeTile>;
}

const MAX_UNDO_STEPS = 40;
const MAX_POOLED_SCRATCH = 6;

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
  width: number;
  height: number;
  private layers = new Map<string, Map<string, TileCanvasEntry>>();
  private undoStack: RasterTileSwapDelta[][] = [];
  private redoStack: RasterTileSwapDelta[][] = [];
  private onCommitDeltas: ((label: string, deltas: RasterTileSwapDelta[]) => void) | null = null;
  private activeTxn: Map<string, { layerId: string; tileKey: string; before: ImageData | null }> | null = null;
  private strokeSession: ActiveStrokeSession | null = null;
  private scratchPool: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];
  private tintCanvas: HTMLCanvasElement | null = null;

  constructor(
    width: number,
    height: number,
    onCommitDeltas?: (label: string, deltas: RasterTileSwapDelta[]) => void,
  ) {
    this.width = width;
    this.height = height;
    this.onCommitDeltas = onCommitDeltas ?? null;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(64, Math.round(width));
    this.height = Math.max(64, Math.round(height));
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  getAllocatedTileCount(): number {
    let count = 0;
    for (const layer of this.layers.values()) count += layer.size;
    return count;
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

  private acquireScratch(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
    const reused = this.scratchPool.pop();
    if (reused) {
      reused.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      return reused;
    }
    return createTileCanvas();
  }

  private releaseScratch(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
    if (this.scratchPool.length < MAX_POOLED_SCRATCH) {
      ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      this.scratchPool.push({ canvas, ctx });
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  private teardownStrokeSession(): void {
    if (!this.strokeSession) return;
    for (const item of this.strokeSession.tiles.values()) {
      this.releaseScratch(item.scratchCanvas, item.scratchCtx);
      if (item.beforeCanvas) {
        const bctx = item.beforeCanvas.getContext('2d', { willReadFrequently: true });
        if (bctx) this.releaseScratch(item.beforeCanvas, bctx);
        else { item.beforeCanvas.width = 0; item.beforeCanvas.height = 0; }
      }
    }
    this.strokeSession = null;
  }

  /** Begins an isolated per-stroke scratch accumulation session (zero alpha beading). */
  beginStrokeAccumulation(
    layerId: string, opacity: number, compositeOp: GlobalCompositeOperation,
    clipRect: { x: number; y: number; width: number; height: number } | null = null,
    clipPanels: readonly ComicPanelFrame[] | null = null,
  ): void {
    this.beginTransaction();
    this.beginStrokeOverlayInTransaction(layerId, opacity, compositeOp, clipRect, clipPanels);
  }

  /** Starts a stroke-scratch overlay inside an already-open transaction (e.g. atomic replay). */
  beginStrokeOverlayInTransaction(
    layerId: string, opacity: number, compositeOp: GlobalCompositeOperation,
    clipRect: { x: number; y: number; width: number; height: number } | null = null,
    clipPanels: readonly ComicPanelFrame[] | null = null,
  ): void {
    this.teardownStrokeSession();
    this.strokeSession = { layerId, opacity: Math.max(0, Math.min(1, opacity)), compositeOp, clipRect, clipPanels, tiles: new Map() };
  }

  /** Finishes a stroke overlay without closing the enclosing transaction. */
  endStrokeOverlayInTransaction(): void { this.teardownStrokeSession(); }

  /** Returns the per-stroke scratch context for a tile, capturing pre-stroke tile pixels once. */
  touchStrokeScratchTile(layerId: string, tileKey: string): CanvasRenderingContext2D | null {
    const session = this.strokeSession;
    if (!session || session.layerId !== layerId) return null;
    let item = session.tiles.get(tileKey);
    if (!item) {
      const existing = this.getTile(layerId, tileKey);
      this.touchTile(layerId, tileKey);
      let beforeCanvas: HTMLCanvasElement | null = null;
      if (existing) {
        const snap = this.acquireScratch();
        snap.ctx.drawImage(existing.canvas, 0, 0);
        beforeCanvas = snap.canvas;
      }
      const scratch = this.acquireScratch();
      item = { beforeCanvas, scratchCanvas: scratch.canvas, scratchCtx: scratch.ctx };
      session.tiles.set(tileKey, item);
    }
    return item.scratchCtx;
  }

  /** Composites the stroke scratch tile cleanly onto the pre-stroke tile once at stroke opacity. */
  flushStrokeScratchTile(layerId: string, tileKey: string): void {
    const session = this.strokeSession;
    if (!session || session.layerId !== layerId) return;
    const item = session.tiles.get(tileKey);
    if (!item) return;
    const entry = this.getOrCreateTile(layerId, tileKey);
    entry.ctx.save();
    entry.ctx.globalCompositeOperation = 'source-over';
    entry.ctx.globalAlpha = 1;
    entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    if (item.beforeCanvas) entry.ctx.drawImage(item.beforeCanvas, 0, 0);
    if (session.clipRect) {
      const { tx, ty } = parseTileKey(tileKey);
      const r = session.clipRect;
      entry.ctx.beginPath();
      entry.ctx.rect(r.x - tx * TILE_SIZE, r.y - ty * TILE_SIZE, r.width, r.height);
      entry.ctx.clip();
    } else if (session.clipPanels && session.clipPanels.length > 0) {
      const { tx, ty } = parseTileKey(tileKey);
      entry.ctx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
      applyPanelsClipPath(entry.ctx, session.clipPanels);
      entry.ctx.translate(tx * TILE_SIZE, ty * TILE_SIZE);
    }
    entry.ctx.globalCompositeOperation = session.compositeOp;
    entry.ctx.globalAlpha = session.opacity;
    entry.ctx.drawImage(item.scratchCanvas, 0, 0);
    entry.ctx.restore();
    entry.mutationEpoch += 1;
    entry.dirty = true;
  }

  /** Commits the active stroke accumulation session as one atomic undo step. */
  commitStrokeAccumulation(label = 'Stroke'): boolean {
    this.teardownStrokeSession();
    return this.commitTransaction(label);
  }

  /** Rolls back the active stroke accumulation session cleanly. */
  rollbackStrokeAccumulation(): void {
    this.teardownStrokeSession();
    this.rollbackTransaction();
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
    this.teardownStrokeSession();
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

  /**
   * Finalizes the active transaction and returns single-side CoW swap deltas WITHOUT
   * firing `onCommitDeltas` (used by Composite history commands like Duplicate / Merge Down).
   */
  commitTransactionDelta(): RasterTileSwapDelta[] {
    this.teardownStrokeSession();
    if (!this.activeTxn) return [];
    const deltas: RasterTileSwapDelta[] = [];
    for (const item of this.activeTxn.values()) {
      const entry = this.getTile(item.layerId, item.tileKey);
      if (entry) {
        entry.version += 1;
        entry.mutationEpoch += 1;
        entry.dirty = true;
      }
      deltas.push({
        layerId: item.layerId,
        tileKey: item.tileKey,
        snapshot: item.before,
      });
    }
    this.activeTxn = null;
    return deltas;
  }

  /** Finalize transaction, bumping touched tile versions and routing single-side CoW deltas to history. */
  commitTransaction(label = 'Raster edit'): boolean {
    const deltas = this.commitTransactionDelta();
    if (deltas.length === 0) return false;
    if (this.onCommitDeltas) {
      this.onCommitDeltas(label, deltas);
      return true;
    }
    this.undoStack.push(deltas);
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
    this.commitTransaction('Import image');
  }

  /** Copies all allocated tiles from `srcLayerId` to `dstLayerId` inside an open transaction. */
  copyLayerTilesInsideTransaction(srcLayerId: string, dstLayerId: string): void {
    const src = this.layers.get(srcLayerId);
    if (!src || src.size === 0) return;
    for (const [tileKey, srcEntry] of src.entries()) {
      const dstEntry = this.touchTile(dstLayerId, tileKey);
      dstEntry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      dstEntry.ctx.drawImage(srcEntry.canvas, 0, 0);
    }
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
    this.commitTransaction('Clear layer');
  }

  deleteLayer(layerId: string): void {
    this.layers.delete(layerId);
  }

  /** Single-side CoW swap: swaps each tile's live pixels with `delta.snapshot` in place! */
  swapTileDeltas(deltas: RasterTileSwapDelta[]): void {
    for (const delta of deltas) {
      const existing = this.getTile(delta.layerId, delta.tileKey);
      const liveSnapshot = cloneTileImageData(existing);
      const entry = this.getOrCreateTile(delta.layerId, delta.tileKey);
      if (delta.snapshot) {
        entry.ctx.putImageData(delta.snapshot, 0, 0);
      } else {
        entry.ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
      }
      entry.version += 1;
      entry.mutationEpoch += 1;
      entry.dirty = true;
      delta.snapshot = liveSnapshot;
    }
  }

  undo(): boolean {
    const deltas = this.undoStack.pop();
    if (!deltas) return false;
    this.swapTileDeltas(deltas);
    this.redoStack.push(deltas);
    return true;
  }

  redo(): boolean {
    const deltas = this.redoStack.pop();
    if (!deltas) return false;
    this.swapTileDeltas(deltas);
    this.undoStack.push(deltas);
    return true;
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
    this.teardownStrokeSession();
    for (const pooled of this.scratchPool) {
      pooled.canvas.width = 0;
      pooled.canvas.height = 0;
    }
    this.scratchPool = [];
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
