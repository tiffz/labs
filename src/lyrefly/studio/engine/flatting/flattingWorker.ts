/**
 * Dedicated Web Worker for frontier comic flatting operations.
 *
 * Holds a persistent `ReferenceAnalysisCache` (ink strength + O(N) 2D EDT +
 * skeleton closure walls) off the main UI thread so repeated bucket taps,
 * Continuous Drag-Fill, ColorDrop live gap-close slides, Scribble Quick-Flat,
 * and Gap Hunter scans stay responsive on large 300/600 DPI pages.
 */
import { ReferenceAnalysisCache } from './flattingCache';
import {
  buildAutoFillMissedPocketsRgba,
  computeUnfilledSweepMask,
  findMissedFlatPockets,
  type GapHuntReport,
} from './gapHunter';
import {
  solveScribbleQuickFlat,
  type FlattingScribbleStroke,
} from './scribbleQuickFlat';
import {
  computeFrontierCloseAndFillMask,
  computeTrappedBallFillMask,
} from './trappedBallFill';
import type { FillMaskResult } from '../comicFlatting';

export type FlattingWorkerRequest =
  | {
      id: number;
      op: 'smart-bucket';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      targetData: Uint8ClampedArray | null;
      width: number;
      height: number;
      seedX: number;
      seedY: number;
      expandPx: number;
      gapClosePx: number;
      tolerance: number;
      useReferenceLayers: boolean;
    }
  | {
      id: number;
      op: 'close-and-fill';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      width: number;
      height: number;
      polygon: Array<{ x: number; y: number }>;
      expandPx: number;
      gapClosePx: number;
      tolerance: number;
    }
  | {
      id: number;
      op: 'scribble-solve';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      width: number;
      height: number;
      scribbles: FlattingScribbleStroke[];
      expandPx: number;
      gapClosePx: number;
      tolerance: number;
    }
  | {
      id: number;
      op: 'gap-hunt';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      flatData: Uint8ClampedArray;
      width: number;
      height: number;
      gapClosePx: number;
      tolerance: number;
      maxPocketAreaPx?: number;
    }
  | {
      id: number;
      op: 'gap-autofill';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      flatData: Uint8ClampedArray;
      width: number;
      height: number;
      expandPx: number;
      gapClosePx: number;
      tolerance: number;
      maxPocketAreaPx?: number;
      fallbackColor?: string;
    }
  | {
      id: number;
      op: 'unfill-sweep';
      epochKey: string;
      refData: Uint8ClampedArray | null;
      flatData: Uint8ClampedArray;
      width: number;
      height: number;
      points: Array<{ x: number; y: number }>;
      brushRadius: number;
      expandPx: number;
      gapClosePx: number;
      tolerance: number;
    }
  | { id: number; op: 'clear-cache' };

export type FlattingWorkerResponse =
  | { id: number; op: 'mask'; result: FillMaskResult }
  | {
      id: number;
      op: 'rgba';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      bounds: { minX: number; minY: number; maxX: number; maxY: number };
      filledPixels: number;
      filledPockets?: number;
    }
  | { id: number; op: 'gap-report'; report: GapHuntReport }
  | { id: number; op: 'ok' }
  | { id: number; op: 'error'; message: string };

/** Pure dispatcher shared between Web Worker and synchronous Vitest fallback. */
export function executeFlattingRequest(
  cache: ReferenceAnalysisCache,
  req: FlattingWorkerRequest,
): FlattingWorkerResponse {
  if (req.op === 'clear-cache') {
    cache.clear();
    return { id: req.id, op: 'ok' };
  }

  const analysis = cache.getOrCompute(
    req.epochKey,
    req.refData,
    req.width,
    req.height,
    req.tolerance,
    req.gapClosePx,
  );
  if (!analysis) {
    return { id: req.id, op: 'error', message: 'Reference image required to populate flatting cache.' };
  }

  if (req.op === 'smart-bucket') {
    const result = computeTrappedBallFillMask(analysis, req.targetData, req.seedX, req.seedY, {
      expandPx: req.expandPx,
      gapClosePx: req.gapClosePx,
      tolerance: req.tolerance,
      useReferenceLayers: req.useReferenceLayers,
    });
    return { id: req.id, op: 'mask', result };
  }

  if (req.op === 'close-and-fill') {
    const result = computeFrontierCloseAndFillMask(analysis, req.polygon, {
      expandPx: req.expandPx,
      gapClosePx: req.gapClosePx,
    });
    return { id: req.id, op: 'mask', result };
  }

  if (req.op === 'scribble-solve') {
    const res = solveScribbleQuickFlat(analysis, req.scribbles, {
      gapClosePx: req.gapClosePx,
      expandPx: req.expandPx,
    });
    return {
      id: req.id,
      op: 'rgba',
      rgba: res.rgba,
      width: res.width,
      height: res.height,
      bounds: res.bounds,
      filledPixels: res.filledPixels,
    };
  }

  if (req.op === 'gap-hunt') {
    const report = findMissedFlatPockets(analysis, req.flatData, {
      maxPocketAreaPx: req.maxPocketAreaPx,
    });
    return { id: req.id, op: 'gap-report', report };
  }

  if (req.op === 'gap-autofill') {
    const res = buildAutoFillMissedPocketsRgba(analysis, req.flatData, {
      maxPocketAreaPx: req.maxPocketAreaPx,
      expandPx: req.expandPx,
      fallbackColor: req.fallbackColor,
    });
    return {
      id: req.id,
      op: 'rgba',
      rgba: res.rgba,
      width: req.width,
      height: req.height,
      bounds: res.bounds,
      filledPixels: res.filledPixels,
      filledPockets: res.filledPockets,
    };
  }

  const sweep = computeUnfilledSweepMask(analysis, req.flatData, req.points, req.brushRadius, {
    expandPx: req.expandPx,
  });
  return { id: req.id, op: 'mask', result: sweep };
}

// Worker runtime bootstrap (no-op when imported directly in Vitest/main thread).
const workerGlobal = typeof self !== 'undefined' && typeof window === 'undefined'
  ? (self as unknown as {
      onmessage: ((ev: MessageEvent<FlattingWorkerRequest>) => void) | null;
      postMessage: (msg: FlattingWorkerResponse, transfer?: Transferable[]) => void;
    })
  : null;

if (workerGlobal && typeof workerGlobal.postMessage === 'function') {
  const workerCache = new ReferenceAnalysisCache();
  workerGlobal.onmessage = (ev: MessageEvent<FlattingWorkerRequest>) => {
    try {
      const response = executeFlattingRequest(workerCache, ev.data);
      const transfer: Transferable[] = [];
      if (response.op === 'mask') transfer.push(response.result.mask.buffer);
      else if (response.op === 'rgba') transfer.push(response.rgba.buffer);
      workerGlobal.postMessage(response, transfer);
    } catch (err) {
      workerGlobal.postMessage({
        id: ev.data.id,
        op: 'error',
        message: err instanceof Error ? err.message : 'Flatting worker error',
      });
    }
  };
}
