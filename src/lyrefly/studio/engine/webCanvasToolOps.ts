/**
 * Raster stroke & flatting execution helpers for WebCanvasEngine.
 */
import { stampImportedBrush } from './brushImporters';
import { renderLassoPolygonToCanvas } from './comicFlatting';
import {
  advanceBrushStroke,
  buildLiftTaperPlan,
  createBristleState,
  paintSegmentToContext,
  type StrokeSegmentRenderPlan,
} from './pentelBrushPhysics';
import type { SparseTileStore } from './tileStore';
import { renderPanelFrames } from './vectorComicLayer';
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

export function resolveStrokeCompositeOp(
  layer: CanvasLayerSpec,
  kind: BrushPreset['kind'],
): GlobalCompositeOperation {
  if (kind === 'eraser') return 'destination-out';
  if (layer.alphaLock) return 'source-atop';
  return 'source-over';
}

/**
 * Paints one stroke segment across touched tiles using the active per-stroke scratch
 * accumulator when present (preventing alpha compounding on translucent brushes).
 */
export function paintPlanAcrossTiles(
  tiles: SparseTileStore,
  layer: CanvasLayerSpec,
  plan: StrokeSegmentRenderPlan,
  kind: BrushPreset['kind'],
  strokeColor: string,
  params: BrushPreset['params'],
  tipImage: HTMLImageElement | null,
  grainImage: HTMLImageElement | null = null,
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
      const tileKey = makeTileKey(tx, ty);
      const scratchCtx = tiles.touchStrokeScratchTile(layer.id, tileKey);
      const ox = tx * TILE_SIZE;
      const oy = ty * TILE_SIZE;

      if (scratchCtx) {
        drawPlanOntoContext(scratchCtx, plan, kind, strokeColor, params, tipImage, grainImage, ox, oy, true);
        tiles.flushStrokeScratchTile(layer.id, tileKey);
      } else {
        const entry = tiles.touchTile(layer.id, tileKey);
        entry.ctx.save();
        if (layer.alphaLock && kind !== 'eraser') entry.ctx.globalCompositeOperation = 'source-atop';
        drawPlanOntoContext(entry.ctx, plan, kind, strokeColor, params, tipImage, grainImage, ox, oy, false);
        entry.ctx.restore();
      }
    }
  }
}

function drawPlanOntoContext(
  ctx: CanvasRenderingContext2D,
  plan: StrokeSegmentRenderPlan,
  kind: BrushPreset['kind'],
  strokeColor: string,
  params: BrushPreset['params'],
  tipImage: HTMLImageElement | null,
  grainImage: HTMLImageElement | null,
  ox: number,
  oy: number,
  inStrokeScratch: boolean,
): void {
  if (kind === 'imported-stamp') {
    const dist = Math.hypot(plan.toX - plan.fromX, plan.toY - plan.fromY);
    const step = Math.max(1.5, Math.max(plan.fromRadius, plan.toRadius) * Math.max(0.08, params.spacing) * 2);
    const count = Math.max(1, Math.ceil(dist / step));
    const scatterPx = Math.max(0, params.scatter) * Math.max(plan.fromRadius, plan.toRadius) * 1.8;
    const stampAlpha = inStrokeScratch ? plan.alpha : plan.alpha * params.opacity;
    for (let i = 0; i <= count; i += 1) {
      const t = i / count;
      const wx = plan.fromX + (plan.toX - plan.fromX) * t;
      const wy = plan.fromY + (plan.toY - plan.fromY) * t;
      let jx = 0;
      let jy = 0;
      if (scatterPx > 0.2) {
        const hash = Math.sin(wx * 12.9898 + wy * 78.233 + i * 37.719) * 43758.5453;
        const frac = hash - Math.floor(hash);
        const ang = frac * Math.PI * 2;
        const mag = ((frac * 17) % 1) * scatterPx;
        jx = Math.cos(ang) * mag;
        jy = Math.sin(ang) * mag;
      }
      stampImportedBrush(
        ctx,
        wx + jx - ox,
        wy + jy - oy,
        plan.fromRadius + (plan.toRadius - plan.fromRadius) * t,
        plan.angle,
        stampAlpha,
        strokeColor,
        tipImage,
        grainImage,
        wx + jx,
        wy + jy,
      );
    }
    return;
  }
  paintSegmentToContext(ctx, plan, strokeColor, params, kind, ox, oy, inStrokeScratch);
}

/**
 * Replays a sequence of raw ink strokes onto a layer inside one atomic undo transaction,
 * using the exact per-stroke scratch accumulator so replay matches live drawing pixel-for-pixel.
 */
