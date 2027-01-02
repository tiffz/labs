/**
 * Focused React hook owning Phase 2 frontier flatting UI workflows
 * (ColorDrop drag-and-slide, Scribble Quick-Flat, and Deterministic Gap Hunter)
 * strictly over `CanvasEnginePort` so `useDrawingStudioController` stays compact.
 */
import { useCallback, useState, type RefObject } from 'react';

import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import type { FlattingOptions } from '../types';

export interface ColorDropUiState {
  active: boolean;
  gapClosePx: number;
  color: string;
}

export function useStudioFlatting(
  engineRef: RefObject<CanvasEnginePort | null>,
  activeColor: string,
  flattingOptions: FlattingOptions,
  updateFlattingOptions: (patch: Partial<FlattingOptions>) => void,
  onNotice?: (msg: string) => void,
) {
  const [scribbleBgMode, setScribbleBgMode] = useState(false);
  const [colorDropState, setColorDropState] = useState<ColorDropUiState | null>(null);

  const toggleScribbleBgMode = useCallback(() => {
    setScribbleBgMode((prev) => {
      const next = !prev;
      engineRef.current?.setScribbleClearMode(next);
      return next;
    });
  }, [engineRef]);

  const clearScribbles = useCallback(() => {
    engineRef.current?.clearFlattingScribbles();
  }, [engineRef]);

  const solveScribbles = useCallback(() => {
    void engineRef.current?.solveFlattingScribbles();
  }, [engineRef]);

  const huntMissedPockets = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    onNotice?.('Scanning for missed spots…');
    void engine
      .huntMissedFlatPockets()
      .then((count) => {
        if (count === 0) onNotice?.('No missed spots found');
        else onNotice?.('');
      })
      .catch(() => {
        onNotice?.('Could not scan for missed spots');
      });
  }, [engineRef, onNotice]);

  const autoFillMissedPockets = useCallback(() => {
    void engineRef.current?.autoFillMissedFlatPockets();
  }, [engineRef]);

  const dismissMissedPockets = useCallback(() => {
    engineRef.current?.clearMissedFlatPockets();
  }, [engineRef]);

  const handleColorDropMove = useCallback(
    (clientX: number, clientY: number, slideDeltaX: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const adjustedGap = Math.max(
        0,
        Math.min(28, Math.round(flattingOptions.gapClosePx + slideDeltaX / 12)),
      );
      setColorDropState({ active: true, gapClosePx: adjustedGap, color: activeColor });
      void engine.previewColorDropAtClient(clientX, clientY, activeColor, adjustedGap);
    },
    [activeColor, engineRef, flattingOptions.gapClosePx],
  );

  const handleColorDropCommit = useCallback(() => {
    const engine = engineRef.current;
    if (colorDropState && colorDropState.gapClosePx !== flattingOptions.gapClosePx) {
      updateFlattingOptions({ gapClosePx: colorDropState.gapClosePx });
    }
    setColorDropState(null);
    engine?.commitColorDrop();
  }, [colorDropState, engineRef, flattingOptions.gapClosePx, updateFlattingOptions]);

  const handleColorDropCancel = useCallback(() => {
    setColorDropState(null);
    engineRef.current?.cancelColorDrop();
  }, [engineRef]);

  return {
    scribbleBgMode,
    toggleScribbleBgMode,
    clearScribbles,
    solveScribbles,
    huntMissedPockets,
    autoFillMissedPockets,
    dismissMissedPockets,
    colorDropState,
    handleColorDropMove,
    handleColorDropCommit,
    handleColorDropCancel,
  };
}
