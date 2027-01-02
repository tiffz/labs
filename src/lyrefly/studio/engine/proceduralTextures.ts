/**
 * Live procedural comic textures & non-destructive gradients.
 *
 * Generates tileable screen-tone, halftone, crosshatch, riso grain, and paper
 * tooth patterns on the fly so artists can clip them to any flat or panel and
 * adjust LPI, angle, density, and tint live without destructive baking.
 */
import type { LiveGradientConfig, LiveTextureConfig } from '../types';

function deterministicHash(x: number, y: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967295;
}

/** Builds a small tileable pattern canvas for a procedural comic texture. */
export function buildProceduralTile(config: LiveTextureConfig): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  const scale = Math.max(2, Math.round(config.scale));
  const density = Math.max(0.05, Math.min(0.95, config.density));

  if (config.kind === 'halftone-dots') {
    const size = Math.max(6, scale);
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext('2d');
    if (ctx) {
      ctx.fillStyle = config.color;
      const radius = Math.sqrt(density / Math.PI) * size * 0.82;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, Math.min(size * 0.56, radius), 0, Math.PI * 2);
      ctx.fill();
    }
    return tile;
  }

  if (config.kind === 'line-screen') {
    const size = Math.max(4, scale);
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext('2d');
    if (ctx) {
      ctx.fillStyle = config.color;
      ctx.fillRect(0, 0, size, Math.max(1, size * density * 0.85));
    }
    return tile;
  }

  if (config.kind === 'crosshatch') {
    const size = Math.max(6, scale);
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext('2d');
    if (ctx) {
      ctx.strokeStyle = config.color;
      ctx.lineWidth = Math.max(0.8, size * density * 0.28);
      ctx.beginPath();
      ctx.moveTo(0, size * 0.5);
      ctx.lineTo(size, size * 0.5);
      ctx.moveTo(size * 0.5, 0);
      ctx.lineTo(size * 0.5, size);
      ctx.stroke();
    }
    return tile;
  }

  if (config.kind === 'linen-weave') {
    const size = 64;
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext('2d');
    if (!ctx) return tile;
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const clean = config.color.replace('#', '');
    const rgb = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6), 16) || 0;
    const cr = (rgb >> 16) & 255;
    const cg = (rgb >> 8) & 255;
    const cb = rgb & 255;
    const pitch = Math.max(3, Math.min(12, Math.round(scale * 0.45)));
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const warp = Math.sin((x / pitch) * Math.PI * 2) * 0.5 + 0.5;
        const weft = Math.sin((y / pitch) * Math.PI * 2) * 0.5 + 0.5;
        const checker = ((Math.floor(x / pitch) + Math.floor(y / pitch)) & 1) === 0;
        const thread = checker ? warp * 0.72 + weft * 0.28 : weft * 0.72 + warp * 0.28;
        const grain = deterministicHash(x, y) * 0.22;
        const alpha = Math.round(Math.max(0, Math.min(1, (thread * 0.8 + grain) * density)) * 210);
        const idx = (y * size + x) * 4;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
    return tile;
  }

  // Riso grain & cold-press Bristol paper tooth (128x128 seamless deterministic speckle).
  const size = 128;
  tile.width = size;
  tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const clean = config.color.replace('#', '');
  const rgb = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6), 16) || 0;
  const cr = (rgb >> 16) & 255;
  const cg = (rgb >> 8) & 255;
  const cb = rgb & 255;
  const step = Math.max(1, Math.min(4, Math.round(scale)));

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const gx = Math.floor(x / step);
      const gy = Math.floor(y / step);
      const n1 = deterministicHash(gx, gy);
      const n2 = deterministicHash(gx + 31, gy + 17);
      const idx = (y * size + x) * 4;
      if (config.kind === 'riso-grain') {
        const hit = n1 < density * 0.72 ? Math.round((0.35 + n2 * 0.65) * 255) : 0;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = hit;
      } else {
        // Cold-press bristol tooth: soft organic hills & valleys.
        const wave = (n1 + n2) * 0.5;
        const alpha = wave > 1 - density ? Math.round((wave - (1 - density)) * 240) : 0;
        data[idx] = cr;
        data[idx + 1] = cg;
        data[idx + 2] = cb;
        data[idx + 3] = Math.min(180, alpha);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return tile;
}

/** Paints a live texture layer across a page canvas with rotation and scaling. */
export function renderLiveTextureLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: LiveTextureConfig,
  customImage?: HTMLImageElement | ImageBitmap | null,
): void {
  const source: CanvasImageSource =
    config.kind === 'image' && customImage ? customImage : buildProceduralTile(config);
  const pattern = ctx.createPattern(source, 'repeat');
  if (!pattern) return;

  ctx.save();
  const rad = (config.angle * Math.PI) / 180;
  const imgScale = config.kind === 'image' ? Math.max(0.1, config.scale / 100) : 1;
  if (typeof DOMMatrix !== 'undefined') {
    const matrix = new DOMMatrix().translate(width / 2, height / 2).rotate(config.angle).scale(imgScale);
    pattern.setTransform(matrix);
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.translate(width / 2, height / 2);
    ctx.rotate(rad);
    ctx.scale(imgScale, imgScale);
    const diag = Math.hypot(width, height) / imgScale;
    ctx.fillStyle = pattern;
    ctx.fillRect(-diag, -diag, diag * 2, diag * 2);
  }
  ctx.restore();
}

/** Paints a live non-destructive linear or radial gradient across the canvas. */
export function renderLiveGradientLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: LiveGradientConfig,
): void {
  if (config.stops.length === 0) return;
  const grad =
    config.kind === 'radial'
      ? ctx.createRadialGradient(
          config.x0,
          config.y0,
          0,
          config.x0,
          config.y0,
          Math.max(10, Math.hypot(config.x1 - config.x0, config.y1 - config.y0)),
        )
      : ctx.createLinearGradient(config.x0, config.y0, config.x1, config.y1);

  for (const stop of config.stops) {
    const clampedOffset = Math.max(0, Math.min(1, stop.offset));
    if (stop.opacity != null && stop.opacity < 1) {
      const clean = stop.color.replace('#', '');
      const rgb = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6), 16) || 0;
      const r = (rgb >> 16) & 255;
      const g = (rgb >> 8) & 255;
      const b = rgb & 255;
      grad.addColorStop(clampedOffset, `rgba(${r}, ${g}, ${b}, ${stop.opacity})`);
    } else {
      grad.addColorStop(clampedOffset, stop.color);
    }
  }
  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
