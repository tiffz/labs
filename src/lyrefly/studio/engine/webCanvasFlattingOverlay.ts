/**
 * Viewport overlay renderer for Phase 2 frontier flatting features:
 *  - ColorDrop live translucent fill preview
 *  - Scribble-Guided Quick-Flat non-destructive color dashes (and hatched clear dashes)
 *  - Unfilled-Area Sweep Brush preview ribbon
 *  - Deterministic Gap Hunter high-contrast target rings
 */
import type { FlattingOverlaySnapshot } from './webCanvasFlattingOps';
import type { FlattingScribbleStroke } from './flatting/scribbleQuickFlat';

function drawScribbleStroke(
  ctx: CanvasRenderingContext2D,
  stroke: FlattingScribbleStroke,
  invScale: number,
): void {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(stroke.radius * 2, 6 * invScale);
  ctx.beginPath();
  ctx.moveTo(stroke.points[0]!.x, stroke.points[0]!.y);
  for (let i = 1; i < stroke.points.length; i += 1) {
    ctx.lineTo(stroke.points[i]!.x, stroke.points[i]!.y);
  }
  if (stroke.points.length === 1) {
    ctx.lineTo(stroke.points[0]!.x + 0.5, stroke.points[0]!.y + 0.5);
  }

  // White halo outline so dark or bright scribbles stay crisp on any ink line.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = Math.max(stroke.radius * 2 + 3 * invScale, 9 * invScale);
  ctx.stroke();

  if (stroke.color === null) {
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = Math.max(stroke.radius * 1.4, 4 * invScale);
    ctx.setLineDash([5 * invScale, 5 * invScale]);
    ctx.stroke();
  } else {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(stroke.radius * 2, 6 * invScale);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderFlattingOverlays(
  ctx: CanvasRenderingContext2D,
  overlay: FlattingOverlaySnapshot | null | undefined,
  viewportScale: number,
): void {
  if (!overlay) return;
  const inv = 1 / Math.max(0.1, viewportScale);

  // 1. Live ColorDrop fill preview.
  if (overlay.colorDrop?.previewCanvas) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(overlay.colorDrop.previewCanvas, 0, 0);
    ctx.restore();
  }

  // 2. Non-destructive Scribble Quick-Flat dashes.
  for (const stroke of overlay.scribbles) {
    drawScribbleStroke(ctx, stroke, inv);
  }
  if (overlay.activeScribble) {
    drawScribbleStroke(ctx, overlay.activeScribble, inv);
  }

  // 3. Active Unfilled-Area Sweep Brush preview ribbon.
  if (overlay.unfillSweepPoints.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 212, 170, 0.45)';
    ctx.lineWidth = overlay.unfillSweepRadius * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(overlay.unfillSweepPoints[0]!.x, overlay.unfillSweepPoints[0]!.y);
    for (let i = 1; i < overlay.unfillSweepPoints.length; i += 1) {
      ctx.lineTo(overlay.unfillSweepPoints[i]!.x, overlay.unfillSweepPoints[i]!.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4. Deterministic Gap Hunter rings pointing out every missed crevice.
  if (overlay.missedPockets.length > 0) {
    ctx.save();
    for (const pocket of overlay.missedPockets) {
      const r = Math.max(
        10 * inv,
        Math.hypot(pocket.bounds.maxX - pocket.bounds.minX, pocket.bounds.maxY - pocket.bounds.minY) * 0.55 + 4 * inv,
      );
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4 * inv;
      ctx.beginPath();
      ctx.arc(pocket.cx, pocket.cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#e40071';
      ctx.lineWidth = 2 * inv;
      ctx.setLineDash([5 * inv, 3 * inv]);
      ctx.beginPath();
      ctx.arc(pocket.cx, pocket.cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
