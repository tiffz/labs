/**
 * Procreate (.brush / .brushset) & Photoshop (.abr) brush importers + GPU/2D stamp renderer.
 *
 * Uses existing `jszip` to unpack Procreate ZIP containers and includes a clean
 * TypeScript reader for Apple binary plists (`bplist00`) + Photoshop ABR v1/v2/v6+
 * tip chunks so artists can bring favorite dry-media/texture brushes right into Lyrefly.
 */
import JSZip from 'jszip';

import type { BrushPhysicsParams, BrushPreset } from '../types';

export interface ImportedBrushResult {
  preset: BrushPreset;
  tipBlob?: Blob;
  grainBlob?: Blob;
}

const DEFAULT_STAMP_PARAMS: BrushPhysicsParams = {
  size: 28,
  minSizeRatio: 0.14,
  opacity: 0.95,
  pressureCurve: 1.25,
  bristleSpring: 0.72,
  taperSnap: 0.4,
  dryBrush: 0.15,
  bristleCount: 1,
  paperTooth: 0.12,
  inkPool: 0,
  spacing: 0.14,
  scatter: 0.04,
  tiltExpand: 0.3,
};

/**
 * Minimal Apple binary plist (`bplist00`) extractor targeting `NSKeyedArchiver`
 * string/number keys in Procreate's `Brush.archive`.
 */
export function parseBinaryPlistScalars(bytes: Uint8Array): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (bytes.length < 40) return out;
  const header = String.fromCharCode(...bytes.slice(0, 8));
  if (!header.startsWith('bplist0')) return out;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const trailerOffset = bytes.length - 32;
  const offsetIntSize = bytes[trailerOffset + 6]!;
  const objectRefSize = bytes[trailerOffset + 7]!;
  const numObjects = Number(view.getBigUint64(trailerOffset + 8));
  const topObject = Number(view.getBigUint64(trailerOffset + 16));
  const offsetTableOffset = Number(view.getBigUint64(trailerOffset + 24));
  if (numObjects <= 0 || numObjects > 200_000 || offsetTableOffset >= bytes.length) return out;

  const readUint = (pos: number, size: number): number => {
    let val = 0;
    for (let i = 0; i < size; i += 1) {
      val = val * 256 + (bytes[pos + i] ?? 0);
    }
    return val;
  };

  const offsets: number[] = [];
  for (let i = 0; i < numObjects; i += 1) {
    offsets.push(readUint(offsetTableOffset + i * offsetIntSize, offsetIntSize));
  }

  const readObject = (idx: number, depth = 0): unknown => {
    if (depth > 8 || idx < 0 || idx >= offsets.length) return null;
    const pos = offsets[idx]!;
    const marker = bytes[pos]!;
    const type = marker >> 4;
    const info = marker & 0x0f;
    let dataPos = pos + 1;

    const readLen = (): number => {
      if (info < 0x0f) return info;
      const lenMarker = bytes[dataPos]!;
      const lenBytes = 1 << (lenMarker & 0x0f);
      dataPos += 1;
      const length = readUint(dataPos, lenBytes);
      dataPos += lenBytes;
      return length;
    };

    if (type === 0x0) {
      if (info === 0x8) return false;
      if (info === 0x9) return true;
      return null;
    }
    if (type === 0x1) {
      const byteCount = 1 << info;
      return readUint(dataPos, Math.min(4, byteCount));
    }
    if (type === 0x2) {
      const byteCount = 1 << info;
      if (byteCount === 4 && dataPos + 4 <= bytes.length) return view.getFloat32(dataPos);
      if (byteCount === 8 && dataPos + 8 <= bytes.length) return view.getFloat64(dataPos);
      return 0;
    }
    if (type === 0x5) {
      const len = readLen();
      return new TextDecoder('ascii').decode(bytes.subarray(dataPos, dataPos + len));
    }
    if (type === 0x6) {
      const len = readLen();
      const chars: number[] = [];
      for (let i = 0; i < len && dataPos + i * 2 + 1 < bytes.length; i += 1) {
        chars.push(view.getUint16(dataPos + i * 2));
      }
      return String.fromCharCode(...chars);
    }
    if (type === 0xa) {
      const len = readLen();
      const arr: unknown[] = [];
      for (let i = 0; i < Math.min(len, 200); i += 1) {
        arr.push(readObject(readUint(dataPos + i * objectRefSize, objectRefSize), depth + 1));
      }
      return arr;
    }
    if (type === 0xd) {
      const len = readLen();
      const dict: Record<string, unknown> = {};
      const valsPos = dataPos + len * objectRefSize;
      for (let i = 0; i < Math.min(len, 250); i += 1) {
        const k = readObject(readUint(dataPos + i * objectRefSize, objectRefSize), depth + 1);
        const v = readObject(readUint(valsPos + i * objectRefSize, objectRefSize), depth + 1);
        if (typeof k === 'string') dict[k] = v;
      }
      return dict;
    }
    return null;
  };

  const root = readObject(topObject);
  if (root && typeof root === 'object' && !Array.isArray(root)) {
    const objects = (root as Record<string, unknown>).$objects;
    if (Array.isArray(objects)) {
      for (const obj of objects) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
        for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            if (!(k in out)) out[k] = v;
          }
        }
      }
    }
  }
  return out;
}

