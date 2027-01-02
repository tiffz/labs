/**
 * Compositing, image codec, and viewport frame renderer for WebCanvasEngine.
 *
 * Explicitly zeroes temporary `<canvas>` backing stores (`width = 0; height = 0`)
 * right after compositing so iPadOS Safari WebKit never hits Jetsam OOM.
 */
import type { BleedGuideGeometry, SerializedImageBytes } from './canvasEnginePort';
import type { BristleStrokeState } from './pentelBrushPhysics';
import { renderLiveGradientLayer, renderLiveTextureLayer } from './proceduralTextures';
import type { FittedQuickShape, QuickShapeHandle } from './quickShapeGeometry';
import type { SparseTileStore } from './tileStore';
import { applyPanelsClipPath, renderPanelFrames, renderSpeechBubbles } from './vectorComicLayer';
import type { FlattingOverlaySnapshot } from './webCanvasFlattingOps';
import { renderFlattingOverlays } from './webCanvasFlattingOverlay';
import {
  partitionLayersForProjection,
  type ViewportProjectionCache,
} from './webCanvasProjectionCache';
import { renderQuickShapeOverlay } from './webCanvasQuickShape';
import type {
  BlendModeId,
  CanvasLayerSpec,
  FlattingOptions,
  InputSample,
  LyreflyCanvasDoc,
  ToolId,
  ViewportTransform,
} from '../types';

export function toCanvasCompositeOp(mode: BlendModeId): GlobalCompositeOperation {
  return mode === 'normal' ? 'source-over' : mode;
}

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export async function bytesToImage(img: SerializedImageBytes): Promise<HTMLImageElement | null> {
  if (typeof URL === 'undefined' || typeof Image === 'undefined') return null;
  const copy = new Uint8Array(img.bytes.byteLength);
  copy.set(img.bytes);
  const blob = new Blob([copy.buffer], { type: img.mimeType || 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) throw new Error('Could not encode PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}

export function drawFitImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number): void {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
}

export interface CompositeDeps {
  doc: LyreflyCanvasDoc;
  tiles: SparseTileStore;
  linkedRevisionImages: Map<string, HTMLImageElement>;
  textureImageCache: Map<string, HTMLImageElement>;
  selectedBubbleId: string | null;
  clipToPanels: boolean;
}

function buildEffectiveVisibleLayers(
  layers: readonly CanvasLayerSpec[],
  includeSkipExport: boolean,
): Array<{ layer: CanvasLayerSpec; opacity: number }> {
  const groupById = new Map<string, CanvasLayerSpec>();
  for (const l of layers) {
    if (!l.deletedAt && l.kind === 'group') groupById.set(l.id, l);
  }
  const out: Array<{ layer: CanvasLayerSpec; opacity: number }> = [];
  for (const layer of layers) {
    if (layer.deletedAt || !layer.visible || layer.kind === 'group') continue;
    if (!includeSkipExport && layer.skipExport) continue;
    let op = Math.max(0, Math.min(1, layer.opacity));
    if (layer.groupId) {
      const grp = groupById.get(layer.groupId);
      if (grp) {
        if (!grp.visible) continue;
        op *= Math.max(0, Math.min(1, grp.opacity));
      }
    }
    out.push({ layer, opacity: op });
  }
  return out;
}

export function renderSingleLayerCanvas(
  deps: CompositeDeps,
  layer: CanvasLayerSpec,
  showSelection: boolean,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = deps.doc.width;
  c.height = deps.doc.height;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  drawLayerDirect(ctx, deps, layer, showSelection);
  return c;
}

export function composePageToCanvas(deps: CompositeDeps, includeSkipExport: boolean): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = deps.doc.width;
  out.height = deps.doc.height;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.fillStyle = deps.doc.paperColor;
  ctx.fillRect(0, 0, deps.doc.width, deps.doc.height);

  const panelLayer = deps.doc.layers.find((l) => !l.deletedAt && l.visible && l.kind === 'vector-panels');
  const clipPanels = deps.clipToPanels && panelLayer?.panels?.length ? panelLayer.panels : null;
  const visible = buildEffectiveVisibleLayers(deps.doc.layers, includeSkipExport);

  let lastBaseCanvas: HTMLCanvasElement | null = null;
  for (const { layer, opacity } of visible) {
    const layerCanvas = renderSingleLayerCanvas(deps, layer, includeSkipExport);
    ctx.save();
    if (clipPanels && layer.kind !== 'vector-panels' && layer.kind !== 'vector-letters') {
      applyPanelsClipPath(ctx, clipPanels);
    }
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);

    if (layer.clippedToBelow && lastBaseCanvas) {
      const clipped = document.createElement('canvas');
      clipped.width = deps.doc.width;
      clipped.height = deps.doc.height;
      const cctx = clipped.getContext('2d');
      if (cctx) {
        cctx.drawImage(lastBaseCanvas, 0, 0);
        cctx.globalCompositeOperation = 'source-in';
        cctx.drawImage(layerCanvas, 0, 0);
        ctx.drawImage(clipped, 0, 0);
      }
      releaseCanvas(clipped);
      releaseCanvas(layerCanvas);
    } else {
      ctx.drawImage(layerCanvas, 0, 0);
      if (layer.kind === 'raster' || layer.kind === 'linked-revision') {
        if (lastBaseCanvas) releaseCanvas(lastBaseCanvas);
        lastBaseCanvas = layerCanvas;
      } else {
        releaseCanvas(layerCanvas);
      }
    }
    ctx.restore();
  }
  if (lastBaseCanvas) releaseCanvas(lastBaseCanvas);
  return out;
}

