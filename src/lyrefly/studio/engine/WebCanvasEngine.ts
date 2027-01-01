/**
 * Web implementation of IPC-safe `CanvasEnginePort`.
 *
 * Thin controller wiring `canvasInputController`, `webCanvasCompositor`,
 * `webCanvasPersistence`, `webCanvasToolOps`, `canvasDocOps`, and `SparseTileStore`.
 */
import {
  deleteBubbleInDoc, ensureLinkedRevisionLayer, moveBubbleInDoc, setLayerGradientInDoc,
  setLayerTextureInDoc, setPanelsInDoc, slicePanelsInDoc, upsertBubbleInDoc, upsertGradientDragInDoc,
} from './canvasDocOps';
import type {
  BleedGuideGeometry, CanvasEngineCallbacks, CanvasEnginePort, CanvasEngineStateSnapshot,
  CanvasPerformanceMetrics, CanvasTileLoader, DirtyTileExport, LayerPngExport,
  QuickShapeSettings, QuickShapeVariantId, SerializedImageBytes,
} from './canvasEnginePort';
import { CanvasInputController } from './canvasInputController';
import { advanceBrushStroke, buildLiftTaperPlan, BUILT_IN_BRUSHES, createBristleState, type BristleStrokeState } from './pentelBrushPhysics';
import { SparseTileStore } from './tileStore';
import { hitTestSpeechBubbles } from './vectorComicLayer';
import {
  bytesToImage, composePageToCanvas, createViewportScratchPair, releaseCanvas,
  releaseViewportScratchPair, renderViewportFrame, type CompositeDeps, type ViewportScratchPair,
} from './webCanvasCompositor';
import {
  exportCompositePngBytes, exportLayerPngBytes, flushDirtyTilesIntoDoc, hydrateDocumentAssets,
  preloadBrushPresetImages, preloadDocumentTextures,
} from './webCanvasPersistence';
import { WebCanvasFlattingController } from './webCanvasFlattingOps';
import { WebCanvasQuickShapeController, type QuickShapeStampDeps } from './webCanvasQuickShape';
import { paintPlanAcrossTiles, rerenderStrokeLogIntoTiles, resolveStrokeCompositeOp, runLassoFillOnTiles } from './webCanvasToolOps';
import { computeFitToViewTransform, sampleCanvasPixelHex, screenPointToCanvas } from './webCanvasViewport';
import {
  createBlankCanvasDoc, type BrushPreset, type CanvasLayerSpec, type ComicPanelFrame,
  type ComicSpeechBubble, type FlattingOptions, type InputSample, type LiveGradientConfig,
  type LiveTextureConfig, type LyreflyCanvasDoc, type RawInkStroke, type ToolId, type ViewportTransform,
} from '../types';

export class WebCanvasEngine implements CanvasEnginePort {
  readonly backendKind = 'web' as const;

  private hostEl: HTMLElement | null = null;
  private displayCanvas: HTMLCanvasElement | null = null;
  private displayCtx: CanvasRenderingContext2D | null = null;
  private viewportScratch: ViewportScratchPair | null = null;
  private inputCtrl: CanvasInputController | null = null;
  private callbacks: CanvasEngineCallbacks = {};

  private doc: LyreflyCanvasDoc = createBlankCanvasDoc({ pageNodeId: 'empty', width: 1200, height: 1800 });
  private tiles = new SparseTileStore(1200, 1800);
  private flatting = new WebCanvasFlattingController();
  private quickShape = new WebCanvasQuickShapeController();
  private loader: CanvasTileLoader | null = null;
  private unhydratedTiles = new Set<string>();
  private loadGeneration = 0;
  private needsInitialFit = false;
  private linkedRevisionImages = new Map<string, HTMLImageElement>();
  private textureImageCache = new Map<string, HTMLImageElement>();
  private brushImageCache = new Map<string, HTMLImageElement>();

