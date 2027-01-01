/**
 * Industry color palette interop & perceptual OKLCH reference palette extractor (Phase 4).
 *
 * Supported formats:
 *  - Procreate `.swatches` (ZIP containing `Swatches.json` with HSV / RGB entries) — import & export
 *  - GIMP / Krita `.gpl` (plain text RGB table) — import & export
 *  - Adobe `.aco` (Photoshop binary v1/v2 RGB & HSB swatch tables) — import
 *  - Adobe `.ase` (Adobe Swatch Exchange RGB / CMYK / Gray blocks) — import
 *  - Perceptual OKLCH k-means++ extractor from any character sheet / reference image RGBA buffer
 */
import { converter, formatHex } from 'culori';
import JSZip from 'jszip';

export interface ImportedSwatchItem {
  label: string;
  hex: string;
}

export interface ImportedPaletteResult {
  name: string;
  swatches: ImportedSwatchItem[];
}

const toOklch = converter('oklch');

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function rgbToHex(r: number, g: number, b: number): string {
  const rr = Math.max(0, Math.min(255, Math.round(r)));
  const gg = Math.max(0, Math.min(255, Math.round(g)));
  const bb = Math.max(0, Math.min(255, Math.round(b)));
  return `#${((1 << 24) | (rr << 16) | (gg << 8) | bb).toString(16).slice(1)}`;
}

function hsvToHex(hNorm: number, sNorm: number, vNorm: number): string {
  const h = (((hNorm % 1) + 1) % 1) * 6;
  const s = clamp01(sNorm);
  const v = clamp01(vNorm);
  const i = Math.floor(h);
  const f = h - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = v;
  let g = t;
  let b = p;
  if (i === 1) { r = q; g = v; b = p; }
  else if (i === 2) { r = p; g = v; b = t; }
  else if (i === 3) { r = p; g = q; b = v; }
  else if (i === 4) { r = t; g = p; b = v; }
  else if (i === 5) { r = v; g = p; b = q; }
  return rgbToHex(r * 255, g * 255, b * 255);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexToHsv(hex: string): [number, number, number] {
  const [r255, g255, b255] = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

function dedupeSwatches(list: ImportedSwatchItem[]): ImportedSwatchItem[] {
  const seen = new Set<string>();
  const out: ImportedSwatchItem[] = [];
  for (const item of list) {
    const hex = item.hex.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex) || seen.has(hex)) continue;
    seen.add(hex);
    out.push({ label: item.label.trim() || hex.toUpperCase(), hex });
  }
  return out;
}

/** Parses GIMP / Krita `.gpl` text palette. */
export function parseGplPalette(text: string, fallbackName = 'Imported Palette'): ImportedPaletteResult {
  const lines = text.split(/\r?\n/);
  let name = fallbackName;
  const swatches: ImportedSwatchItem[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('GIMP Palette') || line.startsWith('Columns:')) continue;
    if (line.startsWith('Name:')) {
      name = line.slice(5).trim() || name;
      continue;
    }
    const m = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(line);
    if (!m) continue;
    const hex = rgbToHex(Number(m[1]), Number(m[2]), Number(m[3]));
    swatches.push({ label: (m[4] ?? '').trim() || hex.toUpperCase(), hex });
  }
  return { name, swatches: dedupeSwatches(swatches) };
}

/** Exports swatches into standard GIMP / Krita `.gpl` format. */
export function exportGplPalette(name: string, swatches: readonly ImportedSwatchItem[]): string {
  const lines = ['GIMP Palette', `Name: ${name || 'Lyrefly Palette'}`, 'Columns: 6', '#'];
  for (const sw of swatches) {
    const [r, g, b] = hexToRgb(sw.hex);
    lines.push(`${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${sw.label || sw.hex}`);
  }
  return `${lines.join('\n')}\n`;
}

