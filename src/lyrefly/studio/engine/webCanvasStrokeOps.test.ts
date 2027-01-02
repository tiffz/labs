// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { BUILT_IN_BRUSHES } from './pentelBrushPhysics';
import type { SparseTileStore } from './tileStore';
import { resolveActiveRasterLayer, resolveStrokePanelClip } from './webCanvasStrokeOps';
import { rerenderStrokeLogIntoTiles } from './webCanvasToolOps';
import { createBlankCanvasDoc, type CanvasLayerSpec, type ComicPanelFrame, type RawInkStroke } from '../types';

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

describe('resolveStrokePanelClip (paint-time non-retroactive panel clipping)', () => {
  const panels: ComicPanelFrame[] = [
    { id: 'p1', x: 60, y: 60, width: 300, height: 300, borderWidth: 5, borderColor: '#171717' },
    { id: 'p2', x: 390, y: 60, width: 300, height: 300, borderWidth: 5, borderColor: '#171717' },
  ];

  function makeDocWithPanels() {
    const doc = createBlankCanvasDoc({ pageNodeId: 'pg-1', width: 800, height: 1000 });
    const panelLayer = doc.layers.find((l) => l.kind === 'vector-panels')!;
    panelLayer.panels = panels;
    return doc;
  }

  it('clips a stroke that starts inside a panel to that panel rect when clipToPanels is enabled', () => {
    const doc = makeDocWithPanels();
    const resolved = resolveStrokePanelClip(doc, true, { x: 120, y: 140 });
    expect(resolved.clipRect).toEqual({ x: 60, y: 60, width: 300, height: 300 });
    expect(resolved.clipPanels).toBeNull();
  });

  it('clips a stroke that starts in a gutter to the union of all panels when clipToPanels is enabled', () => {
    const doc = makeDocWithPanels();
    const resolved = resolveStrokePanelClip(doc, true, { x: 375, y: 140 });
    expect(resolved.clipRect).toBeNull();
    expect(resolved.clipPanels).toHaveLength(2);
  });

  it('returns no clip when clipToPanels is disabled so border-breaking pop-out strokes paint freely', () => {
    const doc = makeDocWithPanels();
    const resolved = resolveStrokePanelClip(doc, false, { x: 120, y: 140 });
    expect(resolved.clipRect).toBeNull();
    expect(resolved.clipPanels).toBeNull();
  });
});

describe('resolveActiveRasterLayer', () => {
  it('walks below live-gradient layers to the nearest visible non-draft raster layer instead of Roughs', () => {
    const doc = createBlankCanvasDoc({ pageNodeId: 'pg-2', width: 800, height: 1000 });
    const now = '2027-01-01T00:00:00.000Z';
    doc.layers.push(
      {
        id: 'layer-glow',
        name: 'Glow',
        kind: 'raster',
        visible: true,
        opacity: 1,
        blendMode: 'add',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        updatedAt: now,
      },
      {
        id: 'grad-1',
        name: 'Radial glow',
        kind: 'live-gradient',
        visible: true,
        opacity: 0.8,
        blendMode: 'screen',
        clippedToBelow: false,
        isReference: false,
        alphaLock: false,
        updatedAt: now,
      },
    );
    expect(resolveActiveRasterLayer(doc, 'grad-1')?.id).toBe('layer-glow');
    expect(resolveActiveRasterLayer(doc, 'layer-panels')?.id).not.toBe('layer-roughs');
  });
});
