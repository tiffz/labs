import { describe, expect, it } from 'vitest';

import {
  advanceBrushStroke,
  buildLiftTaperPlan,
  BUILT_IN_BRUSHES,
  computeBrushWidth,
  createBristleState,
  samplePaperGrain,
  stepBrushPhysics,
} from './pentelBrushPhysics';
import { toCanvasCompositeOp } from './webCanvasCompositor';
import type { InputSample } from '../types';

function makeSample(partial: Partial<InputSample> & { x: number; y: number; timestamp: number }): InputSample {
  return {
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    altitude: Math.PI / 2,
    azimuth: 0,
    twist: 0,
    pointerType: 'pen',
    ...partial,
  };
}

/** Evaluates an analytical smooth S-curve + pressure swell at a given sampling frequency. */
function runCurveAtHz(hz: number, params = BUILT_IN_BRUSHES[0]!.params) {
  const durationMs = 400;
  const steps = Math.round((durationMs * hz) / 1000);
  const sampleAt = (i: number): InputSample => {
    const u = i / steps;
    return makeSample({
      x: 40 + u * 320,
      y: 120 + Math.sin(u * Math.PI * 2) * 40,
      pressure: 0.1 + 0.85 * Math.sin(u * Math.PI),
      altitude: Math.PI / 2 - 0.35 * u,
      timestamp: u * durationMs,
    });
  };
  const first = sampleAt(0);
  const state = createBristleState(first, params, 'pentel-brush');
  const widths: number[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const plans = advanceBrushStroke(state, sampleAt(i), params, 'pentel-brush');
    for (const p of plans) widths.push(p.toRadius * 2);
  }
  const maxWidth = widths.reduce((m, w) => Math.max(m, w), 0);
  const meanWidth = widths.reduce((a, b) => a + b, 0) / Math.max(1, widths.length);
  return {
    tipX: state.tipX,
    tipY: state.tipY,
    distanceTravelled: state.distanceTravelled,
    maxWidth,
    meanWidth,
    finalWidth: state.prevWidth,
    filamentLoads: [...state.filamentLoads],
  };
}

