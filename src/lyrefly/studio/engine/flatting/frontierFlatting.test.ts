import { describe, expect, it } from 'vitest';

import { expandMaskToInkCenterline } from './centerlineExpand';
import { computeEuclideanDistanceTransform, extractInkStrengthField } from './edt';
import { analyzeReferenceImage, ReferenceAnalysisCache } from './flattingCache';
import {
  buildAutoFillMissedPocketsRgba,
  computeUnfilledSweepMask,
  findMissedFlatPockets,
} from './gapHunter';
import { solveScribbleQuickFlat } from './scribbleQuickFlat';
import { computeTrappedBallFillMask } from './trappedBallFill';

function makeBlankRgba(w: number, h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(w * h * 4);
}

function drawLine(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius = 1,
  alpha = 255,
): void {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist * 2));
  const r2 = radius * radius;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const minX = Math.max(0, Math.floor(cx - radius - 1));
    const maxX = Math.min(w - 1, Math.ceil(cx + radius + 1));
    const minY = Math.max(0, Math.floor(cy - radius - 1));
    const maxY = Math.min(h - 1, Math.ceil(cy + radius + 1));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d2 <= r2) {
          const o = (y * w + x) * 4;
          data[o] = 20;
          data[o + 1] = 20;
          data[o + 2] = 20;
          data[o + 3] = Math.max(data[o + 3] ?? 0, alpha);
        }
      }
    }
  }
}

function drawRectWithGap(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  gapWidth: number,
): void {
  const midX = Math.floor((x0 + x1) * 0.5);
  const gapStart = midX - Math.floor(gapWidth / 2);
  const gapEnd = gapStart + gapWidth - 1;
  drawLine(data, w, h, x0, y0, x1, y0, 1);
  drawLine(data, w, h, x0, y0, x0, y1, 1);
  drawLine(data, w, h, x1, y0, x1, y1, 1);
  drawLine(data, w, h, x0, y1, gapStart - 1, y1, 1);
  drawLine(data, w, h, gapEnd + 1, y1, x1, y1, 1);
}

