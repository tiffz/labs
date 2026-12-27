import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ParsedRhythm } from '../../shared/rhythm/types';
import type { SyllableHit } from '../utils/prosodyEngineTypes';
import { layoutLyricScore } from '../utils/vexLayout';

/**
 * Give a score's box its final height before the score draws, so nothing below it jumps. Returns the
 * width to draw at, which follows the box as a phone turns or a window resizes, or null while the
 * box has none.
 */
export function useLyricScoreSpace(
  containerRef: RefObject<HTMLDivElement | null>,
  rhythm: ParsedRhythm,
  hitMap: ReadonlyMap<string, SyllableHit>,
  zoomLevel: number
): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      // A hidden box measures 0. Keep the last width, or it would redraw for no space at all.
      if (container.clientWidth > 0) setWidth(container.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || width === null || rhythm.measures.length === 0) return;
    const { pixelHeight } = layoutLyricScore({
      rhythm,
      hitMap,
      zoomLevel,
      containerPixelWidth: width,
    });
    container.style.height = `${pixelHeight}px`;
  }, [containerRef, rhythm, hitMap, zoomLevel, width]);

  return width;
}