  private tool: ToolId = 'pen';
  private brush: BrushPreset = BUILT_IN_BRUSHES[0]!;
  private color = '#171717';
  private activeLayerId = 'layer-inks';
  private flattingOpts: FlattingOptions = {
    color: '#e40071', expandPx: 2, gapClosePx: 4, tolerance: 28, useReferenceLayers: true, eraseMode: false, continuousDragFill: true,
  };
  private penOnlyMode = false;
  private clipToPanels = false;
  private bleedGuides: BleedGuideGeometry = { show: false, bleedX: 0.02, bleedY: 0.015, safeX: 0.055, safeY: 0.045, isSpread: false };
  private transform: ViewportTransform = { x: 0, y: 0, scale: 0.5, rotation: 0 };

  private isDrawing = false;
  private lastPointerType: 'pen' | 'mouse' | 'touch' | null = null;
  private bristleState: BristleStrokeState | null = null;
  private currentStrokeSamples: InputSample[] = [];
  private predictedSamples: InputSample[] = [];
  private lassoPoints: Array<{ x: number; y: number }> = [];
  private dragLine: { p0: { x: number; y: number }; p1: { x: number; y: number } } | null = null;
  private selectedBubbleId: string | null = null;
  private draggingBubble: { layerId: string; bubbleId: string; part: 'body' | 'tail'; offsetX: number; offsetY: number } | null = null;
  private rafId: number | null = null;
  private dirty = false;
  private lastFrameMs = 0;
  private frameTimeSumMs = 0;
  private framesRendered = 0;
  private strokesCommitted = 0;

  mount(hostEl: HTMLElement, callbacks: CanvasEngineCallbacks = {}): void {
    this.unmount();
    this.hostEl = hostEl;
    this.callbacks = callbacks;
    const canvas = document.createElement('canvas');
    canvas.className = 'lyrefly-canvas-viewport';
    canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;';
    hostEl.innerHTML = '';
    hostEl.appendChild(canvas);
    this.displayCanvas = canvas;
    this.displayCtx = canvas.getContext('2d');
    this.viewportScratch = createViewportScratchPair();
    this.resize();
    this.inputCtrl = new CanvasInputController(canvas, {
      screenToCanvas: (cx, cy) => screenPointToCanvas(this.displayCanvas, this.transform, this.doc.width, this.doc.height, cx, cy),
      getTransform: () => ({ ...this.transform }),
      setTransform: (next) => this.setTransform(next),
      isPenOnlyMode: () => this.penOnlyMode,
      onPointerStart: (s) => this.handlePointerStart(s),
      onPointerMove: (samples, pred) => this.handlePointerMove(samples, pred),
      onPointerEnd: (s) => this.handlePointerEnd(s),
      onPointerCancel: () => this.cancelActiveStroke(),
      onUndoGesture: () => this.undo(),
      onRedoGesture: () => this.redo(),
      onPerfectLockChange: (locked) =>
        this.quickShape.setPerfectLock(locked, () => this.quickShapeDeps(), () => { this.emitState(); this.scheduleRender(); }),
    });
    this.scheduleRender();
  }

  unmount(): void {
    this.loadGeneration += 1;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.inputCtrl?.destroy();
    this.inputCtrl = null;
    this.flatting.dispose();
    this.quickShape.dispose();
    this.tiles.dispose();
    releaseViewportScratchPair(this.viewportScratch);
    this.viewportScratch = null;
    if (this.displayCanvas) {
      releaseCanvas(this.displayCanvas);
      if (this.hostEl?.contains(this.displayCanvas)) this.hostEl.removeChild(this.displayCanvas);
    }
    this.displayCanvas = null;
    this.displayCtx = null;
    this.hostEl = null;
  }

