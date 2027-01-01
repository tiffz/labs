import { describe, expect, it } from 'vitest';

import { fitQuickShape } from './quickShapeFitter';
import {
  getQuickShapeHandles,
  moveQuickShapeHandle,
  resampleQuickShapeToSamples,
  updateQuickShapeLiveDrag,
} from './quickShapeGeometry';
import type { InputSample } from '../types';

function makeSamples(
  pts: Array<{ x: number; y: number; pressure?: number; altitude?: number }>,
): InputSample[] {
  return pts.map((p, i) => ({
    x: p.x,
    y: p.y,
    pressure: p.pressure ?? 0.55,
    tiltX: 0,
    tiltY: 0,
    altitude: p.altitude ?? Math.PI / 2,
    azimuth: 0,
    twist: 0,
    timestamp: i * 8,
    pointerType: 'pen',
  }));
}

describe('quickShapeFitter', () => {
  it('fits a hand-wobbled straight line and snaps to 15-degree increments when perfect-locked', () => {
    const pts = [];
    for (let i = 0; i <= 30; i += 1) {
      const t = i / 30;
      pts.push({
        x: 100 + t * 300,
        y: 200 + t * 18 + Math.sin(t * Math.PI * 3) * 2.5,
        pressure: 0.15 + Math.sin(t * Math.PI) * 0.75,
      });
    }
    const fit = fitQuickShape(makeSamples(pts));
    expect(fit).not.toBeNull();
    expect(fit!.shape.kind).toBe('line');
    expect(fit!.variants.map((v) => v.id)).toContain('arc');

    // Live drag with lockPerfect snaps slight ~3-degree slant cleanly to horizontal (0 deg)!
    const locked = updateQuickShapeLiveDrag(fit!.shape, { x: 400, y: 218 }, { x: 410, y: 214 }, true);
    expect(locked.kind).toBe('line');
    if (locked.kind === 'line') {
      expect(Math.abs(locked.p1.y - locked.p0.y)).toBeLessThan(0.01);
    }
  });

  it('fits a freehand curved arc via Taubin/Kasa circle fit with Line alternative', () => {
    const pts = [];
    const cx = 300;
    const cy = 300;
    const r = 120;
    for (let i = 0; i <= 36; i += 1) {
      const a = -Math.PI * 0.8 + (i / 36) * Math.PI * 0.9;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    const fit = fitQuickShape(makeSamples(pts));
    expect(fit).not.toBeNull();
    expect(fit!.shape.kind).toBe('arc');
    expect(fit!.variants.map((v) => v.id)).toContain('line');
  });

  it('fits a hand-drawn circle and elongated ellipse cleanly with Circle/Ellipse switcher', () => {
    const circlePts = [];
    for (let i = 0; i <= 48; i += 1) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push({ x: 400 + Math.cos(a) * 90 + Math.sin(a * 5) * 2, y: 350 + Math.sin(a) * 86 });
    }
    const circleFit = fitQuickShape(makeSamples(circlePts));
    expect(circleFit).not.toBeNull();
    expect(circleFit!.shape.kind).toBe('ellipse');
    expect(circleFit!.shape.variant).toBe('circle');
    expect(circleFit!.variants.map((v) => v.id)).toEqual(['circle', 'ellipse']);

    const ellipsePts = [];
    for (let i = 0; i <= 48; i += 1) {
      const a = (i / 48) * Math.PI * 2;
      ellipsePts.push({ x: 400 + Math.cos(a) * 140, y: 350 + Math.sin(a) * 65 });
    }
    const ellipseFit = fitQuickShape(makeSamples(ellipsePts));
    expect(ellipseFit).not.toBeNull();
    expect(ellipseFit!.shape.kind).toBe('ellipse');
    expect(ellipseFit!.shape.variant).toBe('ellipse');
    if (ellipseFit!.shape.kind === 'ellipse') {
      expect(ellipseFit!.shape.rx).toBeGreaterThan(120);
      expect(ellipseFit!.shape.ry).toBeLessThan(80);
    }
  });

  it('fits a closed triangle and rectangle with Edit Shape handles', () => {
    const tracePoly = (verts: Array<{ x: number; y: number }>) => {
      const out: Array<{ x: number; y: number }> = [];
      for (let s = 0; s < verts.length; s += 1) {
        const a = verts[s]!;
        const b = verts[(s + 1) % verts.length]!;
        for (let i = 0; i < 12; i += 1) {
          const t = i / 12;
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
      out.push(verts[0]!);
      return out;
    };

    const triFit = fitQuickShape(
      makeSamples(tracePoly([{ x: 200, y: 100 }, { x: 340, y: 320 }, { x: 80, y: 310 }])),
    );
    expect(triFit?.shape.kind).toBe('polygon');
    expect(triFit?.shape.variant).toBe('triangle');

    const rectFit = fitQuickShape(
      makeSamples(tracePoly([{ x: 100, y: 100 }, { x: 360, y: 104 }, { x: 358, y: 240 }, { x: 102, y: 238 }])),
    );
    expect(rectFit?.shape.kind).toBe('polygon');
    expect(rectFit?.variants.map((v) => v.id)).toContain('rectangle');
    expect(rectFit?.variants.map((v) => v.id)).toContain('square');

    // Dragging an Edit Shape vertex updates that vertex cleanly.
    const handles = getQuickShapeHandles(rectFit!.shape);
    expect(handles.some((h) => h.id === 'v0')).toBe(true);
    const moved = moveQuickShapeHandle(rectFit!.shape, 'v0', { x: 140, y: 120 });
    expect(moved.kind).toBe('polygon');
    if (moved.kind === 'polygon') {
      expect(moved.vertices[0]).toEqual({ x: 140, y: 120 });
    }
  });

  it('preserves the original brush pressure & tilt envelope when resampling onto fitted geometry', () => {
    const raw = [];
    for (let i = 0; i <= 40; i += 1) {
      const t = i / 40;
      raw.push({
        x: 50 + t * 250,
        y: 120 + Math.sin(t * Math.PI * 2) * 3,
        pressure: 0.08 + Math.sin(t * Math.PI) * 0.88,
        altitude: 0.5 + t * 0.9,
      });
    }
    const samples = makeSamples(raw);
    const fit = fitQuickShape(samples)!;
    const resampled = resampleQuickShapeToSamples(fit.shape, samples, 3);

    expect(resampled.length).toBeGreaterThan(60);
    // Hairline entry, bold thick belly at midpoint, hairline exit preserved!
    expect(resampled[0]!.pressure).toBeLessThan(0.15);
    expect(resampled[Math.floor(resampled.length / 2)]!.pressure).toBeGreaterThan(0.85);
    expect(resampled[resampled.length - 1]!.pressure).toBeLessThan(0.15);
    // Points lie strictly on the straightened line (zero residual wobble!).
    expect(Math.abs(resampled[Math.floor(resampled.length / 2)]!.y - 120)).toBeLessThan(0.5);
  });

  it('never falsely snaps tiny stipple dots or short strokes under 24 px', () => {
    const tiny = makeSamples([
      { x: 100, y: 100 },
      { x: 104, y: 101 },
      { x: 108, y: 103 },
      { x: 111, y: 105 },
    ]);
    expect(fitQuickShape(tiny)).toBeNull();
  });

  it('fits an open L-corner polyline and locks an ellipse into a perfect circle on Shift/2nd-finger', () => {
    const lPts = [];
    for (let i = 0; i <= 15; i += 1) lPts.push({ x: 80 + i * 10, y: 80 });
    for (let i = 1; i <= 15; i += 1) lPts.push({ x: 230, y: 80 + i * 10 });
    const polyFit = fitQuickShape(makeSamples(lPts));
    expect(polyFit).not.toBeNull();
    expect(polyFit!.shape.kind).toBe('polygon');
    if (polyFit!.shape.kind === 'polygon') {
      expect(polyFit!.shape.closed).toBe(false);
      expect(polyFit!.shape.vertices.length).toBe(3);
    }

    const ovalPts = [];
    for (let i = 0; i <= 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      ovalPts.push({ x: 300 + Math.cos(a) * 120, y: 300 + Math.sin(a) * 60 });
    }
    const ovalFit = fitQuickShape(makeSamples(ovalPts))!;
    const lockedCircle = updateQuickShapeLiveDrag(ovalFit.shape, { x: 420, y: 300 }, { x: 440, y: 310 }, true);
    expect(lockedCircle.kind).toBe('ellipse');
    if (lockedCircle.kind === 'ellipse') {
      expect(lockedCircle.variant).toBe('circle');
      expect(lockedCircle.rx).toBeCloseTo(lockedCircle.ry, 4);
    }
  });
});

