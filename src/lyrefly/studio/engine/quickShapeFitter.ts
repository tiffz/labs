/**
 * Procreate-style QuickShape geometric classifier and least-squares fitter
 * (Line, Arc, Circle/Ellipse, Triangle/Equilateral, Quad/Rectangle/Square, Pentagon, Polyline).
 *
 * Pure geometry module — zero DOM dependencies, directly unit-testable.
 */
import {
  makeRegularPolygon,
  ptDist as dist,
  type FittedQuickShape,
  type QuickShapePt,
  type QuickShapeVariantId,
} from './quickShapeGeometry';
import type { InputSample } from '../types';

export interface QuickShapeFitResult {
  shape: FittedQuickShape;
  variants: Array<{ id: QuickShapeVariantId; label: string; shape: FittedQuickShape }>;
}

function pointToSegmentDist(p: QuickShapePt, a: QuickShapePt, b: QuickShapePt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function strokeArcLength(pts: QuickShapePt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i += 1) sum += dist(pts[i - 1]!, pts[i]!);
  return sum;
}

/** Ramer-Douglas-Peucker simplification for polygon & polyline vertex extraction. */
function rdpSimplify(pts: QuickShapePt[], epsilon: number): QuickShapePt[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = -1;
  let maxIdx = 0;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = pointToSegmentDist(pts[i]!, first, last);
    if (d > maxD) {
      maxD = d;
      maxIdx = i;
    }
  }
  if (maxD > epsilon) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/** Algebraic Kasa/Taubin circle fit on mean-centered points (numerically stable). */
function fitCircleLeastSquares(pts: QuickShapePt[]): { cx: number; cy: number; r: number; rms: number } | null {
  const n = pts.length;
  if (n < 5) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;

  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    const uu = u * u;
    const vv = v * v;
    suu += uu;
    suv += u * v;
    svv += vv;
    suuu += uu * u;
    svvv += vv * v;
    suvv += u * vv;
    svuu += v * uu;
  }

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-6) return null;
  const b1 = 0.5 * (suuu + suvv);
  const b2 = 0.5 * (svvv + svuu);
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (suu * b2 - suv * b1) / det;
  const r = Math.sqrt(Math.max(1, uc * uc + vc * vc + (suu + svv) / n));
  if (!Number.isFinite(r) || r < 4 || r > 50_000) return null;

  const cx = mx + uc;
  const cy = my + vc;
  let errSum = 0;
  for (const p of pts) {
    const dr = Math.hypot(p.x - cx, p.y - cy) - r;
    errSum += dr * dr;
  }
  return { cx, cy, r, rms: Math.sqrt(errSum / n) };
}

/** PCA-oriented ellipse fit with exact radial scale normalization. */
function fitEllipsePca(pts: QuickShapePt[]): {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotation: number;
  relErr: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  // Blend centroid with bounding-box center so uneven sampling speed doesn't skew center.
  const cx = mx * 0.45 + (minX + maxX) * 0.5 * 0.55;
  const cy = my * 0.45 + (minY + maxY) * 0.5 * 0.55;

  let cxx = 0;
  let cxy = 0;
  let cyy = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    cxx += dx * dx;
    cxy += dx * dy;
    cyy += dy * dy;
  }
  const rotation = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const cosR = Math.cos(-rotation);
  const sinR = Math.sin(-rotation);

  let maxU = 0;
  let maxV = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = Math.abs(dx * cosR - dy * sinR);
    const v = Math.abs(dx * sinR + dy * cosR);
    if (u > maxU) maxU = u;
    if (v > maxV) maxV = v;
  }
  const rx = Math.max(4, maxU);
  const ry = Math.max(4, maxV);

  // Measure normalized distance to fitted ellipse boundary.
  let errSum = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = (dx * cosR - dy * sinR) / rx;
    const v = (dx * sinR + dy * cosR) / ry;
    const radial = Math.hypot(u, v);
    const d = radial - 1;
    errSum += d * d;
  }
  return { cx, cy, rx, ry, rotation, relErr: Math.sqrt(errSum / pts.length) };
}

function makeOrientedRect(cx: number, cy: number, rx: number, ry: number, rotation: number): QuickShapePt[] {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const corners: Array<[number, number]> = [
    [-rx, -ry],
    [rx, -ry],
    [rx, ry],
    [-rx, ry],
  ];
  return corners.map(([u, v]) => ({
    x: cx + u * c - v * s,
    y: cy + u * s + v * c,
  }));
}