export interface ViewportScratchPair {
  base: HTMLCanvasElement;
  clip: HTMLCanvasElement;
}

export function createViewportScratchPair(): ViewportScratchPair {
  return {
    base: document.createElement('canvas'),
    clip: document.createElement('canvas'),
  };
}

export function releaseViewportScratchPair(pair: ViewportScratchPair | null): void {
  if (!pair) return;
  releaseCanvas(pair.base);
  releaseCanvas(pair.clip);
}

function drawLayerDirect(
  ctx: CanvasRenderingContext2D,
  deps: CompositeDeps,
  layer: CanvasLayerSpec,
  showSelection: boolean,
): void {
  if (layer.kind === 'raster') {
    deps.tiles.drawLayerToContext(layer.id, ctx, { nonPhotoBlue: layer.nonPhotoBlue });
  } else if (layer.kind === 'linked-revision' && layer.linkedRevisionId) {
    const img = deps.linkedRevisionImages.get(layer.linkedRevisionId);
    if (img) drawFitImage(ctx, img, deps.doc.width, deps.doc.height);
  } else if (layer.kind === 'live-texture' && layer.textureConfig) {
    const img = layer.textureConfig.textureAssetId
      ? deps.textureImageCache.get(layer.textureConfig.textureAssetId)
      : null;
    renderLiveTextureLayer(ctx, deps.doc.width, deps.doc.height, layer.textureConfig, img);
  } else if (layer.kind === 'live-gradient' && layer.gradientConfig) {
    renderLiveGradientLayer(ctx, deps.doc.width, deps.doc.height, layer.gradientConfig);
  } else if (layer.kind === 'vector-panels' && layer.panels) {
    renderPanelFrames(ctx, layer.panels);
  } else if (layer.kind === 'vector-letters' && layer.bubbles) {
    renderSpeechBubbles(ctx, layer.bubbles, showSelection ? deps.selectedBubbleId : null);
  }
}

export interface EyedropperLoupeOverlay {
  x: number;
  y: number;
  sampledHex: string;
  previousHex: string;
}

export interface ViewportOverlayState {
  transform: ViewportTransform;
  bleedGuides: BleedGuideGeometry;
  isDrawing: boolean;
  tool: ToolId;
  color: string;
  bristleState: BristleStrokeState | null;
  predictedSamples: InputSample[];
  lassoPoints: Array<{ x: number; y: number }>;
  flattingOpts: FlattingOptions;
  dragLine: { p0: { x: number; y: number }; p1: { x: number; y: number } } | null;
  flattingOverlay?: FlattingOverlaySnapshot | null;
  quickShapeOverlay?: { shape: FittedQuickShape; handles: QuickShapeHandle[]; showHandles: boolean } | null;
  eyedropperLoupe?: EyedropperLoupeOverlay | null;
  activeLayerId?: string;
  structureEpoch?: number;
}

