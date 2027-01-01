import { describe, expect, it } from 'vitest';

import {
  CanvasHistoryStack,
  type HistorySwapAdapter,
  type RasterTileSwapDelta,
} from './canvasHistoryStack';
import { createBlankCanvasDoc, type LyreflyCanvasDoc } from '../types';

function makeFakeImageData(fill: number, side = 32): ImageData {
  const data = new Uint8ClampedArray(side * side * 4);
  data.fill(fill);
  return { data, width: side, height: side, colorSpace: 'srgb' } as ImageData;
}

function createHarness() {
  let doc: LyreflyCanvasDoc = createBlankCanvasDoc({ pageNodeId: 'p1', width: 512, height: 512 });
  let activeLayerId = 'layer-inks';
  const tilePixels = new Map<string, ImageData | null>();

  const adapter: HistorySwapAdapter = {
    swapRasterDeltas(deltas: RasterTileSwapDelta[]) {
      for (const d of deltas) {
        const key = `${d.layerId}:${d.tileKey}`;
        const current = tilePixels.get(key) ?? null;
        tilePixels.set(key, d.snapshot);
        d.snapshot = current;
      }
    },
    swapDocumentState(nextDoc, nextActiveLayerId) {
      const prev = { doc, activeLayerId };
      doc = nextDoc;
      activeLayerId = nextActiveLayerId;
      return prev;
    },
  };

  return {
    adapter,
    getDoc: () => doc,
    setDoc: (next: LyreflyCanvasDoc) => {
      doc = next;
    },
    getActiveLayerId: () => activeLayerId,
    setActiveLayerId: (id: string) => {
      activeLayerId = id;
    },
    tilePixels,
  };
}

describe('CanvasHistoryStack', () => {
  it('interleaves raster strokes and document mutations in one coherent undo/redo timeline', () => {
    const h = createHarness();
    const stack = new CanvasHistoryStack();

    // Step 1: stroke paints tile 0_0 (value 200) over blank (null).
    const beforeStroke = h.tilePixels.get('layer-inks:0_0') ?? null;
    h.tilePixels.set('layer-inks:0_0', makeFakeImageData(200));
    stack.pushRaster('Stroke', [{ layerId: 'layer-inks', tileKey: '0_0', snapshot: beforeStroke }]);

    // Step 2: add a new layer to document.
    const prevDoc = structuredClone(h.getDoc());
    const prevLayer = h.getActiveLayerId();
    const nextDoc = structuredClone(prevDoc);
    nextDoc.layers.push({ ...nextDoc.layers[0]!, id: 'layer-fx', name: 'FX' });
    h.setDoc(nextDoc);
    h.setActiveLayerId('layer-fx');
    stack.pushDoc('New layer', prevDoc, prevLayer);

    expect(stack.undoCount).toBe(2);
    expect(h.getDoc().layers.some((l) => l.id === 'layer-fx')).toBe(true);

    // Undo Step 2 -> removes layer-fx, keeps stroke pixels intact!
    stack.undo(h.adapter);
    expect(h.getDoc().layers.some((l) => l.id === 'layer-fx')).toBe(false);
    expect(h.getActiveLayerId()).toBe('layer-inks');
    expect(h.tilePixels.get('layer-inks:0_0')?.data[0]).toBe(200);

    // Undo Step 1 -> restores blank tile via single-side CoW swap!
    stack.undo(h.adapter);
    expect(h.tilePixels.get('layer-inks:0_0')).toBeNull();
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);

    // Redo both -> restores stroke AND layer-fx cleanly!
    stack.redo(h.adapter);
    expect(h.tilePixels.get('layer-inks:0_0')?.data[0]).toBe(200);
    stack.redo(h.adapter);
    expect(h.getDoc().layers.some((l) => l.id === 'layer-fx')).toBe(true);
    expect(h.getActiveLayerId()).toBe('layer-fx');
  });

  it('coalesces continuous doc edits with matching coalesceKey within the 400ms window', () => {
    const h = createHarness();
    const stack = new CanvasHistoryStack({ coalesceWindowMs: 400 });

    const doc0 = structuredClone(h.getDoc());
    const doc1 = structuredClone(doc0);
    doc1.layers[0]!.opacity = 0.8;
    h.setDoc(doc1);
    stack.pushDoc('Opacity', doc0, 'layer-inks', 'layer-opacity:layer-roughs', 1000);

    const doc2 = structuredClone(doc1);
    doc2.layers[0]!.opacity = 0.5;
    h.setDoc(doc2);
    stack.pushDoc('Opacity', doc1, 'layer-inks', 'layer-opacity:layer-roughs', 1150);

    const doc3 = structuredClone(doc2);
    doc3.layers[0]!.opacity = 0.25;
    h.setDoc(doc3);
    stack.pushDoc('Opacity', doc2, 'layer-inks', 'layer-opacity:layer-roughs', 1350);

    // All three drags merged into ONE undo step back to original opacity 0.45!
    expect(stack.undoCount).toBe(1);
    stack.undo(h.adapter);
    expect(h.getDoc().layers[0]!.opacity).toBeCloseTo(0.45, 5);
  });

  it('enforces RAM byte-budget eviction while retaining the most recent steps', () => {
    const h = createHarness();
    // 256 KB minimum budget; each 256x256 tile snapshot is 262,144 bytes (~256 KB).
    const stack = new CanvasHistoryStack({ maxBytes: 600 * 1024 });

    for (let i = 1; i <= 5; i += 1) {
      const prev = h.tilePixels.get('layer-inks:0_0') ?? makeFakeImageData(i - 1, 256);
      h.tilePixels.set('layer-inks:0_0', makeFakeImageData(i, 256));
      stack.pushRaster(`Stroke ${i}`, [{ layerId: 'layer-inks', tileKey: '0_0', snapshot: prev }]);
    }

    expect(stack.totalBytes).toBeLessThanOrEqual(600 * 1024);
    expect(stack.undoCount).toBe(2);
    expect(stack.peekUndoLabel()).toBe('Stroke 5');
  });

  it('handles atomic composite commands (Merge Down / Duplicate) in a single undo step', () => {
    const h = createHarness();
    const stack = new CanvasHistoryStack();

    const prevDoc = structuredClone(h.getDoc());
    const prevTile = makeFakeImageData(10);
    h.tilePixels.set('layer-flats:0_0', makeFakeImageData(99));
    const nextDoc = structuredClone(prevDoc);
    nextDoc.layers = nextDoc.layers.filter((l) => l.id !== 'layer-inks');
    h.setDoc(nextDoc);
    h.setActiveLayerId('layer-flats');

    stack.pushComposite('Merge down', prevDoc, 'layer-inks', [
      { layerId: 'layer-flats', tileKey: '0_0', snapshot: prevTile },
    ]);

    expect(stack.undoCount).toBe(1);
    stack.undo(h.adapter);
    expect(h.getDoc().layers.some((l) => l.id === 'layer-inks')).toBe(true);
    expect(h.tilePixels.get('layer-flats:0_0')?.data[0]).toBe(10);
    expect(h.getActiveLayerId()).toBe('layer-inks');
  });
});
