/**
 * Viewport-space canvas overlays (spread spine, eyedropper loupe, bleed guides,
 * and live pen/eraser brush-size hover cursor ring) extracted from `webCanvasCompositor.ts`.
 */
import type { BleedGuideGeometry } from './canvasEnginePort';

export interface EyedropperLoupeOverlay {
  x: number;
  y: number;
  sampledHex: string;
  previousHex: string;
}

export interface BrushCursorOverlay {
  x: number;
  y: number;
  radius: number;
  eraser?: boolean;
}

export function drawBrushHoverRing(
  ctx: CanvasRenderingContext2D,
  cursor: BrushCursorOverlay,
  scale: number,
): void {
  const inv = 1 / Math.max(0.15, scale);
  const r = Math.max(2 * inv, cursor.radius);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cursor.x, cursor.y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 2.4 * inv;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cursor.x, cursor.y, r, 0, Math.PI * 2);
  ctx.strokeStyle = cursor.eraser ? 'rgba(228, 0, 113, 0.85)' : 'rgba(23, 23, 23, 0.88)';
  ctx.lineWidth = 1.15 * inv;
  if (cursor.eraser) ctx.setLineDash([4 * inv, 3 * inv]);
  ctx.stroke();
  ctx.restore();
}

export function drawSpreadSpineGuide(ctx: CanvasRenderingContext2D, w: number, h: number, scale: number): void {
  const inv = 1 / Math.max(0.15, scale);
  ctx.save();
  ctx.strokeStyle = 'rgba(23, 23, 23, 0.28)';
  ctx.lineWidth = 1.25 * inv;
  ctx.setLineDash([7 * inv, 6 * inv]);
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.lineTo(w * 0.5, h);
  ctx.stroke();
  ctx.restore();
}

export function drawEyedropperLoupe(
  ctx: CanvasRenderingContext2D,
  loupe: EyedropperLoupeOverlay,
  scale: number,
): void {
  const inv = 1 / Math.max(0.15, scale);
  const r = 34 * inv;
  const cx = loupe.x;
  const cy = loupe.y - 54 * inv;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#171717';
  ctx.lineWidth = 1.5 * inv;
  ctx.beginPath();
  ctx.arc(loupe.x, loupe.y, 4 * inv, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 10 * inv;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, 0, false);
  ctx.closePath();
  ctx.fillStyle = loupe.sampledHex;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI, false);
  ctx.closePath();
  ctx.fillStyle = loupe.previousHex;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.5 * inv;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(23,23,23,0.45)';
  ctx.lineWidth = 1 * inv;
  ctx.stroke();
  ctx.restore();
}

export function drawBleedGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  docIsSpread: boolean,
  guides: BleedGuideGeometry,
  scale: number,
): void {
  const bx = w * guides.bleedX;
  const by = h * guides.bleedY;
  const sx = w * guides.safeX;
  const sy = h * guides.safeY;
  const inv = 1 / scale;

  ctx.save();
  ctx.fillStyle = 'rgba(228, 0, 113, 0.08)';
  ctx.fillRect(0, 0, w, by);
  ctx.fillRect(0, h - by, w, by);
  ctx.fillRect(0, by, bx, h - by * 2);
  ctx.fillRect(w - bx, by, bx, h - by * 2);

  ctx.strokeStyle = 'rgba(22, 163, 74, 0.85)';
  ctx.lineWidth = 1.5 * inv;
  ctx.setLineDash([6 * inv, 4 * inv]);
  ctx.strokeRect(bx, by, w - bx * 2, h - by * 2);

  ctx.strokeStyle = 'rgba(37, 99, 235, 0.78)';
  ctx.setLineDash([3 * inv, 4 * inv]);
  ctx.strokeRect(sx, sy, w - sx * 2, h - sy * 2);

  if (guides.isSpread || docIsSpread) {
    ctx.strokeStyle = 'rgba(228, 0, 113, 0.85)';
    ctx.setLineDash([8 * inv, 5 * inv]);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();
  }
  ctx.restore();
}