function applyViewportPageTransform(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  cssW: number,
  cssH: number,
  docW: number,
  docH: number,
  transform: ViewportTransform,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(cssW * 0.5 + transform.x, cssH * 0.5 + transform.y);
  ctx.rotate(transform.rotation);
  ctx.scale(transform.scale, transform.scale);
  ctx.translate(-docW * 0.5, -docH * 0.5);
}

function drawLayerSliceToPageCtx(
  ctx: CanvasRenderingContext2D,
  deps: CompositeDeps,
  slice: Array<{ layer: CanvasLayerSpec; opacity: number }>,
  clipPanels: NonNullable<CanvasLayerSpec['panels']> | null,
  scratch: ViewportScratchPair | null,
  targetCanvasW: number,
  targetCanvasH: number,
  applyTransform?: (c: CanvasRenderingContext2D) => void,
): void {
  const hasClipped = slice.some((s) => s.layer.clippedToBelow);
  let baseScratchReady = false;
  if (hasClipped && scratch) {
    if (scratch.base.width !== targetCanvasW || scratch.base.height !== targetCanvasH) {
      scratch.base.width = targetCanvasW;
      scratch.base.height = targetCanvasH;
      scratch.clip.width = targetCanvasW;
      scratch.clip.height = targetCanvasH;
    }
  }

  for (const { layer, opacity } of slice) {
    ctx.save();
    if (clipPanels && layer.kind !== 'vector-panels' && layer.kind !== 'vector-letters') {
      applyPanelsClipPath(ctx, clipPanels);
    }
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);

    if (layer.clippedToBelow && baseScratchReady && scratch) {
      const cctx = scratch.clip.getContext('2d');
      if (cctx) {
        cctx.setTransform(1, 0, 0, 1, 0, 0);
        cctx.clearRect(0, 0, scratch.clip.width, scratch.clip.height);
        cctx.globalCompositeOperation = 'source-over';
        cctx.save();
        applyTransform?.(cctx);
        drawLayerDirect(cctx, deps, layer, true);
        cctx.restore();
        cctx.globalCompositeOperation = 'destination-in';
        cctx.setTransform(1, 0, 0, 1, 0, 0);
        cctx.drawImage(scratch.base, 0, 0);
        cctx.globalCompositeOperation = 'source-over';
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(scratch.clip, 0, 0);
        ctx.restore();
      }
    } else {
      drawLayerDirect(ctx, deps, layer, true);
      if (hasClipped && scratch && (layer.kind === 'raster' || layer.kind === 'linked-revision')) {
        const bctx = scratch.base.getContext('2d');
        if (bctx) {
          bctx.setTransform(1, 0, 0, 1, 0, 0);
          bctx.clearRect(0, 0, scratch.base.width, scratch.base.height);
          bctx.save();
          applyTransform?.(bctx);
          drawLayerDirect(bctx, deps, layer, false);
          bctx.restore();
          baseScratchReady = true;
        }
      }
    }
    ctx.restore();
  }
}

/**
 * Viewport-sized frame renderer (ADR 0033 B6) with optional 3-Tier Projection Cache
 * (`belowActive` + live `activeLayer` + `aboveActive`) for smooth 10+ layer compositing.
 */
