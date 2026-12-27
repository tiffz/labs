import { describe, expect, it } from 'vitest';
import { parseRhythm } from '../../shared/rhythm/rhythmParser';
import { computeMaxLineWidth, layoutLyricScore, wrapMeasureIndexes } from './vexLayout';

describe('vexLayout', () => {
  it('computes a bounded max line width from viewport and zoom', () => {
    const maxLineWidth = computeMaxLineWidth(840, 1.5, 16, 24, 24);
    expect(maxLineWidth).toBeGreaterThan(180);
    expect(maxLineWidth).toBeLessThan(600);
  });

  it('wraps measure indices when cumulative width exceeds line width', () => {
    const lines = wrapMeasureIndexes([220, 230, 210, 200], 500);
    expect(lines).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('keeps all measures on one line when there is enough room', () => {
    const lines = wrapMeasureIndexes([140, 150, 160], 1000);
    expect(lines).toEqual([[0, 1, 2]]);
  });

  describe('one measure wider than the box', () => {
    // Sixteen sounding strokes make a measure of about 336px, wider than a phone's score.
    const timeSignature = { numerator: 4, denominator: 4 };
    const layout = (containerPixelWidth: number, zoomLevel = 1) =>
      layoutLyricScore({
        rhythm: parseRhythm('DKTKDKTKDKTKDKTK', timeSignature),
        hitMap: new Map(),
        containerPixelWidth,
        zoomLevel,
      });

    it.each([260, 300, 345])('shrinks the score until it fits a %ipx box', (box) => {
      const { totalWidth, zoom, measureWidths } = layout(box);
      expect(totalWidth).toBeGreaterThan(measureWidths[0]);
      expect(totalWidth * zoom).toBeLessThanOrEqual(box - 16 + 0.01);
    });

    it('draws at full size where the measure fits', () => {
      expect(layout(800).zoom).toBe(1);
    });

    it('still zooms in from the size that fits', () => {
      expect(layout(300, 1.5).zoom).toBeCloseTo(layout(300).zoom * 1.5);
    });
  });
});
