import { describe, expect, it } from 'vitest';

import {
  exportGplPalette,
  exportProcreateSwatches,
  extractDominantPaletteFromRgba,
  parseAcoPalette,
  parseAsePalette,
  parseGplPalette,
  parseProcreateSwatches,
} from './paletteImporters';

describe('paletteImporters', () => {
  it('round-trips Procreate .swatches ZIP archives accurately', async () => {
    const src = [
      { label: 'Ink', hex: '#171717' },
      { label: 'Riso Pink', hex: '#e40071' },
      { label: 'Mint', hex: '#00d4aa' },
    ];
    const bytes = await exportProcreateSwatches('Slant of Rain', src);
    const parsed = await parseProcreateSwatches(bytes);
    expect(parsed.name).toBe('Slant of Rain');
    expect(parsed.swatches).toHaveLength(3);
    expect(parsed.swatches[0]!.hex).toBe('#171717');
    expect(parsed.swatches[1]!.hex).toBe('#e40071');
    expect(parsed.swatches[2]!.hex).toBe('#00d4aa');
  });

  it('round-trips GIMP / Krita .gpl text palettes with labels', () => {
    const gpl = exportGplPalette('Character Coat', [
      { label: 'Coat', hex: '#224466' },
      { label: 'Scarf', hex: '#ff2d95' },
    ]);
    const parsed = parseGplPalette(gpl);
    expect(parsed.name).toBe('Character Coat');
    expect(parsed.swatches).toEqual([
      { label: 'Coat', hex: '#224466' },
      { label: 'Scarf', hex: '#ff2d95' },
    ]);
  });

  it('parses Photoshop binary .aco v1 RGB swatches', () => {
    const buf = new ArrayBuffer(4 + 10 * 2);
    const view = new DataView(buf);
    view.setUint16(0, 1, false); // version 1
    view.setUint16(2, 2, false); // 2 colors
    // Color 0: pure red RGB (65535, 0, 0)
    view.setUint16(4, 0, false);
    view.setUint16(6, 65535, false);
    view.setUint16(8, 0, false);
    view.setUint16(10, 0, false);
    // Color 1: pure blue RGB (0, 0, 65535)
    view.setUint16(14, 0, false);
    view.setUint16(16, 0, false);
    view.setUint16(18, 0, false);
    view.setUint16(20, 65535, false);

    const parsed = parseAcoPalette(new Uint8Array(buf), 'PS');
    expect(parsed.swatches.map((s) => s.hex)).toEqual(['#ff0000', '#0000ff']);
  });

  it('parses Adobe Swatch Exchange .ase RGB blocks', () => {
    // Minimal ASEF header + 1 color entry ("Sky", RGB [0, 0.5, 1])
    const nameChars = [0x0053, 0x006b, 0x0079, 0x0000]; // "Sky\0"
    const blockLen = 2 + nameChars.length * 2 + 4 + 12 + 2;
    const buf = new ArrayBuffer(12 + 6 + blockLen);
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    bytes.set([0x41, 0x53, 0x45, 0x46], 0); // ASEF
    view.setUint16(4, 1, false);
    view.setUint16(6, 0, false);
    view.setUint32(8, 1, false); // 1 block
    view.setUint16(12, 0x0001, false); // color entry
    view.setUint32(14, blockLen, false);
    let pos = 18;
    view.setUint16(pos, nameChars.length, false);
    pos += 2;
    for (const c of nameChars) {
      view.setUint16(pos, c, false);
      pos += 2;
    }
    bytes.set([0x52, 0x47, 0x42, 0x20], pos); // "RGB "
    pos += 4;
    view.setFloat32(pos, 0, false);
    view.setFloat32(pos + 4, 0.5, false);
    view.setFloat32(pos + 8, 1, false);

    const parsed = parseAsePalette(bytes);
    expect(parsed.swatches).toEqual([{ label: 'Sky', hex: '#0080ff' }]);
  });

  it('extracts distinct dominant colors in OKLCH from a synthetic 3-block character sheet', () => {
    const w = 60;
    const h = 30;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = (y * w + x) * 4;
        if (x < 20) {
          rgba[o] = 228; rgba[o + 1] = 0; rgba[o + 2] = 113; rgba[o + 3] = 255; // #e40071
        } else if (x < 40) {
          rgba[o] = 0; rgba[o + 1] = 212; rgba[o + 2] = 170; rgba[o + 3] = 255; // #00d4aa
        } else {
          rgba[o] = 23; rgba[o + 1] = 23; rgba[o + 2] = 23; rgba[o + 3] = 255; // #171717
        }
      }
    }
    const swatches = extractDominantPaletteFromRgba(rgba, w, h, 3);
    expect(swatches.map((s) => s.hex).sort()).toEqual(['#00d4aa', '#171717', '#e40071']);
  });
});
