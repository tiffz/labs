/**
 * Engine-side flatting session controller for WebCanvasEngine.
 *
 * Manages:
 *  - Reference-layer `mutationEpoch` hashing + `FlattingWorkerClient` caching
 *  - Smart Bucket & Continuous Drag-Fill (single atomic undo across dragged regions)
 *  - Procreate-style ColorDrop live preview (adjusting gapClosePx horizontally before lift)
 *  - Scribble-Guided Multi-Region Quick-Flat overlay + solve + commit
 *  - Unfilled-Area Sweep Brush & Deterministic Gap Hunter rings + 1-click auto-fill
 */
import { renderMaskToCanvas, renderRgbaToCanvas, type FillMaskResult } from './comicFlatting';
import { FlattingWorkerClient } from './flatting/flattingWorkerClient';
import type { MissedFlatPocket } from './flatting/gapHunter';
import type { FlattingScribbleStroke } from './flatting/scribbleQuickFlat';
import type { SparseTileStore } from './tileStore';
import { releaseCanvas } from './webCanvasCompositor';
import { buildReferenceImageData } from './webCanvasToolOps';
import type { CanvasLayerSpec, FlattingOptions, InputSample, LyreflyCanvasDoc, ToolId } from '../types';

export interface ColorDropPreviewState {
  color: string;
  seedX: number;
  seedY: number;
  gapClosePx: number;
  previewCanvas: HTMLCanvasElement | null;
}

export interface FlattingOverlaySnapshot {
  scribbles: FlattingScribbleStroke[];
  activeScribble: FlattingScribbleStroke | null;
  unfillSweepPoints: Array<{ x: number; y: number }>;
  unfillSweepRadius: number;
  missedPockets: MissedFlatPocket[];
  colorDrop: ColorDropPreviewState | null;
}

export function computeReferenceEpochKey(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  fallbackLayer: CanvasLayerSpec | null,
): string {
  const refLayers = doc.layers.filter(
    (l) => !l.deletedAt && l.visible && (l.kind === 'raster' || l.kind === 'linked-revision') && l.isReference,
  );
  const targets = refLayers.length > 0 ? refLayers : fallbackLayer ? [fallbackLayer] : [];
  const parts: string[] = [`${doc.width}x${doc.height}`];
  for (const layer of targets) {
    if (layer.kind === 'linked-revision') {
      parts.push(`rev:${layer.id}:${layer.linkedRevisionId ?? ''}`);
      continue;
    }
    const keys = tiles.listLayerTileKeys(layer.id).sort();
    const epochs = keys.map((k) => `${k}@${tiles.getTile(layer.id, k)?.mutationEpoch ?? 0}`).join(',');
    parts.push(`ras:${layer.id}:${epochs}`);
  }
  return parts.join('|');
}

function readLayerImageData(tiles: SparseTileStore, layerId: string, width: number, height: number): Uint8ClampedArray {
  const c = tiles.materializeLayerCanvas(layerId);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const data = ctx ? ctx.getImageData(0, 0, width, height).data : new Uint8ClampedArray(width * height * 4);
  releaseCanvas(c);
  return data;
}

export class WebCanvasFlattingController {
  private worker = new FlattingWorkerClient();
  private scribbles: FlattingScribbleStroke[] = [];
  private activeScribble: FlattingScribbleStroke | null = null;
  private unfillSweepPoints: Array<{ x: number; y: number }> = [];
  private unfillSweepRadius = 14;
  private missedPockets: MissedFlatPocket[] = [];
  private colorDrop: ColorDropPreviewState | null = null;
  private colorDropSeq = 0;
  private dragFillActive = false;
  private dragFillLayerId: string | null = null;
  private dragFillFilledMask: Uint8Array | null = null;
  private dragFillDirty = false;
  private dragFillLastPt: { x: number; y: number } | null = null;
  private dragFillInFlight = false;
  private dragFillPendingEnd: { tiles: SparseTileStore; onMutated: () => void } | null = null;
  private scribbleClearMode = false;

  setScribbleClearMode(enabled: boolean): void { this.scribbleClearMode = enabled; }