export function rerenderStrokeLogIntoTiles(
  tiles: SparseTileStore,
  layer: CanvasLayerSpec,
  strokes: RawInkStroke[],
  overrideParams?: Partial<BrushPreset['params']>,
  tipImage: HTMLImageElement | null = null,
  grainImage: HTMLImageElement | null = null,
  clearFirst = true,
): void {
  tiles.beginTransaction();
  if (clearFirst) tiles.clearLayerInsideTransaction(layer.id);
  for (const stroke of strokes) {
    if (stroke.samples.length === 0) continue;
    const isEraser = stroke.brushKind === 'eraser';
    const params = isEraser ? { ...stroke.params } : { ...stroke.params, ...overrideParams };
    const first = stroke.samples[0]!;
    const state = createBristleState(first, params, stroke.brushKind);
    const r = Math.max(0.5, state.prevWidth * 0.45);
    const strokeTip = stroke.brushKind === 'imported-stamp' ? tipImage : null;
    const strokeGrain = stroke.brushKind === 'imported-stamp' ? grainImage : null;

    tiles.beginStrokeOverlayInTransaction(
      layer.id,
      params.opacity,
      resolveStrokeCompositeOp(layer, stroke.brushKind),
      stroke.clipRect ?? null,
    );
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
        alpha: 1,
        filaments: [],
      },
      stroke.brushKind,
      stroke.color,
      params,
      strokeTip,
      strokeGrain,
    );
    for (let i = 1; i < stroke.samples.length; i += 1) {
      const plans = advanceBrushStroke(state, stroke.samples[i]!, params, stroke.brushKind);
      for (const plan of plans) {
        paintPlanAcrossTiles(tiles, layer, plan, stroke.brushKind, stroke.color, params, strokeTip, strokeGrain);
      }
    }
    const lift = buildLiftTaperPlan(state, params, stroke.brushKind);
    if (lift) {
      paintPlanAcrossTiles(tiles, layer, lift, stroke.brushKind, stroke.color, params, strokeTip, strokeGrain);
    }
    tiles.endStrokeOverlayInTransaction();
  }
  tiles.commitTransaction();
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
  const panelLayers = doc.layers.filter(
    (l) => !l.deletedAt && l.visible && l.kind === 'vector-panels' && l.panels?.length,
  );
  for (const pl of panelLayers) {
    parts.push(`pan:${pl.id}:${pl.updatedAt}:${pl.panels?.length ?? 0}`);
  }
  return parts.join('|');
}

export function readLayerImageData(
  tiles: SparseTileStore,
  layerId: string,
  width: number,
  height: number,
): Uint8ClampedArray {
  const c = tiles.materializeLayerCanvas(layerId);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const data = ctx ? ctx.getImageData(0, 0, width, height).data : new Uint8ClampedArray(width * height * 4);
  releaseCanvas(c);
  return data;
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
  const panelLayers = doc.layers.filter((l) => !l.deletedAt && l.visible && l.kind === 'vector-panels' && l.panels?.length);
  for (const pl of panelLayers) {
    if (pl.panels) renderPanelFrames(rctx, pl.panels);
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
  if (doc.clipToPanels) {
    const panels = doc.layers.find((l) => !l.deletedAt && l.visible && l.kind === 'vector-panels')?.panels;
    if (panels && panels.length > 0) {
      const first = points[0]!;
      const hit = panels.find(
        (p) => first.x >= p.x && first.x <= p.x + p.width && first.y >= p.y && first.y <= p.y + p.height,
      );
      const mask = document.createElement('canvas');
      mask.width = doc.width;
      mask.height = doc.height;
      const mctx = mask.getContext('2d');
      if (mctx) {
        const targets = hit ? [hit] : panels;
        mctx.fillStyle = '#000000';
        for (const p of targets) {
          if (p.polygon && p.polygon.length >= 3) {
            mctx.beginPath();
            mctx.moveTo(p.polygon[0]!.x, p.polygon[0]!.y);
            for (let i = 1; i < p.polygon.length; i += 1) mctx.lineTo(p.polygon[i]!.x, p.polygon[i]!.y);
            mctx.closePath();
            mctx.fill();
          } else {
            mctx.fillRect(p.x, p.y, p.width, p.height);
          }
        }
        const pctx = painted.canvas.getContext('2d');
        if (pctx) {
          pctx.globalCompositeOperation = 'destination-in';
          pctx.drawImage(mask, 0, 0);
        }
      }
      releaseCanvas(mask);
    }
  }
  const op: GlobalCompositeOperation = opts.eraseMode
    ? 'destination-out'
    : layer.alphaLock
      ? 'source-atop'
      : 'source-over';
  tiles.commitCanvasRegionToLayer(layer.id, painted.canvas, painted.bounds, op);
  releaseCanvas(painted.canvas);
  return true;
}
