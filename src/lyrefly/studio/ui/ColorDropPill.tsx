/**
 * Procreate-style ColorDrop active-color pill for StudioTopBar:
 *  - Normal click/tap opens the ScopedPalettePopover.
 *  - Dragging >= 10 px onto the canvas activates live ColorDrop; pausing over a
 *    region previews the frontier fill and sliding horizontally adjusts gap closing
 *    (0..28 px) before lifting to commit atomically.
 */
import Tooltip from '@mui/material/Tooltip';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';

export type ColorDropPillProps = {
  activeColor: string;
  paletteOpen: boolean;
  onOpenPalette: (anchor: HTMLElement) => void;
  onColorDropMove?: (clientX: number, clientY: number, slideDeltaX: number) => void;
  onColorDropCommit?: () => void;
  onColorDropCancel?: () => void;
};

const SETTLE_HOLD_MS = 220;

export function ColorDropPill({
  activeColor,
  paletteOpen,
  onOpenPalette,
  onColorDropMove,
  onColorDropCommit,
  onColorDropCancel,
}: ColorDropPillProps): ReactElement {
  const [ghost, setGhost] = useState<{ x: number; y: number; settled: boolean } | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    dragging: boolean;
    anchorX: number | null;
    anchorY: number | null;
    settled: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const clearSettleTimer = (): void => {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  };

  useEffect(() => clearSettleTimer, []);

  const isInsideCanvasViewport = (clientX: number, clientY: number): boolean => {
    const canvas = document.querySelector<HTMLElement>('.lyrefly-canvas-viewport');
    if (!canvas) return true;
    const rect = canvas.getBoundingClientRect();
    return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
  };

  const scheduleSettle = (clientX: number, clientY: number): void => {
    clearSettleTimer();
    if (!isInsideCanvasViewport(clientX, clientY)) return;
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      const drag = dragRef.current;
      if (!drag || !drag.dragging || drag.settled) return;
      drag.settled = true;
      drag.anchorX = clientX;
      drag.anchorY = clientY;
      setGhost({ x: clientX, y: clientY, settled: true });
      onColorDropMove?.(clientX, clientY, 0);
    }, SETTLE_HOLD_MS);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (e.button === 2 || !onColorDropMove) return;
    clearSettleTimer();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      dragging: false,
      anchorX: null,
      anchorY: null,
      settled: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without capture support.
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    if (!drag.dragging) {
      if (dist < 10) return;
      drag.dragging = true;
      suppressNextClickRef.current = true;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      scheduleSettle(e.clientX, e.clientY);
    } else if (drag.settled && drag.anchorY !== null && Math.abs(e.clientY - drag.anchorY) > 28) {
      // Vertical relocation exits horizontal threshold slide so artists can re-aim freely.
      drag.settled = false;
      drag.anchorX = null;
      drag.anchorY = null;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      scheduleSettle(e.clientX, e.clientY);
    } else if (!drag.settled) {
      if (Math.hypot(e.clientX - drag.lastX, e.clientY - drag.lastY) > 4) {
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        scheduleSettle(e.clientX, e.clientY);
      }
    }

    const slideDeltaX = drag.settled && drag.anchorX !== null ? e.clientX - drag.anchorX : 0;
    setGhost({ x: e.clientX, y: e.clientY, settled: drag.settled });
    onColorDropMove?.(
      drag.settled && drag.anchorX !== null ? drag.anchorX : e.clientX,
      drag.settled && drag.anchorY !== null ? drag.anchorY : e.clientY,
      slideDeltaX,
    );
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    clearSettleTimer();
    dragRef.current = null;
    if (drag.dragging) {
      setGhost(null);
      onColorDropCommit?.();
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    clearSettleTimer();
    dragRef.current = null;
    if (drag.dragging) {
      setGhost(null);
      onColorDropCancel?.();
    }
  };

  return (
    <>
      <Tooltip title="Color palettes (drag onto canvas to fill)" enterDelay={450} disableFocusListener disableTouchListener>
        <button
          type="button"
          className={`lyrefly-studio-color-dot ${paletteOpen ? 'lyrefly-studio-tool--open' : ''}`}
          aria-label="Color palettes"
          aria-haspopup="dialog"
          aria-expanded={paletteOpen}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onClick={(e) => {
            if (suppressNextClickRef.current) {
              suppressNextClickRef.current = false;
              return;
            }
            onOpenPalette(e.currentTarget);
          }}
          data-testid="lyrefly-studio-color-dot"
        >
          <span className="lyrefly-studio-color-dot__swatch" style={{ backgroundColor: activeColor }} />
        </button>
      </Tooltip>
      {ghost ? (
        <div
          className={`lyrefly-colordrop-orb ${ghost.settled ? 'lyrefly-colordrop-orb--settled' : ''}`}
          style={{
            backgroundColor: activeColor,
            left: `${ghost.x}px`,
            top: `${ghost.y}px`,
          }}
          aria-hidden="true"
        />
      ) : null}
    </>
  );
}
