/**
 * Web implementation of IPC-safe `CanvasEnginePort`.
 *
 * Thin controller wiring `canvasInputController`, `webCanvasCompositor`,
 * `webCanvasPersistence`, `webCanvasStrokeOps`, `webCanvasToolOps`, `canvasDocOps`,
 * `CanvasHistoryStack`, `ViewportProjectionCache`, `webCanvasLayerOps`,
 * `WebCanvasFlattingController`, `WebCanvasQuickShapeController`, and `SparseTileStore`.
 */
import {
  deleteBubbleInDoc, ensureLinkedRevisionLayer, moveBubbleInDoc, setLayerGradientInDoc,
  setLayerTextureInDoc, setPanelsInDoc, slicePanelsInDoc, upsertBubbleInDoc, upsertGradientDragInDoc,
} from './canvasDocOps';
import type {
  BleedGuideGeometry, CanvasEngineCallbacks, CanvasEnginePort, CanvasEngineStateSnapshot,
  CanvasPerformanceMetrics, CanvasTileLoader, DirtyTileExport, DocumentUpdateOptions,
  LayerPngExport, LayerThumbnailItem, QuickShapeSettings, QuickShapeVariantId, SerializedImageBytes,
} from './canvasEnginePort';
import { CanvasHistoryStack, type HistorySwapAdapter } from './canvasHistoryStack';
import { CanvasInputController } from './canvasInputController';
import { BUILT_IN_BRUSHES } from './pentelBrushPhysics';
import { SparseTileStore } from './tileStore';
import { hitTestSpeechBubbles } from './vectorComicLayer';
import {
  bytesToImage, composePageToCanvas, createViewportScratchPair, releaseCanvas,
  releaseViewportScratchPair, renderViewportFrame, type CompositeDeps, type ViewportScratchPair,
} from './webCanvasCompositor';
import { WebCanvasFlattingController } from './webCanvasFlattingOps';
import {
  duplicateLayerAtomic, flattenVisibleLayersAtomic, isLayerEffectivelyLocked,
  mergeLayerDownAtomic, renderLayerThumbnails, reorderLayerInDoc, type CompositeLayerOpResult,
} from './webCanvasLayerOps';
import {
  exportCompositePngBytes, exportLayerPngBytes, flushDirtyTilesIntoDoc, hydrateDocumentAssets,
  preloadBrushPresetImages, preloadDocumentTextures,
} from './webCanvasPersistence';
import { ViewportProjectionCache } from './webCanvasProjectionCache';
import { WebCanvasQuickShapeController, type QuickShapeStampDeps } from './webCanvasQuickShape';
import {
  resolveActiveRasterLayer, resolveStrokePanelClip, WebCanvasStrokeRunner, type ActiveStrokeHost,
} from './webCanvasStrokeOps';
import { rerenderStrokeLogIntoTiles, runLassoFillOnTiles } from './webCanvasToolOps';
import { computeFitToViewTransform, EyedropperLoupeSession, screenPointToCanvas } from './webCanvasViewport';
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
  private projectionCache = new ViewportProjectionCache();
  private loupe = new EyedropperLoupeSession();
  private strokeRunner = new WebCanvasStrokeRunner();
  private inputCtrl: CanvasInputController | null = null;
  private callbacks: CanvasEngineCallbacks = {};

  private doc: LyreflyCanvasDoc = createBlankCanvasDoc({ pageNodeId: 'empty', width: 1200, height: 1800 });
  private history = new CanvasHistoryStack();
  private tiles = this.createTileStore(1200, 1800);
  private flatting = new WebCanvasFlattingController();
  private quickShape = new WebCanvasQuickShapeController();
  private loader: CanvasTileLoader | null = null;
  private unhydratedTiles = new Set<string>();
  private loadGeneration = 0;
  private structureEpoch = 0;
  private needsInitialFit = false;
  private linkedRevisionImages = new Map<string, HTMLImageElement>();
  private textureImageCache = new Map<string, HTMLImageElement>();
  private brushImageCache = new Map<string, HTMLImageElement>();

  private tool: ToolId = 'pen';
  private brush: BrushPreset = BUILT_IN_BRUSHES[0]!;
  private lastInkBrush: BrushPreset = BUILT_IN_BRUSHES[0]!;
  private color = '#171717';
  private activeLayerId = 'layer-inks';
  private autoFlattedFromLayerId: string | null = null;
  private flattingOpts: FlattingOptions = {
    color: '#171717', expandPx: 2, gapClosePx: 10, tolerance: 28, useReferenceLayers: true, eraseMode: false, continuousDragFill: true,
  };
  private penOnlyMode = false;
  private clipToPanels = false;
  private bleedGuides: BleedGuideGeometry = { show: false, bleedX: 0.02, bleedY: 0.015, safeX: 0.055, safeY: 0.045, isSpread: false };
  private transform: ViewportTransform = { x: 0, y: 0, scale: 0.5, rotation: 0 };

  private isDrawing = false;
  private hoverCursor: { x: number; y: number } | null = null;
  private activeStrokeClipRect: { x: number; y: number; width: number; height: number } | null = null;
  private activeStrokeClipPanels: readonly ComicPanelFrame[] | null = null;
  private lastPointerType: 'pen' | 'mouse' | 'touch' | null = null;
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

  private createTileStore(w: number, h: number): SparseTileStore {
    return new SparseTileStore(w, h, (label, deltas) => {
      this.history.pushRaster(label, deltas);
      this.structureEpoch += 1;
    });
  }

  private historyAdapter(): HistorySwapAdapter {
    return {
      swapRasterDeltas: (deltas) => { this.tiles.swapTileDeltas(deltas); this.structureEpoch += 1; },
      swapDocumentState: (nextDoc, nextActiveLayerId) => {
        const prev = { doc: this.doc, activeLayerId: this.activeLayerId };
        this.doc = nextDoc;
        this.tiles.resize(nextDoc.width, nextDoc.height);
        this.clipToPanels = Boolean(nextDoc.clipToPanels);
        this.activeLayerId = nextActiveLayerId;
        this.structureEpoch += 1;
        this.projectionCache.invalidate();
        void preloadDocumentTextures(this.doc, this.loader, this.textureImageCache, () => this.scheduleRender());
        this.callbacks.onDocChange?.(this.getDocument());
        return prev;
      },
    };
  }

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
      getDocSize: () => ({ width: this.doc.width, height: this.doc.height }),
      getTransform: () => ({ ...this.transform }),
      setTransform: (next) => this.setTransform(next),
      isPenOnlyMode: () => this.penOnlyMode,
      onPointerStart: (s) => this.handlePointerStart(s),
      onPointerMove: (samples, pred) => this.handlePointerMove(samples, pred),
      onPointerEnd: (s) => this.handlePointerEnd(s),
      onPointerCancel: () => this.cancelActiveStroke(),
      onHoverMove: (pt) => { this.hoverCursor = pt; if (!this.isDrawing) this.scheduleRender(); },
      onUndoGesture: () => this.undo(),
      onRedoGesture: () => this.redo(),
      onToggleCleanCanvas: () => this.callbacks.onToggleCleanCanvas?.(),
      onPerfectLockChange: (locked) =>
        this.quickShape.setPerfectLock(locked, () => this.quickShapeDeps(), () => { this.emitState(); this.scheduleRender(); }),
      onEyedropperLoupeMove: (pt) => this.updateLoupeAt(pt.x, pt.y),
      onEyedropperLoupeCommit: () => this.commitLoupe(),
      onPenOnlyBlockedTouch: () => this.callbacks.onNotice?.('Stylus-only lock is on. Tap the hand icon to allow finger.'),
    });
    this.scheduleRender();
  }

  unmount(): void {
    this.loadGeneration += 1;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.inputCtrl?.destroy(); this.inputCtrl = null;
    this.flatting.dispose(); this.quickShape.dispose(); this.loupe.dispose();
    this.projectionCache.dispose(); this.tiles.dispose(); this.history.clear();
    releaseViewportScratchPair(this.viewportScratch); this.viewportScratch = null;
    if (this.displayCanvas) {
      releaseCanvas(this.displayCanvas);
      if (this.hostEl?.contains(this.displayCanvas)) this.hostEl.removeChild(this.displayCanvas);
    }
    this.displayCanvas = null; this.displayCtx = null; this.hostEl = null;
  }

  resize(): void {
    if (!this.hostEl || !this.displayCanvas) return;
    const rect = this.hostEl.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    const sizeChanged = this.displayCanvas.width !== w || this.displayCanvas.height !== h;
    if (sizeChanged) { this.displayCanvas.width = w; this.displayCanvas.height = h; }
    if ((this.needsInitialFit || (sizeChanged && !this.dirty)) && rect.width > 10 && rect.height > 10) {
      this.needsInitialFit = false; this.fitToView(); return;
    }
    this.scheduleRender();
  }

  async loadDocument(doc: LyreflyCanvasDoc, loader: CanvasTileLoader, linkedLegacyRevisionId?: string | null): Promise<void> {
    const gen = ++this.loadGeneration;
    this.flatting.cancelPendingOps(this.tiles);
    this.flatting.clearCache(); this.quickShape.dismissSession(); this.loupe.dispose();
    this.projectionCache.invalidate(); this.history.clear(); this.tiles.dispose();
    this.unhydratedTiles.clear(); this.linkedRevisionImages.clear();
    this.doc = ensureLinkedRevisionLayer(structuredClone(doc), linkedLegacyRevisionId);
    this.clipToPanels = Boolean(this.doc.clipToPanels); this.autoFlattedFromLayerId = null; this.loader = loader;
    this.tiles = this.createTileStore(doc.width, doc.height);
    this.structureEpoch += 1; this.dirty = false; this.selectedBubbleId = null;
    const active = this.doc.layers.filter((l) => !l.deletedAt);
    this.activeLayerId = (active.find((l) => l.id === 'layer-inks') ?? active.find((l) => l.kind === 'raster') ?? active[0])?.id ?? '';
    await hydrateDocumentAssets(this.doc, loader, this.tiles, this.linkedRevisionImages, this.textureImageCache, this.unhydratedTiles, () => gen !== this.loadGeneration);
    if (gen !== this.loadGeneration) return;
    this.structureEpoch += 1;
    const rect = this.hostEl?.getBoundingClientRect();
    this.needsInitialFit = !rect || rect.width < 10 || rect.height < 10;
    this.fitToView(); this.emitState(); this.scheduleRender();
  }

  getDocument(): LyreflyCanvasDoc { return structuredClone(this.doc); }
  getState(): CanvasEngineStateSnapshot {
    return {
      canUndo: this.history.canUndo, canRedo: this.history.canRedo, dirty: this.dirty || this.tiles.hasDirtyTiles(),
      transform: { ...this.transform }, activeLayerId: this.activeLayerId, selectedBubbleId: this.selectedBubbleId,
      selectedPanelId: null, isDrawing: this.isDrawing, lastPointerType: this.lastPointerType,
      scribbleCount: this.flatting.getScribbleCount(), missedPocketCount: this.flatting.getMissedPockets().length,
      quickShape: this.quickShape.getUiSnapshot(),
    };
  }
  updateDocument(updater: (doc: LyreflyCanvasDoc) => LyreflyCanvasDoc, options?: DocumentUpdateOptions): void {
    const prevDoc = structuredClone(this.doc); const prevActive = this.activeLayerId;
    const nextDoc = updater(structuredClone(this.doc));
    if (nextDoc === this.doc) return;
    this.doc = nextDoc; this.doc.updatedAt = new Date().toISOString(); this.structureEpoch += 1;
    this.history.pushDoc(options?.label ?? 'Edit document', prevDoc, prevActive, options?.coalesceKey);
    this.dirty = true;
    void preloadDocumentTextures(this.doc, this.loader, this.textureImageCache, () => this.scheduleRender());
    this.callbacks.onDocChange?.(this.getDocument()); this.emitState(); this.scheduleRender();
  }

  setTool(tool: ToolId): void {
    this.flatting.cancelPendingOps(this.tiles);
    this.tool = tool; this.lassoPoints = []; this.dragLine = null;
    if (tool === 'pen' && this.brush.kind === 'eraser') this.brush = structuredClone(this.lastInkBrush);
    if (tool !== 'letter' && this.selectedBubbleId !== null) {
      this.selectedBubbleId = null; this.structureEpoch += 1; this.callbacks.onBubbleSelected?.(null); this.emitState();
    }
    const isFlatTool = tool === 'bucket' || tool === 'lasso-fill' || tool === 'close-fill' || tool === 'scribble-flat' || tool === 'unfill-sweep';
    if (isFlatTool) {
      const cur = this.doc.layers.find((l) => l.id === this.activeLayerId && !l.deletedAt);
      const flats = this.doc.layers.find((l) => l.id === 'layer-flats' && !l.deletedAt && l.kind === 'raster');
      if (cur?.isReference && flats && !isLayerEffectivelyLocked(this.doc, flats)) {
        this.autoFlattedFromLayerId = cur.id; this.activeLayerId = flats.id; this.callbacks.onNotice?.('Flatting on Flats layer'); this.emitState();
      }
      this.flatting.warmReferenceCache({ doc: this.doc, tiles: this.tiles, linkedRevisionImages: this.linkedRevisionImages, layer: this.flattingTargetLayer(false), opts: this.flattingOpts });
    } else if ((tool === 'pen' || tool === 'eraser') && this.autoFlattedFromLayerId && this.activeLayerId === 'layer-flats') {
      const prev = this.doc.layers.find((l) => l.id === this.autoFlattedFromLayerId && !l.deletedAt && l.kind === 'raster');
      this.autoFlattedFromLayerId = null;
      if (prev) { this.activeLayerId = prev.id; this.callbacks.onNotice?.(`Back on ${prev.name} layer`); this.emitState(); }
    }
    if (this.quickShape.dismissSession()) this.emitState();
    this.scheduleRender();
  }
  setColor(hex: string): void { this.color = hex; this.flattingOpts.color = hex; }
  setFlattingOptions(options: Partial<FlattingOptions>): void { this.flattingOpts = { ...this.flattingOpts, ...options, color: options.color ?? this.color }; }
  setPenOnlyMode(enabled: boolean): void { this.penOnlyMode = enabled; }
  setBleedGuides(guides: BleedGuideGeometry): void { this.bleedGuides = { ...guides }; this.scheduleRender(); }
  setClipToPanels(enabled: boolean): void {
    this.clipToPanels = enabled; this.doc.clipToPanels = enabled; this.doc.updatedAt = new Date().toISOString();
    this.structureEpoch += 1; this.projectionCache.invalidate();
    this.callbacks.onDocChange?.(this.getDocument()); this.markDirtyAndRedraw();
  }
  getTransform(): ViewportTransform { return { ...this.transform }; }
  setTransform(transform: ViewportTransform): void { this.transform = { ...transform }; this.emitState(); this.scheduleRender(); }
  fitToView(): void { this.transform = computeFitToViewTransform(this.hostEl, this.doc.width, this.doc.height); this.emitState(); this.scheduleRender(); }
  resizeCanvas(width: number, height: number, dpi?: number): void {
    const w = Math.max(600, Math.round(width)); const h = Math.max(600, Math.round(height));
    if (w === this.doc.width && h === this.doc.height && (!dpi || dpi === this.doc.dpi)) return;
    this.tiles.resize(w, h); this.projectionCache.invalidate(); this.flatting.clearCache();
    this.updateDocument((cur) => ({ ...cur, width: w, height: h, dpi: dpi ?? cur.dpi }), { label: 'Resize canvas' });
    this.fitToView();
  }
  setBrush(preset: BrushPreset): void {
    this.brush = structuredClone(preset);
    if (preset.kind !== 'eraser') this.lastInkBrush = structuredClone(preset);
    preloadBrushPresetImages([preset.tipBlobId, preset.grainBlobId], this.loader, this.brushImageCache);
  }
  setActiveLayer(layerId: string): void {
    if (layerId !== this.activeLayerId && this.doc.layers.some((l) => l.id === layerId && !l.deletedAt)) {
      this.autoFlattedFromLayerId = null; this.activeLayerId = layerId; this.emitState(); this.scheduleRender();
    }
  }

  private compositeDeps(): CompositeDeps {
    return {
      doc: this.doc, tiles: this.tiles, linkedRevisionImages: this.linkedRevisionImages,
      textureImageCache: this.textureImageCache, selectedBubbleId: this.selectedBubbleId, clipToPanels: this.clipToPanels,
    };
  }

  private activeRasterLayer(): CanvasLayerSpec | null {
    return resolveActiveRasterLayer(this.doc, this.activeLayerId);
  }

  private editableRasterLayer(): CanvasLayerSpec | null {
    const layer = this.activeRasterLayer();
    if (!layer) return null;
    if (isLayerEffectivelyLocked(this.doc, layer)) { this.callbacks.onNotice?.(`${layer.name} is locked`); return null; }
    return layer;
  }

  private currentTipImage(): HTMLImageElement | null { return this.brush.tipBlobId ? this.brushImageCache.get(this.brush.tipBlobId) ?? null : null; }
  private currentGrainImage(): HTMLImageElement | null { return this.brush.grainBlobId ? this.brushImageCache.get(this.brush.grainBlobId) ?? null : null; }

  private flattingCtx(checkLock = false) {
    return {
      doc: this.doc, tiles: this.tiles, linkedRevisionImages: this.linkedRevisionImages,
      layer: checkLock ? this.editableRasterLayer() : this.activeRasterLayer(),
      color: this.color, brushSize: this.brush.params.size,
      opts: { ...this.flattingOpts, color: this.color },
      onMutated: () => { this.projectionCache.invalidate(); this.markDirtyAndRedraw(); },
      onRedraw: () => this.scheduleRender(),
      onNotice: (msg: string) => this.callbacks.onNotice?.(msg),
    };
  }

  private quickShapeDeps(): QuickShapeStampDeps | null {
    const layer = this.activeRasterLayer();
    if (!layer || !this.isDrawing || isLayerEffectivelyLocked(this.doc, layer)) return null;
    return {
      tiles: this.tiles, layer, kind: this.tool === 'eraser' ? 'eraser' : this.brush.kind,
      color: this.color, params: this.brush.params, tipImage: this.currentTipImage(), grainImage: this.currentGrainImage(), clipRect: this.activeStrokeClipRect,
    };
  }

  private strokeHost(): ActiveStrokeHost {
    return {
      tiles: this.tiles, quickShape: this.quickShape, tool: this.tool, brush: this.brush, color: this.color,
      tipImage: this.currentTipImage(), grainImage: this.currentGrainImage(), clipRect: this.activeStrokeClipRect, clipPanels: this.activeStrokeClipPanels,
      onQuickShapeUpdate: () => { this.emitState(); this.scheduleRender(); },
      getQuickShapeDeps: () => this.quickShapeDeps(),
    };
  }

  private undoTopQuickShape = (): boolean => this.history.revertAndDropTopRaster(this.historyAdapter());
  private updateLoupeAt(x: number, y: number): void { this.loupe.update(x, y, this.color, () => composePageToCanvas(this.compositeDeps(), true)); this.scheduleRender(); }
  private commitLoupe(): void {
    const picked = this.loupe.commit();
    if (picked) { this.setColor(picked); this.callbacks.onColorPicked?.(picked); }
    this.scheduleRender();
  }

  private handlePointerStart(sample: InputSample): void {
    this.lastPointerType = sample.pointerType;
    if (this.quickShape.handleEditPointerStart(sample.x, sample.y, this.transform.scale)) { this.isDrawing = true; return this.scheduleRender(); }
    if (this.tool === 'hand') return;
    if (this.tool === 'eyedropper') { this.isDrawing = true; return this.updateLoupeAt(sample.x, sample.y); }
    const flatRes = this.flatting.handlePointerStart(this.tool, sample, this.flattingCtx(true));
    if (flatRes !== 'pass') { if (flatRes === 'handled-drawing') { this.isDrawing = true; this.emitState(); } return; }
    if (this.tool === 'lasso-fill' || this.tool === 'close-fill') {
      if (!this.editableRasterLayer()) return;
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
    if (this.quickShape.handleEditPointerMove(last.x, last.y, this.tiles, this.undoTopQuickShape)) return this.markDirtyAndRedraw();
    if (this.tool === 'eyedropper' && this.isDrawing) return this.updateLoupeAt(last.x, last.y);
    if (this.flatting.handlePointerMove(this.tool, samples, this.flattingCtx())) return;
    if (this.tool === 'lasso-fill' || this.tool === 'close-fill') { for (const s of samples) this.lassoPoints.push({ x: s.x, y: s.y }); return this.scheduleRender(); }
    if ((this.tool === 'gradient' || this.tool === 'panel-cut') && this.dragLine) { this.dragLine.p1 = { x: last.x, y: last.y }; return this.scheduleRender(); }
    if (this.tool === 'letter' && this.draggingBubble) {
      const d = this.draggingBubble;
      this.updateDocument(
        (doc) => moveBubbleInDoc(doc, d.layerId, d.bubbleId, d.part, d.part === 'tail' ? last.x : last.x - d.offsetX, d.part === 'tail' ? last.y : last.y - d.offsetY),
        { label: 'Move bubble', coalesceKey: `bubble:${d.bubbleId}:${d.part}` },
      );
      return;
    }
    this.extendStroke(samples, predicted);
  }

  private handlePointerEnd(sample: InputSample): void {
    if (this.quickShape.handleEditPointerEnd()) { this.isDrawing = false; this.emitState(); return this.scheduleRender(); }
    if (this.tool === 'eyedropper') { this.isDrawing = false; return this.commitLoupe(); }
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
        this.updateDocument((doc) => { const res = upsertGradientDragInDoc(doc, this.activeLayerId, this.color, p0, p1, { kind: this.flattingOpts.gradientKind ?? 'linear', clipped: Boolean(this.flattingOpts.gradientClipped) }); nextId = res.gradientLayerId; return res.doc; }, { label: 'Gradient' });
        this.activeLayerId = nextId;
      } else if (this.tool === 'panel-cut' && Math.hypot(p1.x - p0.x, p1.y - p0.y) >= 20) {
        const before = this.doc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt)?.panels?.length ?? 0;
        this.updateDocument((doc) => slicePanelsInDoc(doc, p0, p1), { label: 'Slice panels' });
        const after = this.doc.layers.find((l) => l.kind === 'vector-panels' && !l.deletedAt)?.panels?.length ?? 0;
        if (after === before) this.callbacks.onNotice?.('Drag horizontally or vertically across a panel to split it');
      }
      return this.emitState();
    }
    if (this.tool === 'letter') { this.draggingBubble = null; return; }
    if (sample) this.endStroke();
  }

  beginStroke(sample: InputSample): void {
    const layer = this.editableRasterLayer();
    if (!layer) return;
    const clip = resolveStrokePanelClip(this.doc, this.clipToPanels, sample);
    this.activeStrokeClipRect = clip.clipRect; this.activeStrokeClipPanels = clip.clipPanels;
    this.flatting.cancelPendingOps(this.tiles); this.flatting.clearMissedPockets(); this.activeLayerId = layer.id; this.isDrawing = true;
    this.strokeRunner.begin(layer, sample, this.strokeHost());
    this.emitState(); this.scheduleRender();
  }

  extendStroke(samples: InputSample[], predicted: InputSample[] = []): void {
    const layer = this.activeRasterLayer();
    if (!this.isDrawing || !layer) return;
    this.strokeRunner.extend(layer, samples, predicted, this.strokeHost());
    this.scheduleRender();
  }

  endStroke(): void {
    if (!this.isDrawing) return;
    const layer = this.activeRasterLayer();
    const committed = this.strokeRunner.end(layer, this.strokeHost());
    this.isDrawing = false; this.activeStrokeClipRect = null; this.activeStrokeClipPanels = null;
    if (committed && layer) {
      this.dirty = true; this.strokesCommitted += 1;
      this.callbacks.onStrokeComplete?.(layer.id, committed);
    }
    this.emitState(); this.scheduleRender();
  }

  cancelActiveStroke(): void {
    if (!this.isDrawing && this.lassoPoints.length === 0 && !this.dragLine) return;
    this.flatting.endContinuousDragFill(this.tiles);
    this.quickShape.dismissSession(); this.loupe.dispose();
    this.tiles.rollbackStrokeAccumulation(); this.strokeRunner.reset();
    this.isDrawing = false; this.activeStrokeClipRect = null; this.activeStrokeClipPanels = null; this.lassoPoints = []; this.dragLine = null; this.draggingBubble = null;
    this.emitState(); this.scheduleRender();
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
    this.strokesCommitted += strokes.length; this.markDirtyAndRedraw();
  }

  applyLassoFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void {
    const layer = this.editableRasterLayer();
    if (layer && runLassoFillOnTiles(this.doc, this.tiles, layer, points, { ...this.flattingOpts, color: this.color, ...opts })) this.markDirtyAndRedraw();
  }
  applySmartBucket(canvasX: number, canvasY: number, opts?: Partial<FlattingOptions>): void {
    const layer = this.editableRasterLayer();
    if (layer) void this.flatting.runSmartBucket(this.doc, this.tiles, this.linkedRevisionImages, layer, canvasX, canvasY, { ...this.flattingOpts, color: this.color, ...opts }).then((res) => { if (res) this.markDirtyAndRedraw(); });
  }
  applyCloseAndFill(points: Array<{ x: number; y: number }>, opts?: Partial<FlattingOptions>): void {
    const layer = this.editableRasterLayer();
    if (layer) void this.flatting.runCloseAndFill(this.doc, this.tiles, this.linkedRevisionImages, layer, points, { ...this.flattingOpts, color: this.color, ...opts }).then((ok) => { if (ok) this.markDirtyAndRedraw(); });
  }
  async previewColorDropAtClient(clientX: number, clientY: number, color: string, gapClosePx: number): Promise<void> {
    const layer = this.flattingTargetLayer(true);
    if (!layer || !this.displayCanvas) return;
    const pt = screenPointToCanvas(this.displayCanvas, this.transform, this.doc.width, this.doc.height, clientX, clientY);
    await this.flatting.previewColorDrop(this.doc, this.tiles, this.linkedRevisionImages, layer, pt.x, pt.y, color, { ...this.flattingOpts, color, gapClosePx }, () => this.scheduleRender());
  }
  commitColorDrop(): void { const layer = this.flattingTargetLayer(true); if (layer && this.flatting.commitColorDrop(this.tiles, layer, () => this.markDirtyAndRedraw())) this.markDirtyAndRedraw(); else this.scheduleRender(); }
  cancelColorDrop(): void { this.flatting.cancelColorDrop(); this.scheduleRender(); }
  setScribbleClearMode(enabled: boolean): void { this.flatting.setScribbleClearMode(enabled); }
  clearFlattingScribbles(): void { this.flatting.clearScribbles(); this.emitState(); this.scheduleRender(); }
  clearMissedFlatPockets(): void { this.flatting.clearMissedPockets(); this.emitState(); this.scheduleRender(); }
  setQuickShapeSettings(settings: Partial<QuickShapeSettings>): void { this.quickShape.setSettings(settings); }
  setQuickShapeEditing(editing: boolean): void { if (this.quickShape.setEditing(editing)) { this.emitState(); this.scheduleRender(); } }
  selectQuickShapeVariant(variant: QuickShapeVariantId): void { if (this.quickShape.selectVariant(variant, this.tiles, this.undoTopQuickShape)) this.markDirtyAndRedraw(); }
  revertQuickShapeToFreehand(): void { if (this.quickShape.revertToFreehand(this.tiles, this.undoTopQuickShape)) this.markDirtyAndRedraw(); }
  dismissQuickShape(): void { if (this.quickShape.dismissSession()) { this.emitState(); this.scheduleRender(); } }

  async solveFlattingScribbles(): Promise<number> {
    const layer = this.editableRasterLayer();
    if (!layer) return 0;
    const filled = await this.flatting.solveAndCommitScribbles(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    if (filled > 0) this.markDirtyAndRedraw(); else { this.emitState(); this.scheduleRender(); }
    return filled;
  }
  private flattingTargetLayer(checkLock: boolean): CanvasLayerSpec | null {
    const cur = this.activeRasterLayer();
    if (!cur) return null;
    const target = cur.isReference ? (this.doc.layers.find((l) => l.id === 'layer-flats' && !l.deletedAt && l.kind === 'raster') ?? cur) : cur;
    if (checkLock && isLayerEffectivelyLocked(this.doc, target)) { this.callbacks.onNotice?.(`${target.name} is locked`); return null; }
    return target;
  }
  async huntMissedFlatPockets(): Promise<number> {
    const layer = this.flattingTargetLayer(false);
    if (!layer) return 0;
    const pockets = await this.flatting.huntMissedPockets(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    this.emitState(); this.scheduleRender(); return pockets.length;
  }
  async autoFillMissedFlatPockets(): Promise<number> {
    const layer = this.flattingTargetLayer(true);
    if (!layer) return 0;
    const filled = await this.flatting.autoFillMissedPockets(this.doc, this.tiles, this.linkedRevisionImages, layer, this.flattingOpts);
    if (filled > 0) this.markDirtyAndRedraw(); else { this.emitState(); this.scheduleRender(); }
    return filled;
  }

  private applyCompositeLayerOp(op: CompositeLayerOpResult | null): void {
    if (!op) return;
    this.quickShape.dismissSession();
    const prevDoc = structuredClone(this.doc); const prevActive = this.activeLayerId;
    this.doc = op.doc; this.activeLayerId = op.activeLayerId; this.structureEpoch += 1;
    this.history.pushComposite(op.label, prevDoc, prevActive, op.deltas);
    this.callbacks.onDocChange?.(this.getDocument()); this.markDirtyAndRedraw();
  }

  duplicateLayer(layerId: string): void { this.applyCompositeLayerOp(duplicateLayerAtomic(this.doc, this.tiles, layerId)); }
  mergeLayerDown(layerId: string): void { this.applyCompositeLayerOp(mergeLayerDownAtomic(this.compositeDeps(), layerId)); }
  flattenVisibleLayers(): void { this.applyCompositeLayerOp(flattenVisibleLayersAtomic(this.compositeDeps())); }
  reorderLayer(srcId: string, dstId: string): void { this.updateDocument((doc) => reorderLayerInDoc(doc, srcId, dstId), { label: 'Reorder layer' }); }
  exportLayerThumbnails(): LayerThumbnailItem[] { return renderLayerThumbnails(this.compositeDeps(), 40); }

  private startBubbleDrag(canvasX: number, canvasY: number): void {
    const letterLayer = this.doc.layers.find((l) => l.kind === 'vector-letters' && l.visible && !l.deletedAt);
    const hit = letterLayer?.bubbles ? hitTestSpeechBubbles(letterLayer.bubbles, canvasX, canvasY, this.transform.scale) : null;
    if (!hit || !letterLayer) return this.selectBubble(null);
    this.selectBubble(hit.bubble.id);
    this.draggingBubble = {
      layerId: letterLayer.id, bubbleId: hit.bubble.id, part: hit.kind,
      offsetX: hit.kind === 'body' ? canvasX - hit.bubble.x : 0, offsetY: hit.kind === 'body' ? canvasY - hit.bubble.y : 0,
    };
  }

  upsertBubble(layerId: string, bubble: ComicSpeechBubble): void { this.updateDocument((doc) => upsertBubbleInDoc(doc, layerId, bubble), { label: 'Edit bubble' }); this.selectBubble(bubble.id); }
  deleteBubble(layerId: string, bubbleId: string): void { this.updateDocument((doc) => deleteBubbleInDoc(doc, layerId, bubbleId), { label: 'Delete bubble' }); if (this.selectedBubbleId === bubbleId) this.selectBubble(null); }
  selectBubble(bubbleId: string | null): void { this.selectedBubbleId = bubbleId; this.structureEpoch += 1; this.callbacks.onBubbleSelected?.(bubbleId); this.emitState(); this.scheduleRender(); }
  setPanels(layerId: string, panels: ComicPanelFrame[]): void { this.updateDocument((doc) => setPanelsInDoc(doc, layerId, panels), { label: 'Edit panels' }); }
  setLayerTexture(layerId: string, config: LiveTextureConfig): void { this.updateDocument((doc) => setLayerTextureInDoc(doc, layerId, config), { label: 'Edit texture', coalesceKey: `tex:${layerId}` }); }
  setLayerGradient(layerId: string, config: LiveGradientConfig): void { this.updateDocument((doc) => setLayerGradientInDoc(doc, layerId, config), { label: 'Edit gradient', coalesceKey: `grad:${layerId}` }); }
  clearLayer(layerId: string): void {
    const target = this.doc.layers.find((l) => l.id === layerId && !l.deletedAt);
    if (isLayerEffectivelyLocked(this.doc, target)) { this.callbacks.onNotice?.(`${target?.name ?? 'Layer'} is locked`); return; }
    this.quickShape.dismissSession(); this.flatting.clearMissedPockets(); this.tiles.clearLayer(layerId); this.projectionCache.invalidate(); this.markDirtyAndRedraw();
  }
  undo(): void { this.quickShape.dismissSession(); this.flatting.cancelPendingOps(this.tiles); this.flatting.clearMissedPockets(); if (this.history.undo(this.historyAdapter())) { this.projectionCache.invalidate(); this.markDirtyAndRedraw(); } }
  redo(): void { this.quickShape.dismissSession(); this.flatting.cancelPendingOps(this.tiles); this.flatting.clearMissedPockets(); if (this.history.redo(this.historyAdapter())) { this.projectionCache.invalidate(); this.markDirtyAndRedraw(); } }

  async importImageBytesToLayer(layerId: string, image: SerializedImageBytes): Promise<void> {
    const img = await bytesToImage(image);
    if (!img) return;
    this.tiles.drawImageIntoLayer(layerId, img, img.naturalWidth || img.width, img.naturalHeight || img.height);
    this.markDirtyAndRedraw();
  }
  async exportDirtyTiles(): Promise<DirtyTileExport[]> {
    const exported = await flushDirtyTilesIntoDoc(this.doc, this.tiles, this.unhydratedTiles);
    this.dirty = this.tiles.hasDirtyTiles(); this.emitState(); return exported;
  }
  exportCompositePng(opts?: { includeSkipExportLayers?: boolean; maxEdge?: number }): Promise<SerializedImageBytes> { return exportCompositePngBytes(this.compositeDeps(), opts); }
  exportLayerPngs(): Promise<LayerPngExport[]> { return exportLayerPngBytes(this.compositeDeps()); }
  getPerformanceMetrics(): CanvasPerformanceMetrics {
    return { lastFrameMs: this.lastFrameMs, avgFrameMs: this.framesRendered > 0 ? this.frameTimeSumMs / this.framesRendered : 0, framesRendered: this.framesRendered, strokesCommitted: this.strokesCommitted, allocatedTiles: this.tiles.getAllocatedTileCount() };
  }
  private markDirtyAndRedraw(): void { this.dirty = true; this.emitState(); this.scheduleRender(); }
  private scheduleRender(): void {
    if (this.rafId !== null || typeof requestAnimationFrame === 'undefined') return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (!this.displayCanvas || !this.displayCtx) return;
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      const brushCursor = !this.isDrawing && this.hoverCursor && (this.tool === 'pen' || this.tool === 'eraser')
        ? { x: this.hoverCursor.x, y: this.hoverCursor.y, radius: this.brush.params.size * 0.5, eraser: this.tool === 'eraser' } : null;
      renderViewportFrame(this.displayCanvas, this.displayCtx, this.compositeDeps(), {
        transform: this.transform, bleedGuides: this.bleedGuides, isDrawing: this.isDrawing,
        tool: this.tool, color: this.color, bristleState: this.strokeRunner.bristleState,
        predictedSamples: this.strokeRunner.predicted, lassoPoints: this.lassoPoints,
        flattingOpts: this.flattingOpts, dragLine: this.dragLine, brushCursor,
        flattingOverlay: this.flatting.getOverlay(), quickShapeOverlay: this.quickShape.getOverlayData(),
        eyedropperLoupe: this.loupe.getOverlay(), activeLayerId: this.activeLayerId, structureEpoch: this.structureEpoch,
      }, this.viewportScratch, this.projectionCache);
      if (typeof performance !== 'undefined') { const elapsed = performance.now() - t0; this.lastFrameMs = elapsed; this.frameTimeSumMs += elapsed; this.framesRendered += 1; }
    });
  }
  private emitState(): void { this.callbacks.onStateChange?.(this.getState()); }
}