  getOverlay(): FlattingOverlaySnapshot {
    return {
      scribbles: this.scribbles, activeScribble: this.activeScribble,
      unfillSweepPoints: this.unfillSweepPoints, unfillSweepRadius: this.unfillSweepRadius,
      missedPockets: this.missedPockets, colorDrop: this.colorDrop,
    };
  }

  getScribbleCount(): number { return this.scribbles.length; }
  getMissedPockets(): MissedFlatPocket[] { return this.missedPockets; }
  clearMissedPockets(): void { this.missedPockets = []; }
  clearScribbles(): void { this.scribbles = []; this.activeScribble = null; }

  beginScribble(x: number, y: number, color: string | null, radius = 6): void {
    this.activeScribble = { id: crypto.randomUUID(), color, radius, points: [{ x, y }] };
  }
  extendScribble(x: number, y: number): void { this.activeScribble?.points.push({ x, y }); }
  endScribble(): number {
    if (this.activeScribble && this.activeScribble.points.length > 0) this.scribbles = [...this.scribbles, this.activeScribble];
    this.activeScribble = null;
    return this.scribbles.length;
  }

  beginUnfillSweep(x: number, y: number, radius: number): void {
    this.unfillSweepRadius = Math.max(4, Math.min(36, Math.round(radius)));
    this.unfillSweepPoints = [{ x, y }];
  }
  extendUnfillSweep(x: number, y: number): void { this.unfillSweepPoints.push({ x, y }); }
  consumeUnfillSweep(): { points: Array<{ x: number; y: number }>; radius: number } {
    const res = { points: [...this.unfillSweepPoints], radius: this.unfillSweepRadius };
    this.unfillSweepPoints = [];
    return res;
  }

  private getRefPayload(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    tolerance: number,
  ): { epochKey: string; refData: Uint8ClampedArray | null } {
    const epochKey = computeReferenceEpochKey(doc, tiles, layer);
    const cached = this.worker.hasCachedReference(epochKey, tolerance);
    return { epochKey, refData: cached ? null : buildReferenceImageData(doc, tiles, linkedRevisionImages, layer) };
  }

  handlePointerStart(
    tool: ToolId,
    sample: InputSample,
    ctx: {
      doc: LyreflyCanvasDoc; tiles: SparseTileStore; linkedRevisionImages: Map<string, HTMLImageElement>;
      layer: CanvasLayerSpec | null; color: string; brushSize: number; opts: FlattingOptions;
      onMutated: () => void; onRedraw: () => void;
    },
  ): 'handled-drawing' | 'handled-idle' | 'pass' {
    if (tool === 'bucket') {
      if (!ctx.layer) return 'handled-idle';
      if (ctx.opts.continuousDragFill) {
        void this.beginContinuousDragFill(ctx.doc, ctx.tiles, ctx.linkedRevisionImages, ctx.layer, sample.x, sample.y, ctx.opts, ctx.onMutated);
        return 'handled-drawing';
      }
      void this.runSmartBucket(ctx.doc, ctx.tiles, ctx.linkedRevisionImages, ctx.layer, sample.x, sample.y, ctx.opts).then((res) => { if (res) ctx.onMutated(); });
      return 'handled-idle';
    }
    if (tool === 'scribble-flat') { this.beginScribble(sample.x, sample.y, this.scribbleClearMode ? null : ctx.color, 6); ctx.onRedraw(); return 'handled-drawing'; }
    if (tool === 'unfill-sweep') { this.beginUnfillSweep(sample.x, sample.y, Math.max(8, ctx.brushSize * 0.55)); ctx.onRedraw(); return 'handled-drawing'; }
    return 'pass';
  }

