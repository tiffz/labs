// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { BUILT_IN_BRUSHES } from './pentelBrushPhysics';
import type { SparseTileStore } from './tileStore';
import { rerenderStrokeLogIntoTiles } from './webCanvasToolOps';
import type { CanvasLayerSpec, RawInkStroke } from '../types';

describe('rerenderStrokeLogIntoTiles clipRect forwarding', () => {
  it('forwards each stroke clipRect to beginStrokeOverlayInTransaction so Retune keeps panel clipping', () => {
    const clipRect = { x: 40, y: 50, width: 320, height: 420 };
    const beginStrokeOverlayInTransaction = vi.fn();
    const tiles = {
      beginTransaction: vi.fn(),
      clearLayerInsideTransaction: vi.fn(),
      beginStrokeOverlayInTransaction,
      endStrokeOverlayInTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      tileRangeForBounds: vi.fn(() => ({ minTx: 0, maxTx: -1, minTy: 0, maxTy: -1 })),
      touchStrokeScratchTile: vi.fn(() => null),
      flushStrokeScratchTile: vi.fn(),
      touchTile: vi.fn(),
    } as unknown as SparseTileStore;

    const layer: CanvasLayerSpec = {
      id: 'layer-inks',
      name: 'Inks',
      kind: 'raster',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: true,
      alphaLock: false,
      locked: false,
      updatedAt: '2027-01-01T00:00:00.000Z',
    };

    const stroke: RawInkStroke = {
      id: 'stroke-1',
      brushId: BUILT_IN_BRUSHES[0]!.id,
      brushKind: 'pentel-brush',
      color: '#171717',
      params: { ...BUILT_IN_BRUSHES[0]!.params },
      samples: [
        { x: 100, y: 100, pressure: 0.6, tiltX: 0, tiltY: 0, azimuth: 0, altitude: 1, twist: 0, timestamp: 0, pointerType: 'pen' },
        { x: 450, y: 100, pressure: 0.6, tiltX: 0, tiltY: 0, azimuth: 0, altitude: 1, twist: 0, timestamp: 16, pointerType: 'pen' },
      ],
      clipRect,
      createdAt: '2027-01-01T00:00:00.000Z',
    };

    rerenderStrokeLogIntoTiles(tiles, layer, [stroke], { size: 18 }, null, null, true);
    expect(beginStrokeOverlayInTransaction).toHaveBeenCalledWith(
      'layer-inks',
      stroke.params.opacity,
      'source-over',
      clipRect,
    );
  });
});
