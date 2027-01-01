/**
 * IPC-safe Brush QA & Apple Pencil Trace Debug Bridge (ADR 0026 + ADR 0033).
 *
 * Talks strictly through `CanvasEnginePort` so the same QA harness works on both
 * the Web engine and any future native Swift/Metal engine.
 *
 * Attached to `window.__LYREFLY_DEBUG_BRUSH_QA__` ONLY when `isLabsDebugFull()` is true.
 */
import slantOfRainTrace from './__fixtures__/pencilTraces/slantOfRainSample.json';
import {
  buildBrushQaSheetStrokes,
  compareBrushRenders,
  computeBrushPixelMetrics,
  type BrushComparisonMetrics,
  type BrushPixelMetrics,
} from './brushQaCorpus';
import type { CanvasEnginePort, CanvasPerformanceMetrics } from './canvasEnginePort';
import { BUILT_IN_BRUSHES } from './pentelBrushPhysics';
import type { BrushPreset, RawInkStroke } from '../types';

export interface BrushQaSheetRunResult {
  presetId: string;
  sampleRateHz: number;
  metrics: BrushPixelMetrics;
  perf: CanvasPerformanceMetrics;
  elapsedMs: number;
}

export interface BrushQaSampleRateCheckResult {
  presetId: string;
  comparison: BrushComparisonMetrics;
  metrics60: BrushPixelMetrics;
  metrics240: BrushPixelMetrics;
}

export interface BrushQaDebugApi {
  runSheet(opts?: {
    presetId?: string;
    sampleRateHz?: number;
    opacityOverride?: number;
  }): Promise<BrushQaSheetRunResult>;
  compareSampleRates(presetId?: string): Promise<BrushQaSampleRateCheckResult>;
  replayFixtureTrace(): Promise<{ metrics: BrushPixelMetrics; perf: CanvasPerformanceMetrics }>;
  runPerfStress(strokeCount?: number): Promise<{
    strokeCount: number;
    elapsedMs: number;
    perf: CanvasPerformanceMetrics;
  }>;
  getPerformanceMetrics(): CanvasPerformanceMetrics;
}

declare global {
  interface Window {
    __LYREFLY_DEBUG_BRUSH_QA__?: BrushQaDebugApi;
  }
}