describe('frontier comic flatting corpus', () => {
  it('computes exact 2D Euclidean Distance Transform in O(W*H)', () => {
    const w = 41;
    const h = 41;
    const mask = new Uint8Array(w * h);
    mask[20 * w + 20] = 1;
    const edt = computeEuclideanDistanceTransform(mask, w, h);

    expect(edt[20 * w + 20]).toBeCloseTo(0, 5);
    expect(edt[20 * w + 25]).toBeCloseTo(5, 4);
    expect(edt[23 * w + 24]).toBeCloseTo(5, 4); // 3-4-5 right triangle
    expect(edt[0]).toBeCloseTo(Math.hypot(20, 20), 4);
  });

  it('seals 4px, 12px, and 24px open gaps without leaking into exterior background', () => {
    for (const gapWidth of [4, 12, 24]) {
      const w = 140;
      const h = 140;
      const inks = makeBlankRgba(w, h);
      drawRectWithGap(inks, w, h, 24, 24, 116, 116, gapWidth);

      const gapClosePx = gapWidth + 2;
      const analysis = analyzeReferenceImage(inks, w, h, 24, gapClosePx);
      const res = computeTrappedBallFillMask(analysis, null, 70, 70, {
        expandPx: 0,
        gapClosePx,
        tolerance: 24,
        useReferenceLayers: true,
      });

      // Center of shape filled; exterior background completely dry!
      expect(res.mask[70 * w + 70]).toBe(1);
      expect(res.mask[8 * w + 8]).toBe(0);
      expect(res.mask[132 * w + 70]).toBe(0);
    }
  });

  it('fills a sharp 15-degree acute hair tip 100% to the narrow vertex even with gapClosePx=12', () => {
    const w = 160;
    const h = 120;
    const inks = makeBlankRgba(w, h);
    // Sharp wedge pointing right: wide base at x=20 (y=36..84), vertex at (140, 60) (~22 deg) -> tighten to ~15 deg.
    drawLine(inks, w, h, 20, 44, 140, 60, 1);
    drawLine(inks, w, h, 20, 76, 140, 60, 1);
    drawLine(inks, w, h, 20, 44, 20, 76, 1);

    const analysis = analyzeReferenceImage(inks, w, h, 24, 12);
    const res = computeTrappedBallFillMask(analysis, null, 40, 60, {
      expandPx: 0,
      gapClosePx: 12,
      tolerance: 24,
      useReferenceLayers: true,
    });

    // Core is filled AND pixels deep inside the acute narrow tip (width < 4px near x=126) are filled!
    expect(res.mask[60 * w + 40]).toBe(1);
    expect(res.mask[60 * w + 105]).toBe(1);
    expect(res.mask[60 * w + 125]).toBe(1);
    expect(res.mask[10 * w + 10]).toBe(0);
  });

  it('keeps a narrow 3px parallel channel fillable without collapsing', () => {
    const w = 100;
    const h = 60;
    const inks = makeBlankRgba(w, h);
    // Enclosed 4px tall channel between y=26 and y=32 (3px interior height at y=28..30).
    drawLine(inks, w, h, 15, 26, 85, 26, 1);
    drawLine(inks, w, h, 15, 32, 85, 32, 1);
    drawLine(inks, w, h, 15, 26, 15, 32, 1);
    drawLine(inks, w, h, 85, 26, 85, 32, 1);

    const analysis = analyzeReferenceImage(inks, w, h, 24, 8);
    const res = computeTrappedBallFillMask(analysis, null, 50, 29, {
      expandPx: 0,
      gapClosePx: 8,
      tolerance: 24,
      useReferenceLayers: true,
    });

    expect(res.mask[29 * w + 25]).toBe(1);
    expect(res.mask[29 * w + 75]).toBe(1);
    expect(res.mask[10 * w + 50]).toBe(0);
  });

  it('centerline-bounded expansion eliminates white halos while never bleeding past a 1.5px thin hairline', () => {
    const w = 40;
    const h = 20;
    const inkStrength = new Uint8Array(w * h);
    // Vertical razor-thin anti-aliased hairline at x=20: soft shoulders at x=19,21 (alpha 95), core at x=20 (alpha 235).
    for (let y = 0; y < h; y += 1) {
      inkStrength[y * w + 19] = 95;
      inkStrength[y * w + 20] = 235;
      inkStrength[y * w + 21] = 95;
    }
    const filledLeft = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x <= 18; x += 1) filledLeft[y * w + x] = 1;
    }

    // Even with aggressive expandPx=4, centerline ascent tucks under x=19 and stops at x=20 core — NEVER touches x=21 or x=22!
    const expanded = expandMaskToInkCenterline(filledLeft, inkStrength, w, h, 4);
    expect(expanded[10 * w + 19]).toBe(1); // soft anti-alias ramp tucked -> zero white halo
    expect(expanded[10 * w + 20]).toBe(1); // darkest ink centerline reached
    expect(expanded[10 * w + 21]).toBe(0); // far shoulder untouched -> zero hairline bleed!
    expect(expanded[10 * w + 22]).toBe(0); // far side background completely clean!
  });

  it('extracts ink strength from opaque white-backed scanned line art automatically', () => {
    const w = 40;
    const h = 40;
    const scan = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      scan[i * 4] = 250;
      scan[i * 4 + 1] = 250;
      scan[i * 4 + 2] = 250;
      scan[i * 4 + 3] = 255;
    }
    drawRectWithGap(scan, w, h, 8, 8, 32, 32, 0);
    const strength = extractInkStrengthField(scan, w, h);
    expect(strength[2 * w + 2]).toBeLessThan(15);
    expect(strength[8 * w + 20]).toBeGreaterThan(210);
  });

  it('solves multi-region Scribble Quick-Flat across neighboring chambers with background scribble', () => {
    const w = 100;
    const h = 80;
    const inks = makeBlankRgba(w, h);
    // Two side-by-side comic rooms sharing a divider with a 4px gap.
    drawRectWithGap(inks, w, h, 14, 14, 86, 66, 0);
    drawLine(inks, w, h, 50, 14, 50, 38, 1);
    drawLine(inks, w, h, 50, 44, 50, 66, 1);

    const analysis = analyzeReferenceImage(inks, w, h, 24, 6);
    const res = solveScribbleQuickFlat(
      analysis,
      [
        { id: 's-bg', color: null, radius: 2, points: [{ x: 4, y: 4 }] },
        { id: 's-left', color: '#e40071', radius: 2, points: [{ x: 30, y: 40 }] },
        { id: 's-right', color: '#00d4aa', radius: 2, points: [{ x: 70, y: 40 }] },
      ],
      { gapClosePx: 6, expandPx: 1 },
    );

    const leftO = (40 * w + 25) * 4;
    const rightO = (40 * w + 75) * 4;
    const bgO = (4 * w + 4) * 4;
    expect(res.rgba[leftO]).toBe(0xe4);
    expect(res.rgba[rightO + 1]).toBe(0xd4);
    expect(res.rgba[bgO + 3]).toBe(0);
  });

  it('Gap Hunter detects missed pockets, suggests dominant neighbor color, and auto-fills them', () => {
    const w = 80;
    const h = 80;
    const inks = makeBlankRgba(w, h);
    drawRectWithGap(inks, w, h, 10, 10, 70, 70, 0);

    // Fill almost the entire interior with #3b82f6 except leave an unpainted 5x5 crevice in the corner.
    const flats = makeBlankRgba(w, h);
    for (let y = 12; y <= 68; y += 1) {
      for (let x = 12; x <= 68; x += 1) {
        if (x >= 12 && x <= 16 && y >= 12 && y <= 16) continue;
        const o = (y * w + x) * 4;
        flats[o] = 0x3b;
        flats[o + 1] = 0x82;
        flats[o + 2] = 0xf6;
        flats[o + 3] = 255;
      }
    }

    const analysis = analyzeReferenceImage(inks, w, h, 24, 2);
    const report = findMissedFlatPockets(analysis, flats);
    expect(report.pockets.length).toBe(1);
    expect(report.pockets[0]!.pixelCount).toBe(25);
    expect(report.pockets[0]!.suggestedColor).toBe('#3b82f6');

    const patch = buildAutoFillMissedPocketsRgba(analysis, flats, { expandPx: 1 });
    expect(patch.filledPockets).toBe(1);
    const o = (14 * w + 14) * 4;
    expect(patch.rgba[o]).toBe(0x3b);
    expect(patch.rgba[o + 2]).toBe(0xf6);

    // Also verify Unfilled-Area Sweep Brush fills only the unpainted pocket and never overwrites existing flats.
    const sweep = computeUnfilledSweepMask(analysis, flats, [{ x: 14, y: 14 }, { x: 24, y: 24 }], 4, {
      expandPx: 0,
    });
    expect(sweep.mask[14 * w + 14]).toBe(1);
    expect(sweep.mask[24 * w + 24]).toBe(0);
  });

  it('reuses cached ReferenceAnalysis EDT on matching epochKey', () => {
    const w = 96;
    const h = 96;
    const inks = makeBlankRgba(w, h);
    drawRectWithGap(inks, w, h, 16, 16, 80, 80, 4);

    const cache = new ReferenceAnalysisCache();
    const first = cache.getOrCompute('epoch-1', inks, w, h, 24, 6);
    expect(first).not.toBeNull();
    expect(cache.hasCachedEpoch('epoch-1', 24)).toBe(true);

    // Second lookup succeeds with `refData = null` and returns the exact same Float32Array EDT reference!
    const second = cache.getOrCompute('epoch-1', null, w, h, 24, 6);
    expect(second?.edt).toBe(first?.edt);
    expect(second?.virtualWalls).toBe(first?.virtualWalls);
  });

  it('trapped-ball blocks an offset non-collinear gap where skeleton rays cannot pair directly', () => {
    const w = 140;
    const h = 140;
    const inks = makeBlankRgba(w, h);
    // Chamber from (25,25)..(115,115), but bottom-left wall ends at (64, 108) while right wall ends at (74, 115) —
    // perpendicular/offset 10px opening where straight tangent rays miss each other.
    drawLine(inks, w, h, 25, 25, 115, 25, 1);
    drawLine(inks, w, h, 25, 25, 25, 108, 1);
    drawLine(inks, w, h, 25, 108, 64, 108, 1);
    drawLine(inks, w, h, 115, 25, 115, 115, 1);
    drawLine(inks, w, h, 74, 115, 115, 115, 1);

    const analysis = analyzeReferenceImage(inks, w, h, 24, 14);
    const res = computeTrappedBallFillMask(analysis, null, 70, 65, {
      expandPx: 0,
      gapClosePx: 14,
      tolerance: 24,
      useReferenceLayers: true,
    });

    expect(res.mask[65 * w + 70]).toBe(1);
    expect(res.mask[132 * w + 70]).toBe(0);
    expect(res.mask[8 * w + 8]).toBe(0);
  });

  it('contains Smart Bucket inside a semi-opaque Rough Pencil enclosure (68% opacity / alpha 173)', () => {
    const w = 80;
    const h = 80;
    const pencil = makeBlankRgba(w, h);
    // Draw closed 2px box at alpha=173 (Rough Pencil 0.68 opacity).
    for (let x = 16; x <= 64; x += 1) {
      for (const y of [16, 17, 63, 64]) {
        const o = (y * w + x) * 4;
        pencil[o] = 43; pencil[o + 1] = 123; pencil[o + 2] = 211; pencil[o + 3] = 173;
      }
    }
    for (let y = 16; y <= 64; y += 1) {
      for (const x of [16, 17, 63, 64]) {
        const o = (y * w + x) * 4;
        pencil[o] = 43; pencil[o + 1] = 123; pencil[o + 2] = 211; pencil[o + 3] = 173;
      }
    }
    const analysis = analyzeReferenceImage(pencil, w, h, 24, 4);
    const res = computeTrappedBallFillMask(analysis, null, 40, 40, {
      expandPx: 1,
      gapClosePx: 4,
      tolerance: 24,
      useReferenceLayers: true,
    });
    expect(res.mask[40 * w + 40]).toBe(1);
    expect(res.mask[5 * w + 5]).toBe(0);
    expect(res.mask[75 * w + 75]).toBe(0);
  });

  it('Gap Hunter detects enclosed ~26,000 px pockets on 300-DPI spread scale canvases', () => {
    const w = 2200;
    const h = 1800;
    const inks = makeBlankRgba(w, h);
    // 166x166 interior (~26,896 px) — previously missed by the old 24,000 px pure-ink clamp!
    drawRectWithGap(inks, w, h, 300, 300, 466, 466, 0);
    const flats = makeBlankRgba(w, h);
    const analysis = analyzeReferenceImage(inks, w, h, 24, 10);
    const report = findMissedFlatPockets(analysis, flats);
    expect(report.pockets.length).toBe(1);
    expect(report.pockets[0]!.pixelCount).toBeGreaterThan(24_000);
  });

  it('seals an 8px hand-drawn endpoint gap at the default 10px gapClosePx without leaking', () => {
    const w = 160;
    const h = 160;
    const inks = makeBlankRgba(w, h);
    drawRectWithGap(inks, w, h, 24, 24, 136, 136, 8);
    const analysis = analyzeReferenceImage(inks, w, h, 24, 10);
    const res = computeTrappedBallFillMask(analysis, null, 80, 80, {
      expandPx: 2,
      gapClosePx: 10,
      tolerance: 24,
      useReferenceLayers: true,
    });
    expect(res.mask[80 * w + 80]).toBe(1);
    expect(res.mask[6 * w + 6]).toBe(0);
    expect(res.mask[152 * w + 80]).toBe(0);
  });

  it('Gap Hunter auto-fills concave L-shaped pockets strictly inside the outline without leaking to the exterior', () => {
    const w = 400;
    const h = 400;
    const inks = makeBlankRgba(w, h);
    // Closed concave L-shape whose bounding-box top-left corner (20,20) lies OUTSIDE the shape.
    drawLine(inks, w, h, 70, 20, 80, 20, 0);
    drawLine(inks, w, h, 80, 20, 80, 80, 0);
    drawLine(inks, w, h, 80, 80, 20, 80, 0);
    drawLine(inks, w, h, 20, 80, 20, 70, 0);
    drawLine(inks, w, h, 20, 70, 70, 70, 0);
    drawLine(inks, w, h, 70, 70, 70, 20, 0);

    const flats = makeBlankRgba(w, h);
    const analysis = analyzeReferenceImage(inks, w, h, 24, 0);
    const report = findMissedFlatPockets(analysis, flats);
    expect(report.pockets.length).toBe(1);

    const patch = buildAutoFillMissedPocketsRgba(analysis, flats, {
      expandPx: 0,
      fallbackColor: '#e40071',
    });
    expect(patch.filledPockets).toBe(1);
    // Interior of L-shape is filled; exterior corner (25, 25) inside the bounding box stays transparent.
    expect(patch.rgba[(75 * w + 40) * 4 + 3]).toBe(255);
    expect(patch.rgba[(40 * w + 75) * 4 + 3]).toBe(255);
    expect(patch.rgba[(25 * w + 25) * 4 + 3]).toBe(0);
    expect(patch.rgba[(5 * w + 5) * 4 + 3]).toBe(0);
    expect(patch.filledPixels).toBeLessThan(1500);
  });
});

