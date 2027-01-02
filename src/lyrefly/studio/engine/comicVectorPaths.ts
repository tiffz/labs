/**
 * Vector path builders for organic hand-drawn comic panel borders,
 * rectangular speech bubbles with unified V-tails, and floating text leader lines.
 */
import type { ComicPanelFrame } from '../types';

function hashEdgeNoise(seed: number, step: number): number {
  let n = Math.imul(seed ^ Math.imul(step, 374761393), 1274126177);
  n ^= n >>> 16;
  return ((n >>> 0) / 4294967295) * 2 - 1;
}

function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function traceOrganicEdge(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  amp: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 6) {
    ctx.lineTo(x1, y1);
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  const segs = Math.max(3, Math.min(48, Math.round(len / 34)));
  let px = x0;
  let py = y0;
  for (let i = 1; i <= segs; i += 1) {
    const t = i / segs;
    const taper = Math.sin(t * Math.PI);
    const jitter = i === segs ? 0 : hashEdgeNoise(seed, i) * amp * (0.35 + 0.65 * taper);
    const tx = x0 + dx * t + nx * jitter;
    const ty = y0 + dy * t + ny * jitter;
    const cx = (px + tx) * 0.5 + nx * hashEdgeNoise(seed + 97, i) * amp * 0.35 * taper;
    const cy = (py + ty) * 0.5 + ny * hashEdgeNoise(seed + 97, i) * amp * 0.35 * taper;
    ctx.quadraticCurveTo(cx, cy, tx, ty);
    px = tx;
    py = ty;
  }
}

/** Draws a subtly textured hand-inked comic panel frame along a rect or polygon. */
export function drawOrganicPanelBorder(ctx: CanvasRenderingContext2D, panel: ComicPanelFrame): void {
  const pts: Array<{ x: number; y: number }> =
    panel.polygon && panel.polygon.length >= 3
      ? panel.polygon
      : [
          { x: panel.x, y: panel.y },
          { x: panel.x + panel.width, y: panel.y },
          { x: panel.x + panel.width, y: panel.y + panel.height },
          { x: panel.x, y: panel.y + panel.height },
        ];
  if (pts.length < 3) return;
  const baseSeed = seedFromId(panel.id);
  const amp = Math.max(1.1, Math.min(2.6, panel.borderWidth * 0.32));

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    traceOrganicEdge(ctx, a.x, a.y, b.x, b.y, baseSeed + i * 1013, amp);
  }
  ctx.closePath();
  ctx.stroke();
}

/**
 * Builds a single continuous SVG path for a rectangular comic speech box + crisp V-tail,
 * leaving an open notch on the nearest side so the border never crosses the tail base.
 */
