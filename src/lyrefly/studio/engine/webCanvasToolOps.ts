/**
 * Raster stroke & flatting execution helpers for WebCanvasEngine.
 */
import { stampImportedBrush } from './brushImporters';
import {
  computeCloseAndFillMask,
  computeSmartBucketMask,
  renderLassoPolygonToCanvas,
  renderMaskToCanvas,
} from './comicFlatting';
import {
  buildLiftTaperPlan,
  createBristleState,
  paintSegmentToContext,
  stepBrushPhysics,
  type StrokeSegmentRenderPlan,
} from './pentelBrushPhysics';
import type { SparseTileStore } from './tileStore';
import { drawFitImage, releaseCanvas } from './webCanvasCompositor';
import {
  makeTileKey,
  TILE_SIZE,
  type BrushPreset,
  type CanvasLayerSpec,
  type FlattingOptions,
  type LyreflyCanvasDoc,
  type RawInkStroke,
} from '../types';

export function paintPlanAcrossTiles(
  tiles: SparseTileStore,
  layer: CanvasLayerSpec,
  plan: StrokeSegmentRenderPlan,
  kind: BrushPreset['kind'],
  strokeColor: string,
  params: BrushPreset['params'],
  tipImage: HTMLImageElement | null,
): void {
  const pad = Math.max(plan.fromRadius, plan.toRadius) + 8;
  const range = tiles.tileRangeForBounds(
    Math.min(plan.fromX, plan.toX) - pad,
    Math.min(plan.fromY, plan.toY) - pad,
    Math.max(plan.fromX, plan.toX) + pad,
    Math.max(plan.fromY, plan.toY) + pad,
  );

  for (let ty = range.minTy; ty <= range.maxTy; ty += 1) {
    for (let tx = range.minTx; tx <= range.maxTx; tx += 1) {
      const entry = tiles.touchTile(layer.id, makeTileKey(tx, ty));
      const ox = tx * TILE_SIZE;
      const oy = ty * TILE_SIZE;
      entry.ctx.save();
      if (layer.alphaLock && kind !== 'eraser') entry.ctx.globalCompositeOperation = 'source-atop';
      if (kind === 'imported-stamp') {
        const dist = Math.hypot(plan.toX - plan.fromX, plan.toY - plan.fromY);
        const step = Math.max(1.5, Math.max(plan.fromRadius, plan.toRadius) * Math.max(0.08, params.spacing) * 2);
        const count = Math.max(1, Math.ceil(dist / step));
        for (let i = 0; i <= count; i += 1) {
          const t = i / count;
          stampImportedBrush(
            entry.ctx,
            plan.fromX + (plan.toX - plan.fromX) * t - ox,
            plan.fromY + (plan.toY - plan.fromY) * t - oy,
            plan.fromRadius + (plan.toRadius - plan.fromRadius) * t,
            plan.angle,
            plan.alpha,
            strokeColor,
            tipImage,
          );
        }
      } else {
        paintSegmentToContext(entry.ctx, plan, strokeColor, params, kind, ox, oy);
      }
      entry.ctx.restore();
    }
  }
}

export function rerenderStrokeLogIntoTiles(
  tiles: SparseTileStore,
  layer: CanvasLayerSpec,
  strokes: RawInkStroke[],
  overrideParams?: Partial<BrushPreset['params']>,
  tipImage: HTMLImageElement | null = null,
): void {
  tiles.beginTransaction();
  tiles.clearLayerInsideTransaction(layer.id);
  for (const stroke of strokes) {
    if (stroke.samples.length === 0) continue;
    const isEraser = stroke.brushKind === 'eraser';
    const params = isEraser ? { ...stroke.params } : { ...stroke.params, ...overrideParams };
    const first = stroke.samples[0]!;
    const state = createBristleState(first, params);
    const r = Math.max(0.5, state.prevWidth * 0.45);
    const strokeTip = stroke.brushKind === 'imported-stamp' ? tipImage : null;
    paintPlanAcrossTiles(
      tiles,
      layer,
      {
        fromX: first.x,
        fromY: first.y,
        toX: first.x + 0.1,
        toY: first.y + 0.1,
        fromRadius: r,
        toRadius: r,
        angle: first.azimuth,
        alpha: params.opacity,
        filaments: [],
      },
      stroke.brushKind,
      stroke.color,
      params,
      strokeTip,
    );
    for (let i = 1; i < stroke.samples.length; i += 1) {
      const plan = stepBrushPhysics(state, stroke.samples[i]!, params, stroke.brushKind);
      if (plan) paintPlanAcrossTiles(tiles, layer, plan, stroke.brushKind, stroke.color, params, strokeTip);
    }
    const lift = buildLiftTaperPlan(state, params, stroke.brushKind);
    if (lift) paintPlanAcrossTiles(tiles, layer, lift, stroke.brushKind, stroke.color, params, strokeTip);
  }
  tiles.commitTransaction();
}

