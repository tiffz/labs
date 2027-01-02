/**
 * Vector comic panels + live speech bubbles / thought clouds / captions / SFX renderer.
 */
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

/**
 * Resizes interior panel gutters in place from each adjacent pair's shared seam midpoint,
 * preserving outer page margins and custom panel cuts across reloads and page switches.
 */
export function adjustPanelGutterInPlace(
  panels: readonly ComicPanelFrame[],
  nextGutterPx: number,
  nextBorderWidth?: number,
): ComicPanelFrame[] {
  if (panels.length === 0) return [];
  const gutter = Math.max(4, Math.round(nextGutterPx));
  const halfGutter = gutter * 0.5;
  const maxSeamGap = 80;
  const minPanelSize = 36;

  return panels.map((panel, idx) => {
    const borderWidth = nextBorderWidth ?? panel.borderWidth;
    if (panel.polygon && panel.polygon.length >= 3) {
      return { ...panel, borderWidth };
    }
    let left = panel.x;
    let right = panel.x + panel.width;
    let top = panel.y;
    let bottom = panel.y + panel.height;

    let nearestRightGap = Number.POSITIVE_INFINITY;
    let rightSeamMid: number | null = null;
    let nearestLeftGap = Number.POSITIVE_INFINITY;
    let leftSeamMid: number | null = null;
    let nearestBottomGap = Number.POSITIVE_INFINITY;
    let bottomSeamMid: number | null = null;
    let nearestTopGap = Number.POSITIVE_INFINITY;
    let topSeamMid: number | null = null;

    for (let j = 0; j < panels.length; j += 1) {
      if (j === idx) continue;
      const other = panels[j]!;
      if (other.polygon && other.polygon.length >= 3) continue;
      const oRight = other.x + other.width;
      const oBottom = other.y + other.height;

      const overlapY = Math.min(bottom, oBottom) - Math.max(top, other.y);
      if (overlapY > 8) {
        const gapR = other.x - right;
        if (gapR >= 0 && gapR <= maxSeamGap && gapR < nearestRightGap) {
          nearestRightGap = gapR;
          rightSeamMid = (right + other.x) * 0.5;
        }
        const gapL = left - oRight;
        if (gapL >= 0 && gapL <= maxSeamGap && gapL < nearestLeftGap) {
          nearestLeftGap = gapL;
          leftSeamMid = (oRight + left) * 0.5;
        }
      }

      const overlapX = Math.min(right, oRight) - Math.max(left, other.x);
      if (overlapX > 8) {
        const gapB = other.y - bottom;
        if (gapB >= 0 && gapB <= maxSeamGap && gapB < nearestBottomGap) {
          nearestBottomGap = gapB;
          bottomSeamMid = (bottom + other.y) * 0.5;
        }
        const gapT = top - oBottom;
        if (gapT >= 0 && gapT <= maxSeamGap && gapT < nearestTopGap) {
          nearestTopGap = gapT;
          topSeamMid = (oBottom + top) * 0.5;
        }
      }
    }

    if (leftSeamMid !== null) left = Math.round(leftSeamMid + halfGutter);
    if (rightSeamMid !== null) right = Math.round(rightSeamMid - halfGutter);
    if (topSeamMid !== null) top = Math.round(topSeamMid + halfGutter);
    if (bottomSeamMid !== null) bottom = Math.round(bottomSeamMid - halfGutter);

    if (right - left < minPanelSize || bottom - top < minPanelSize) {
      return { ...panel, borderWidth };
    }
    return {
      ...panel,
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
      borderWidth,
    };
  });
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

function drawThoughtCloud(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  tailX: number,
  tailY: number,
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
    const puffScale = 1.18;
    const cpx = cx + halfW * puffScale * Math.cos(am);
    const cpy = cy + halfH * puffScale * Math.sin(am);
    if (i === 0) ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cpx, cpy, x1, y1);
  }
  ctx.closePath();
  ctx.fill();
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
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawTailHandle(ctx: CanvasRenderingContext2D, tx: number, ty: number): void {
  ctx.fillStyle = '#e40071';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(tx, ty, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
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
    const fontWeight = b.kind === 'sfx' ? 'italic 900' : '600';
    const renderSize = b.kind === 'sfx' ? Math.round(b.fontSize * 1.18) : b.fontSize;
    ctx.font = `${fontWeight} ${renderSize}px ${b.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const isOval = b.kind !== 'sfx' && b.kind !== 'caption';
    const padX = isOval ? Math.max(28, renderSize * 1.15) : Math.max(20, renderSize * 0.85);
    const padY = isOval ? Math.max(24, renderSize * 0.92) : Math.max(18, renderSize * 0.72);
    const lines = wrapTextLines(ctx, b.text, Math.max(60, b.width - padX * 2));
    const maxLineW = lines.reduce((acc, line) => Math.max(acc, ctx.measureText(line).width), 0);
    const lineHeight = renderSize * 1.24;
    const minNeededW = maxLineW + padX * 2;
    const minNeededH = lines.length * lineHeight + padY * 2;
    const halfW = Math.round(Math.max(48, Math.max(b.width, minNeededW) * 0.5));
    const halfH = Math.round(Math.max(32, Math.max(b.height, minNeededH) * 0.5));

    if (b.kind === 'sfx') {
      ctx.lineWidth = Math.max(4, b.strokeWidth * 1.8);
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
      ctx.lineWidth = Math.max(5, b.strokeWidth);
      ctx.fillRect(b.x - halfW, b.y - halfH, halfW * 2, halfH * 2);
      ctx.strokeRect(b.x - halfW, b.y - halfH, halfW * 2, halfH * 2);
      ctx.fillStyle = b.textColor;
      const startY = b.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => ctx.fillText(line, b.x, startY + idx * lineHeight));
    } else if (b.kind === 'thought') {
      const tx = b.tailX ?? b.x;
      const ty = b.tailY ?? b.y + halfH + 38;
      ctx.fillStyle = b.fillColor;
      ctx.strokeStyle = isSelected ? '#e40071' : b.strokeColor;
      ctx.lineWidth = Math.max(5, b.strokeWidth);
      drawThoughtCloud(ctx, b.x, b.y, halfW, halfH, tx, ty);
      ctx.fillStyle = b.textColor;
      const startY = b.y - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, idx) => ctx.fillText(line, b.x, startY + idx * lineHeight));
      if (isSelected) drawTailHandle(ctx, tx, ty);
    } else {
      const tx = b.tailX ?? b.x;
      const ty = b.tailY ?? b.y + halfH + 34;
      ctx.fillStyle = b.fillColor;
      ctx.strokeStyle = isSelected ? '#e40071' : b.strokeColor;
      ctx.lineWidth = Math.max(5, b.strokeWidth);
      if (b.kind === 'whisper') ctx.setLineDash([10, 7]);
      const d = buildUnifiedEllipseSpeechPath(b.x, b.y, halfW, halfH, tx, ty);
      if (typeof Path2D !== 'undefined') {
        const path = new Path2D(d);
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
      if (isSelected) drawTailHandle(ctx, tx, ty);
    }

    if (isSelected) {
      ctx.strokeStyle = '#e40071';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(b.x - halfW - 6, b.y - halfH - 6, halfW * 2 + 12, halfH * 2 + 12);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}

export type BubbleHitResult =
  | { kind: 'tail'; bubble: ComicSpeechBubble }
  | { kind: 'body'; bubble: ComicSpeechBubble }
  | null;

function estimateWrappedLineCount(text: string, charsPerLine: number): number {
  let count = 0;
  for (const para of text.split('\n')) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      count += 1;
      continue;
    }
    let lineLen = words[0]!.length;
    count += 1;
    for (let i = 1; i < words.length; i += 1) {
      const next = words[i]!.length;
      if (lineLen + 1 + next <= charsPerLine) {
        lineLen += 1 + next;
      } else {
        count += 1;
        lineLen = next;
      }
    }
  }
  return Math.max(1, count);
}

/** Hit-tests speech bubble tail handles and bodies (topmost bubble wins), scaling grab slop for zoomed-out pages. */
export function hitTestSpeechBubbles(
  bubbles: readonly ComicSpeechBubble[],
  canvasX: number,
  canvasY: number,
  viewportScale = 1,
): BubbleHitResult {
  const invScale = 1 / Math.max(0.12, viewportScale);
  const tailRadius = Math.max(18, Math.min(46, 15 * invScale));
  const bodyPad = Math.max(24, Math.min(110, 26 * invScale));

  for (let i = bubbles.length - 1; i >= 0; i -= 1) {
    const b = bubbles[i]!;
    const hasTail = b.kind !== 'caption' && b.kind !== 'sfx' && b.tailX != null && b.tailY != null;
    if (hasTail && Math.hypot(canvasX - b.tailX!, canvasY - b.tailY!) <= tailRadius) {
      return { kind: 'tail', bubble: b };
    }
    const isOval = b.kind !== 'sfx' && b.kind !== 'caption';
    const renderSize = b.kind === 'sfx' ? b.fontSize * 1.18 : b.fontSize;
    const padX = isOval ? Math.max(28, renderSize * 1.15) : Math.max(20, renderSize * 0.85);
    const padY = isOval ? Math.max(24, renderSize * 0.92) : Math.max(18, renderSize * 0.72);
    const charsPerLine = Math.max(8, Math.floor(Math.max(60, b.width - padX * 2) / (renderSize * 0.56)));
    const approxLines = estimateWrappedLineCount(b.text, charsPerLine);
    const estHeight = approxLines * renderSize * 1.24 + padY * 2;
    const coreHalfW = Math.max(48, b.width * 0.5);
    const coreHalfH = Math.max(32, Math.max(b.height, estHeight) * 0.5);
    if (Math.abs(canvasX - b.x) <= coreHalfW + bodyPad && Math.abs(canvasY - b.y) <= coreHalfH + bodyPad) {
      return { kind: 'body', bubble: b };
    }
  }
  return null;
}
