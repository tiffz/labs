import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import Box from '@mui/material/Box';
import type { PianoScore } from '../../shared/music/scoreTypes';
import type { MelodiaStaffLayout } from './melodiaStaffDraw';

export type { MelodiaNoteFrame, MelodiaStaffLayout } from './melodiaStaffDraw';

export interface MelodiaStaffProps {
  score: PianoScore;
  width?: number;
  height?: number;
  showSolfege?: boolean;
  solfegeOpacity?: number;
  highlightIndex?: number | null;
  onLayout?: (layout: MelodiaStaffLayout) => void;
  children?: ReactNode;
}

/**
 * Treble staff renderer for the first measure of `score`.
 *
 * Notable behaviour:
 * - Tags every rendered note head with `data-note-index="i"` so overlays
 *   (ink trace, heat map, glow) can target it without re-walking VexFlow.
 * - Optionally renders movable-do solfège labels under each note.
 * - Reports a layout `{ noteFrames, yForMidi, ... }` via `onLayout` after every
 *   render so callers can place SVG overlays in the same coordinate system.
 */
export default function MelodiaStaff({
  score,
  width = 480,
  height,
  showSolfege = false,
  solfegeOpacity = 1,
  highlightIndex = null,
  onLayout,
  children,
}: MelodiaStaffProps): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null);
  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;
  const computedHeight = height ?? Math.round(width * 0.36);
  const [layoutTick, setLayoutTick] = useState(0);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    let cancelled = false;
    void (async () => {
      const { drawStaff, loadStaffFonts } = await import('./melodiaStaffDraw');
      await loadStaffFonts();
      if (cancelled) return;
      const host = hostRef.current;
      if (!host) return;
      const layout = drawStaff(host, score, width, computedHeight, showSolfege);
      onLayoutRef.current?.(layout);
      setLayoutTick((t) => t + 1);
    })();
    return () => {
      cancelled = true;
    };
  }, [score, width, computedHeight, showSolfege]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    el.querySelectorAll('text.vf-Annotation, text.vf-annotation').forEach(
      (node) => {
        (node as SVGTextElement).style.opacity = String(
          Math.max(0, Math.min(1, solfegeOpacity))
        );
      }
    );
  }, [solfegeOpacity, layoutTick]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    el.querySelectorAll('g.vf-stavenote.melodia-note-glow').forEach((g) => {
      g.classList.remove('melodia-note-glow');
    });
    if (highlightIndex === null || highlightIndex === undefined) return;
    const target = el.querySelector(
      `g.vf-stavenote[data-note-index="${String(highlightIndex)}"]`
    );
    if (target) target.classList.add('melodia-note-glow');
  }, [highlightIndex, layoutTick]);

  const wrapperSx = useMemo(
    () => ({
      maxWidth: width,
      mx: 'auto',
      width: '100%',
      position: 'relative' as const,
    }),
    [width]
  );

  return (
    <Box className="melodia-staff-stack" sx={wrapperSx}>
      {/* The ratio holds the staff's space while its code and fonts load. */}
      <Box
        ref={hostRef}
        sx={{ width: '100%', aspectRatio: `${width} / ${computedHeight}` }}
      />
      {children}
    </Box>
  );
}
