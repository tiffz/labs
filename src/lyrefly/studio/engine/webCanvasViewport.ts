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
  return {
    x: (cx * cos - cy * sin) / transform.scale + docWidth * 0.5,
    y: (cx * sin + cy * cos) / transform.scale + docHeight * 0.5,
  };
}

export function computeFitToViewTransform(
  hostEl: HTMLElement | null,
  docWidth: number,
  docHeight: number,
  pad = 44,
): ViewportTransform {
  if (!hostEl) return { x: 0, y: 0, scale: 0.5, rotation: 0 };
  const rect = hostEl.getBoundingClientRect();
  const scale = Math.min(
    Math.max(120, rect.width - pad * 2) / Math.max(1, docWidth),
    Math.max(120, rect.height - pad * 2) / Math.max(1, docHeight),
  );
  return { x: 0, y: 0, scale: Math.max(0.12, Math.min(2, scale)), rotation: 0 };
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
