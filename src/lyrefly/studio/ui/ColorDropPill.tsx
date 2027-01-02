/**
 * Procreate-style ColorDrop active-color pill for StudioTopBar:
 *  - Normal click/tap opens the ScopedPalettePopover.
 *  - Dragging >= 10 px onto the canvas activates live ColorDrop; pausing over a
 *    region previews the frontier fill and sliding horizontally adjusts gap closing
 *    (0..28 px) before lifting to commit atomically.
 */
import Tooltip from '@mui/material/Tooltip';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';

export type ColorDropPillProps = {
  activeColor: string;
  paletteOpen: boolean;
  onOpenPalette: (anchor: HTMLElement) => void;
  onColorDropMove?: (clientX: number, clientY: number, slideDeltaX: number) => void;
  onColorDropCommit?: () => void;
  onColorDropCancel?: () => void;
};

export function ColorDropPill({
  activeColor,
  paletteOpen,
  onOpenPalette,
  onColorDropMove,
  onColorDropCommit,
  onColorDropCancel,
}: ColorDropPillProps): ReactElement {
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    dragging: boolean;
    anchorX: number | null;
    anchorY: number | null;
    settledAt: number | null;
    lastMoveAt: number;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (e.button === 2 || !onColorDropMove) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
      anchorX: null,
      anchorY: null,
      settledAt: null,
      lastMoveAt: performance.now(),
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
    }
    const now = performance.now();
    if (drag.anchorX === null || drag.anchorY === null) {
      drag.anchorX = e.clientX;
      drag.anchorY = e.clientY;
    }
    const slideDeltaX =
      drag.settledAt !== null ? e.clientX - drag.anchorX : 0;

    if (drag.settledAt === null && now - drag.lastMoveAt > 180) {
      drag.settledAt = now;
      drag.anchorX = e.clientX;
      drag.anchorY = e.clientY;
    }
    drag.lastMoveAt = now;
    setGhost({ x: e.clientX, y: e.clientY });
    onColorDropMove?.(drag.settledAt !== null ? drag.anchorX : e.clientX, drag.settledAt !== null ? drag.anchorY : e.clientY, slideDeltaX);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.dragging) {
      setGhost(null);
      onColorDropCommit?.();
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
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
          className="lyrefly-colordrop-orb"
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
