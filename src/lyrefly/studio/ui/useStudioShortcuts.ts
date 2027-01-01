/**
 * Keyboard shortcuts hook for DrawingStudio (tools, undo/redo, brush size, fit view).
 * Kept out of `useDrawingStudioController` so the main controller stays compact.
 */
import { useEffect, type RefObject } from 'react';

import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import type { BrushPhysicsParams, ToolId } from '../types';

export function useStudioShortcuts(opts: {
  engineRef: RefObject<CanvasEnginePort | null>;
  brushSize: number;
  setTool: (tool: ToolId) => void;
  tuneBrushParams: (patch: Partial<BrushPhysicsParams>) => void;
  onSwapColors?: () => void;
}): void {
  const { engineRef, brushSize, setTool, tuneBrushParams, onSwapColors } = opts;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) engineRef.current?.redo();
        else engineRef.current?.undo();
        return;
      }
      if (meta) return;
      if (event.key === 'Escape' || event.key === 'Enter') {
        engineRef.current?.dismissQuickShape();
        return;
      }
      const k = event.key.toLowerCase();
      if (k === 'b') setTool('pen');
      else if (k === 'e') setTool('eraser');
      else if (k === 'l') setTool('lasso-fill');
      else if (k === 'g') setTool('bucket');
      else if (k === 'i') setTool('eyedropper');
      else if (k === 'x' && onSwapColors) onSwapColors();
      else if (k === '0') engineRef.current?.fitToView();
      else if (k === '[') tuneBrushParams({ size: Math.max(2, brushSize - 3) });
      else if (k === ']') tuneBrushParams({ size: Math.min(80, brushSize + 3) });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [brushSize, engineRef, onSwapColors, setTool, tuneBrushParams]);
}