function polygonFitError(pts: QuickShapePt[], verts: QuickShapePt[], closed: boolean): number {
  let errSum = 0;
  const segCount = closed ? verts.length : verts.length - 1;
  for (const p of pts) {
    let minD = Infinity;
    for (let i = 0; i < segCount; i += 1) {
      const a = verts[i]!;
      const b = verts[(i + 1) % verts.length]!;
      const d = pointToSegmentDist(p, a, b);
      if (d < minD) minD = d;
    }
    errSum += minD * minD;
  }
  return Math.sqrt(errSum / Math.max(1, pts.length));
}

function buildClosedPolygonCandidate(pts: QuickShapePt[], diag: number): {
  vertices: QuickShapePt[];
  rms: number;
} | null {
  // Reorder closed loop starting at the sharpest corner (farthest from centroid) so RDP hits true corners!
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let startIdx = 0;
  let maxDist = -1;
  for (let i = 0; i < pts.length; i += 1) {
    const d = Math.hypot(pts[i]!.x - cx, pts[i]!.y - cy);
    if (d > maxDist) {
      maxDist = d;
      startIdx = i;
    }
  }
  const rotated = [...pts.slice(startIdx), ...pts.slice(0, startIdx), pts[startIdx]!];

  for (const epsFactor of [0.07, 0.1, 0.13, 0.05]) {
    const simp = rdpSimplify(rotated, Math.max(6, diag * epsFactor));
    const verts = simp.slice(0, -1);
    if (verts.length >= 3 && verts.length <= 5) {
      const rms = polygonFitError(pts, verts, true);
      return { vertices: verts, rms };
    }
  }
  return null;
}

/**
 * Classifies and fits a freehand stroke into a Procreate-style QuickShape
 * (Line, Arc, Circle/Ellipse, Triangle/Quad/Rectangle/Square/Pentagon, or Polyline).
 */