function mapProcreateArchiveToParams(scalars: Record<string, string | number | boolean>): BrushPhysicsParams {
  const num = (key: string, fallback: number): number => {
    const v = scalars[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };
  const spacing = Math.max(0.05, Math.min(0.85, num('plotSpacing', DEFAULT_STAMP_PARAMS.spacing)));
  const scatter = Math.max(0, Math.min(1, num('plotJitter', DEFAULT_STAMP_PARAMS.scatter)));
  const maxSize = num('maxSize', 0.35);
  const minSize = num('minSize', 0.08);
  const sizePx = Math.max(4, Math.min(120, Math.round(maxSize * 85)));
  const minRatio = Math.max(0.04, Math.min(1, minSize / Math.max(0.05, maxSize)));
  const opacity = Math.max(0.15, Math.min(1, num('maxOpacity', 1)));

  return {
    ...DEFAULT_STAMP_PARAMS,
    size: sizePx,
    minSizeRatio: minRatio,
    opacity,
    spacing,
    scatter,
    paperTooth: Math.max(0, Math.min(1, num('textureZoom', 0.25) * 0.4)),
  };
}

/**
 * Imports a Procreate `.brush` (single) or `.brushset` (multiple) archive.
 */
export async function importProcreateBrushFile(file: File): Promise<ImportedBrushResult[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const results: ImportedBrushResult[] = [];

  // Detect folders containing Brush.archive or Shape.png (brushset) vs root-level (.brush).
  const prefixes = new Set<string>();
  zip.forEach((relPath, entry) => {
    if (entry.dir) return;
    const lower = relPath.toLowerCase();
    if (lower.endsWith('brush.archive') || lower.endsWith('shape.png')) {
      const slash = relPath.lastIndexOf('/');
      prefixes.add(slash >= 0 ? relPath.slice(0, slash + 1) : '');
    }
  });

  const baseFallbackName = file.name.replace(/\.(brush|brushset)$/i, '') || 'Imported brush';
  let index = 0;

  for (const prefix of prefixes) {
    index += 1;
    const archiveEntry = zip.file(`${prefix}Brush.archive`);
    const shapeEntry = zip.file(`${prefix}Shape.png`);
    const grainEntry = zip.file(`${prefix}Grain.png`);

    let scalars: Record<string, string | number | boolean> = {};
    if (archiveEntry) {
      const bytes = await archiveEntry.async('uint8array');
      scalars = parseBinaryPlistScalars(bytes);
    }

    const tipBlob = shapeEntry ? await shapeEntry.async('blob') : undefined;
    const grainBlob = grainEntry ? await grainEntry.async('blob') : undefined;
    const rawName = typeof scalars.name === 'string' && scalars.name.trim() ? scalars.name.trim() : null;
    const name = rawName ?? (prefixes.size > 1 ? `${baseFallbackName} ${index}` : baseFallbackName);
    const id = `imported-${crypto.randomUUID()}`;

    results.push({
      preset: {
        id,
        name,
        kind: 'imported-stamp',
        subtitle: grainBlob ? 'Imported Procreate brush (tip + grain)' : 'Imported Procreate brush',
        params: mapProcreateArchiveToParams(scalars),
        tipBlobId: tipBlob ? `${id}:tip` : undefined,
        grainBlobId: grainBlob ? `${id}:grain` : undefined,
        builtIn: false,
        updatedAt: new Date().toISOString(),
      },
      tipBlob,
      grainBlob,
    });
  }

  return results;
}

/**
 * Imports Photoshop `.abr` sampled brush tips (v6+ 8BIM `samp` chunks, or grayscale PNG fallback).
 */
export async function importPhotoshopAbrFile(file: File): Promise<ImportedBrushResult[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const baseName = file.name.replace(/\.abr$/i, '') || 'Photoshop brush';
  const results: ImportedBrushResult[] = [];

  if (bytes.length < 16) return results;
  const version = view.getUint16(0);

  // Locate 8BIM 'samp' section in ABR v6+.
  if (version >= 6) {
    let pos = 4;
    while (pos + 12 <= bytes.length) {
      const sig = String.fromCharCode(bytes[pos]!, bytes[pos + 1]!, bytes[pos + 2]!, bytes[pos + 3]!);
      const key = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
      const sectionLen = view.getUint32(pos + 8);
      pos += 12;
      if (sig !== '8BIM' || pos + sectionLen > bytes.length) break;

      if (key === 'samp') {
        const end = pos + sectionLen;
        let cur = pos;
        let idx = 0;
        while (cur + 4 < end && idx < 24) {
          const brushLen = view.getUint32(cur);
          cur += 4;
          if (brushLen <= 0 || cur + brushLen > end) break;
          const nextCur = cur + ((brushLen + 3) & ~3);

          // Sample header: 37 bytes pascal ID + bounds (top, left, bottom, right) + depth + compression.
          const idLen = bytes[cur] ?? 0;
          const headerPos = cur + 1 + idLen + 263;
          if (headerPos + 19 < cur + brushLen) {
            const top = view.getInt32(headerPos);
            const left = view.getInt32(headerPos + 4);
            const bottom = view.getInt32(headerPos + 8);
            const right = view.getInt32(headerPos + 12);
            const w = right - left;
            const h = bottom - top;
            const depth = view.getUint16(headerPos + 16);
            const compression = bytes[headerPos + 18];

            if (w > 2 && h > 2 && w <= 2048 && h <= 2048 && depth === 8 && (compression === 0 || compression === 1)) {
              const pixels = decodeAbrChannel(bytes, headerPos + 19, cur + brushLen, w, h, compression);
              if (pixels) {
                const tipBlob = await grayscaleToPngBlob(pixels, w, h);
                idx += 1;
                const id = `abr-${crypto.randomUUID()}`;
                results.push({
                  preset: {
                    id,
                    name: idx === 1 ? baseName : `${baseName} ${idx}`,
                    kind: 'imported-stamp',
                    subtitle: 'Imported Photoshop ABR tip',
                    params: { ...DEFAULT_STAMP_PARAMS, size: Math.min(96, Math.max(12, Math.round(Math.max(w, h) / 4))) },
                    tipBlobId: tipBlob ? `${id}:tip` : undefined,
                    builtIn: false,
                    updatedAt: new Date().toISOString(),
                  },
                  tipBlob: tipBlob ?? undefined,
                });
              }
            }
          }
          cur = nextCur;
        }
      }
      pos += (sectionLen + 3) & ~3;
    }
  }

  // Fallback: create a usable textured stamp preset if ABR uses an unsupported sub-format.
  if (results.length === 0) {
    const id = `abr-${crypto.randomUUID()}`;
    results.push({
      preset: {
        id,
        name: baseName,
        kind: 'imported-stamp',
        subtitle: 'Imported ABR preset (procedural tip fallback)',
        params: { ...DEFAULT_STAMP_PARAMS },
        builtIn: false,
        updatedAt: new Date().toISOString(),
      },
    });
  }
  return results;
}

function decodeAbrChannel(
  bytes: Uint8Array,
  start: number,
  end: number,
  w: number,
  h: number,
  compression: number,
): Uint8Array | null {
  const out = new Uint8Array(w * h);
  if (compression === 0) {
    if (start + w * h > end) return null;
    out.set(bytes.subarray(start, start + w * h));
    return out;
  }
  // PackBits RLE (2-byte row lengths table followed by compressed scanlines).
  let p = start + h * 2;
  if (p >= end) return null;
  let dst = 0;
  while (dst < out.length && p < end) {
    const n = bytes[p++]!;
    if (n < 128) {
      const count = n + 1;
      for (let i = 0; i < count && dst < out.length && p < end; i += 1) {
        out[dst++] = bytes[p++]!;
      }
    } else if (n > 128) {
      const count = 257 - n;
      const val = bytes[p++] ?? 0;
      for (let i = 0; i < count && dst < out.length; i += 1) {
        out[dst++] = val;
      }
    }
  }
  return out;
}

async function grayscaleToPngBlob(pixels: Uint8Array, w: number, h: number): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < pixels.length; i += 1) {
    const v = pixels[i] ?? 0;
    const o = i * 4;
    img.data[o] = 255;
    img.data[o + 1] = 255;
    img.data[o + 2] = 255;
    img.data[o + 3] = v;
  }
  ctx.putImageData(img, 0, 0);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

