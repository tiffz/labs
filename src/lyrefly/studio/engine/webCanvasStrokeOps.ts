/**
 * Stroke painting & QuickShape-integrated stroke lifecycle runner for WebCanvasEngine.
 * Keeps `WebCanvasEngine` thin and strictly under the 600-line file-size guardrail.
 */
import {
  advanceBrushStroke,
  buildLiftTaperPlan,
  createBristleState,
  type BristleStrokeState,
} from './pentelBrushPhysics';
import type { SparseTileStore } from './tileStore';
import type { QuickShapeStampDeps, WebCanvasQuickShapeController } from './webCanvasQuickShape';
import { paintPlanAcrossTiles, resolveStrokeCompositeOp } from './webCanvasToolOps';
import type { BrushPreset, CanvasLayerSpec, ComicPanelFrame, InputSample, LyreflyCanvasDoc, RawInkStroke, ToolId } from '../types';

export interface ActiveStrokeHost {
  tiles: SparseTileStore;
  quickShape: WebCanvasQuickShapeController;
  tool: ToolId;
  brush: BrushPreset;
  color: string;
  tipImage: HTMLImageElement | null;
  grainImage: HTMLImageElement | null;
  clipRect?: { x: number; y: number; width: number; height: number } | null;
  clipPanels?: readonly ComicPanelFrame[] | null;
  onQuickShapeUpdate: () => void;
  getQuickShapeDeps: () => QuickShapeStampDeps | null;
}

/** Resolves paint-time panel clipping for a stroke so borders clip permanently without affecting gutters or other panels. */
export function resolveStrokePanelClip(
  doc: LyreflyCanvasDoc,
  clipToPanels: boolean,
  sample: { x: number; y: number },
): {
  clipRect: { x: number; y: number; width: number; height: number } | null;
  clipPanels: readonly ComicPanelFrame[] | null;
} {
  if (!clipToPanels) return { clipRect: null, clipPanels: null };
  const panels = doc.layers.find((l) => !l.deletedAt && l.visible && l.kind === 'vector-panels')?.panels;
  if (!panels || panels.length === 0) return { clipRect: null, clipPanels: null };
  const hitPanel = panels.find(
    (p) => sample.x >= p.x && sample.x <= p.x + p.width && sample.y >= p.y && sample.y <= p.y + p.height,
  );
  if (hitPanel) {
    return hitPanel.polygon && hitPanel.polygon.length >= 3
      ? { clipRect: null, clipPanels: [hitPanel] }
      : { clipRect: { x: hitPanel.x, y: hitPanel.y, width: hitPanel.width, height: hitPanel.height }, clipPanels: null };
  }
  return { clipRect: null, clipPanels: panels };
}

/** Resolves the active paintable raster layer, walking below live gradient/texture layers and avoiding Roughs fallback. */
export function resolveActiveRasterLayer(doc: LyreflyCanvasDoc, activeLayerId: string): CanvasLayerSpec | null {
  const activeIdx = doc.layers.findIndex((l) => l.id === activeLayerId && !l.deletedAt);
  const active = activeIdx >= 0 ? doc.layers[activeIdx] : undefined;
  if (active?.kind === 'raster') return active;
  const isDraft = (l: CanvasLayerSpec): boolean => Boolean(l.skipExport || l.nonPhotoBlue);
  for (let i = activeIdx - 1; i >= 0; i -= 1) {
    const l = doc.layers[i]!;
    if (!l.deletedAt && l.kind === 'raster' && !isDraft(l) && l.visible) return l;
  }
  const live = doc.layers.filter((l) => !l.deletedAt && l.kind === 'raster');
  for (let i = live.length - 1; i >= 0; i -= 1) {
    if (!isDraft(live[i]!) && live[i]!.visible) return live[i]!;
  }
  for (let i = live.length - 1; i >= 0; i -= 1) {
    if (!isDraft(live[i]!)) return live[i]!;
  }
  return live[live.length - 1] ?? null;
}