describe('pentelBrushPhysics', () => {
  const pentel = BUILT_IN_BRUSHES.find((b) => b.id === 'pentel-pocket-brush')!;

  it('ships the Pentel Pocket Brush as the default first built-in brush', () => {
    expect(BUILT_IN_BRUSHES[0]?.id).toBe('pentel-pocket-brush');
    expect(pentel.params.minSizeRatio).toBeLessThan(0.08);
    expect(pentel.params.dryBrush).toBeGreaterThan(0.4);
  });

  it('spans hairline to lush belly monotonically across stylus pressure', () => {
    const pressures = [0.05, 0.2, 0.45, 0.7, 0.98];
    const widths = pressures.map((p) => computeBrushWidth(p, 0.2, Math.PI / 2, pentel.params, 'pentel-brush'));
    for (let i = 1; i < widths.length; i += 1) {
      expect(widths[i]!).toBeGreaterThan(widths[i - 1]!);
    }
    expect(widths[widths.length - 1]! / widths[0]!).toBeGreaterThan(8);
  });

  it('snaps to a sharper taper on high-velocity flicks than slow deliberate pulls', () => {
    const slow = computeBrushWidth(0.6, 0.15, Math.PI / 2, pentel.params, 'pentel-brush');
    const flick = computeBrushWidth(0.6, 2.4, Math.PI / 2, pentel.params, 'pentel-brush');
    expect(flick).toBeLessThan(slow * 0.65);
  });

  it('maintains sample-rate invariance across 60 Hz, 120 Hz, and 240 Hz inputs', () => {
    const r60 = runCurveAtHz(60, pentel.params);
    const r120 = runCurveAtHz(120, pentel.params);
    const r240 = runCurveAtHz(240, pentel.params);

    // Final bristle tip position, mean width, and peak belly must converge within tight bounds.
    expect(Math.hypot(r60.tipX - r240.tipX, r60.tipY - r240.tipY)).toBeLessThan(2.5);
    expect(Math.hypot(r120.tipX - r240.tipX, r120.tipY - r240.tipY)).toBeLessThan(1.5);
    expect(Math.abs(r60.maxWidth - r240.maxWidth) / r240.maxWidth).toBeLessThan(0.04);
    expect(Math.abs(r60.meanWidth - r240.meanWidth) / r240.meanWidth).toBeLessThan(0.04);
    expect(Math.abs(r60.distanceTravelled - r240.distanceTravelled) / r240.distanceTravelled).toBeLessThan(0.03);
  });

  it('splits into multi-filament dry-brush streaks during fast angled strokes', () => {
    const start = makeSample({ x: 10, y: 50, timestamp: 0, pressure: 0.35, altitude: 0.5 });
    const state = createBristleState(start, pentel.params, 'pentel-brush');
    let maxFilaments = 0;
    for (let i = 1; i <= 8; i += 1) {
      const plans = advanceBrushStroke(
        state,
        makeSample({ x: 10 + i * 32, y: 50, timestamp: i * 10, pressure: 0.3, altitude: 0.45 }),
        pentel.params,
        'pentel-brush',
      );
      for (const plan of plans) {
        maxFilaments = Math.max(maxFilaments, plan.filaments.length);
      }
    }
    expect(maxFilaments).toBeGreaterThanOrEqual(3);
  });

  it('handles adversarial inputs (dt=0, duplicate points, NaN, pressure=0, sharp 180 reversals) without NaN', () => {
    const start = makeSample({ x: 100, y: 100, timestamp: 500, pressure: 0 });
    const state = createBristleState(start, pentel.params, 'pentel-brush');
    const adversarial: InputSample[] = [
      makeSample({ x: 100, y: 100, timestamp: 500, pressure: 0 }),
      makeSample({ x: 120, y: 100, timestamp: 500, pressure: 0 }),
      makeSample({ x: 80, y: 100, timestamp: 505, pressure: 1 }),
      makeSample({ x: Number.NaN, y: Number.POSITIVE_INFINITY, timestamp: Number.NaN, pressure: Number.NaN }),
      makeSample({ x: 140, y: 110, timestamp: 520, pressure: 0.5 }),
    ];
    for (const s of adversarial) {
      const plan = stepBrushPhysics(state, s, pentel.params, 'pentel-brush');
      if (plan) {
        expect(Number.isFinite(plan.fromX)).toBe(true);
        expect(Number.isFinite(plan.toX)).toBe(true);
        expect(Number.isFinite(plan.fromRadius)).toBe(true);
        expect(Number.isFinite(plan.toRadius)).toBe(true);
        expect(Number.isFinite(plan.alpha)).toBe(true);
      }
    }
    const lift = buildLiftTaperPlan(state, pentel.params, 'pentel-brush');
    if (lift) {
      expect(Number.isFinite(lift.toX)).toBe(true);
      expect(Number.isFinite(lift.toY)).toBe(true);
    }
  });

  it('samples smooth, deterministic, continuous bilinear bristol paper grain in [0, 1]', () => {
    const a = samplePaperGrain(120, 340);
    const b = samplePaperGrain(120, 340);
    const near = samplePaperGrain(120.25, 340.25);
    const far = samplePaperGrain(137, 355);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(1);
    // Bilinear continuity: quarter-pixel step must not jump wildly.
    expect(Math.abs(near - a)).toBeLessThan(0.2);
    expect(far).not.toBe(a);
  });

  it('meets Tier-4 per-sample physics performance budget (< 0.1 ms/sample across 2,000 samples)', () => {
    const start = makeSample({ x: 10, y: 10, timestamp: 0, pressure: 0.5 });
    const state = createBristleState(start, pentel.params, 'pentel-brush');
    const t0 = performance.now();
    for (let i = 1; i <= 2000; i += 1) {
      advanceBrushStroke(
        state,
        makeSample({
          x: 10 + i * 1.4,
          y: 100 + Math.sin(i * 0.08) * 35,
          timestamp: i * 4.16,
          pressure: 0.2 + 0.7 * Math.abs(Math.sin(i * 0.03)),
          altitude: 1.1,
        }),
        pentel.params,
        'pentel-brush',
      );
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs / 2000).toBeLessThan(0.1);
  });

  it('ships Soft Airbrush for luminous atmospheric gradients and maps Add (Glow) blend mode to lighter', () => {
    const airbrush = BUILT_IN_BRUSHES.find((b) => b.id === 'soft-airbrush');
    expect(airbrush).toBeDefined();
    expect(airbrush?.kind).toBe('airbrush');
    expect(airbrush?.params.size).toBeGreaterThanOrEqual(40);
    const width = computeBrushWidth(0.7, 0.4, Math.PI / 2, airbrush!.params, 'airbrush');
    expect(width).toBeGreaterThan(20);
    expect(toCanvasCompositeOp('add')).toBe('lighter');
    expect(toCanvasCompositeOp('normal')).toBe('source-over');
  });
});