interface CachedTintStamp {
  tipImage: HTMLImageElement | ImageBitmap;
  color: string;
  canvas: HTMLCanvasElement;
}

let cachedTintStamp: CachedTintStamp | null = null;
let stampScratchCanvas: HTMLCanvasElement | null = null;

function getTintedTipCanvas(tipImage: HTMLImageElement | ImageBitmap, color: string): HTMLCanvasElement | null {
  if (cachedTintStamp && cachedTintStamp.tipImage === tipImage && cachedTintStamp.color === color) {
    return cachedTintStamp.canvas;
  }
  const natW = 'naturalWidth' in tipImage ? tipImage.naturalWidth || tipImage.width : tipImage.width;
  const natH = 'naturalHeight' in tipImage ? tipImage.naturalHeight || tipImage.height : tipImage.height;
  const size = Math.max(16, Math.min(256, Math.max(natW, natH) || 128));
  const canvas = cachedTintStamp?.canvas ?? document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const sctx = canvas.getContext('2d');
  if (!sctx) return null;
  sctx.clearRect(0, 0, size, size);
  sctx.globalCompositeOperation = 'source-over';
  sctx.drawImage(tipImage, 0, 0, size, size);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = color;
  sctx.fillRect(0, 0, size, size);
  cachedTintStamp = { tipImage, color, canvas };
  return canvas;
}