export function buildReferenceImageData(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  linkedRevisionImages: Map<string, HTMLImageElement>,
  fallbackLayer: CanvasLayerSpec | null,
): Uint8ClampedArray {
  const refCanvas = document.createElement('canvas');
  refCanvas.width = doc.width;
  refCanvas.height = doc.height;
  const rctx = refCanvas.getContext('2d', { willReadFrequently: true });
  if (!rctx) return new Uint8ClampedArray(doc.width * doc.height * 4);
  const refLayers = doc.layers.filter(
    (l) => !l.deletedAt && l.visible && (l.kind === 'raster' || l.kind === 'linked-revision') && l.isReference,
  );
  const targets = refLayers.length > 0 ? refLayers : fallbackLayer ? [fallbackLayer] : [];
  for (const l of targets) {
    if (l.kind === 'linked-revision' && l.linkedRevisionId) {
      const img = linkedRevisionImages.get(l.linkedRevisionId);
      if (img) drawFitImage(rctx, img, doc.width, doc.height);
    } else {
      tiles.drawLayerToContext(l.id, rctx);
    }
  }
  const data = rctx.getImageData(0, 0, doc.width, doc.height).data;
  releaseCanvas(refCanvas);
  return data;
}

export function runLassoFillOnTiles(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  layer: CanvasLayerSpec,
  points: Array<{ x: number; y: number }>,
  opts: FlattingOptions,
): boolean {
  if (points.length < 3) return false;
  const painted = renderLassoPolygonToCanvas(points, doc.width, doc.height, opts.color);
  if (!painted) return false;
  const op: GlobalCompositeOperation = opts.eraseMode
    ? 'destination-out'
    : layer.alphaLock
      ? 'source-atop'
      : 'source-over';
  tiles.commitCanvasRegionToLayer(layer.id, painted.canvas, painted.bounds, op);
  releaseCanvas(painted.canvas);
  return true;
}

export function runSmartBucketOnTiles(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  linkedRevisionImages: Map<string, HTMLImageElement>,
  layer: CanvasLayerSpec,
  canvasX: number,
  canvasY: number,
  opts: FlattingOptions,
): boolean {
  const refData = buildReferenceImageData(doc, tiles, linkedRevisionImages, layer);
  const targetCanvas = tiles.materializeLayerCanvas(layer.id);
  const targetCtx = targetCanvas.getContext('2d', { willReadFrequently: true });
  const targetData = targetCtx ? targetCtx.getImageData(0, 0, doc.width, doc.height).data : null;
  releaseCanvas(targetCanvas);

  const result = computeSmartBucketMask(refData, targetData, doc.width, doc.height, canvasX, canvasY, opts);
  if (result.filledPixels === 0) return false;
  const maskCanvas = renderMaskToCanvas(result, doc.width, doc.height, opts.color);
  tiles.commitCanvasRegionToLayer(
    layer.id,
    maskCanvas,
    { minX: result.minX, minY: result.minY, maxX: result.maxX, maxY: result.maxY },
    layer.alphaLock ? 'source-atop' : 'source-over',
  );
  releaseCanvas(maskCanvas);
  return true;
}

export function runCloseAndFillOnTiles(
  doc: LyreflyCanvasDoc,
  tiles: SparseTileStore,
  linkedRevisionImages: Map<string, HTMLImageElement>,
  layer: CanvasLayerSpec,
  points: Array<{ x: number; y: number }>,
  opts: FlattingOptions,
): boolean {
  if (points.length < 3) return false;
  const refData = buildReferenceImageData(doc, tiles, linkedRevisionImages, layer);
  const result = computeCloseAndFillMask(refData, doc.width, doc.height, points, opts);
  if (result.filledPixels === 0) return false;
  const maskCanvas = renderMaskToCanvas(result, doc.width, doc.height, opts.color);
  tiles.commitCanvasRegionToLayer(
    layer.id,
    maskCanvas,
    { minX: result.minX, minY: result.minY, maxX: result.maxX, maxY: result.maxY },
    layer.alphaLock ? 'source-atop' : 'source-over',
  );
  releaseCanvas(maskCanvas);
  return true;
}
