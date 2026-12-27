import { useLayoutEffect, type RefObject } from 'react';
import type { ParsedRhythm } from '../../shared/rhythm/types';
import type { SyllableHit } from '../utils/prosodyEngineTypes';
import { layoutLyricScore } from '../utils/vexLayout';

/** Give a score's box its final height before the score draws, so nothing below it jumps. */
export function useLyricScoreSpace(
  containerRef: RefObject<HTMLDivElement | null>,
  rhythm: ParsedRhythm,
  hitMap: ReadonlyMap<string, SyllableHit>,
  zoomLevel: number
): void {
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || rhythm.measures.length === 0) return;
    const { pixelHeight } = layoutLyricScore({
      rhythm,
      hitMap,
      zoomLevel,
      containerPixelWidth: container.clientWidth,
    });
    container.style.height = `${pixelHeight}px`;
  }, [containerRef, rhythm, hitMap, zoomLevel]);
}
