/**
 * Procreate-style QuickShape session controller & canvas overlay renderer.
 *
 * Lifecycle:
 *  1. During a pen/eraser stroke, monitors pointer stillness (<= 5 px dwell for `holdDelayMs`).
 *  2. On dwell snap: rolls back the freehand pixels in the open stroke accumulation session
 *     and re-stamps the fitted geometry through the live brush engine (`advanceBrushStroke` +
 *     `paintPlanAcrossTiles`) preserving original pressure/tilt/azimuth/twist texture!
 *  3. While still holding before lift: dragging resizes/rotates the shape live; holding Shift
 *     or touching a 2nd finger snaps to perfect form (15 deg line, Circle, Square, Equilateral).
 *  4. After lift: keeps a lightweight post-lift Edit Shape session open so the artist can tap
 *     `Edit Shape`, switch forms (`Circle <-> Ellipse`, `Line <-> Arc`), or drag control handles
 *     — baking cleanly as ONE atomic undo step.
 */
import {
  advanceBrushStroke,
  buildLiftTaperPlan,
  createBristleState,
} from './pentelBrushPhysics';
import { fitQuickShape } from './quickShapeFitter';
import {
  evaluateQuickShapeCurve,
  getQuickShapeHandles,
  moveQuickShapeHandle,
  resampleQuickShapeToSamples,
  updateQuickShapeLiveDrag,
  type FittedQuickShape,
  type QuickShapeHandle,
  type QuickShapePt,
  type QuickShapeVariantId,
} from './quickShapeGeometry';
import type { SparseTileStore } from './tileStore';
import { paintPlanAcrossTiles, resolveStrokeCompositeOp } from './webCanvasToolOps';
import type { BrushPreset, CanvasLayerSpec, InputSample } from '../types';

export interface QuickShapeSettings {
  enabled: boolean;
  /** Dwell time in ms before snapping freehand stroke to QuickShape (250..650 ms). */
  holdDelayMs: number;
}

export interface QuickShapeUiSnapshot {
  /** True after a QuickShape snaps and remains editable via the floating Edit Shape bar. */
  available: boolean;
  /** True when interactive handles are displayed on canvas. */
  editing: boolean;
  /** True while pen is still held down right after snapping. */
  holdingLive: boolean;
  activeVariant: QuickShapeVariantId;
  shapeLabel: string;
  variants: Array<{ id: QuickShapeVariantId; label: string }>;
}

export interface QuickShapeStampDeps {
  tiles: SparseTileStore;
  layer: CanvasLayerSpec;
  kind: BrushPreset['kind'];
  color: string;
  params: BrushPreset['params'];
  tipImage: HTMLImageElement | null;
  grainImage: HTMLImageElement | null;
  clipRect?: { x: number; y: number; width: number; height: number } | null;
}

interface ActiveQuickShapeSession {
  phase: 'holding' | 'post-lift';
  editing: boolean;
  baseShape: FittedQuickShape;
  currentShape: FittedQuickShape;
  variants: Array<{ id: QuickShapeVariantId; label: string; shape: FittedQuickShape }>;
  anchorTip: QuickShapePt;
  lastDragTip: QuickShapePt;
  originalSamples: InputSample[];
  layer: CanvasLayerSpec;
  kind: BrushPreset['kind'];
  color: string;
  params: BrushPreset['params'];
  tipImage: HTMLImageElement | null;
  grainImage: HTMLImageElement | null;
  clipRect: { x: number; y: number; width: number; height: number } | null;
  draggingHandleId: string | null;
  /** True while the post-lift shape sits as the top undo step on `tiles`. */
  committedToUndo: boolean;
}

function stampSamplesIntoActiveAccumulation(
  deps: QuickShapeStampDeps,
  samples: InputSample[],
): void {
  if (samples.length === 0) return;
  const first = samples[0]!;
  const state = createBristleState(first, deps.params, deps.kind);
  const r = Math.max(0.5, state.prevWidth * 0.45);
  paintPlanAcrossTiles(
    deps.tiles,
    deps.layer,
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
    deps.kind,
    deps.color,
    deps.params,
    deps.tipImage,
    deps.grainImage,
  );
  for (let i = 1; i < samples.length; i += 1) {
    const plans = advanceBrushStroke(state, samples[i]!, deps.params, deps.kind);
    for (const plan of plans) {
      paintPlanAcrossTiles(
        deps.tiles,
        deps.layer,
        plan,
        deps.kind,
        deps.color,
        deps.params,
        deps.tipImage,
        deps.grainImage,
      );
    }
  }
  const lift = buildLiftTaperPlan(state, deps.params, deps.kind);
  if (lift) {
    paintPlanAcrossTiles(
      deps.tiles,
      deps.layer,
      lift,
      deps.kind,
      deps.color,
      deps.params,
      deps.tipImage,
      deps.grainImage,
    );
  }
}