export function buildUnifiedRectSpeechPath(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tailX: number,
  tailY: number,
): string {
  const left = cx - halfW;
  const right = cx + halfW;
  const top = cy - halfH;
  const bottom = cy + halfH;
  const dx = tailX - cx;
  const dy = tailY - cy;
  const inside = Math.abs(dx) <= halfW * 1.04 && Math.abs(dy) <= halfH * 1.04;
  if (inside) {
    return `M ${left.toFixed(1)} ${top.toFixed(1)} L ${right.toFixed(1)} ${top.toFixed(1)} L ${right.toFixed(1)} ${bottom.toFixed(1)} L ${left.toFixed(1)} ${bottom.toFixed(1)} Z`;
  }

  const notch = Math.max(12, Math.min(24, Math.min(halfW, halfH) * 0.28));
  const normX = Math.abs(dx) / Math.max(1, halfW);
  const normY = Math.abs(dy) / Math.max(1, halfH);

  if (normY >= normX) {
    if (dy > 0) {
      // Bottom edge tail
      const ax = Math.max(left + notch + 6, Math.min(right - notch - 6, tailX));
      return [
        `M ${left.toFixed(1)} ${top.toFixed(1)}`,
        `L ${right.toFixed(1)} ${top.toFixed(1)}`,
        `L ${right.toFixed(1)} ${bottom.toFixed(1)}`,
        `L ${(ax + notch).toFixed(1)} ${bottom.toFixed(1)}`,
        `L ${tailX.toFixed(1)} ${tailY.toFixed(1)}`,
        `L ${(ax - notch).toFixed(1)} ${bottom.toFixed(1)}`,
        `L ${left.toFixed(1)} ${bottom.toFixed(1)} Z`,
      ].join(' ');
    }
    // Top edge tail
    const ax = Math.max(left + notch + 6, Math.min(right - notch - 6, tailX));
    return [
      `M ${left.toFixed(1)} ${top.toFixed(1)}`,
      `L ${(ax - notch).toFixed(1)} ${top.toFixed(1)}`,
      `L ${tailX.toFixed(1)} ${tailY.toFixed(1)}`,
      `L ${(ax + notch).toFixed(1)} ${top.toFixed(1)}`,
      `L ${right.toFixed(1)} ${top.toFixed(1)}`,
      `L ${right.toFixed(1)} ${bottom.toFixed(1)}`,
      `L ${left.toFixed(1)} ${bottom.toFixed(1)} Z`,
    ].join(' ');
  }

  if (dx > 0) {
    // Right edge tail
    const ay = Math.max(top + notch + 6, Math.min(bottom - notch - 6, tailY));
    return [
      `M ${left.toFixed(1)} ${top.toFixed(1)}`,
      `L ${right.toFixed(1)} ${top.toFixed(1)}`,
      `L ${right.toFixed(1)} ${(ay - notch).toFixed(1)}`,
      `L ${tailX.toFixed(1)} ${tailY.toFixed(1)}`,
      `L ${right.toFixed(1)} ${(ay + notch).toFixed(1)}`,
      `L ${right.toFixed(1)} ${bottom.toFixed(1)}`,
      `L ${left.toFixed(1)} ${bottom.toFixed(1)} Z`,
    ].join(' ');
  }
  // Left edge tail
  const ay = Math.max(top + notch + 6, Math.min(bottom - notch - 6, tailY));
  return [
    `M ${left.toFixed(1)} ${top.toFixed(1)}`,
    `L ${right.toFixed(1)} ${top.toFixed(1)}`,
    `L ${right.toFixed(1)} ${bottom.toFixed(1)}`,
    `L ${left.toFixed(1)} ${bottom.toFixed(1)}`,
    `L ${left.toFixed(1)} ${(ay + notch).toFixed(1)}`,
    `L ${tailX.toFixed(1)} ${tailY.toFixed(1)}`,
    `L ${left.toFixed(1)} ${(ay - notch).toFixed(1)} Z`,
  ].join(' ');
}

/** Draws a delicate curved speaker leader line for floating borderless dialogue. */
export function drawFloatingTailLeader(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tailX: number,
  tailY: number,
): void {
  const dx = tailX - cx;
  const dy = tailY - cy;
  const norm = Math.hypot(dx / Math.max(1, halfW), dy / Math.max(1, halfH));
  if (norm <= 1.15) return;
  const sx = cx + (dx / norm) * 1.06;
  const sy = cy + (dy / norm) * 1.06;
  const ldx = tailX - sx;
  const ldy = tailY - sy;
  const len = Math.max(1, Math.hypot(ldx, ldy));
  const bend = Math.min(18, len * 0.22);
  const cpx = (sx + tailX) * 0.5 + (-ldy / len) * bend;
  const cpy = (sy + tailY) * 0.5 + (ldx / len) * bend;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(cpx, cpy, tailX, tailY);
  ctx.stroke();
}

/**
 * Builds a single continuous SVG path for an oval comic speech balloon + curved tail.
 * Always walks the long (~330-degree) arc around the ellipse so the enclosing oval never collapses.
 */