interface ProcreateSwatchEntry {
  hue?: number;
  saturation?: number;
  brightness?: number;
  red?: number;
  green?: number;
  blue?: number;
  colorSpace?: number;
}

interface ProcreateSwatchesDoc {
  name?: string;
  swatches?: Array<ProcreateSwatchEntry | null>;
}

/** Parses Procreate `.swatches` (ZIP containing `Swatches.json`, or bare JSON). */
export async function parseProcreateSwatches(
  bytes: Uint8Array,
  fallbackName = 'Procreate Swatches',
): Promise<ImportedPaletteResult> {
  let jsonText: string | null = null;
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(bytes);
    const entryName = Object.keys(zip.files).find((k) => k.toLowerCase().endsWith('swatches.json'));
    const entry = entryName ? zip.file(entryName) : null;
    if (entry) jsonText = await entry.async('string');
  } else {
    jsonText = new TextDecoder().decode(bytes);
  }
  if (!jsonText) return { name: fallbackName, swatches: [] };
  const parsed = JSON.parse(jsonText) as ProcreateSwatchesDoc | ProcreateSwatchesDoc[];
  const doc = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!doc) return { name: fallbackName, swatches: [] };
  const out: ImportedSwatchItem[] = [];
  for (const entry of doc.swatches ?? []) {
    if (!entry) continue;
    let hex: string | null = null;
    if (typeof entry.hue === 'number' && typeof entry.saturation === 'number' && typeof entry.brightness === 'number') {
      hex = hsvToHex(entry.hue, entry.saturation, entry.brightness);
    } else if (typeof entry.red === 'number' && typeof entry.green === 'number' && typeof entry.blue === 'number') {
      hex = rgbToHex(entry.red * 255, entry.green * 255, entry.blue * 255);
    }
    if (hex) out.push({ label: hex.toUpperCase(), hex });
  }
  return { name: doc.name?.trim() || fallbackName, swatches: dedupeSwatches(out) };
}

/** Exports swatches into a Procreate-importable `.swatches` ZIP archive. */
export async function exportProcreateSwatches(
  name: string,
  swatches: readonly ImportedSwatchItem[],
): Promise<Uint8Array> {
  const entries = swatches.slice(0, 30).map((sw) => {
    const [hue, saturation, brightness] = hexToHsv(sw.hex);
    return {
      hue,
      saturation,
      brightness,
      alpha: 1,
      colorSpace: 0,
    };
  });
  const zip = new JSZip();
  zip.file('Swatches.json', JSON.stringify({ name: name || 'Lyrefly Comic', swatches: entries }));
  return zip.generateAsync({ type: 'uint8array' });
}

/** Parses Adobe Photoshop binary `.aco` (v1 or v2 RGB / HSB swatches). */
export function parseAcoPalette(bytes: Uint8Array, fallbackName = 'Photoshop Swatches'): ImportedPaletteResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4) return { name: fallbackName, swatches: [] };

  const readSection = (offset: number, withNames: boolean): { next: number; items: ImportedSwatchItem[] } => {
    if (offset + 4 > view.byteLength) return { next: offset, items: [] };
    const count = view.getUint16(offset + 2, false);
    let pos = offset + 4;
    const items: ImportedSwatchItem[] = [];
    for (let i = 0; i < count && pos + 10 <= view.byteLength; i += 1) {
      const space = view.getUint16(pos, false);
      const w = view.getUint16(pos + 2, false);
      const x = view.getUint16(pos + 4, false);
      const y = view.getUint16(pos + 6, false);
      pos += 10;
      let label = '';
      if (withNames && pos + 4 <= view.byteLength) {
        const nameLen = view.getUint32(pos, false);
        pos += 4;
        const chars: number[] = [];
        for (let c = 0; c < nameLen && pos + 2 <= view.byteLength; c += 1) {
          const code = view.getUint16(pos, false);
          pos += 2;
          if (code !== 0) chars.push(code);
        }
        label = String.fromCharCode(...chars).trim();
      }
      if (space === 0) {
        const hex = rgbToHex((w / 65535) * 255, (x / 65535) * 255, (y / 65535) * 255);
        items.push({ label: label || hex.toUpperCase(), hex });
      } else if (space === 1) {
        const hex = hsvToHex(w / 65535, x / 65535, y / 65535);
        items.push({ label: label || hex.toUpperCase(), hex });
      } else if (space === 8) {
        const gray = Math.round((1 - w / 10000) * 255);
        const hex = rgbToHex(gray, gray, gray);
        items.push({ label: label || hex.toUpperCase(), hex });
      }
    }
    return { next: pos, items };
  };

  const version1 = view.getUint16(0, false);
  const sec1 = readSection(0, version1 === 2);
  if (version1 === 1 && sec1.next + 4 <= view.byteLength && view.getUint16(sec1.next, false) === 2) {
    const sec2 = readSection(sec1.next, true);
    if (sec2.items.length > 0) return { name: fallbackName, swatches: dedupeSwatches(sec2.items) };
  }
  return { name: fallbackName, swatches: dedupeSwatches(sec1.items) };
}

