/**
 * QuickShape geometric types, live drag-resize/rotate transforms, editable handle
 * algebra, curve evaluation, and brush-texture-preserving arc-length resampling.
 *
 * Pure geometry module — zero DOM dependencies, directly unit-testable.
 */
import type { InputSample } from '../types';

export interface QuickShapePt {
  x: number;
  y: number;
}

export type QuickShapeVariantId =
  | 'line'
  | 'arc'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'equilateral'
  | 'quad'
  | 'rectangle'
  | 'square'
  | 'pentagon'
  | 'polyline';

export type FittedQuickShape =
  | { kind: 'line'; variant: 'line'; p0: QuickShapePt; p1: QuickShapePt }
  | { kind: 'arc'; variant: 'arc'; p0: QuickShapePt; control: QuickShapePt; p1: QuickShapePt }
  | {
      kind: 'ellipse';
      variant: 'circle' | 'ellipse';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      rotation: number;
    }
  | {
      kind: 'polygon';
      variant: 'triangle' | 'equilateral' | 'quad' | 'rectangle' | 'square' | 'pentagon' | 'polyline';
      vertices: QuickShapePt[];
      closed: boolean;
    };

export interface QuickShapeHandle {
  id: string;
  x: number;
  y: number;
  kind: 'vertex' | 'center' | 'axis' | 'control';
}

const SNAP_15_RAD = Math.PI / 12;