export class WebCanvasQuickShapeController {
  private settings: QuickShapeSettings = { enabled: true, holdDelayMs: 420 };
  private dwellTimer: ReturnType<typeof setTimeout> | null = null;
  private dwellAnchor: QuickShapePt | null = null;
  private session: ActiveQuickShapeSession | null = null;
  private perfectLock = false;

  getSettings(): QuickShapeSettings {
    return { ...this.settings };
  }

  setSettings(patch: Partial<QuickShapeSettings>): void {
    this.settings = {
      enabled: patch.enabled ?? this.settings.enabled,
      holdDelayMs:
        patch.holdDelayMs !== undefined
          ? Math.max(180, Math.min(800, Math.round(patch.holdDelayMs)))
          : this.settings.holdDelayMs,
    };
  }

  isHoldingLive(): boolean {
    return this.session?.phase === 'holding';
  }

  isEditingHandles(): boolean {
    return Boolean(this.session?.phase === 'post-lift' && this.session.editing);
  }

  getUiSnapshot(): QuickShapeUiSnapshot | null {
    const s = this.session;
    if (!s) return null;
    const activeMeta = s.variants.find((v) => v.id === s.currentShape.variant);
    return {
      available: true,
      editing: s.editing,
      holdingLive: s.phase === 'holding',
      activeVariant: s.currentShape.variant,
      shapeLabel: activeMeta?.label ?? 'Shape',
      variants: s.variants.map((v) => ({ id: v.id, label: v.label })),
    };
  }

  getOverlayData(): { shape: FittedQuickShape; handles: QuickShapeHandle[]; showHandles: boolean } | null {
    const s = this.session;
    if (!s || (!s.editing && s.phase !== 'holding')) return null;
    return {
      shape: s.currentShape,
      handles: s.editing ? getQuickShapeHandles(s.currentShape) : [],
      showHandles: s.editing,
    };
  }

  clearDwellTimer(): void {
    if (this.dwellTimer !== null) {
      clearTimeout(this.dwellTimer);
      this.dwellTimer = null;
    }
    this.dwellAnchor = null;
  }

  /** Bakes and clears any post-lift Edit Shape session (called when starting next stroke or clicking Done). */
  dismissSession(): boolean {
    this.clearDwellTimer();
    if (!this.session) return false;
    this.session = null;
    return true;
  }

  /** Begins dwell tracking on pointer start for a pen/eraser stroke. */
  onStrokeStart(sample: InputSample): void {
    this.dismissSession();
    if (!this.settings.enabled) return;
    this.dwellAnchor = { x: sample.x, y: sample.y };
  }

  /**
   * Monitors stillness during freehand drawing OR updates live drag transform after snap.
   * Returns `true` when QuickShape owns the live drag so the engine skips normal freehand appending.
   */
  onStrokeMove(
    samples: InputSample[],
    allStrokeSamples: InputSample[],
    getDeps: () => QuickShapeStampDeps | null,
    onSnapOrUpdate: () => void,
  ): boolean {
    const last = samples[samples.length - 1];
    if (!last) return false;

    if (this.session?.phase === 'holding') {
      this.session.lastDragTip = { x: last.x, y: last.y };
      const deps = getDeps();
      if (deps) {
        this.session.currentShape = updateQuickShapeLiveDrag(
          this.session.baseShape,
          this.session.anchorTip,
          this.session.lastDragTip,
          this.perfectLock,
        );
        this.restampInsideLiveStroke(deps, this.session.currentShape, this.session.originalSamples);
        onSnapOrUpdate();
      }
      return true;
    }

    if (!this.settings.enabled) return false;

    const anchor = this.dwellAnchor;
    if (!anchor || Math.hypot(last.x - anchor.x, last.y - anchor.y) > 5.5) {
      this.clearDwellTimer();
      this.dwellAnchor = { x: last.x, y: last.y };
      this.dwellTimer = setTimeout(() => {
        this.dwellTimer = null;
        this.triggerSnapNow(allStrokeSamples, getDeps, onSnapOrUpdate);
      }, this.settings.holdDelayMs);
    }
    return false;
  }

