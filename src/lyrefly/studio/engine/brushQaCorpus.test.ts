import { describe, expect, it } from 'vitest';

import slantOfRainTrace from './__fixtures__/pencilTraces/slantOfRainSample.json';
import {
  buildBrushQaSheetStrokes,
  compareBrushRenders,
  computeBrushPixelMetrics,
} from './brushQaCorpus';
import { advanceBrushStroke, BUILT_IN_BRUSHES, createBristleState } from './pentelBrushPhysics';
import type { RawInkStroke } from '../types';

describe('brushQaCorpus', () => {
  it('builds a deterministic 8-group QA test sheet across all built-in brushes and sample rates', () => {
    const pentel = BUILT_IN_BRUSHES[0]!;
    const s60 = buildBrushQaSheetStrokes(pentel, { sampleRateHz: 60 });
    const s240 = buildBrushQaSheetStrokes(pentel, { sampleRateHz: 240 });

    expect(s60.length).toBeGreaterThanOrEqual(24);
    expect(s240.length).toBe(s60.length);
    // 240 Hz curve produces ~4x as many samples on continuous strokes as 60 Hz.
    expect(s240[0]!.samples.length).toBeGreaterThan(s60[0]!.samples.length * 3);
    // Dot taps remain single-sample strokes at every sample rate.
    const dot60 = s60.find((s) => s.id === 'qa-8-dot-0')!;
    const dot240 = s240.find((s) => s.id === 'qa-8-dot-0')!;
    expect(dot60.samples).toHaveLength(1);
    expect(dot240.samples).toHaveLength(1);
  });

  it('replays the committed Slant of Rain Apple Pencil trace fixture without errors or NaNs', () => {
    const strokes = slantOfRainTrace.strokes as RawInkStroke[];
    expect(strokes.length).toBeGreaterThanOrEqual(2);
    for (const stroke of strokes) {
      const state = createBristleState(stroke.samples[0]!, stroke.params, stroke.brushKind);
      let segmentCount = 0;
      for (let i = 1; i < stroke.samples.length; i += 1) {
        const plans = advanceBrushStroke(state, stroke.samples[i]!, stroke.params, stroke.brushKind);
        segmentCount += plans.length;
        for (const p of plans) {
          expect(Number.isFinite(p.toRadius)).toBe(true);
          expect(p.toRadius).toBeGreaterThan(0);
        }
      }
      expect(segmentCount).toBeGreaterThan(10);
    }
  });

  it('computes accurate SSIM, MAE, and anti-beading peak alpha metrics on synthetic RGBA buffers', () => {
    const w = 960;
    const h = 720;
    const a = new Uint8ClampedArray(w * h * 4);
    const b = new Uint8ClampedArray(w * h * 4);

    // Paint row 1 hairline (2px tall) vs belly (20px tall) and row 5 50% glaze (alpha=128).
    for (let x = 70; x <= 90; x += 1) {
      for (let y = 74; y <= 75; y += 1) {
        a[(y * w + x) * 4 + 3] = 255;
        b[(y * w + x) * 4 + 3] = 255;
      }
    }
    for (let x = 440; x <= 500; x += 1) {
      for (let y = 65; y <= 84; y += 1) {
        a[(y * w + x) * 4 + 3] = 255;
        b[(y * w + x) * 4 + 3] = 255;
      }
    }
    for (let x = 510; x <= 820; x += 1) {
      for (let y = 435; y <= 445; y += 1) {
        a[(y * w + x) * 4 + 3] = 128;
        b[(y * w + x) * 4 + 3] = 128;
      }
    }

    const metrics = computeBrushPixelMetrics(a, w, h);
    expect(metrics.swellDynamicRatio).toBe(10);
    expect(metrics.crosshatchPeakAlpha).toBe(128);

    const same = compareBrushRenders(a, b, w, h);
    expect(same.ssim).toBeCloseTo(1, 5);
    expect(same.mae).toBe(0);

    // Mutate one band slightly and verify SSIM drops below 1 while remaining high.
    for (let x = 510; x <= 600; x += 1) b[(440 * w + x) * 4 + 3] = 200;
    const shifted = compareBrushRenders(a, b, w, h);
    expect(shifted.ssim).toBeLessThan(1);
    expect(shifted.maxChannelDiff).toBe(72);
  });
});
