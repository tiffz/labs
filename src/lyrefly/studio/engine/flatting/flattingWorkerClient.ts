/**
 * Main-thread client for `flattingWorker.ts` with zero-copy ArrayBuffer transfers,
 * reference-layer `mutationEpoch` caching, and seamless synchronous fallback when
 * Web Workers are unavailable (e.g. Vitest/jsdom).
 */
import { ReferenceAnalysisCache } from './flattingCache';
import {
  executeFlattingRequest,
  type FlattingWorkerRequest,
  type FlattingWorkerResponse,
} from './flattingWorker';
import type { GapHuntReport } from './gapHunter';
import type { FlattingScribbleStroke } from './scribbleQuickFlat';
import type { FillMaskResult } from '../comicFlatting';

export interface RgbaFillPatch {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  filledPixels: number;
  filledPockets?: number;
}

export class FlattingWorkerClient {
  private worker: Worker | null = null;
  private fallbackCache = new ReferenceAnalysisCache();
  private nextId = 1;
  private pending = new Map<
    number,
    {
      req: FlattingWorkerRequest;
      transferred: boolean;
      resolve: (res: FlattingWorkerResponse) => void;
      resolveFallback: (res: FlattingWorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();
  private lastEpochKey: string | null = null;
  private lastTolerance: number | null = null;

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
    try {
      const worker = new Worker(new URL('./flattingWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<FlattingWorkerResponse>) => {
        const entry = this.pending.get(ev.data.id);
        if (!entry) return;
        this.pending.delete(ev.data.id);
        if (ev.data.op === 'error') {
          entry.reject(new Error(ev.data.message));
        } else {
          entry.resolve(ev.data);
        }
      };
      worker.onerror = () => {
        const pendingEntries = Array.from(this.pending.values());
        this.pending.clear();
        this.worker = null;
        this.lastEpochKey = null;
        this.lastTolerance = null;
        for (const p of pendingEntries) {
          if (p.transferred) {
            p.reject(new Error('Flatting worker failed after transferring pixel buffers'));
            continue;
          }
          try {
            const res = executeFlattingRequest(this.fallbackCache, p.req);
            if (res.op === 'error') p.reject(new Error(res.message));
            else p.resolveFallback(res);
          } catch (err) {
            p.reject(err instanceof Error ? err : new Error('Flatting fallback failed'));
          }
        }
      };
      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  /** Returns true when the worker already holds the EDT for `(epochKey, tolerance)`. */
  hasCachedReference(epochKey: string, tolerance: number): boolean {
    const tol = Math.round(tolerance);
    if (this.worker) {
      return this.lastEpochKey === epochKey && this.lastTolerance === tol;
    }
    return this.fallbackCache.hasCachedEpoch(epochKey, tol);
  }

  private dispatch(req: FlattingWorkerRequest): Promise<FlattingWorkerResponse> {
    const worker = this.ensureWorker();
    if (!worker) {
      const res = executeFlattingRequest(this.fallbackCache, req);
      if (res.op === 'error') return Promise.reject(new Error(res.message));
      if (req.op !== 'clear-cache') {
        this.lastEpochKey = req.epochKey;
        this.lastTolerance = Math.round(req.tolerance);
      }
      return Promise.resolve(res);
    }

    return new Promise<FlattingWorkerResponse>((resolve, reject) => {
      // Avoid detaching buffers until worker has proved alive (after first successful op),
      // so fallback on cold-start worker errors still has intact pixel arrays.
      const transfer: Transferable[] = [];
      if (this.lastEpochKey !== null) {
        if ('refData' in req && req.refData) transfer.push(req.refData.buffer);
        if ('flatData' in req && req.flatData) transfer.push(req.flatData.buffer);
      }
      this.pending.set(req.id, {
        req,
        transferred: transfer.length > 0,
        resolve: (res) => {
          if (req.op !== 'clear-cache') {
            this.lastEpochKey = req.epochKey;
            this.lastTolerance = Math.round(req.tolerance);
          }
          resolve(res);
        },
        resolveFallback: resolve,
        reject,
      });

      worker.postMessage(req, transfer);
    });
  }

  async smartBucket(params: {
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
  }): Promise<FillMaskResult> {
    const res = await this.dispatch({ id: this.nextId++, op: 'smart-bucket', ...params });
    if (res.op !== 'mask') throw new Error('Unexpected worker response for smart-bucket.');
    return res.result;
  }

  async closeAndFill(params: {
    epochKey: string;
    refData: Uint8ClampedArray | null;
    width: number;
    height: number;
    polygon: Array<{ x: number; y: number }>;
    expandPx: number;
    gapClosePx: number;
    tolerance: number;
  }): Promise<FillMaskResult> {
    const res = await this.dispatch({ id: this.nextId++, op: 'close-and-fill', ...params });
    if (res.op !== 'mask') throw new Error('Unexpected worker response for close-and-fill.');
    return res.result;
  }

  async solveScribbles(params: {
    epochKey: string;
    refData: Uint8ClampedArray | null;
    width: number;
    height: number;
    scribbles: FlattingScribbleStroke[];
    expandPx: number;
    gapClosePx: number;
    tolerance: number;
  }): Promise<RgbaFillPatch> {
    const res = await this.dispatch({ id: this.nextId++, op: 'scribble-solve', ...params });
    if (res.op !== 'rgba') throw new Error('Unexpected worker response for scribble-solve.');
    return res;
  }

  async huntGaps(params: {
    epochKey: string;
    refData: Uint8ClampedArray | null;
    flatData: Uint8ClampedArray;
    width: number;
    height: number;
    gapClosePx: number;
    tolerance: number;
    maxPocketAreaPx?: number;
  }): Promise<GapHuntReport> {
    const res = await this.dispatch({ id: this.nextId++, op: 'gap-hunt', ...params });
    if (res.op !== 'gap-report') throw new Error('Unexpected worker response for gap-hunt.');
    return res.report;
  }

  async autoFillGaps(params: {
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
  }): Promise<RgbaFillPatch> {
    const res = await this.dispatch({ id: this.nextId++, op: 'gap-autofill', ...params });
    if (res.op !== 'rgba') throw new Error('Unexpected worker response for gap-autofill.');
    return res;
  }

  async unfillSweep(params: {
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
  }): Promise<FillMaskResult> {
    const res = await this.dispatch({ id: this.nextId++, op: 'unfill-sweep', ...params });
    if (res.op !== 'mask') throw new Error('Unexpected worker response for unfill-sweep.');
    return res.result;
  }

  clearCache(): void {
    this.lastEpochKey = null;
    this.lastTolerance = null;
    this.fallbackCache.clear();
    if (this.worker) {
      this.worker.postMessage({ id: this.nextId++, op: 'clear-cache' } satisfies FlattingWorkerRequest);
    }
  }

  dispose(): void {
    this.clearCache();
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