export class WebCanvasStrokeRunner {
  bristleState: BristleStrokeState | null = null;
  samples: InputSample[] = [];
  predicted: InputSample[] = [];
  isActive = false;

  begin(layer: CanvasLayerSpec, sample: InputSample, host: ActiveStrokeHost): void {
    host.quickShape.onStrokeStart(sample);
    this.isActive = true;
    const kind = host.tool === 'eraser' ? 'eraser' : host.brush.kind;
    host.tiles.beginStrokeAccumulation(
      layer.id,
      host.brush.params.opacity,
      resolveStrokeCompositeOp(layer, kind),
      host.clipRect ?? null,
      host.clipPanels ?? null,
    );
    this.bristleState = createBristleState(sample, host.brush.params, kind);
    this.samples = [sample];
    this.predicted = [];
    const r = Math.max(0.5, this.bristleState.prevWidth * 0.45);
    paintPlanAcrossTiles(
      host.tiles,
      layer,
      {
        fromX: sample.x,
        fromY: sample.y,
        toX: sample.x + 0.1,
        toY: sample.y + 0.1,
        fromRadius: r,
        toRadius: r,
        angle: sample.azimuth,
        alpha: 1,
        filaments: [],
      },
      kind,
      host.color,
      host.brush.params,
      host.tipImage,
      host.grainImage,
    );
  }

  extend(
    layer: CanvasLayerSpec,
    samples: InputSample[],
    predicted: InputSample[],
    host: ActiveStrokeHost,
  ): void {
    if (!this.isActive || !this.bristleState) return;
    if (host.quickShape.isHoldingLive()) {
      host.quickShape.onStrokeMove(samples, this.samples, host.getQuickShapeDeps, host.onQuickShapeUpdate);
      this.predicted = [];
      return;
    }
    const kind = host.tool === 'eraser' ? 'eraser' : host.brush.kind;
    for (const s of samples) {
      this.samples.push(s);
      const plans = advanceBrushStroke(this.bristleState, s, host.brush.params, kind);
      for (const plan of plans) {
        paintPlanAcrossTiles(
          host.tiles,
          layer,
          plan,
          kind,
          host.color,
          host.brush.params,
          host.tipImage,
          host.grainImage,
        );
      }
    }
    host.quickShape.onStrokeMove(samples, this.samples, host.getQuickShapeDeps, host.onQuickShapeUpdate);
    this.predicted = predicted;
  }

  end(layer: CanvasLayerSpec | null, host: ActiveStrokeHost): RawInkStroke | null {
    if (!this.isActive) return null;
    const kind = host.tool === 'eraser' ? 'eraser' : host.brush.kind;
    const snappedSamples = host.quickShape.finalizeHoldToPostLift();
    if (!snappedSamples && layer && this.bristleState) {
      const lift = buildLiftTaperPlan(this.bristleState, host.brush.params, kind);
      if (lift) {
        paintPlanAcrossTiles(
          host.tiles,
          layer,
          lift,
          kind,
          host.color,
          host.brush.params,
          host.tipImage,
          host.grainImage,
        );
      }
    }
    this.isActive = false;
    this.predicted = [];
    let committed: RawInkStroke | null = null;
    if (host.tiles.commitStrokeAccumulation(snappedSamples ? 'QuickShape' : 'Stroke') && layer) {
      committed = {
        id: crypto.randomUUID(),
        brushId: host.brush.id,
        brushKind: kind,
        color: host.color,
        params: { ...host.brush.params },
        samples: snappedSamples ?? this.samples,
        ...(host.clipRect ? { clipRect: { ...host.clipRect } } : {}),
        createdAt: new Date().toISOString(),
      };
    } else if (snappedSamples) {
      host.quickShape.dismissSession();
    }
    this.bristleState = null;
    this.samples = [];
    return committed;
  }

  reset(): void {
    this.isActive = false;
    this.bristleState = null;
    this.samples = [];
    this.predicted = [];
  }
}