  /** Updates Shift / 2nd-finger perfect-form lock live while holding or dragging handles. */
  setPerfectLock(
    locked: boolean,
    getDeps: () => QuickShapeStampDeps | null,
    onUpdate: () => void,
  ): void {
    if (this.perfectLock === locked) return;
    this.perfectLock = locked;
    if (this.session?.phase === 'holding') {
      const deps = getDeps();
      if (deps) {
        this.session.currentShape = updateQuickShapeLiveDrag(
          this.session.baseShape,
          this.session.anchorTip,
          this.session.lastDragTip,
          this.perfectLock,
        );
        this.restampInsideLiveStroke(deps, this.session.currentShape, this.session.originalSamples);
        onUpdate();
      }
    }
  }

  /** Immediately snaps the current live stroke if eligible (also callable programmatically for tests). */
  triggerSnapNow(
    allStrokeSamples: InputSample[],
    getDeps: () => QuickShapeStampDeps | null,
    onSnap: () => void,
  ): boolean {
    this.clearDwellTimer();
    if (this.session?.phase === 'holding') return true;
    const fit = fitQuickShape(allStrokeSamples);
    const deps = getDeps();
    if (!fit || !deps) return false;

    const last = allStrokeSamples[allStrokeSamples.length - 1]!;
    const initialShape = this.perfectLock
      ? updateQuickShapeLiveDrag(fit.shape, { x: last.x, y: last.y }, { x: last.x, y: last.y }, true)
      : fit.shape;

    this.session = {
      phase: 'holding',
      editing: false,
      baseShape: fit.shape,
      currentShape: initialShape,
      variants: fit.variants,
      anchorTip: { x: last.x, y: last.y },
      lastDragTip: { x: last.x, y: last.y },
      originalSamples: allStrokeSamples.map((s) => ({ ...s })),
      layer: deps.layer,
      kind: deps.kind,
      color: deps.color,
      params: { ...deps.params },
      tipImage: deps.tipImage,
      grainImage: deps.grainImage,
      clipRect: deps.clipRect ?? null,
      draggingHandleId: null,
      committedToUndo: false,
    };
    this.restampInsideLiveStroke(deps, this.session.currentShape, this.session.originalSamples);
    onSnap();
    return true;
  }

  private restampInsideLiveStroke(
    deps: QuickShapeStampDeps,
    shape: FittedQuickShape,
    originalSamples: InputSample[],
  ): void {
    deps.tiles.rollbackStrokeAccumulation();
    deps.tiles.beginStrokeAccumulation(
      deps.layer.id,
      deps.params.opacity,
      resolveStrokeCompositeOp(deps.layer, deps.kind),
      deps.clipRect ?? null,
    );
    const resampled = resampleQuickShapeToSamples(shape, originalSamples, 2.5);
    stampSamplesIntoActiveAccumulation(deps, resampled);
  }

  /** Called on pointer lift after a live QuickShape snap: transitions to post-lift Edit Shape state. */
  finalizeHoldToPostLift(): InputSample[] | null {
    this.clearDwellTimer();
    if (this.session?.phase !== 'holding') return null;
    this.session.phase = 'post-lift';
    this.session.committedToUndo = true;
    return resampleQuickShapeToSamples(this.session.currentShape, this.session.originalSamples, 2.5);
  }

  /** Enters/exits interactive post-lift Edit Shape handles mode. */
  setEditing(editing: boolean): boolean {
    if (!this.session || this.session.phase !== 'post-lift') return false;
    this.session.editing = editing;
    this.session.draggingHandleId = null;
    return true;
  }

  /** Switches between fitted form variants (e.g., Ellipse <-> Circle, Line <-> Arc, Quad <-> Square). */
  selectVariant(
    variantId: QuickShapeVariantId,
    tiles: SparseTileStore,
    undoTopStep: () => boolean = () => tiles.undo(),
  ): boolean {
    const s = this.session;
    if (!s || s.phase !== 'post-lift') return false;
    const match = s.variants.find((v) => v.id === variantId);
    if (!match) return false;
    s.currentShape = structuredClone(match.shape);
    this.replaceCommittedShape(tiles, s, s.currentShape, undoTopStep);
    return true;
  }