  handlePointerMove(
    tool: ToolId,
    samples: InputSample[],
    ctx: {
      doc: LyreflyCanvasDoc; tiles: SparseTileStore; linkedRevisionImages: Map<string, HTMLImageElement>;
      layer: CanvasLayerSpec | null; opts: FlattingOptions; onMutated: () => void; onRedraw: () => void;
    },
  ): boolean {
    const last = samples[samples.length - 1];
    if (!last) return false;
    if (tool === 'bucket' && this.dragFillActive) {
      if (ctx.layer) void this.stepContinuousDragFill(ctx.doc, ctx.tiles, ctx.linkedRevisionImages, ctx.layer, last.x, last.y, ctx.opts, ctx.onMutated);
      return true;
    }
    if (tool === 'scribble-flat') { for (const s of samples) this.extendScribble(s.x, s.y); ctx.onRedraw(); return true; }
    if (tool === 'unfill-sweep') { for (const s of samples) this.extendUnfillSweep(s.x, s.y); ctx.onRedraw(); return true; }
    return false;
  }

  handlePointerEnd(
    tool: ToolId,
    ctx: {
      doc: LyreflyCanvasDoc; tiles: SparseTileStore; linkedRevisionImages: Map<string, HTMLImageElement>;
      layer: CanvasLayerSpec | null; opts: FlattingOptions; onMutated: () => void; onRedraw: () => void;
    },
  ): boolean {
    if (tool === 'bucket') { if (this.endContinuousDragFill(ctx.tiles, ctx.onMutated)) ctx.onMutated(); return true; }
    if (tool === 'scribble-flat') { this.endScribble(); ctx.onRedraw(); return true; }
    if (tool === 'unfill-sweep') {
      const { points, radius } = this.consumeUnfillSweep();
      if (ctx.layer && points.length > 0) {
        void this.runUnfillSweep(ctx.doc, ctx.tiles, ctx.linkedRevisionImages, ctx.layer, points, radius, ctx.opts).then((ok) => { if (ok) ctx.onMutated(); else ctx.onRedraw(); });
      }
      return true;
    }
    return false;
  }

  async runSmartBucket(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    canvasX: number,
    canvasY: number,
    opts: FlattingOptions,
    insideOpenTransaction = false,
  ): Promise<FillMaskResult | null> {
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const targetData = readLayerImageData(tiles, layer.id, doc.width, doc.height);
    const result = await this.worker.smartBucket({
      epochKey,
      refData,
      targetData,
      width: doc.width,
      height: doc.height,
      seedX: canvasX,
      seedY: canvasY,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
      useReferenceLayers: opts.useReferenceLayers,
    });
    if (result.filledPixels === 0) return null;
    const maskCanvas = renderMaskToCanvas(result, doc.width, doc.height, opts.color);
    const op: GlobalCompositeOperation = layer.alphaLock ? 'source-atop' : 'source-over';
    if (insideOpenTransaction) {
      this.drawRegionInsideTransaction(tiles, layer.id, maskCanvas, result, op);
    } else {
      tiles.commitCanvasRegionToLayer(layer.id, maskCanvas, result, op);
    }
    releaseCanvas(maskCanvas);
    return result;
  }