export function ptDist(a: QuickShapePt, b: QuickShapePt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function makeRegularPolygon(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotation: number,
): QuickShapePt[] {
  const verts: QuickShapePt[] = [];
  for (let i = 0; i < sides; i += 1) {
    const a = rotation + (i * Math.PI * 2) / sides;
    verts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return verts;
}

/** Applies live drag resize/rotate while the pen stays down after QuickShape snaps. */
export function updateQuickShapeLiveDrag(
  baseShape: FittedQuickShape,
  anchorTip: QuickShapePt,
  currentTip: QuickShapePt,
  lockPerfect: boolean,
): FittedQuickShape {
  if (baseShape.kind === 'line') {
    let dx = currentTip.x - baseShape.p0.x;
    let dy = currentTip.y - baseShape.p0.y;
    if (lockPerfect) {
      const len = Math.hypot(dx, dy);
      const ang = Math.round(Math.atan2(dy, dx) / SNAP_15_RAD) * SNAP_15_RAD;
      dx = Math.cos(ang) * len;
      dy = Math.sin(ang) * len;
    }
    return { ...baseShape, p1: { x: baseShape.p0.x + dx, y: baseShape.p0.y + dy } };
  }

  if (baseShape.kind === 'arc') {
    const baseDx = baseShape.p1.x - baseShape.p0.x;
    const baseDy = baseShape.p1.y - baseShape.p0.y;
    const baseLen = Math.max(1, Math.hypot(baseDx, baseDy));
    const nextDx = currentTip.x - baseShape.p0.x;
    const nextDy = currentTip.y - baseShape.p0.y;
    const nextLen = Math.max(4, Math.hypot(nextDx, nextDy));
    const scale = nextLen / baseLen;
    const dAng = Math.atan2(nextDy, nextDx) - Math.atan2(baseDy, baseDx);
    const cos = Math.cos(dAng);
    const sin = Math.sin(dAng);
    const cx = baseShape.control.x - baseShape.p0.x;
    const cy = baseShape.control.y - baseShape.p0.y;
    return {
      ...baseShape,
      control: {
        x: baseShape.p0.x + (cx * cos - cy * sin) * scale,
        y: baseShape.p0.y + (cx * sin + cy * cos) * scale,
      },
      p1: { x: currentTip.x, y: currentTip.y },
    };
  }

  if (baseShape.kind === 'ellipse') {
    const baseR = Math.max(4, Math.hypot(anchorTip.x - baseShape.cx, anchorTip.y - baseShape.cy));
    const curR = Math.max(4, Math.hypot(currentTip.x - baseShape.cx, currentTip.y - baseShape.cy));
    const scale = curR / baseR;
    const dAng =
      Math.atan2(currentTip.y - baseShape.cy, currentTip.x - baseShape.cx) -
      Math.atan2(anchorTip.y - baseShape.cy, anchorTip.x - baseShape.cx);
    let rot = baseShape.rotation + dAng;
    let rx = Math.max(4, baseShape.rx * scale);
    let ry = Math.max(4, baseShape.ry * scale);
    if (lockPerfect) {
      const avg = (rx + ry) * 0.5;
      rx = avg;
      ry = avg;
      rot = Math.round(rot / SNAP_15_RAD) * SNAP_15_RAD;
    }
    return {
      ...baseShape,
      variant: lockPerfect ? 'circle' : baseShape.variant,
      rx,
      ry,
      rotation: rot,
    };
  }

  // Polygon / Polyline live transform around centroid (closed) or p0 (open).
  const verts = baseShape.vertices;
  let ox = verts[0]!.x;
  let oy = verts[0]!.y;
  if (baseShape.closed) {
    ox = verts.reduce((s, v) => s + v.x, 0) / verts.length;
    oy = verts.reduce((s, v) => s + v.y, 0) / verts.length;
  }
  const baseR = Math.max(4, Math.hypot(anchorTip.x - ox, anchorTip.y - oy));
  const curR = Math.max(4, Math.hypot(currentTip.x - ox, currentTip.y - oy));
  const scale = curR / baseR;
  let dAng = Math.atan2(currentTip.y - oy, currentTip.x - ox) - Math.atan2(anchorTip.y - oy, anchorTip.x - ox);
  if (lockPerfect) dAng = Math.round(dAng / SNAP_15_RAD) * SNAP_15_RAD;
  const cos = Math.cos(dAng);
  const sin = Math.sin(dAng);

  if (lockPerfect && baseShape.closed && verts.length >= 3 && verts.length <= 5) {
    const avgR = (verts.reduce((s, v) => s + Math.hypot(v.x - ox, v.y - oy), 0) / verts.length) * scale;
    const baseAng = Math.atan2(verts[0]!.y - oy, verts[0]!.x - ox) + dAng;
    return {
      ...baseShape,
      variant: verts.length === 4 ? 'square' : verts.length === 3 ? 'equilateral' : baseShape.variant,
      vertices: makeRegularPolygon(ox, oy, avgR, verts.length, baseAng),
    };
  }

  return {
    ...baseShape,
    vertices: verts.map((v) => {
      const vx = v.x - ox;
      const vy = v.y - oy;
      return { x: ox + (vx * cos - vy * sin) * scale, y: oy + (vx * sin + vy * cos) * scale };
    }),
  };
}

/** Returns draggable post-lift Edit Shape handles in canvas coordinates. */
export function getQuickShapeHandles(shape: FittedQuickShape): QuickShapeHandle[] {
  if (shape.kind === 'line') {
    return [
      { id: 'p0', x: shape.p0.x, y: shape.p0.y, kind: 'vertex' },
      { id: 'p1', x: shape.p1.x, y: shape.p1.y, kind: 'vertex' },
    ];
  }
  if (shape.kind === 'arc') {
    return [
      { id: 'p0', x: shape.p0.x, y: shape.p0.y, kind: 'vertex' },
      { id: 'control', x: shape.control.x, y: shape.control.y, kind: 'control' },
      { id: 'p1', x: shape.p1.x, y: shape.p1.y, kind: 'vertex' },
    ];
  }
  if (shape.kind === 'ellipse') {
    const c = Math.cos(shape.rotation);
    const s = Math.sin(shape.rotation);
    return [
      { id: 'center', x: shape.cx, y: shape.cy, kind: 'center' },
      { id: 'axisX', x: shape.cx + shape.rx * c, y: shape.cy + shape.rx * s, kind: 'axis' },
      { id: 'axisY', x: shape.cx - shape.ry * s, y: shape.cy + shape.ry * c, kind: 'axis' },
    ];
  }
  const cx = shape.vertices.reduce((s, v) => s + v.x, 0) / shape.vertices.length;
  const cy = shape.vertices.reduce((s, v) => s + v.y, 0) / shape.vertices.length;
  return [
    { id: 'center', x: cx, y: cy, kind: 'center' },
    ...shape.vertices.map((v, i) => ({ id: `v${i}`, x: v.x, y: v.y, kind: 'vertex' as const })),
  ];
}

/** Updates a shape when the artist drags an Edit Shape handle. */
export function moveQuickShapeHandle(
  shape: FittedQuickShape,
  handleId: string,
  pt: QuickShapePt,
  lockPerfect = false,
): FittedQuickShape {
  if (shape.kind === 'line') {
    if (handleId === 'p0') return { ...shape, p0: { ...pt } };
    if (handleId === 'p1') return updateQuickShapeLiveDrag(shape, shape.p1, pt, lockPerfect);
    return shape;
  }
  if (shape.kind === 'arc') {
    if (handleId === 'p0') return { ...shape, p0: { ...pt } };
    if (handleId === 'control') return { ...shape, control: { ...pt } };
    if (handleId === 'p1') return { ...shape, p1: { ...pt } };
    return shape;
  }
  if (shape.kind === 'ellipse') {
    if (handleId === 'center') return { ...shape, cx: pt.x, cy: pt.y };
    if (handleId === 'axisX') {
      const rx = Math.max(4, Math.hypot(pt.x - shape.cx, pt.y - shape.cy));
      const rot = Math.atan2(pt.y - shape.cy, pt.x - shape.cx);
      return {
        ...shape,
        rx,
        ry: shape.variant === 'circle' || lockPerfect ? rx : shape.ry,
        rotation: lockPerfect ? Math.round(rot / SNAP_15_RAD) * SNAP_15_RAD : rot,
      };
    }
    if (handleId === 'axisY') {
      const ry = Math.max(4, Math.hypot(pt.x - shape.cx, pt.y - shape.cy));
      return {
        ...shape,
        variant: lockPerfect ? 'circle' : 'ellipse',
        rx: shape.variant === 'circle' || lockPerfect ? ry : shape.rx,
        ry,
      };
    }
    return shape;
  }

  if (handleId === 'center') {
    const cx = shape.vertices.reduce((s, v) => s + v.x, 0) / shape.vertices.length;
    const cy = shape.vertices.reduce((s, v) => s + v.y, 0) / shape.vertices.length;
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    return { ...shape, vertices: shape.vertices.map((v) => ({ x: v.x + dx, y: v.y + dy })) };
  }
  if (handleId.startsWith('v')) {
    const idx = Number(handleId.slice(1));
    if (Number.isInteger(idx) && idx >= 0 && idx < shape.vertices.length) {
      const next = shape.vertices.map((v, i) => (i === idx ? { ...pt } : v));
      return { ...shape, vertices: next };
    }
  }
  return shape;
}

/** Evaluates dense canvas polyline points along any FittedQuickShape (for brush replay & overlay). */
export function evaluateQuickShapeCurve(shape: FittedQuickShape, spacingPx = 2.5): QuickShapePt[] {
  const step = Math.max(1.5, spacingPx);
  if (shape.kind === 'line') {
    const len = ptDist(shape.p0, shape.p1);
    const n = Math.max(2, Math.ceil(len / step));
    const pts: QuickShapePt[] = [];
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      pts.push({
        x: shape.p0.x + (shape.p1.x - shape.p0.x) * t,
        y: shape.p0.y + (shape.p1.y - shape.p0.y) * t,
      });
    }
    return pts;
  }

  if (shape.kind === 'arc') {
    const bx = 2 * shape.control.x - 0.5 * (shape.p0.x + shape.p1.x);
    const by = 2 * shape.control.y - 0.5 * (shape.p0.y + shape.p1.y);
    const approxLen = ptDist(shape.p0, shape.control) + ptDist(shape.control, shape.p1);
    const n = Math.max(8, Math.ceil(approxLen / step));
    const pts: QuickShapePt[] = [];
    for (let i = 0; i <= n; i += 1) {
      const t = i / n;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * shape.p0.x + 2 * mt * t * bx + t * t * shape.p1.x,
        y: mt * mt * shape.p0.y + 2 * mt * t * by + t * t * shape.p1.y,
      });
    }
    return pts;
  }

  if (shape.kind === 'ellipse') {
    const a = shape.rx;
    const b = shape.ry;
    const perim = Math.PI * (3 * (a + b) - Math.sqrt(Math.max(1, (3 * a + b) * (a + 3 * b))));
    const n = Math.max(24, Math.ceil(perim / step));
    const cosR = Math.cos(shape.rotation);
    const sinR = Math.sin(shape.rotation);
    const pts: QuickShapePt[] = [];
    for (let i = 0; i <= n; i += 1) {
      const theta = (i / n) * Math.PI * 2;
      const lx = Math.cos(theta) * a;
      const ly = Math.sin(theta) * b;
      pts.push({
        x: shape.cx + lx * cosR - ly * sinR,
        y: shape.cy + lx * sinR + ly * cosR,
      });
    }
    return pts;
  }

  const verts = shape.vertices;
  if (verts.length < 2) return verts.slice();
  const segCount = shape.closed ? verts.length : verts.length - 1;
  const pts: QuickShapePt[] = [];
  for (let s = 0; s < segCount; s += 1) {
    const a = verts[s]!;
    const b = verts[(s + 1) % verts.length]!;
    const len = ptDist(a, b);
    const n = Math.max(2, Math.ceil(len / step));
    for (let i = s === 0 ? 0 : 1; i <= n; i += 1) {
      const t = i / n;
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return pts;
}

/**
 * Projects the artist's original pressure, tilt, azimuth, and twist envelope (`u ∈ [0, 1]`)
 * onto a fitted QuickShape so the snapped line/circle/polygon replays through the live brush
 * engine with 100% of its Pentel bristle taper, dry brush, paper tooth, and stamp texture.
 */
export function resampleQuickShapeToSamples(
  shape: FittedQuickShape,
  originalSamples: InputSample[],
  spacingPx = 2.5,
): InputSample[] {
  const curve = evaluateQuickShapeCurve(shape, spacingPx);
  if (curve.length === 0) return [];
  const src = originalSamples.length > 0 ? originalSamples : [];
  if (src.length === 0) {
    return curve.map((p, i) => ({
      x: p.x,
      y: p.y,
      pressure: 0.55,
      tiltX: 0,
      tiltY: 0,
      altitude: Math.PI / 2,
      azimuth: 0,
      twist: 0,
      timestamp: i * 8,
      pointerType: 'pen',
    }));
  }

  const srcCum = new Float64Array(src.length);
  let srcTotal = 0;
  for (let i = 1; i < src.length; i += 1) {
    srcTotal += Math.hypot(src[i]!.x - src[i - 1]!.x, src[i]!.y - src[i - 1]!.y);
    srcCum[i] = srcTotal;
  }
  const srcU = new Float64Array(src.length);
  for (let i = 0; i < src.length; i += 1) {
    srcU[i] = srcTotal > 1e-4 ? srcCum[i]! / srcTotal : i / Math.max(1, src.length - 1);
  }

  const dstCum = new Float64Array(curve.length);
  let dstTotal = 0;
  for (let i = 1; i < curve.length; i += 1) {
    dstTotal += ptDist(curve[i - 1]!, curve[i]!);
    dstCum[i] = dstTotal;
  }

  const startTs = src[0]!.timestamp;
  const durationMs = Math.max(60, Math.min(900, dstTotal * 1.4));
  const pointerType = src[0]!.pointerType;

  let cursor = 0;
  return curve.map((p, i) => {
    const u = dstTotal > 1e-4 ? dstCum[i]! / dstTotal : i / Math.max(1, curve.length - 1);
    while (cursor + 1 < src.length && srcU[cursor + 1]! < u) cursor += 1;
    const a = src[cursor]!;
    const b = src[Math.min(src.length - 1, cursor + 1)]!;
    const u0 = srcU[cursor]!;
    const u1 = srcU[Math.min(src.length - 1, cursor + 1)]!;
    const t = u1 > u0 + 1e-6 ? Math.max(0, Math.min(1, (u - u0) / (u1 - u0))) : 0;

    return {
      x: p.x,
      y: p.y,
      pressure: a.pressure + (b.pressure - a.pressure) * t,
      tiltX: a.tiltX + (b.tiltX - a.tiltX) * t,
      tiltY: a.tiltY + (b.tiltY - a.tiltY) * t,
      altitude: a.altitude + (b.altitude - a.altitude) * t,
      azimuth: a.azimuth + (b.azimuth - a.azimuth) * t,
      twist: a.twist + (b.twist - a.twist) * t,
      timestamp: startTs + u * durationMs,
      pointerType,
    };
  });
}
