/**
 * Vector comic panels + live speech bubbles / captions / SFX renderer.
 *
 * Reuses `speechBubblePathForLayout` from `src/shared/comic/` so every speech
 * balloon gets continuous seamless outlines + crisp tails on both screen and export.
 */
import { speechBubblePathForLayout } from '../../../shared/comic/speechBubblePath';
import type { ComicPanelFrame, ComicSpeechBubble } from '../types';

export interface PanelGridPreset {
  id: string;
  label: string;
  rows: number[];
}

export const PANEL_GRID_PRESETS: PanelGridPreset[] = [
  { id: 'grid-4', label: '2×2 (4 panels)', rows: [2, 2] },
  { id: 'grid-6', label: '2×3 (6 panels)', rows: [2, 2, 2] },
  { id: 'grid-3-tier', label: '3 horizontal tiers', rows: [1, 1, 1] },
  { id: 'grid-comic-5', label: '1 + 2 + 2 (5 panels)', rows: [1, 2, 2] },
  { id: 'grid-splash', label: 'Full bleed splash', rows: [1] },
  { id: 'grid-4-strip', label: '4-panel strip', rows: [1, 1, 1, 1] },
];

/** Builds crisp panel rectangles inside the live margin box using Brand Kit gutters. */
export function buildPanelGridFrames(
  canvasWidth: number,
  canvasHeight: number,
  rows: readonly number[],
  opts: { gutterPx: number; borderWidth: number; marginRatio?: number; borderColor?: string },
): ComicPanelFrame[] {
  const marginX = Math.round(canvasWidth * (opts.marginRatio ?? 0.065));
  const marginY = Math.round(canvasHeight * (opts.marginRatio ?? 0.055));
  const innerW = Math.max(40, canvasWidth - marginX * 2);
  const innerH = Math.max(40, canvasHeight - marginY * 2);
  const gutter = Math.max(4, opts.gutterPx);
  const rowCount = Math.max(1, rows.length);
  const rowH = (innerH - gutter * (rowCount - 1)) / rowCount;
  const frames: ComicPanelFrame[] = [];

  for (let r = 0; r < rowCount; r += 1) {
    const cols = Math.max(1, rows[r] ?? 1);
    const colW = (innerW - gutter * (cols - 1)) / cols;
    const y = marginY + r * (rowH + gutter);
    for (let c = 0; c < cols; c += 1) {
      const x = marginX + c * (colW + gutter);
      frames.push({
        id: `panel-${r + 1}-${c + 1}-${crypto.randomUUID().slice(0, 6)}`,
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(colW),
        height: Math.round(rowH),
        borderWidth: opts.borderWidth,
        borderColor: opts.borderColor ?? '#171717',
      });
    }
  }
  return frames;
}

/** Splits any panel hit by a horizontal or vertical cut line into two panels separated by a gutter. */
export function slicePanelsWithLine(
  panels: readonly ComicPanelFrame[],
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  gutterPx: number,
): ComicPanelFrame[] {
  const horizontal = Math.abs(p1.x - p0.x) >= Math.abs(p1.y - p0.y);
  const cutY = (p0.y + p1.y) * 0.5;
  const cutX = (p0.x + p1.x) * 0.5;
  const minLineX = Math.min(p0.x, p1.x);
  const maxLineX = Math.max(p0.x, p1.x);
  const minLineY = Math.min(p0.y, p1.y);
  const maxLineY = Math.max(p0.y, p1.y);
  const halfGutter = gutterPx * 0.5;
  const minSize = 48;

  const next: ComicPanelFrame[] = [];
  for (const panel of panels) {
    if (horizontal) {
      const crossesY = cutY > panel.y + minSize && cutY < panel.y + panel.height - minSize;
      const overlapsX = maxLineX > panel.x + 12 && minLineX < panel.x + panel.width - 12;
      if (crossesY && overlapsX) {
        const topH = Math.round(cutY - halfGutter - panel.y);
        const botY = Math.round(cutY + halfGutter);
        const botH = Math.round(panel.y + panel.height - botY);
        if (topH >= minSize && botH >= minSize) {
          next.push(
            { ...panel, id: `panel-${crypto.randomUUID().slice(0, 8)}`, height: topH },
            { ...panel, id: `panel-${crypto.randomUUID().slice(0, 8)}`, y: botY, height: botH },
          );
          continue;
        }
      }
    } else {
      const crossesX = cutX > panel.x + minSize && cutX < panel.x + panel.width - minSize;
      const overlapsY = maxLineY > panel.y + 12 && minLineY < panel.y + panel.height - 12;
      if (crossesX && overlapsY) {
        const leftW = Math.round(cutX - halfGutter - panel.x);
        const rightX = Math.round(cutX + halfGutter);
        const rightW = Math.round(panel.x + panel.width - rightX);
        if (leftW >= minSize && rightW >= minSize) {
          next.push(
            { ...panel, id: `panel-${crypto.randomUUID().slice(0, 8)}`, width: leftW },
            { ...panel, id: `panel-${crypto.randomUUID().slice(0, 8)}`, x: rightX, width: rightW },
          );
          continue;
        }
      }
    }
    next.push(panel);
  }
  return next;
}

