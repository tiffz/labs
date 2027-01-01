/**
 * Reference-layer ink analysis cache (ink strength, binary mask, 2D EDT, and
 * skeleton virtual closure walls).
 *
 * Keyed by `(epochKey, width, height, tolerance, gapClosePx)`:
 *  - Reuses the exact O(N) 2D EDT across repeated bucket taps, Continuous Drag-Fill,
 *    and ColorDrop threshold/gap slides when the Reference ink layer has not changed.
 *  - Only recomputes fast skeleton closure walls when `gapClosePx` changes.
 */
import {
  buildBinaryInkMask,
  computeEuclideanDistanceTransform,
  extractInkStrengthField,
} from './edt';
import { buildSkeletonClosureWalls } from './skeletonClosure';

export interface ReferenceAnalysis {
  epochKey: string;
  width: number;
  height: number;
  tolerance: number;
  gapClosePx: number;
  inkStrength: Uint8Array;
  inkMask: Uint8Array;
  edt: Float32Array;
  virtualWalls: Uint8Array;
}

export class ReferenceAnalysisCache {
  private base: {
    epochKey: string;
    width: number;
    height: number;
    tolerance: number;
    inkStrength: Uint8Array;
    inkMask: Uint8Array;
    edt: Float32Array;
  } | null = null;

  private closure: {
    epochKey: string;
    tolerance: number;
    gapClosePx: number;
    virtualWalls: Uint8Array;
  } | null = null;

  /** Returns cached analysis when `(epochKey, tolerance, gapClosePx)` match, else computes incrementally. */
  getOrCompute(
    epochKey: string,
    refData: Uint8ClampedArray | null,
    width: number,
    height: number,
    tolerance: number,
    gapClosePx: number,
  ): ReferenceAnalysis | null {
    const tol = Math.round(tolerance);
    const gap = Math.max(0, Math.min(32, Math.round(gapClosePx)));

    const baseHit =
      this.base !== null &&
      this.base.epochKey === epochKey &&
      this.base.width === width &&
      this.base.height === height &&
      this.base.tolerance === tol;

    if (!baseHit) {
      if (!refData) return null;
      const inkStrength = extractInkStrengthField(refData, width, height);
      const inkMask = buildBinaryInkMask(inkStrength, tol);
      const edt = computeEuclideanDistanceTransform(inkMask, width, height);
      this.base = { epochKey, width, height, tolerance: tol, inkStrength, inkMask, edt };
      this.closure = null;
    }

    const base = this.base!;
    const closureHit =
      this.closure !== null &&
      this.closure.epochKey === epochKey &&
      this.closure.tolerance === tol &&
      this.closure.gapClosePx === gap;

    if (!closureHit) {
      const virtualWalls =
        gap > 0
          ? buildSkeletonClosureWalls(base.inkMask, width, height, gap)
          : new Uint8Array(width * height);
      this.closure = { epochKey, tolerance: tol, gapClosePx: gap, virtualWalls };
    }

    return {
      epochKey,
      width,
      height,
      tolerance: tol,
      gapClosePx: gap,
      inkStrength: base.inkStrength,
      inkMask: base.inkMask,
      edt: base.edt,
      virtualWalls: this.closure!.virtualWalls,
    };
  }

  hasCachedEpoch(epochKey: string, tolerance: number): boolean {
    return (
      this.base !== null &&
      this.base.epochKey === epochKey &&
      this.base.tolerance === Math.round(tolerance)
    );
  }

  clear(): void {
    this.base = null;
    this.closure = null;
  }
}

/** One-shot helper for pure unit tests and non-cached callers. */
export function analyzeReferenceImage(
  refData: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number,
  gapClosePx: number,
  epochKey = 'oneshot',
): ReferenceAnalysis {
  const cache = new ReferenceAnalysisCache();
  return cache.getOrCompute(epochKey, refData, width, height, tolerance, gapClosePx)!;
}
