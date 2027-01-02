/**
 * Keyboard shortcuts hook for DrawingStudio (tools, undo/redo, brush size, fit view).
 * Kept out of `useDrawingStudioController` so the main controller stays compact.
 */
import { useEffect, useRef, type RefObject } from 'react';

import type { CanvasEnginePort } from '../engine/canvasEnginePort';
import type { BrushPhysicsParams, ToolId } from '../types';

function brushSizeStep(current: number): number {
  if (current < 20) return 1;
  if (current < 60) return 3;
  return 8;
}

const TEXT_INPUT_TYPES = new Set([
  '',
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
]);

function isTextEntryTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  if (target.isContentEditable || target.closest('[contenteditable="true"], textarea, select')) return true;
  const input = target.closest('input');
  if (!input) return false;
  return TEXT_INPUT_TYPES.has((input.type || '').toLowerCase());
}

export function useStudioShortcuts(opts: {
  engineRef: RefObject<CanvasEnginePort | null>;
  activeTool: ToolId;
  brushSize: number;
  setTool: (tool: ToolId) => void;
  tuneBrushParams: (patch: Partial<BrushPhysicsParams>) => void;
  onSwapColors?: () => void;
  onToggleFlipHorizontal?: () => void;
  onToggleCleanCanvas?: () => void;
}): void {
  const {
    engineRef,
    activeTool,
    brushSize,
    setTool,
    tuneBrushParams,
    onSwapColors,
    onToggleFlipHorizontal,
    onToggleCleanCanvas,
  } = opts;
  const activeToolRef = useRef<ToolId>(activeTool);
  const altPrevToolRef = useRef<ToolId | null>(null);

  useEffect(() => {
    activeToolRef.current = activeTool;
  }, [activeTool]);

  useEffect(() => {
    const restoreAltTool = (): void => {
      if (altPrevToolRef.current !== null) {
        const prev = altPrevToolRef.current;
        altPrevToolRef.current = null;
        setTool(prev);
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (isTextEntryTarget(target)) return;
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) engineRef.current?.redo();
        else engineRef.current?.undo();
        return;
      }
      if (meta && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        engineRef.current?.redo();
        return;
      }
      if (meta) return;

      if (event.key === 'Alt' && !event.repeat && activeToolRef.current !== 'eyedropper') {
        altPrevToolRef.current = activeToolRef.current;
        setTool('eyedropper');
        return;
      }

      if (event.key === 'Tab' && !event.shiftKey && onToggleCleanCanvas) {
        const active = document.activeElement as HTMLElement | null;
        const modalOpen = Boolean(document.querySelector('[role="dialog"], .MuiPopover-root, .MuiMenu-root'));
        const onCanvas =
          !active || active === document.body || Boolean(active.closest('.lyrefly-studio-canvas-host'));
        if (onCanvas && !modalOpen) {
          event.preventDefault();
          onToggleCleanCanvas();
          return;
        }
      }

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
      else if (k === 'h' && onToggleFlipHorizontal) onToggleFlipHorizontal();
      else if (k === '0') engineRef.current?.fitToView();
      else if (k === '[') tuneBrushParams({ size: Math.max(2, brushSize - brushSizeStep(brushSize)) });
      else if (k === ']') tuneBrushParams({ size: Math.min(240, brushSize + brushSizeStep(brushSize)) });
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === 'Alt') restoreAltTool();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', restoreAltTool);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', restoreAltTool);
    };
  }, [brushSize, engineRef, onSwapColors, onToggleCleanCanvas, onToggleFlipHorizontal, setTool, tuneBrushParams]);
}