/** Applies panel frames as a crisp vector clipping region on a 2D context. */
export function applyPanelsClipPath(ctx: CanvasRenderingContext2D, panels: readonly ComicPanelFrame[]): void {
  if (panels.length === 0) return;
  ctx.beginPath();
  for (const panel of panels) {
    if (panel.polygon && panel.polygon.length >= 3) {
      ctx.moveTo(panel.polygon[0]!.x, panel.polygon[0]!.y);
      for (let i = 1; i < panel.polygon.length; i += 1) {
        ctx.lineTo(panel.polygon[i]!.x, panel.polygon[i]!.y);
      }
      ctx.closePath();
    } else {
      ctx.rect(panel.x, panel.y, panel.width, panel.height);
    }
  }
  ctx.clip();
}

/** Draws panel borders onto a canvas context. */
export function renderPanelFrames(
  ctx: CanvasRenderingContext2D,
  panels: readonly ComicPanelFrame[],
  selectedPanelId: string | null = null,
): void {
  for (const panel of panels) {
    ctx.save();
    ctx.strokeStyle = panel.id === selectedPanelId ? '#e40071' : panel.borderColor;
    ctx.lineWidth = Math.max(1, panel.borderWidth);
    ctx.lineJoin = 'miter';
    if (panel.polygon && panel.polygon.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(panel.polygon[0]!.x, panel.polygon[0]!.y);
      for (let i = 1; i < panel.polygon.length; i += 1) {
        ctx.lineTo(panel.polygon[i]!.x, panel.polygon[i]!.y);
      }
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);
    }
    ctx.restore();
  }
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0]!;
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i]!;
      }
    }
    lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

/** Renders live vector speech bubbles, thought clouds, captions, and SFX onto a canvas. */
export function renderSpeechBubbles(
  ctx: CanvasRenderingContext2D,
  bubbles: readonly ComicSpeechBubble[],
  selectedBubbleId: string | null = null,
): void {
  for (const b of bubbles) {
    const isSelected = b.id === selectedBubbleId;
    ctx.save();
    const fontWeight = b.kind === 'sfx' ? '800' : '600';
    ctx.font = `${fontWeight} ${b.fontSize}px ${b.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const padX = Math.max(18, b.fontSize * 0.85);
    const padY = Math.max(14, b.fontSize * 0.65);
    const lines = wrapTextLines(ctx, b.text, Math.max(60, b.width - padX * 2));
    const lineHeight = b.fontSize * 1.24;
    const minNeededH = lines.length * lineHeight + padY * 2;
    const halfW = Math.max(44, b.width * 0.5);
    const halfH = Math.max(28, Math.max(b.height, minNeededH) * 0.5);

    if (b.kind === 'sfx') {
      ctx.lineWidth = Math.max(3, b.strokeWidth * 1.6);
      ctx.strokeStyle = b.fillColor;
      ctx.fillStyle = b.textColor;
      ctx.lineJoin = 'round';
      const startY = b.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => {
        const ly = startY + idx * lineHeight;
        ctx.strokeText(line, b.x, ly);
        ctx.fillText(line, b.x, ly);
      });
    } else if (b.kind === 'caption') {
      ctx.fillStyle = b.fillColor;
      ctx.strokeStyle = isSelected ? '#e40071' : b.strokeColor;
      ctx.lineWidth = Math.max(2, b.strokeWidth);
      ctx.fillRect(b.x - halfW, b.y - halfH, halfW * 2, halfH * 2);
      ctx.strokeRect(b.x - halfW, b.y - halfH, halfW * 2, halfH * 2);
      ctx.fillStyle = b.textColor;
      const startY = b.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => ctx.fillText(line, b.x, startY + idx * lineHeight));
    } else {
      const tx = b.tailX ?? b.x;
      const ty = b.tailY ?? b.y + halfH + 34;
      const { body } = speechBubblePathForLayout(b.x, b.y, halfW, halfH, tx, ty, 'roundRect');
      ctx.fillStyle = b.fillColor;
      ctx.strokeStyle = isSelected ? '#e40071' : b.strokeColor;
      ctx.lineWidth = Math.max(2, b.strokeWidth);
      if (b.kind === 'whisper') ctx.setLineDash([8, 6]);
      if (typeof Path2D !== 'undefined') {
        const path = new Path2D(body);
        ctx.fill(path);
        ctx.stroke(path);
      } else {
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, halfW, halfH, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = b.textColor;
      const startY = b.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => ctx.fillText(line, b.x, startY + idx * lineHeight));

      // Draw draggable tail handle when selected.
      if (isSelected) {
        ctx.fillStyle = '#e40071';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    if (isSelected) {
      ctx.strokeStyle = '#e40071';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(b.x - halfW - 4, b.y - halfH - 4, halfW * 2 + 8, halfH * 2 + 8);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}

export type BubbleHitResult =
  | { kind: 'tail'; bubble: ComicSpeechBubble }
  | { kind: 'body'; bubble: ComicSpeechBubble }
  | null;

/** Hit-tests speech bubble tail handles and bodies (topmost bubble wins). */
export function hitTestSpeechBubbles(
  bubbles: readonly ComicSpeechBubble[],
  canvasX: number,
  canvasY: number,
): BubbleHitResult {
  for (let i = bubbles.length - 1; i >= 0; i -= 1) {
    const b = bubbles[i]!;
    if (b.tailX != null && b.tailY != null && Math.hypot(canvasX - b.tailX, canvasY - b.tailY) <= 18) {
      return { kind: 'tail', bubble: b };
    }
    const halfW = Math.max(44, b.width * 0.5);
    const halfH = Math.max(28, b.height * 0.5);
    if (Math.abs(canvasX - b.x) <= halfW && Math.abs(canvasY - b.y) <= halfH) {
      return { kind: 'body', bubble: b };
    }
  }
  return null;
}
