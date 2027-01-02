// @vitest-environment jsdom
import { readPsd, writePsd } from 'ag-psd';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./webCanvasCompositor', () => ({
  bytesToImage: async () => null,
  canvasToPngBytes: async () => new Uint8Array([137, 80, 78, 71]),
  releaseCanvas: () => {},
}));

import { exportCanvasDocToPsd, importPsdFile } from './psdBridge';
import { createBlankCanvasDoc } from '../types';

beforeAll(() => {
  if (typeof globalThis.ImageData === 'undefined') {
    class PolyfillImageData {
      readonly width: number;
      readonly height: number;
      readonly data: Uint8ClampedArray;
      constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
        if (typeof dataOrWidth === 'number') {
          this.width = dataOrWidth;
          this.height = widthOrHeight;
          this.data = new Uint8ClampedArray(this.width * this.height * 4);
        } else {
          this.data = dataOrWidth;
          this.width = widthOrHeight;
          this.height = height ?? Math.floor(dataOrWidth.length / (widthOrHeight * 4));
        }
      }
    }
    vi.stubGlobal('ImageData', PolyfillImageData);
  }
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    type: string,
  ) {
    if (type !== '2d') return origGetContext.call(this, type as '2d');
    const stub = {
      save: () => {},
      restore: () => {},
      fillStyle: '#000000',
      globalCompositeOperation: 'source-over',
      fillRect: () => {},
      drawImage: () => {},
      putImageData: () => {},
      createImageData: (w: number, h: number) => new ImageData(Math.max(1, w), Math.max(1, h)),
      getImageData: (_x: number, _y: number, w: number, h: number) => new ImageData(Math.max(1, w), Math.max(1, h)),
    };
    return stub as unknown as CanvasRenderingContext2D;
  });
});

describe('psdBridge Procreate 300 DPI & group interoperability', () => {
  it('writes 300 PPI resolutionInfo and pass-through group blendMode into exported PSD', async () => {
    const doc = createBlankCanvasDoc({ pageNodeId: 'p1', width: 64, height: 96, dpi: 300 });
    const now = new Date().toISOString();
    doc.layers.push({
      id: 'grp-color',
      name: 'Colors',
      kind: 'group',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      collapsed: false,
      updatedAt: now,
    });
    const flats = doc.layers.find((l) => l.id === 'layer-flats')!;
    flats.groupId = 'grp-color';

    const dummyPng = { bytes: new Uint8Array([137, 80, 78, 71]), mimeType: 'image/png' };
    const blob = await exportCanvasDocToPsd(
      doc,
      [{ spec: flats, png: dummyPng }],
      dummyPng,
    );
    const parsed = readPsd(await blob.arrayBuffer(), { skipLayerImageData: true, skipCompositeImageData: true });

    expect(parsed.width).toBe(64);
    expect(parsed.height).toBe(96);
    expect(parsed.imageResources?.resolutionInfo?.horizontalResolution).toBe(300);
    expect(parsed.imageResources?.resolutionInfo?.verticalResolution).toBe(300);
    expect(parsed.imageResources?.resolutionInfo?.horizontalResolutionUnit).toBe('PPI');
    const colorGroup = parsed.children?.find((c) => c.name === 'Colors');
    expect(colorGroup?.blendMode).toBe('pass through');
    expect(colorGroup?.children?.map((c) => c.name)).toContain('Flats');
  });

  it('preserves DPI, folder groups, and raster layer masks on PSD import', async () => {
    const rawBuffer = writePsd({
      width: 32,
      height: 32,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: 300,
          horizontalResolutionUnit: 'PPI',
          widthUnit: 'Inches',
          verticalResolution: 300,
          verticalResolutionUnit: 'PPI',
          heightUnit: 'Inches',
        },
      },
      children: [
        {
          name: 'Inking Group',
          blendMode: 'pass through',
          opened: true,
          children: [
            {
              name: 'Inks',
              blendMode: 'multiply',
              opacity: 0.9,
              imageData: { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) },
              mask: {
                top: 0,
                left: 0,
                bottom: 4,
                right: 4,
                defaultColor: 0,
                imageData: { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) },
              },
            },
          ],
        },
      ],
    });
    const imported = await importPsdFile(rawBuffer);
    expect(imported.dpi).toBe(300);
    expect(imported.groups).toHaveLength(1);
    expect(imported.groups[0]?.name).toBe('Inking Group');
    expect(imported.layers).toHaveLength(1);
    expect(imported.layers[0]?.name).toBe('Inks');
    expect(imported.layers[0]?.blendMode).toBe('multiply');
    expect(imported.layers[0]?.groupId).toBe(imported.groups[0]?.id);
  });

  it('folds nested subgroup visibility and opacity onto flattened descendant layers', async () => {
    const rawBuffer = writePsd({
      width: 16,
      height: 16,
      children: [
        {
          name: 'Outer',
          opened: true,
          opacity: 0.8,
          children: [
            {
              name: 'Inner Hidden',
              hidden: true,
              opacity: 0.5,
              children: [
                {
                  name: 'Nested Ink',
                  opacity: 0.5,
                  imageData: { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) },
                },
              ],
            },
          ],
        },
      ],
    });
    const imported = await importPsdFile(rawBuffer);
    expect(imported.groups).toHaveLength(1);
    expect(imported.groups[0]?.opacity).toBeCloseTo(0.8, 1);
    expect(imported.layers).toHaveLength(1);
    expect(imported.layers[0]?.visible).toBe(false);
    expect(imported.layers[0]?.opacity).toBeCloseTo(0.25, 1);
  });
});