export function fitQuickShape(samples: InputSample[]): QuickShapeFitResult | null {
  if (samples.length < 4) return null;
  const pts: QuickShapePt[] = samples.map((s) => ({ x: s.x, y: s.y }));
  const totalLen = strokeArcLength(pts);
  if (totalLen < 24) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const diag = Math.max(1, Math.hypot(maxX - minX, maxY - minY));
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const closeDist = dist(first, last);
  const isClosed = closeDist <= Math.max(26, diag * 0.25) && totalLen >= diag * 2.05;

  if (isClosed) {
    const ell = fitEllipsePca(pts);
    const avgR = (ell.rx + ell.ry) * 0.5;
    const aspect = Math.min(ell.rx, ell.ry) / Math.max(1, Math.max(ell.rx, ell.ry));
    const polyCand = buildClosedPolygonCandidate(pts, diag);

    const circleShape: FittedQuickShape = {
      kind: 'ellipse',
      variant: 'circle',
      cx: ell.cx,
      cy: ell.cy,
      rx: avgR,
      ry: avgR,
      rotation: ell.rotation,
    };
    const ellipseShape: FittedQuickShape = {
      kind: 'ellipse',
      variant: 'ellipse',
      cx: ell.cx,
      cy: ell.cy,
      rx: ell.rx,
      ry: ell.ry,
      rotation: ell.rotation,
    };

    const polyRelErr = polyCand ? polyCand.rms / Math.max(1, avgR) : Infinity;
    // Polygons win when polygon edge RMS clearly beats the smooth ellipse residual.
    const preferPolygon = polyCand !== null && polyRelErr < Math.min(0.11, ell.relErr * 0.82);

    if (preferPolygon && polyCand) {
      const n = polyCand.vertices.length;
      if (n === 3) {
        const triShape: FittedQuickShape = { kind: 'polygon', variant: 'triangle', vertices: polyCand.vertices, closed: true };
        const eqShape: FittedQuickShape = {
          kind: 'polygon',
          variant: 'equilateral',
          vertices: makeRegularPolygon(ell.cx, ell.cy, avgR, 3, Math.atan2(polyCand.vertices[0]!.y - ell.cy, polyCand.vertices[0]!.x - ell.cx)),
          closed: true,
        };
        return {
          shape: triShape,
          variants: [
            { id: 'triangle', label: 'Triangle', shape: triShape },
            { id: 'equilateral', label: 'Equilateral', shape: eqShape },
            { id: 'ellipse', label: 'Ellipse', shape: ellipseShape },
          ],
        };
      }
      if (n === 4) {
        const quadShape: FittedQuickShape = { kind: 'polygon', variant: 'quad', vertices: polyCand.vertices, closed: true };
        // Snap nearly-axis-aligned rectangles cleanly to 0 deg.
        const snappedRot = Math.abs(((ell.rotation % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) < 0.14 ? 0 : ell.rotation;
        const rectShape: FittedQuickShape = {
          kind: 'polygon',
          variant: 'rectangle',
          vertices: makeOrientedRect(ell.cx, ell.cy, ell.rx, ell.ry, snappedRot),
          closed: true,
        };
        const sqShape: FittedQuickShape = {
          kind: 'polygon',
          variant: 'square',
          vertices: makeOrientedRect(ell.cx, ell.cy, avgR, avgR, snappedRot),
          closed: true,
        };
        const rectErr = polygonFitError(pts, rectShape.vertices, true) / Math.max(1, avgR);
        const primary = rectErr < 0.12 ? (aspect > 0.86 ? sqShape : rectShape) : quadShape;
        return {
          shape: primary,
          variants: [
            { id: 'rectangle', label: 'Rectangle', shape: rectShape },
            { id: 'square', label: 'Square', shape: sqShape },
            { id: 'quad', label: 'Quadrilateral', shape: quadShape },
            { id: 'ellipse', label: 'Ellipse', shape: ellipseShape },
          ],
        };
      }
      const pentShape: FittedQuickShape = { kind: 'polygon', variant: 'pentagon', vertices: polyCand.vertices, closed: true };
      return {
        shape: pentShape,
        variants: [
          { id: 'pentagon', label: 'Pentagon', shape: pentShape },
          { id: 'circle', label: 'Circle', shape: circleShape },
          { id: 'ellipse', label: 'Ellipse', shape: ellipseShape },
        ],
      };
    }

    const primary = aspect >= 0.84 ? circleShape : ellipseShape;
    return {
      shape: primary,
      variants: [
        { id: 'circle', label: 'Circle', shape: circleShape },
        { id: 'ellipse', label: 'Ellipse', shape: ellipseShape },
      ],
    };
  }

  // Open stroke: test Line -> Arc -> Polyline.
  const chord = Math.max(1, dist(first, last));
  let lineErrSq = 0;
  let maxLineDev = 0;
  let midPoint = pts[Math.floor(pts.length * 0.5)]!;
  for (const p of pts) {
    const d = pointToSegmentDist(p, first, last);
    lineErrSq += d * d;
    if (d > maxLineDev) {
      maxLineDev = d;
      midPoint = p;
    }
  }
  const lineRms = Math.sqrt(lineErrSq / pts.length);
  const lineShape: FittedQuickShape = { kind: 'line', variant: 'line', p0: { ...first }, p1: { ...last } };

  if (lineRms / chord <= 0.055 && totalLen / chord <= 1.12) {
    const arcControl = {
      x: (first.x + last.x) * 0.5 + (midPoint.x - (first.x + last.x) * 0.5) * 0.5,
      y: (first.y + last.y) * 0.5 + (midPoint.y - (first.y + last.y) * 0.5) * 0.5,
    };
    const arcShape: FittedQuickShape = { kind: 'arc', variant: 'arc', p0: { ...first }, control: arcControl, p1: { ...last } };
    return {
      shape: lineShape,
      variants: [
        { id: 'line', label: 'Line', shape: lineShape },
        { id: 'arc', label: 'Arc', shape: arcShape },
      ],
    };
  }

  const circleFit = fitCircleLeastSquares(pts);
  if (circleFit && circleFit.rms / Math.max(1, circleFit.r) <= 0.1) {
    // Pick exact midpoint along the fitted circle arc closest to the stroke's mid-sample.
    const midSample = pts[Math.floor(pts.length * 0.5)]!;
    const aMid = Math.atan2(midSample.y - circleFit.cy, midSample.x - circleFit.cx);
    const control: QuickShapePt = {
      x: circleFit.cx + Math.cos(aMid) * circleFit.r,
      y: circleFit.cy + Math.sin(aMid) * circleFit.r,
    };
    const arcShape: FittedQuickShape = { kind: 'arc', variant: 'arc', p0: { ...first }, control, p1: { ...last } };
    return {
      shape: arcShape,
      variants: [
        { id: 'arc', label: 'Arc', shape: arcShape },
        { id: 'line', label: 'Line', shape: lineShape },
      ],
    };
  }

  const polySimp = rdpSimplify(pts, Math.max(8, diag * 0.065));
  if (polySimp.length >= 3 && polySimp.length <= 6) {
    const polyShape: FittedQuickShape = {
      kind: 'polygon',
      variant: 'polyline',
      vertices: polySimp,
      closed: false,
    };
    return {
      shape: polyShape,
      variants: [
        { id: 'polyline', label: 'Polyline', shape: polyShape },
        { id: 'line', label: 'Line', shape: lineShape },
      ],
    };
  }

  return {
    shape: lineShape,
    variants: [{ id: 'line', label: 'Line', shape: lineShape }],
  };
}