/** Parses Adobe Swatch Exchange `.ase` (RGB, CMYK, and Grayscale color blocks). */
export function parseAsePalette(bytes: Uint8Array, fallbackName = 'Adobe Swatches'): ImportedPaletteResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 12) return { name: fallbackName, swatches: [] };
  const sig = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  if (sig !== 'ASEF') return { name: fallbackName, swatches: [] };

  const blockCount = view.getUint32(8, false);
  let pos = 12;
  let name = fallbackName;
  const swatches: ImportedSwatchItem[] = [];

  for (let b = 0; b < blockCount && pos + 6 <= view.byteLength; b += 1) {
    const blockType = view.getUint16(pos, false);
    const blockLen = view.getUint32(pos + 2, false);
    pos += 6;
    const blockEnd = Math.min(view.byteLength, pos + blockLen);
    if (blockType === 0xc001 || blockType === 0x0001) {
      let cur = pos;
      let label = '';
      if (cur + 2 <= blockEnd) {
        const strLen = view.getUint16(cur, false);
        cur += 2;
        const chars: number[] = [];
        for (let i = 0; i < strLen && cur + 2 <= blockEnd; i += 1) {
          const code = view.getUint16(cur, false);
          cur += 2;
          if (code !== 0) chars.push(code);
        }
        label = String.fromCharCode(...chars).trim();
      }
      if (blockType === 0xc001 && label) {
        name = label;
      } else if (blockType === 0x0001 && cur + 4 <= blockEnd) {
        const model = String.fromCharCode(bytes[cur]!, bytes[cur + 1]!, bytes[cur + 2]!, bytes[cur + 3]!).trim();
        cur += 4;
        if (model === 'RGB' && cur + 12 <= blockEnd) {
          const r = view.getFloat32(cur, false);
          const g = view.getFloat32(cur + 4, false);
          const bl = view.getFloat32(cur + 8, false);
          const hex = rgbToHex(r * 255, g * 255, bl * 255);
          swatches.push({ label: label || hex.toUpperCase(), hex });
        } else if (model === 'CMYK' && cur + 16 <= blockEnd) {
          const c = clamp01(view.getFloat32(cur, false));
          const m = clamp01(view.getFloat32(cur + 4, false));
          const y = clamp01(view.getFloat32(cur + 8, false));
          const k = clamp01(view.getFloat32(cur + 12, false));
          const hex = rgbToHex(255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k));
          swatches.push({ label: label || hex.toUpperCase(), hex });
        } else if (model === 'Gray' && cur + 4 <= blockEnd) {
          const g = clamp01(view.getFloat32(cur, false)) * 255;
          const hex = rgbToHex(g, g, g);
          swatches.push({ label: label || hex.toUpperCase(), hex });
        }
      }
    }
    pos = blockEnd;
  }
  return { name, swatches: dedupeSwatches(swatches) };
}