  resize(): void {
    if (!this.hostEl || !this.displayCanvas) return;
    const rect = this.hostEl.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.displayCanvas.width !== w || this.displayCanvas.height !== h) {
      this.displayCanvas.width = w;
      this.displayCanvas.height = h;
    }
    if (this.needsInitialFit && rect.width > 10 && rect.height > 10) {
      this.needsInitialFit = false;
      this.fitToView();
      return;
    }
    this.scheduleRender();
  }

  async loadDocument(
    doc: LyreflyCanvasDoc,
    loader: CanvasTileLoader,
    linkedLegacyRevisionId?: string | null,
  ): Promise<void> {
    const gen = ++this.loadGeneration;
    this.flatting.clearCache();
    this.quickShape.dismissSession();
    this.tiles.dispose();
    this.unhydratedTiles.clear();
    this.linkedRevisionImages.clear();
    this.doc = ensureLinkedRevisionLayer(structuredClone(doc), linkedLegacyRevisionId);
    this.loader = loader;
    this.tiles = new SparseTileStore(doc.width, doc.height);
    this.dirty = false;
    this.selectedBubbleId = null;

    const active = this.doc.layers.filter((l) => !l.deletedAt);
    this.activeLayerId = (
      active.find((l) => l.id === 'layer-inks') ??
      active.find((l) => l.kind === 'raster') ??
      active[0]
    )?.id ?? '';

    await hydrateDocumentAssets(
      this.doc,
      loader,
      this.tiles,
      this.linkedRevisionImages,
      this.textureImageCache,
      this.unhydratedTiles,
      () => gen !== this.loadGeneration,
    );
    if (gen !== this.loadGeneration) return;
    const rect = this.hostEl?.getBoundingClientRect();
    this.needsInitialFit = !rect || rect.width < 10 || rect.height < 10;
    this.fitToView();
    this.emitState();
    this.scheduleRender();
  }

  getDocument(): LyreflyCanvasDoc {
    return structuredClone(this.doc);
  }

  getState(): CanvasEngineStateSnapshot {
    return {
      canUndo: this.tiles.canUndo,
      canRedo: this.tiles.canRedo,
      dirty: this.dirty || this.tiles.hasDirtyTiles(),
      transform: { ...this.transform },
      activeLayerId: this.activeLayerId,
      selectedBubbleId: this.selectedBubbleId,
      selectedPanelId: null,
      isDrawing: this.isDrawing,
      lastPointerType: this.lastPointerType,
      scribbleCount: this.flatting.getScribbleCount(),
      missedPocketCount: this.flatting.getMissedPockets().length,
      quickShape: this.quickShape.getUiSnapshot(),
    };
  }

  updateDocument(updater: (doc: LyreflyCanvasDoc) => LyreflyCanvasDoc): void {
    this.doc = updater(structuredClone(this.doc));
    this.doc.updatedAt = new Date().toISOString();
    this.dirty = true;
    void preloadDocumentTextures(this.doc, this.loader, this.textureImageCache, () => this.scheduleRender());
    this.callbacks.onDocChange?.(this.getDocument());
    this.emitState();
    this.scheduleRender();
  }

  setTool(tool: ToolId): void {
    this.tool = tool; this.lassoPoints = []; this.dragLine = null;
    if (this.quickShape.dismissSession()) this.emitState();
    this.scheduleRender();
  }
  setColor(hex: string): void { this.color = hex; this.flattingOpts.color = hex; }
  setFlattingOptions(options: Partial<FlattingOptions>): void { this.flattingOpts = { ...this.flattingOpts, ...options }; }
  setPenOnlyMode(enabled: boolean): void { this.penOnlyMode = enabled; }
  setBleedGuides(guides: BleedGuideGeometry): void { this.bleedGuides = { ...guides }; this.scheduleRender(); }
  setClipToPanels(enabled: boolean): void { this.clipToPanels = enabled; this.scheduleRender(); }
  getTransform(): ViewportTransform { return { ...this.transform }; }
  setTransform(transform: ViewportTransform): void { this.transform = { ...transform }; this.emitState(); this.scheduleRender(); }
  fitToView(): void { this.transform = computeFitToViewTransform(this.hostEl, this.doc.width, this.doc.height); this.emitState(); this.scheduleRender(); }

  setBrush(preset: BrushPreset): void {
    this.brush = structuredClone(preset);
    preloadBrushPresetImages([preset.tipBlobId, preset.grainBlobId], this.loader, this.brushImageCache);
  }

  setActiveLayer(layerId: string): void {
    if (this.doc.layers.some((l) => l.id === layerId && !l.deletedAt)) {
      this.activeLayerId = layerId;
      this.emitState();
    }
  }

  private compositeDeps(): CompositeDeps {
    return {
      doc: this.doc,
      tiles: this.tiles,
      linkedRevisionImages: this.linkedRevisionImages,
      textureImageCache: this.textureImageCache,
      selectedBubbleId: this.selectedBubbleId,
      clipToPanels: this.clipToPanels,
    };
  }

  private activeRasterLayer(): CanvasLayerSpec | null {
    const active = this.doc.layers.find((l) => l.id === this.activeLayerId && !l.deletedAt);
    return active?.kind === 'raster'
      ? active
      : this.doc.layers.find((l) => !l.deletedAt && l.kind === 'raster') ?? null;
  }

  private currentTipImage(): HTMLImageElement | null {
    return this.brush.tipBlobId ? this.brushImageCache.get(this.brush.tipBlobId) ?? null : null;
  }

  private currentGrainImage(): HTMLImageElement | null {
    return this.brush.grainBlobId ? this.brushImageCache.get(this.brush.grainBlobId) ?? null : null;
  }

  private flattingCtx() {
    return {
      doc: this.doc, tiles: this.tiles, linkedRevisionImages: this.linkedRevisionImages,
      layer: this.activeRasterLayer(), color: this.color, brushSize: this.brush.params.size,
      opts: this.flattingOpts, onMutated: () => this.markDirtyAndRedraw(), onRedraw: () => this.scheduleRender(),
    };
  }

  private quickShapeDeps(): QuickShapeStampDeps | null {
    const layer = this.activeRasterLayer();
    if (!layer || !this.isDrawing) return null;
    return {
      tiles: this.tiles, layer, kind: this.tool === 'eraser' ? 'eraser' : this.brush.kind,
      color: this.color, params: this.brush.params, tipImage: this.currentTipImage(), grainImage: this.currentGrainImage(),
    };
  }

  private handlePointerStart(sample: InputSample): void {
    this.lastPointerType = sample.pointerType;
    if (this.quickShape.handleEditPointerStart(sample.x, sample.y, this.transform.scale)) {
      this.isDrawing = true; return this.scheduleRender();
    }
    if (this.tool === 'hand') return;
    if (this.tool === 'eyedropper') return this.pickColorAt(sample.x, sample.y);
    const flatRes = this.flatting.handlePointerStart(this.tool, sample, this.flattingCtx());
    if (flatRes !== 'pass') { if (flatRes === 'handled-drawing') { this.isDrawing = true; this.emitState(); } return; }
    if (this.tool === 'lasso-fill' || this.tool === 'close-fill') {
      this.isDrawing = true; this.lassoPoints = [{ x: sample.x, y: sample.y }]; this.emitState(); return this.scheduleRender();
    }
    if (this.tool === 'gradient' || this.tool === 'panel-cut') {
      this.isDrawing = true; this.dragLine = { p0: { x: sample.x, y: sample.y }, p1: { x: sample.x, y: sample.y } }; this.emitState(); return this.scheduleRender();
    }
    if (this.tool === 'letter') return this.startBubbleDrag(sample.x, sample.y);
    this.beginStroke(sample);
  }

  private handlePointerMove(samples: InputSample[], predicted: InputSample[]): void {
    const last = samples[samples.length - 1];
    if (!last) return;
    if (this.quickShape.handleEditPointerMove(last.x, last.y, this.tiles)) return this.markDirtyAndRedraw();
    if (this.flatting.handlePointerMove(this.tool, samples, this.flattingCtx())) return;
    if (this.tool === 'lasso-fill' || this.tool === 'close-fill') { for (const s of samples) this.lassoPoints.push({ x: s.x, y: s.y }); return this.scheduleRender(); }
    if ((this.tool === 'gradient' || this.tool === 'panel-cut') && this.dragLine) { this.dragLine.p1 = { x: last.x, y: last.y }; return this.scheduleRender(); }
    if (this.tool === 'letter' && this.draggingBubble) {
      const d = this.draggingBubble;
      this.updateDocument((doc) => moveBubbleInDoc(doc, d.layerId, d.bubbleId, d.part, d.part === 'tail' ? last.x : last.x - d.offsetX, d.part === 'tail' ? last.y : last.y - d.offsetY));
      return;
    }
    this.extendStroke(samples, predicted);
  }

  private handlePointerEnd(sample: InputSample): void {
    if (this.quickShape.handleEditPointerEnd()) { this.isDrawing = false; this.emitState(); return this.scheduleRender(); }
    if (this.flatting.handlePointerEnd(this.tool, this.flattingCtx())) { this.isDrawing = false; this.emitState(); return; }
    if (this.tool === 'lasso-fill' || this.tool === 'close-fill') {
      this.isDrawing = false; const pts = [...this.lassoPoints]; this.lassoPoints = [];
      if (this.tool === 'lasso-fill') this.applyLassoFill(pts); else this.applyCloseAndFill(pts);
      return this.emitState();
    }
    if ((this.tool === 'gradient' || this.tool === 'panel-cut') && this.dragLine) {
      this.isDrawing = false; const { p0, p1 } = this.dragLine; this.dragLine = null;
      if (this.tool === 'gradient' && Math.hypot(p1.x - p0.x, p1.y - p0.y) >= 10) {
        let nextId = this.activeLayerId;
        this.updateDocument((doc) => { const res = upsertGradientDragInDoc(doc, this.activeLayerId, this.color, p0, p1); nextId = res.gradientLayerId; return res.doc; });
        this.activeLayerId = nextId;
      } else if (this.tool === 'panel-cut' && Math.hypot(p1.x - p0.x, p1.y - p0.y) >= 20) {
        this.updateDocument((doc) => slicePanelsInDoc(doc, p0, p1));
      }
      return this.emitState();
    }
    if (this.tool === 'letter') { this.draggingBubble = null; return; }
    if (sample) this.endStroke();
  }

  beginStroke(sample: InputSample): void {
    const layer = this.activeRasterLayer();
    if (!layer) return;
    this.quickShape.onStrokeStart(sample);
    this.activeLayerId = layer.id;
    this.isDrawing = true;
    const kind = this.tool === 'eraser' ? 'eraser' : this.brush.kind;
    this.tiles.beginStrokeAccumulation(layer.id, this.brush.params.opacity, resolveStrokeCompositeOp(layer, kind));
    this.bristleState = createBristleState(sample, this.brush.params, kind);
    this.currentStrokeSamples = [sample];
    this.predictedSamples = [];
    const r = Math.max(0.5, this.bristleState.prevWidth * 0.45);
    paintPlanAcrossTiles(
      this.tiles, layer,
      { fromX: sample.x, fromY: sample.y, toX: sample.x + 0.1, toY: sample.y + 0.1, fromRadius: r, toRadius: r, angle: sample.azimuth, alpha: 1, filaments: [] },
      kind, this.color, this.brush.params, this.currentTipImage(), this.currentGrainImage(),
    );
    this.emitState();
    this.scheduleRender();
  }

  extendStroke(samples: InputSample[], predicted: InputSample[] = []): void {
    if (!this.isDrawing || !this.bristleState) return;
    const layer = this.activeRasterLayer();
    if (!layer) return;
    const onSnap = () => { this.emitState(); this.scheduleRender(); };
    if (this.quickShape.isHoldingLive()) {
      this.quickShape.onStrokeMove(samples, this.currentStrokeSamples, () => this.quickShapeDeps(), onSnap);
      this.predictedSamples = [];
      return;
    }
    const kind = this.tool === 'eraser' ? 'eraser' : this.brush.kind;
    const tip = this.currentTipImage();
    const grain = this.currentGrainImage();
    for (const s of samples) {
      this.currentStrokeSamples.push(s);
      const plans = advanceBrushStroke(this.bristleState, s, this.brush.params, kind);
      for (const plan of plans) paintPlanAcrossTiles(this.tiles, layer, plan, kind, this.color, this.brush.params, tip, grain);
    }
    this.quickShape.onStrokeMove(samples, this.currentStrokeSamples, () => this.quickShapeDeps(), onSnap);
    this.predictedSamples = predicted;
    this.scheduleRender();
  }

  endStroke(): void {
    if (!this.isDrawing) return;
    const layer = this.activeRasterLayer();
    const kind = this.tool === 'eraser' ? 'eraser' : this.brush.kind;
    const snappedSamples = this.quickShape.finalizeHoldToPostLift();
    if (!snappedSamples && layer && this.bristleState) {
      const lift = buildLiftTaperPlan(this.bristleState, this.brush.params, kind);
      if (lift) paintPlanAcrossTiles(this.tiles, layer, lift, kind, this.color, this.brush.params, this.currentTipImage(), this.currentGrainImage());
    }
    this.isDrawing = false;
    this.predictedSamples = [];
    if (this.tiles.commitStrokeAccumulation() && layer) {
      this.dirty = true;
      this.strokesCommitted += 1;
      this.callbacks.onStrokeComplete?.(layer.id, {
        id: crypto.randomUUID(), brushId: this.brush.id, brushKind: kind, color: this.color,
        params: { ...this.brush.params }, samples: snappedSamples ?? this.currentStrokeSamples, createdAt: new Date().toISOString(),
      });
    } else if (snappedSamples) {
      this.quickShape.dismissSession();
    }
    this.bristleState = null;
    this.currentStrokeSamples = [];
    this.emitState();
    this.scheduleRender();
  }

  cancelActiveStroke(): void {
    if (!this.isDrawing && this.lassoPoints.length === 0 && !this.dragLine) return;
    this.flatting.endContinuousDragFill(this.tiles);
    this.quickShape.dismissSession();
    this.tiles.rollbackStrokeAccumulation();
    this.isDrawing = false; this.bristleState = null; this.currentStrokeSamples = [];
    this.predictedSamples = []; this.lassoPoints = []; this.dragLine = null; this.draggingBubble = null;
    this.emitState();
    this.scheduleRender();
  }

  rerenderStrokeLog(layerId: string, strokes: RawInkStroke[], overrideParams?: Partial<BrushPreset['params']>): void {
    const layer = this.doc.layers.find((l) => l.id === layerId && l.kind === 'raster' && !l.deletedAt);
    if (!layer) return;
    rerenderStrokeLogIntoTiles(this.tiles, layer, strokes, overrideParams, this.currentTipImage(), this.currentGrainImage(), true);
    this.markDirtyAndRedraw();
  }

  replayStrokesToLayer(layerId: string, strokes: RawInkStroke[], clearFirst = false): void {
    const layer = this.doc.layers.find((l) => l.id === layerId && l.kind === 'raster' && !l.deletedAt);
    if (!layer) return;
    rerenderStrokeLogIntoTiles(this.tiles, layer, strokes, undefined, this.currentTipImage(), this.currentGrainImage(), clearFirst);
    this.strokesCommitted += strokes.length;
    this.markDirtyAndRedraw();
  }

  applyLassoFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void {
    const layer = this.activeRasterLayer();
    if (layer && runLassoFillOnTiles(this.doc, this.tiles, layer, points, { ...this.flattingOpts, ...opts })) this.markDirtyAndRedraw();
  }

  applySmartBucket(canvasX: number, canvasY: number, opts?: Partial<FlattingOptions>): void {
    const layer = this.activeRasterLayer();
    if (!layer) return;
    void this.flatting.runSmartBucket(this.doc, this.tiles, this.linkedRevisionImages, layer, canvasX, canvasY, { ...this.flattingOpts, ...opts }).then((res) => { if (res) this.markDirtyAndRedraw(); });
  }

  applyCloseAndFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void {
    const layer = this.activeRasterLayer();
    if (!layer) return;
    void this.flatting.runCloseAndFill(this.doc, this.tiles, this.linkedRevisionImages, layer, points, { ...this.flattingOpts, ...opts }).then((ok) => { if (ok) this.markDirtyAndRedraw(); });
  }

  async previewColorDropAtClient(clientX: number, clientY: number, color: string, gapClosePx: number): Promise<void> {
    const layer = this.activeRasterLayer();
    if (!layer || !this.displayCanvas) return;
    const pt = screenPointToCanvas(this.displayCanvas, this.transform, this.doc.width, this.doc.height, clientX, clientY);
    await this.flatting.previewColorDrop(this.doc, this.tiles, this.linkedRevisionImages, layer, pt.x, pt.y, color, { ...this.flattingOpts, color, gapClosePx }, () => this.scheduleRender());
  }

  commitColorDrop(): void {
    const layer = this.activeRasterLayer();
    if (layer && this.flatting.commitColorDrop(this.tiles, layer)) this.markDirtyAndRedraw();
    else this.scheduleRender();
  }

  cancelColorDrop(): void { this.flatting.cancelColorDrop(); this.scheduleRender(); }
  setScribbleClearMode(enabled: boolean): void { this.flatting.setScribbleClearMode(enabled); }
  clearFlattingScribbles(): void { this.flatting.clearScribbles(); this.emitState(); this.scheduleRender(); }
  clearMissedFlatPockets(): void { this.flatting.clearMissedPockets(); this.emitState(); this.scheduleRender(); }
  setQuickShapeSettings(settings: Partial<QuickShapeSettings>): void { this.quickShape.setSettings(settings); }
  setQuickShapeEditing(editing: boolean): void { if (this.quickShape.setEditing(editing)) { this.emitState(); this.scheduleRender(); } }
  selectQuickShapeVariant(variant: QuickShapeVariantId): void { if (this.quickShape.selectVariant(variant, this.tiles)) this.markDirtyAndRedraw(); }
  revertQuickShapeToFreehand(): void { if (this.quickShape.revertToFreehand(this.tiles)) this.markDirtyAndRedraw(); }
  dismissQuickShape(): void { if (this.quickShape.dismissSession()) { this.emitState(); this.scheduleRender(); } }

  async solveFlattingScribbles(): Promise<number> {
    const layer = this.activeRasterLayer();
    if (!layer) return 0;
    const filled = await this.flatting.solveAndCommitScribbles(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    if (filled > 0) this.markDirtyAndRedraw(); else { this.emitState(); this.scheduleRender(); }
    return filled;
  }

  async huntMissedFlatPockets(): Promise<number> {
    const layer = this.activeRasterLayer();
    if (!layer) return 0;
    const pockets = await this.flatting.huntMissedPockets(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    this.emitState(); this.scheduleRender();
    return pockets.length;
  }

  async autoFillMissedFlatPockets(): Promise<number> {
    const layer = this.activeRasterLayer();
    if (!layer) return 0;
    const filled = await this.flatting.autoFillMissedPockets(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    if (filled > 0) this.markDirtyAndRedraw(); else { this.emitState(); this.scheduleRender(); }
    return filled;
  }

  private startBubbleDrag(canvasX: number, canvasY: number): void {
    const letterLayer = this.doc.layers.find((l) => l.kind === 'vector-letters' && l.visible && !l.deletedAt);
    const hit = letterLayer?.bubbles ? hitTestSpeechBubbles(letterLayer.bubbles, canvasX, canvasY) : null;
    if (!hit || !letterLayer) return this.selectBubble(null);
    this.selectBubble(hit.bubble.id);
    this.draggingBubble = {
      layerId: letterLayer.id, bubbleId: hit.bubble.id, part: hit.kind,
      offsetX: hit.kind === 'body' ? canvasX - hit.bubble.x : 0, offsetY: hit.kind === 'body' ? canvasY - hit.bubble.y : 0,
    };
  }

  private pickColorAt(canvasX: number, canvasY: number): void {
    const comp = composePageToCanvas(this.compositeDeps(), true);
    const hex = sampleCanvasPixelHex(comp, canvasX, canvasY);
    releaseCanvas(comp);
    if (hex) { this.setColor(hex); this.callbacks.onColorPicked?.(hex); }
  }

  upsertBubble(layerId: string, bubble: ComicSpeechBubble): void { this.updateDocument((doc) => upsertBubbleInDoc(doc, layerId, bubble)); this.selectBubble(bubble.id); }
  deleteBubble(layerId: string, bubbleId: string): void { this.updateDocument((doc) => deleteBubbleInDoc(doc, layerId, bubbleId)); if (this.selectedBubbleId === bubbleId) this.selectBubble(null); }
  selectBubble(bubbleId: string | null): void { this.selectedBubbleId = bubbleId; this.callbacks.onBubbleSelected?.(bubbleId); this.emitState(); this.scheduleRender(); }
  setPanels(layerId: string, panels: ComicPanelFrame[]): void { this.updateDocument((doc) => setPanelsInDoc(doc, layerId, panels)); }
  setLayerTexture(layerId: string, config: LiveTextureConfig): void { this.updateDocument((doc) => setLayerTextureInDoc(doc, layerId, config)); }
  setLayerGradient(layerId: string, config: LiveGradientConfig): void { this.updateDocument((doc) => setLayerGradientInDoc(doc, layerId, config)); }
  clearLayer(layerId: string): void { this.quickShape.dismissSession(); this.tiles.clearLayer(layerId); this.markDirtyAndRedraw(); }
  undo(): void { this.quickShape.dismissSession(); if (this.tiles.undo()) this.markDirtyAndRedraw(); }
  redo(): void { this.quickShape.dismissSession(); if (this.tiles.redo()) this.markDirtyAndRedraw(); }

  async importImageBytesToLayer(layerId: string, image: SerializedImageBytes): Promise<void> {
    const img = await bytesToImage(image);
    if (!img) return;
    this.tiles.drawImageIntoLayer(layerId, img, img.naturalWidth || img.width, img.naturalHeight || img.height);
    this.markDirtyAndRedraw();
  }

  async exportDirtyTiles(): Promise<DirtyTileExport[]> {
    const exported = await flushDirtyTilesIntoDoc(this.doc, this.tiles, this.unhydratedTiles);
    this.dirty = this.tiles.hasDirtyTiles();
    this.emitState();
    return exported;
  }

  exportCompositePng(opts?: { includeSkipExportLayers?: boolean; maxEdge?: number }): Promise<SerializedImageBytes> { return exportCompositePngBytes(this.compositeDeps(), opts); }
  exportLayerPngs(): Promise<LayerPngExport[]> { return exportLayerPngBytes(this.compositeDeps()); }

  getPerformanceMetrics(): CanvasPerformanceMetrics {
    return {
      lastFrameMs: this.lastFrameMs,
      avgFrameMs: this.framesRendered > 0 ? this.frameTimeSumMs / this.framesRendered : 0,
      framesRendered: this.framesRendered,
      strokesCommitted: this.strokesCommitted,
      allocatedTiles: this.tiles.getAllocatedTileCount(),
    };
  }

  private markDirtyAndRedraw(): void { this.dirty = true; this.emitState(); this.scheduleRender(); }

  private scheduleRender(): void {
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.displayCanvas && this.displayCtx) {
        const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
        renderViewportFrame(
          this.displayCanvas, this.displayCtx, this.compositeDeps(),
          {
            transform: this.transform, bleedGuides: this.bleedGuides, isDrawing: this.isDrawing,
            tool: this.tool, color: this.color, bristleState: this.bristleState, predictedSamples: this.predictedSamples,
            lassoPoints: this.lassoPoints, flattingOpts: this.flattingOpts, dragLine: this.dragLine,
            flattingOverlay: this.flatting.getOverlay(), quickShapeOverlay: this.quickShape.getOverlayData(),
          },
          this.viewportScratch,
        );
        if (typeof performance !== 'undefined') {
          const elapsed = performance.now() - t0;
          this.lastFrameMs = elapsed; this.frameTimeSumMs += elapsed; this.framesRendered += 1;
        }
      }
    });
  }

  private emitState(): void { this.callbacks.onStateChange?.(this.getState()); }
}
