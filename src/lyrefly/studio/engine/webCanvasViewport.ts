/**
 * Viewport coordinate transforms and fit-to-screen math for WebCanvasEngine.
 */
import type { ViewportTransform } from '../types';

export function screenPointToCanvas(
  displayCanvas: HTMLCanvasElement | null,
  transform: ViewportTransform,
  docWidth: number,
  docHeight: number,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  if (!displayCanvas) return { x: 0, y: 0 };
  const rect = displayCanvas.getBoundingClientRect();
  const cx = clientX - rect.left - rect.width * 0.5 - transform.x;
  const cy = clientY - rect.top - rect.height * 0.5 - transform.y;
  const cos = Math.cos(-transform.rotation);
  const sin = Math.sin(-transform.rotation);
  const flip = transform.flipX ? -1 : 1;
  return {
    x: (flip * (cx * cos - cy * sin)) / transform.scale + docWidth * 0.5,
    y: (cx * sin + cy * cos) / transform.scale + docHeight * 0.5,
  };
}

/**
 * Computes a new `ViewportTransform` that keeps `canvasPt` pinned at
 * viewport-center-relative `(anchorOffsetX, anchorOffsetY)` after changing scale, rotation, or flipX.
 */
export function anchorViewportTransform(
  next: Pick<ViewportTransform, 'scale' | 'rotation' | 'flipX'>,
  canvasPt: { x: number; y: number },
  docWidth: number,
  docHeight: number,
  anchorOffsetX: number,
  anchorOffsetY: number,
): ViewportTransform {
  const flip = next.flipX ? -1 : 1;
  const u = (canvasPt.x - docWidth * 0.5) * flip;
  const v = canvasPt.y - docHeight * 0.5;
  const cos = Math.cos(next.rotation);
  const sin = Math.sin(next.rotation);
  return {
    x: anchorOffsetX - next.scale * (u * cos - v * sin),
    y: anchorOffsetY - next.scale * (u * sin + v * cos),
    scale: next.scale,
    rotation: next.rotation,
    flipX: Boolean(next.flipX),
  };
}

export function computeFitToViewTransform(
  hostEl: HTMLElement | null,
  docWidth: number,
  docHeight: number,
  pad = 44,
): ViewportTransform {
  if (!hostEl) return { x: 0, y: 0, scale: 0.5, rotation: 0, flipX: false };
  const rect = hostEl.getBoundingClientRect();
  const rail =
    (typeof hostEl.closest === 'function'
      ? hostEl.closest('.lyrefly-studio-workspace')?.querySelector('.lyrefly-studio-rail')
      : null) ?? hostEl.parentElement?.querySelector('.lyrefly-studio-rail');
  const railRect = rail?.getBoundingClientRect();
  const railRight =
    railRect && railRect.width > 0 ? Math.max(0, railRect.right - rect.left) : 0;
  const pocketBar =
    typeof hostEl.closest === 'function'
      ? hostEl.closest('.lyrefly-drawing-studio')?.querySelector('.lyrefly-pocket-bar')
      : null;
  const pocketRect = pocketBar?.getBoundingClientRect();
  const bottomBarH =
    pocketRect && pocketRect.height > 0 ? Math.max(0, rect.bottom - pocketRect.top) : 0;
  const compactSidePad = rect.width < 520 ? Math.min(pad, 16) : pad;
  const leftPad = railRight > 0 ? Math.max(pad, railRight + 14) : compactSidePad;
  const rightPad = compactSidePad;
  const topPad = rect.width < 520 ? Math.min(pad, 20) : Math.max(pad, 52);
  const bottomPad = bottomBarH > 0 ? Math.max(topPad, bottomBarH + 14) : topPad;
  const availW = Math.max(120, rect.width - leftPad - rightPad);
  const availH = Math.max(120, rect.height - topPad - bottomPad);
  const scale = Math.min(availW / Math.max(1, docWidth), availH / Math.max(1, docHeight));
  const offsetX = (leftPad - rightPad) * 0.5;
  const offsetY = (topPad - bottomPad) * 0.5;
  return { x: offsetX, y: offsetY, scale: Math.max(0.12, Math.min(2, scale)), rotation: 0, flipX: false };
}

export function sampleCanvasPixelHex(
  canvas: HTMLCanvasElement,
  canvasX: number,
  canvasY: number,
): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(canvasX)));
  const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(canvasY)));
  const d = ctx.getImageData(px, py, 1, 1).data;
  return `#${[d[0] ?? 0, d[1] ?? 0, d[2] ?? 0].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export interface EyedropperLoupeState {
  x: number;
  y: number;
  sampledHex: string;
  previousHex: string;
}

/** Caches one composite canvas during a floating eyedropper loupe drag for 60fps sampling. */
export class EyedropperLoupeSession {
  private comp: HTMLCanvasElement | null = null;
  private state: EyedropperLoupeState | null = null;

  getOverlay(): EyedropperLoupeState | null {
    return this.state;
  }

  update(
    x: number,
    y: number,
    previousHex: string,
    buildComposite: () => HTMLCanvasElement,
  ): EyedropperLoupeState {
    if (!this.comp) this.comp = buildComposite();
    const sampledHex = sampleCanvasPixelHex(this.comp, x, y) ?? previousHex;
    this.state = { x, y, sampledHex, previousHex: this.state?.previousHex ?? previousHex };
    return this.state;
  }

  commit(): string | null {
    const picked = this.state?.sampledHex ?? null;
    this.dispose();
    return picked;
  }

  dispose(): void {
    this.state = null;
    if (this.comp) {
      this.comp.width = 0;
      this.comp.height = 0;
      this.comp = null;
    }
  }
}