  private drawRegionInsideTransaction(
    tiles: SparseTileStore,
    layerId: string,
    source: HTMLCanvasElement,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    compositeOp: GlobalCompositeOperation,
  ): void {
    const tileSize = 512;
    const range = tiles.tileRangeForBounds(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
    for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
      for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
        const entry = tiles.touchTile(layerId, `${tx}_${ty}`);
        entry.ctx.save();
        entry.ctx.globalCompositeOperation = compositeOp;
        entry.ctx.drawImage(
          source,
          tx * tileSize,
          ty * tileSize,
          tileSize,
          tileSize,
          0,
          0,
          tileSize,
          tileSize,
        );
        entry.ctx.restore();
      }
    }
  }

  /** Continuous Drag-Fill: opens one undo transaction and fills each new region crossed by the pointer. */
  async beginContinuousDragFill(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    x: number,
    y: number,
    opts: FlattingOptions,
    onMutated: () => void,
  ): Promise<void> {
    this.dragFillPendingEnd = null;
    this.dragFillActive = true;
    this.dragFillLayerId = layer.id;
    this.dragFillFilledMask = new Uint8Array(doc.width * doc.height);
    this.dragFillDirty = false;
    this.dragFillLastPt = { x, y };
    tiles.beginTransaction();
    await this.stepContinuousDragFill(doc, tiles, linkedRevisionImages, layer, x, y, opts, onMutated);
  }

  async stepContinuousDragFill(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    x: number,
    y: number,
    opts: FlattingOptions,
    onMutated: () => void,
  ): Promise<void> {
    if (!this.dragFillActive || this.dragFillLayerId !== layer.id || this.dragFillInFlight) return;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= doc.width || iy < 0 || iy >= doc.height) return;
    if (this.dragFillFilledMask?.[iy * doc.width + ix]) return;
    if (this.dragFillLastPt && this.dragFillDirty && Math.hypot(x - this.dragFillLastPt.x, y - this.dragFillLastPt.y) < 6) {
      return;
    }

    this.dragFillInFlight = true;
    this.dragFillLastPt = { x, y };
    try {
      const res = await this.runSmartBucket(doc, tiles, linkedRevisionImages, layer, x, y, opts, true);
      if (res && this.dragFillFilledMask) {
        for (let i = 0; i < res.mask.length; i += 1) {
          if (res.mask[i]) this.dragFillFilledMask[i] = 1;
        }
        this.dragFillDirty = true;
        onMutated();
      }
    } finally {
      this.dragFillInFlight = false;
      const pending = this.dragFillPendingEnd;
      if (pending) {
        this.dragFillPendingEnd = null;
        if (this.endContinuousDragFill(pending.tiles)) pending.onMutated();
      }
    }
  }

  endContinuousDragFill(tiles: SparseTileStore, onMutated?: () => void): boolean {
    if (!this.dragFillActive) return false;
    if (this.dragFillInFlight && onMutated) {
      this.dragFillPendingEnd = { tiles, onMutated };
      return false;
    }
    this.dragFillPendingEnd = null;
    this.dragFillActive = false;
    this.dragFillLayerId = null;
    this.dragFillFilledMask = null;
    this.dragFillLastPt = null;
    const committed = this.dragFillDirty ? tiles.commitTransaction() : (tiles.rollbackTransaction(), false);
    this.dragFillDirty = false;
    return committed;
  }

  /** Procreate-style ColorDrop live preview: recomputes fill preview as user slides gapClosePx horizontally. */
  async previewColorDrop(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    canvasX: number,
    canvasY: number,
    color: string,
    opts: FlattingOptions,
    onPreviewReady: () => void,
  ): Promise<void> {
    const seq = ++this.colorDropSeq;
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const targetData = readLayerImageData(tiles, layer.id, doc.width, doc.height);
    const result = await this.worker.smartBucket({
      epochKey,
      refData,
      targetData,
      width: doc.width,
      height: doc.height,
      seedX: canvasX,
      seedY: canvasY,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
      useReferenceLayers: opts.useReferenceLayers,
    });
    if (seq !== this.colorDropSeq) return;
    if (this.colorDrop?.previewCanvas) releaseCanvas(this.colorDrop.previewCanvas);
    const previewCanvas = result.filledPixels > 0 ? renderMaskToCanvas(result, doc.width, doc.height, color) : null;
    this.colorDrop = {
      color,
      seedX: canvasX,
      seedY: canvasY,
      gapClosePx: opts.gapClosePx,
      previewCanvas,
    };
    onPreviewReady();
  }

  commitColorDrop(tiles: SparseTileStore, layer: CanvasLayerSpec): boolean {
    const cur = this.colorDrop;
    this.colorDropSeq += 1;
    this.colorDrop = null;
    if (!cur?.previewCanvas) return false;
    tiles.commitCanvasRegionToLayer(
      layer.id,
      cur.previewCanvas,
      { minX: 0, minY: 0, maxX: cur.previewCanvas.width - 1, maxY: cur.previewCanvas.height - 1 },
      layer.alphaLock ? 'source-atop' : 'source-over',
    );
    releaseCanvas(cur.previewCanvas);
    return true;
  }

  cancelColorDrop(): void {
    this.colorDropSeq += 1;
    if (this.colorDrop?.previewCanvas) releaseCanvas(this.colorDrop.previewCanvas);
    this.colorDrop = null;
  }

  async runCloseAndFill(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    points: Array<{ x: number; y: number }>,
    opts: FlattingOptions,
  ): Promise<boolean> {
    if (points.length < 3) return false;
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const result = await this.worker.closeAndFill({
      epochKey,
      refData,
      width: doc.width,
      height: doc.height,
      polygon: points,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
    });
    if (result.filledPixels === 0) return false;
    const maskCanvas = renderMaskToCanvas(result, doc.width, doc.height, opts.color);
    tiles.commitCanvasRegionToLayer(layer.id, maskCanvas, result, layer.alphaLock ? 'source-atop' : 'source-over');
    releaseCanvas(maskCanvas);
    return true;
  }

  async solveAndCommitScribbles(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    opts: FlattingOptions,
  ): Promise<number> {
    if (this.scribbles.length === 0) return 0;
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const res = await this.worker.solveScribbles({
      epochKey,
      refData,
      width: doc.width,
      height: doc.height,
      scribbles: this.scribbles,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
    });
    if (res.filledPixels === 0) return 0;
    const rgbaCanvas = renderRgbaToCanvas(res.rgba, res.width, res.height);
    tiles.commitCanvasRegionToLayer(layer.id, rgbaCanvas, res.bounds, layer.alphaLock ? 'source-atop' : 'source-over');
    releaseCanvas(rgbaCanvas);
    this.scribbles = [];
    this.activeScribble = null;
    return res.filledPixels;
  }

  async runUnfillSweep(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    points: Array<{ x: number; y: number }>,
    brushRadius: number,
    opts: FlattingOptions,
  ): Promise<boolean> {
    if (points.length === 0) return false;
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const flatData = readLayerImageData(tiles, layer.id, doc.width, doc.height);
    const result = await this.worker.unfillSweep({
      epochKey,
      refData,
      flatData,
      width: doc.width,
      height: doc.height,
      points,
      brushRadius,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
    });
    if (result.filledPixels === 0) return false;
    const maskCanvas = renderMaskToCanvas(result, doc.width, doc.height, opts.color);
    tiles.commitCanvasRegionToLayer(layer.id, maskCanvas, result, layer.alphaLock ? 'source-atop' : 'source-over');
    releaseCanvas(maskCanvas);
    return true;
  }

  async huntMissedPockets(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    opts: FlattingOptions,
  ): Promise<MissedFlatPocket[]> {
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const flatData = readLayerImageData(tiles, layer.id, doc.width, doc.height);
    const report = await this.worker.huntGaps({
      epochKey,
      refData,
      flatData,
      width: doc.width,
      height: doc.height,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
    });
    this.missedPockets = report.pockets;
    return report.pockets;
  }

  async autoFillMissedPockets(
    doc: LyreflyCanvasDoc,
    tiles: SparseTileStore,
    linkedRevisionImages: Map<string, HTMLImageElement>,
    layer: CanvasLayerSpec,
    opts: FlattingOptions,
  ): Promise<number> {
    const { epochKey, refData } = this.getRefPayload(doc, tiles, linkedRevisionImages, layer, opts.tolerance);
    const flatData = readLayerImageData(tiles, layer.id, doc.width, doc.height);
    const res = await this.worker.autoFillGaps({
      epochKey,
      refData,
      flatData,
      width: doc.width,
      height: doc.height,
      expandPx: opts.expandPx,
      gapClosePx: opts.gapClosePx,
      tolerance: opts.tolerance,
      fallbackColor: opts.color,
    });
    this.missedPockets = [];
    if (res.filledPixels === 0) return 0;
    const rgbaCanvas = renderRgbaToCanvas(res.rgba, res.width, res.height);
    tiles.commitCanvasRegionToLayer(layer.id, rgbaCanvas, res.bounds, layer.alphaLock ? 'source-atop' : 'source-over');
    releaseCanvas(rgbaCanvas);
    return res.filledPockets ?? 0;
  }

  clearCache(): void {
    this.cancelColorDrop();
    this.clearScribbles();
    this.clearMissedPockets();
    this.worker.clearCache();
  }

  dispose(): void {
    this.cancelColorDrop();
    this.worker.dispose();
  }
}