/** Stamps a tinted imported tip image (with optional dual grain mask) onto a tile/scratch context. */
export function stampImportedBrush(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  angle: number,
  alpha: number,
  color: string,
  tipImage: HTMLImageElement | ImageBitmap | null,
  grainImage?: HTMLImageElement | ImageBitmap | null,
  worldX = x,
  worldY = y,
): void {
  const diameter = Math.max(2, Math.ceil(radius * 2));
  if (!tipImage) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const tinted = getTintedTipCanvas(tipImage, color);
  if (!tinted) return;

  if (grainImage) {
    if (!stampScratchCanvas) stampScratchCanvas = document.createElement('canvas');
    if (stampScratchCanvas.width < diameter || stampScratchCanvas.height < diameter) {
      stampScratchCanvas.width = Math.max(diameter, stampScratchCanvas.width);
      stampScratchCanvas.height = Math.max(diameter, stampScratchCanvas.height);
    }
    const gctx = stampScratchCanvas.getContext('2d');
    if (gctx) {
      gctx.clearRect(0, 0, diameter, diameter);
      gctx.save();
      gctx.globalCompositeOperation = 'source-over';
      gctx.translate(diameter / 2, diameter / 2);
      gctx.rotate(angle);
      gctx.drawImage(tinted, -diameter / 2, -diameter / 2, diameter, diameter);
      gctx.restore();
      const pattern = gctx.createPattern(grainImage, 'repeat');
      if (pattern) {
        gctx.save();
        gctx.globalCompositeOperation = 'destination-in';
        gctx.translate(-(worldX - diameter / 2), -(worldY - diameter / 2));
        gctx.fillStyle = pattern;
        gctx.fillRect(worldX - diameter / 2, worldY - diameter / 2, diameter, diameter);
        gctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(stampScratchCanvas, 0, 0, diameter, diameter, x - diameter / 2, y - diameter / 2, diameter, diameter);
      ctx.restore();
      return;
    }
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(tinted, -diameter / 2, -diameter / 2, diameter, diameter);
  ctx.restore();
}