/** Auto-detects and parses `.swatches`, `.gpl`, `.aco`, or `.ase` palette files. */
export async function parsePaletteFileBytes(fileName: string, bytes: Uint8Array): Promise<ImportedPaletteResult> {
  const lower = fileName.toLowerCase();
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'Imported Palette';
  if (lower.endsWith('.swatches') || lower.endsWith('.json')) {
    return parseProcreateSwatches(bytes, baseName);
  }
  if (lower.endsWith('.aco')) return parseAcoPalette(bytes, baseName);
  if (lower.endsWith('.ase')) return parseAsePalette(bytes, baseName);
  return parseGplPalette(new TextDecoder().decode(bytes), baseName);
}

/**
 * Extracts `k` perceptually distinct dominant comic swatches from an RGBA buffer
 * using deterministic k-means++ in OKLab/OKLCH space (works cleanly on character sheets).
 */
export function extractDominantPaletteFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  k = 6,
): ImportedSwatchItem[] {
  const totalPx = width * height;
  if (totalPx === 0 || k <= 0) return [];
  const stride = Math.max(1, Math.floor(totalPx / 2400));
  const samples: Array<[number, number, number]> = [];

  for (let idx = 0; idx < totalPx; idx += stride) {
    const o = idx * 4;
    if ((rgba[o + 3] ?? 0) < 128) continue;
    const hex = rgbToHex(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!);
    const lch = toOklch(hex);
    if (!lch) continue;
    const hRad = ((lch.h ?? 0) * Math.PI) / 180;
    samples.push([lch.l ?? 0, (lch.c ?? 0) * Math.cos(hRad), (lch.c ?? 0) * Math.sin(hRad)]);
  }
  if (samples.length === 0) return [];

  const targetK = Math.min(k, samples.length);
  const dist2 = (a: [number, number, number], b: [number, number, number]): number =>
    (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  // Deterministic farthest-point k-means++ seeding (reproducible across runs).
  const centers: Array<[number, number, number]> = [samples[0]!];
  while (centers.length < targetK) {
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < samples.length; i += 1) {
      let minD = Infinity;
      for (const c of centers) {
        const d = dist2(samples[i]!, c);
        if (d < minD) minD = d;
      }
      if (minD > bestDist) {
        bestDist = minD;
        bestIdx = i;
      }
    }
    if (bestDist < 1e-6) break;
    centers.push([...samples[bestIdx]!] as [number, number, number]);
  }

  const counts = new Int32Array(centers.length);
  for (let iter = 0; iter < 8; iter += 1) {
    const sums = centers.map(() => [0, 0, 0] as [number, number, number]);
    counts.fill(0);
    for (const s of samples) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centers.length; c += 1) {
        const d = dist2(s, centers[c]!);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      sums[best]![0] += s[0];
      sums[best]![1] += s[1];
      sums[best]![2] += s[2];
      counts[best]! += 1;
    }
    for (let c = 0; c < centers.length; c += 1) {
      const n = counts[c]!;
      if (n > 0) {
        centers[c] = [sums[c]![0] / n, sums[c]![1] / n, sums[c]![2] / n];
      }
    }
  }

  const ranked = centers
    .map((c, i) => ({ c, count: counts[i]! }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);

  const items: ImportedSwatchItem[] = [];
  for (const { c } of ranked) {
    const chroma = Math.hypot(c[1], c[2]);
    const hue = ((Math.atan2(c[2], c[1]) * 180) / Math.PI + 360) % 360;
    const hex = formatHex({ mode: 'oklch', l: clamp01(c[0]), c: chroma, h: hue });
    if (hex) items.push({ label: hex.toUpperCase(), hex });
  }
  return dedupeSwatches(items);
}