export function renderViewportFrame(
  displayCanvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  deps: CompositeDeps,
  overlay: ViewportOverlayState,
  scratch?: ViewportScratchPair | null,
  projectionCache?: ViewportProjectionCache | null,
): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = displayCanvas.width / dpr;
  const cssH = displayCanvas.height / dpr;
  const { transform, bleedGuides } = overlay;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#e5e3de';
  ctx.fillRect(0, 0, cssW, cssH);

  applyViewportPageTransform(ctx, dpr, cssW, cssH, deps.doc.width, deps.doc.height, transform);

  ctx.save();
  ctx.shadowColor = 'rgba(23, 23, 23, 0.14)';
  ctx.shadowBlur = 18 / transform.scale;
  ctx.shadowOffsetY = 6 / transform.scale;
  ctx.fillStyle = deps.doc.paperColor;
  ctx.fillRect(0, 0, deps.doc.width, deps.doc.height);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, deps.doc.width, deps.doc.height);
  ctx.clip();

  const panelLayer = deps.doc.layers.find((l) => !l.deletedAt && l.visible && l.kind === 'vector-panels');
  const clipPanels = deps.clipToPanels && panelLayer?.panels?.length ? panelLayer.panels : null;
  const visibleEntries = buildEffectiveVisibleLayers(deps.doc.layers, true);
  const opacityById = new Map(visibleEntries.map((e) => [e.layer.id, e.opacity] as const));
  const applyVp = (c: CanvasRenderingContext2D) =>
    applyViewportPageTransform(c, dpr, cssW, cssH, deps.doc.width, deps.doc.height, transform);

  const canUseProjection =
    Boolean(projectionCache && overlay.activeLayerId && visibleEntries.length >= 4) &&
    deps.doc.width * deps.doc.height <= 4_500_000 &&
    !visibleEntries.some((e) => e.layer.blendMode !== 'normal' && e.layer.id !== overlay.activeLayerId);

  if (canUseProjection && projectionCache && overlay.activeLayerId) {
    const part = partitionLayersForProjection(visibleEntries.map((e) => e.layer), overlay.activeLayerId);
    const cacheKey = projectionCache.getCacheKey(
      deps.doc.width,
      deps.doc.height,
      overlay.structureEpoch ?? 0,
      overlay.activeLayerId,
      deps.clipToPanels,
    );
    if (!projectionCache.isValidFor(cacheKey)) {
      const { belowCtx, aboveCtx } = projectionCache.prepare(
        cacheKey,
        deps.doc.width,
        deps.doc.height,
        part.below.length > 0,
        part.above.length > 0,
      );
      if (belowCtx) {
        drawLayerSliceToPageCtx(
          belowCtx,
          deps,
          part.below.map((layer) => ({ layer, opacity: opacityById.get(layer.id) ?? 1 })),
          clipPanels,
          scratch ?? null,
          deps.doc.width,
          deps.doc.height,
        );
      }
      if (aboveCtx) {
        drawLayerSliceToPageCtx(
          aboveCtx,
          deps,
          part.above.map((layer) => ({ layer, opacity: opacityById.get(layer.id) ?? 1 })),
          clipPanels,
          scratch ?? null,
          deps.doc.width,
          deps.doc.height,
        );
      }
    }
    const belowCanvas = projectionCache.getBelowCanvas();
    if (belowCanvas) ctx.drawImage(belowCanvas, 0, 0);
    drawLayerSliceToPageCtx(
      ctx,
      deps,
      part.live.map((layer) => ({ layer, opacity: opacityById.get(layer.id) ?? 1 })),
      clipPanels,
      scratch ?? null,
      displayCanvas.width,
      displayCanvas.height,
      applyVp,
    );
    const aboveCanvas = projectionCache.getAboveCanvas();
    if (aboveCanvas) ctx.drawImage(aboveCanvas, 0, 0);
  } else {
    drawLayerSliceToPageCtx(
      ctx,
      deps,
      visibleEntries,
      clipPanels,
      scratch ?? null,
      displayCanvas.width,
      displayCanvas.height,
      applyVp,
    );
  }
  ctx.restore();

  if (overlay.isDrawing && overlay.predictedSamples.length > 0 && overlay.bristleState && overlay.tool === 'pen') {
    ctx.save();
    ctx.strokeStyle = overlay.color;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = Math.max(1, overlay.bristleState.prevWidth * 0.8);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(overlay.bristleState.tipX, overlay.bristleState.tipY);
    for (const p of overlay.predictedSamples) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.restore();
  }

  if (overlay.lassoPoints.length > 1) {
    ctx.save();
    ctx.fillStyle = overlay.flattingOpts.eraseMode ? 'rgba(220, 38, 38, 0.12)' : 'rgba(228, 0, 113, 0.14)';
    ctx.strokeStyle = '#e40071';
    ctx.lineWidth = 2 / transform.scale;
    ctx.setLineDash([6 / transform.scale, 4 / transform.scale]);
    ctx.beginPath();
    ctx.moveTo(overlay.lassoPoints[0]!.x, overlay.lassoPoints[0]!.y);
    for (let i = 1; i < overlay.lassoPoints.length; i += 1) {
      ctx.lineTo(overlay.lassoPoints[i]!.x, overlay.lassoPoints[i]!.y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (overlay.dragLine) {
    ctx.save();
    ctx.strokeStyle = '#e40071';
    ctx.lineWidth = 2.5 / transform.scale;
    ctx.beginPath();
    ctx.moveTo(overlay.dragLine.p0.x, overlay.dragLine.p0.y);
    ctx.lineTo(overlay.dragLine.p1.x, overlay.dragLine.p1.y);
    ctx.stroke();
    ctx.restore();
  }

  renderFlattingOverlays(ctx, overlay.flattingOverlay, transform.scale);
  renderQuickShapeOverlay(ctx, overlay.quickShapeOverlay, transform.scale);
  if (overlay.eyedropperLoupe) drawEyedropperLoupe(ctx, overlay.eyedropperLoupe, transform.scale);

  if (bleedGuides.show) {
    drawBleedGuides(ctx, deps.doc.width, deps.doc.height, deps.doc.isSpread, bleedGuides, transform.scale);
  } else if (deps.doc.isSpread || bleedGuides.isSpread) {
    drawSpreadSpineGuide(ctx, deps.doc.width, deps.doc.height, transform.scale);
  }
  ctx.restore();
}

function drawSpreadSpineGuide(ctx: CanvasRenderingContext2D, w: number, h: number, scale: number): void {
  const inv = 1 / Math.max(0.15, scale);
  ctx.save();
  ctx.strokeStyle = 'rgba(23, 23, 23, 0.28)';
  ctx.lineWidth = 1.25 * inv;
  ctx.setLineDash([7 * inv, 6 * inv]);
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.lineTo(w * 0.5, h);
  ctx.stroke();
  ctx.restore();
}

function drawEyedropperLoupe(
  ctx: CanvasRenderingContext2D,
  loupe: EyedropperLoupeOverlay,
  scale: number,
): void {
  const inv = 1 / Math.max(0.15, scale);
  const r = 34 * inv;
  const cx = loupe.x;
  const cy = loupe.y - 54 * inv;
  ctx.save();
  // Crosshair dot at exact sampled pixel.
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#171717';
  ctx.lineWidth = 1.5 * inv;
  ctx.beginPath();
  ctx.arc(loupe.x, loupe.y, 4 * inv, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Floating Procreate-style split ring (top = sampled, bottom = previous).
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 10 * inv;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, 0, false);
  ctx.closePath();
  ctx.fillStyle = loupe.sampledHex;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI, false);
  ctx.closePath();
  ctx.fillStyle = loupe.previousHex;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.5 * inv;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(23,23,23,0.45)';
  ctx.lineWidth = 1 * inv;
  ctx.stroke();
  ctx.restore();
}

function drawBleedGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  docIsSpread: boolean,
  guides: BleedGuideGeometry,
  scale: number,
): void {
  const bx = w * guides.bleedX;
  const by = h * guides.bleedY;
  const sx = w * guides.safeX;
  const sy = h * guides.safeY;
  const inv = 1 / scale;

  ctx.save();
  // Pink outer bleed margin (extend art through this zone)
  ctx.fillStyle = 'rgba(228, 0, 113, 0.08)';
  ctx.fillRect(0, 0, w, by);
  ctx.fillRect(0, h - by, w, by);
  ctx.fillRect(0, by, bx, h - by * 2);
  ctx.fillRect(w - bx, by, bx, h - by * 2);

  // Green trim line (finished page edge)
  ctx.strokeStyle = 'rgba(22, 163, 74, 0.85)';
  ctx.lineWidth = 1.5 * inv;
  ctx.setLineDash([6 * inv, 4 * inv]);
  ctx.strokeRect(bx, by, w - bx * 2, h - by * 2);

  // Blue dashed safe zone (keep text inside)
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.78)';
  ctx.setLineDash([3 * inv, 4 * inv]);
  ctx.strokeRect(sx, sy, w - sx * 2, h - sy * 2);

  if (guides.isSpread || docIsSpread) {
    ctx.strokeStyle = 'rgba(228, 0, 113, 0.85)';
    ctx.setLineDash([8 * inv, 5 * inv]);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();
  }
  ctx.restore();
}