  /** Reverts the snapped QuickShape back to the artist's original freehand stroke. */
  revertToFreehand(
    tiles: SparseTileStore,
    undoTopStep: () => boolean = () => tiles.undo(),
  ): boolean {
    const s = this.session;
    if (!s || s.phase !== 'post-lift' || !s.committedToUndo) return false;
    undoTopStep();
    tiles.beginStrokeAccumulation(s.layer.id, s.params.opacity, resolveStrokeCompositeOp(s.layer, s.kind), s.clipRect);
    stampSamplesIntoActiveAccumulation(
      {
        tiles,
        layer: s.layer,
        kind: s.kind,
        color: s.color,
        params: s.params,
        tipImage: s.tipImage,
        grainImage: s.grainImage,
      },
      s.originalSamples,
    );
    tiles.commitStrokeAccumulation('Freehand stroke');
    this.session = null;
    return true;
  }

  private replaceCommittedShape(
    tiles: SparseTileStore,
    s: ActiveQuickShapeSession,
    nextShape: FittedQuickShape,
    undoTopStep: () => boolean,
  ): void {
    if (s.committedToUndo) {
      undoTopStep();
    }
    tiles.beginStrokeAccumulation(s.layer.id, s.params.opacity, resolveStrokeCompositeOp(s.layer, s.kind), s.clipRect);
    const resampled = resampleQuickShapeToSamples(nextShape, s.originalSamples, 2.5);
    stampSamplesIntoActiveAccumulation(
      {
        tiles,
        layer: s.layer,
        kind: s.kind,
        color: s.color,
        params: s.params,
        tipImage: s.tipImage,
        grainImage: s.grainImage,
      },
      resampled,
    );
    tiles.commitStrokeAccumulation('QuickShape');
    s.committedToUndo = true;
  }

  /** Hit-tests interactive Edit Shape handles (returns true if pointer captured a handle). */
  handleEditPointerStart(canvasX: number, canvasY: number, viewportScale: number): boolean {
    const s = this.session;
    if (!s || s.phase !== 'post-lift' || !s.editing) return false;
    const hitRadius = 18 / Math.max(0.15, viewportScale);
    const handles = getQuickShapeHandles(s.currentShape);
    let best: QuickShapeHandle | null = null;
    let bestD = hitRadius;
    for (const h of handles) {
      const d = Math.hypot(canvasX - h.x, canvasY - h.y);
      if (d <= bestD) {
        bestD = d;
        best = h;
      }
    }
    if (!best) return false;
    s.draggingHandleId = best.id;
    return true;
  }

  handleEditPointerMove(
    canvasX: number,
    canvasY: number,
    tiles: SparseTileStore,
    undoTopStep: () => boolean = () => tiles.undo(),
  ): boolean {
    const s = this.session;
    if (!s || !s.draggingHandleId) return false;
    s.currentShape = moveQuickShapeHandle(
      s.currentShape,
      s.draggingHandleId,
      { x: canvasX, y: canvasY },
      this.perfectLock,
    );
    this.replaceCommittedShape(tiles, s, s.currentShape, undoTopStep);
    return true;
  }

  handleEditPointerEnd(): boolean {
    if (!this.session?.draggingHandleId) return false;
    this.session.draggingHandleId = null;
    return true;
  }

  dispose(): void {
    this.clearDwellTimer();
    this.session = null;
  }
}

/** Draws the crisp Riso-magenta dashed QuickShape guide + white-bordered node handles on canvas. */
export function renderQuickShapeOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: { shape: FittedQuickShape; handles: QuickShapeHandle[]; showHandles: boolean } | null | undefined,
  viewportScale: number,
): void {
  if (!overlay) return;
  const inv = 1 / Math.max(0.12, viewportScale);
  const pts = evaluateQuickShapeCurve(overlay.shape, Math.max(4, 6 * inv));
  if (pts.length < 2) return;

  ctx.save();
  ctx.strokeStyle = 'rgba(228, 0, 113, 0.78)';
  ctx.lineWidth = 1.6 * inv;
  ctx.setLineDash([5 * inv, 4 * inv]);
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i]!.x, pts[i]!.y);
  ctx.stroke();

  if (overlay.showHandles) {
    ctx.setLineDash([]);
    const r = 7 * inv;
    for (const h of overlay.handles) {
      ctx.fillStyle = h.kind === 'center' ? '#00d4aa' : '#ffffff';
      ctx.strokeStyle = '#e40071';
      ctx.lineWidth = 2.2 * inv;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