export function buildUnifiedEllipseSpeechPath(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tailX: number,
  tailY: number,
): string {
  const dx = tailX - cx;
  const dy = tailY - cy;
  const normDist = Math.hypot(dx / Math.max(1, halfW), dy / Math.max(1, halfH));
  const steps = 48;
  if (normDist <= 1.06) {
    let closed = '';
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const x = cx + halfW * Math.cos(a);
      const y = cy + halfH * Math.sin(a);
      closed += `${i === 0 ? 'M' : ' L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return `${closed} Z`;
  }
  const tailAngle = Math.atan2(dy / Math.max(1, halfH), dx / Math.max(1, halfW));
  const halfGap = Math.max(0.12, Math.min(0.24, 18 / Math.max(halfW, halfH)));
  const startA = tailAngle + halfGap;
  const sweep = Math.PI * 2 - halfGap * 2;
  const p0x = cx + halfW * Math.cos(startA);
  const p0y = cy + halfH * Math.sin(startA);
  let path = `M ${p0x.toFixed(1)} ${p0y.toFixed(1)}`;
  for (let i = 1; i <= steps; i += 1) {
    const a = startA + (sweep * i) / steps;
    const x = cx + halfW * Math.cos(a);
    const y = cy + halfH * Math.sin(a);
    path += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  const endA = startA + sweep;
  const p1x = cx + halfW * Math.cos(endA);
  const p1y = cy + halfH * Math.sin(endA);
  const midX = (p0x + p1x) * 0.5;
  const midY = (p0y + p1y) * 0.5;
  const tdx = tailX - midX;
  const tdy = tailY - midY;
  const tLen = Math.max(1, Math.hypot(tdx, tdy));
  const bend = Math.min(12, tLen * 0.14);
  const perpX = (-tdy / tLen) * bend;
  const perpY = (tdx / tLen) * bend;
  const c1x = (p1x + tailX) * 0.5 + perpX;
  const c1y = (p1y + tailY) * 0.5 + perpY;
  const c2x = (p0x + tailX) * 0.5 + perpX * 0.7;
  const c2y = (p0y + tailY) * 0.5 + perpY * 0.7;
  return `${path} Q ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${tailX.toFixed(1)} ${tailY.toFixed(1)} Q ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p0x.toFixed(1)} ${p0y.toFixed(1)} Z`;
}

export function drawThoughtCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tailX: number,
  tailY: number,
  skipFill = false,
): void {
  const puffs = 12;
  ctx.beginPath();
  for (let i = 0; i < puffs; i += 1) {
    const a0 = (i / puffs) * Math.PI * 2;
    const a1 = ((i + 1) / puffs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const x0 = cx + halfW * 0.94 * Math.cos(a0);
    const y0 = cy + halfH * 0.94 * Math.sin(a0);
    const x1 = cx + halfW * 0.94 * Math.cos(a1);
    const y1 = cy + halfH * 0.94 * Math.sin(a1);
    const cpx = cx + halfW * 1.18 * Math.cos(am);
    const cpy = cy + halfH * 1.18 * Math.sin(am);
    if (i === 0) ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cpx, cpy, x1, y1);
  }
  ctx.closePath();
  if (!skipFill) ctx.fill();
  ctx.stroke();

  const dx = tailX - cx;
  const dy = tailY - cy;
  const norm = Math.hypot(dx / Math.max(1, halfW), dy / Math.max(1, halfH));
  if (norm > 1.05) {
    const edgeX = cx + dx / norm;
    const edgeY = cy + dy / norm;
    const baseR = Math.max(5, Math.min(13, Math.min(halfW, halfH) * 0.16));
    const dots = [
      { t: 0.28, r: baseR },
      { t: 0.64, r: baseR * 0.72 },
      { t: 0.96, r: baseR * 0.48 },
    ];
    for (const d of dots) {
      ctx.beginPath();
      ctx.arc(edgeX + (tailX - edgeX) * d.t, edgeY + (tailY - edgeY) * d.t, d.r, 0, Math.PI * 2);
      if (!skipFill) ctx.fill();
      ctx.stroke();
    }
  }
}