async function decodePngToRgba(
  bytes: Uint8Array,
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode exported layer PNG.'));
      el.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D context unavailable for Brush QA decode.');
    ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    canvas.width = 0;
    canvas.height = 0;
    return { rgba, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function resolvePreset(presetId?: string): BrushPreset {
  return BUILT_IN_BRUSHES.find((b) => b.id === presetId) ?? BUILT_IN_BRUSHES[0]!;
}

function resolveTargetRasterLayerId(engine: CanvasEnginePort): string {
  const doc = engine.getDocument();
  const active = doc.layers.find((l) => l.id === engine.getState().activeLayerId && !l.deletedAt && l.kind === 'raster');
  const fallback = doc.layers.find((l) => !l.deletedAt && l.kind === 'raster');
  return active?.id ?? fallback?.id ?? 'layer-inks';
}

async function readActiveLayerRgba(
  engine: CanvasEnginePort,
  layerId: string,
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const exported = await engine.exportLayerPngs();
  const match = exported.find((entry) => entry.layerId === layerId);
  if (!match) {
    const doc = engine.getDocument();
    return { rgba: new Uint8ClampedArray(doc.width * doc.height * 4), width: doc.width, height: doc.height };
  }
  return decodePngToRgba(match.bytes);
}

/** Creates the debug Brush QA runner bound strictly to a CanvasEnginePort instance. */
export function createBrushQaDebugApi(engine: CanvasEnginePort): BrushQaDebugApi {
  return {
    async runSheet(opts = {}) {
      const preset = resolvePreset(opts.presetId);
      const sampleRateHz = opts.sampleRateHz ?? 120;
      const layerId = resolveTargetRasterLayerId(engine);
      const strokes = buildBrushQaSheetStrokes(preset, {
        sampleRateHz,
        opacityOverride: opts.opacityOverride,
      });
      const t0 = performance.now();
      engine.setBrush(preset);
      engine.replayStrokesToLayer(layerId, strokes, true);
      const elapsedMs = performance.now() - t0;
      const decoded = await readActiveLayerRgba(engine, layerId);
      return {
        presetId: preset.id,
        sampleRateHz,
        metrics: computeBrushPixelMetrics(decoded.rgba, decoded.width, decoded.height),
        perf: engine.getPerformanceMetrics(),
        elapsedMs,
      };
    },

    async compareSampleRates(presetId) {
      const preset = resolvePreset(presetId);
      const layerId = resolveTargetRasterLayerId(engine);
      engine.setBrush(preset);

      engine.replayStrokesToLayer(layerId, buildBrushQaSheetStrokes(preset, { sampleRateHz: 60 }), true);
      const d60 = await readActiveLayerRgba(engine, layerId);

      engine.replayStrokesToLayer(layerId, buildBrushQaSheetStrokes(preset, { sampleRateHz: 240 }), true);
      const d240 = await readActiveLayerRgba(engine, layerId);

      return {
        presetId: preset.id,
        comparison: compareBrushRenders(d60.rgba, d240.rgba, d240.width, d240.height),
        metrics60: computeBrushPixelMetrics(d60.rgba, d60.width, d60.height),
        metrics240: computeBrushPixelMetrics(d240.rgba, d240.width, d240.height),
      };
    },

    async replayFixtureTrace() {
      const layerId = resolveTargetRasterLayerId(engine);
      const strokes = slantOfRainTrace.strokes as RawInkStroke[];
      engine.replayStrokesToLayer(layerId, strokes, true);
      const decoded = await readActiveLayerRgba(engine, layerId);
      return {
        metrics: computeBrushPixelMetrics(decoded.rgba, decoded.width, decoded.height),
        perf: engine.getPerformanceMetrics(),
      };
    },

    async runPerfStress(strokeCount = 200) {
      const preset = BUILT_IN_BRUSHES[0]!;
      const layerId = resolveTargetRasterLayerId(engine);
      engine.setBrush(preset);
      engine.clearLayer(layerId);
      const t0 = performance.now();
      for (let s = 0; s < strokeCount; s += 1) {
        const y = 80 + (s % 20) * 45;
        const x0 = 60 + Math.floor(s / 20) * 70;
        engine.beginStroke({
          x: x0,
          y,
          pressure: 0.25,
          tiltX: 0,
          tiltY: 0,
          altitude: 1.2,
          azimuth: 0.2,
          twist: 0,
          timestamp: s * 50,
          pointerType: 'pen',
        });
        const seg = [];
        for (let i = 1; i <= 10; i += 1) {
          seg.push({
            x: x0 + i * 8,
            y: y + Math.sin(i * 0.6) * 8,
            pressure: 0.2 + 0.7 * Math.sin((i / 10) * Math.PI),
            tiltX: 10,
            tiltY: 0,
            altitude: 1.1,
            azimuth: 0.2,
            twist: 0,
            timestamp: s * 50 + i * 4,
            pointerType: 'pen' as const,
          });
        }
        engine.extendStroke(seg);
        engine.endStroke();
      }
      const elapsedMs = performance.now() - t0;
      return {
        strokeCount,
        elapsedMs,
        perf: engine.getPerformanceMetrics(),
      };
    },

    getPerformanceMetrics() {
      return engine.getPerformanceMetrics();
    },
  };
}

/** Triggers a browser JSON download of captured Apple Pencil strokes for CI fixtures. */
export function downloadCapturedPencilTrace(strokes: RawInkStroke[], label: string): void {
  const payload = {
    schemaVersion: 1,
    label,
    capturedAt: new Date().toISOString(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    strokes,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lyrefly-pencil-trace-${Date.now()}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
