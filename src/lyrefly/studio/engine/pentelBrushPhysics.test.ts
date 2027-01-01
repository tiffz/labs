import { describe, expect, it } from 'vitest';

import {
  BUILT_IN_BRUSHES,
  computeBrushWidth,
  createBristleState,
  samplePaperGrain,
  stepBrushPhysics,
} from './pentelBrushPhysics';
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

describe('pentelBrushPhysics', () => {
  const pentel = BUILT_IN_BRUSHES.find((b) => b.id === 'pentel-pocket-brush')!;

  it('ships the Pentel Pocket Brush as the default first built-in brush', () => {
    expect(BUILT_IN_BRUSHES[0]?.id).toBe('pentel-pocket-brush');
    expect(pentel.params.minSizeRatio).toBeLessThan(0.08);
    expect(pentel.params.dryBrush).toBeGreaterThan(0.4);
  });

  it('spans hairline to lush belly across stylus pressure', () => {
    const hairline = computeBrushWidth(0.05, 0.2, Math.PI / 2, pentel.params, 'pentel-brush');
    const fullBelly = computeBrushWidth(0.98, 0.2, Math.PI / 2, pentel.params, 'pentel-brush');
    expect(fullBelly / hairline).toBeGreaterThan(8);
  });

  it('snaps to a sharper taper on high-velocity flicks than slow deliberate pulls', () => {
    const slow = computeBrushWidth(0.6, 0.15, Math.PI / 2, pentel.params, 'pentel-brush');
    const flick = computeBrushWidth(0.6, 2.4, Math.PI / 2, pentel.params, 'pentel-brush');
    expect(flick).toBeLessThan(slow * 0.65);
  });

  it('splits into multi-filament dry-brush streaks during fast angled strokes', () => {
    const start = makeSample({ x: 10, y: 50, timestamp: 0, pressure: 0.35, altitude: 0.5 });
    const state = createBristleState(start, pentel.params);
    let maxFilaments = 0;
    for (let i = 1; i <= 8; i += 1) {
      const plan = stepBrushPhysics(
        state,
        makeSample({ x: 10 + i * 32, y: 50, timestamp: i * 10, pressure: 0.3, altitude: 0.45 }),
        pentel.params,
        'pentel-brush',
      );
      if (plan) maxFilaments = Math.max(maxFilaments, plan.filaments.length);
    }
    expect(maxFilaments).toBeGreaterThanOrEqual(3);
  });

  it('samples deterministic paper grain in [0, 1]', () => {
    const a = samplePaperGrain(120, 340);
    const b = samplePaperGrain(120, 340);
    const c = samplePaperGrain(121, 340);
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(1);
    expect(c).not.toBe(a);
  });
});
