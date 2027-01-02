/**
 * Calm floating View HUD pill (zoom %, rotation angle, horizontal flip indicator)
 * and Clean Canvas exit chip for DrawingStudio.
 *
 * Stays hidden while the page sits at default unrotated, unflipped fit-to-view so
 * the resting canvas keeps zero extra chrome clutter.
 */
import FlipIcon from '@mui/icons-material/Flip';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import RotateLeftIcon from '@mui/icons-material/RotateLeft';
import type { ReactElement } from 'react';

import type { ViewportTransform } from '../types';

export type StudioViewHudProps = {
  transform: ViewportTransform;
  fitScale: number;
  cleanCanvas: boolean;
  onFitToView: () => void;
  onResetRotation: () => void;
  onToggleFlipHorizontal: () => void;
  onExitCleanCanvas: () => void;
};

export function StudioViewHud({
  transform,
  fitScale,
  cleanCanvas,
  onFitToView,
  onResetRotation,
  onToggleFlipHorizontal,
  onExitCleanCanvas,
}: StudioViewHudProps): ReactElement | null {
  const zoomPct = Math.round(transform.scale * 100);
  const rawDeg = Math.round((transform.rotation * 180) / Math.PI) % 360;
  const deg = rawDeg > 180 ? rawDeg - 360 : rawDeg < -180 ? rawDeg + 360 : rawDeg;
  const isRotated = Math.abs(deg) >= 1;
  const isFlipped = Boolean(transform.flipX);
  const isZoomedOffFit = fitScale > 0 && Math.abs(transform.scale - fitScale) / fitScale > 0.04;

  const showViewPill = isRotated || isFlipped || isZoomedOffFit;

  if (!cleanCanvas && !showViewPill) return null;

  return (
    <>
      {cleanCanvas ? (
        <button
          type="button"
          className="lyrefly-clean-exit-btn"
          onClick={onExitCleanCanvas}
          data-testid="lyrefly-clean-canvas-exit"
        >
          <FullscreenExitIcon sx={{ fontSize: 16 }} />
          <span>Show tools</span>
        </button>
      ) : null}

      {showViewPill ? (
        <div className="lyrefly-view-hud" role="status" aria-live="polite" data-testid="lyrefly-view-hud">
          <button
            type="button"
            className="lyrefly-view-hud__btn"
            onClick={onFitToView}
            title="Fit page to screen (0)"
            data-testid="lyrefly-view-hud-zoom"
          >
            {zoomPct}%
          </button>
          {isRotated ? (
            <button
              type="button"
              className="lyrefly-view-hud__btn"
              onClick={onResetRotation}
              title="Reset canvas rotation"
              data-testid="lyrefly-view-hud-rotate"
            >
              <RotateLeftIcon sx={{ fontSize: 13 }} />
              <span>{deg}°</span>
            </button>
          ) : null}
          {isFlipped ? (
            <button
              type="button"
              className="lyrefly-view-hud__btn lyrefly-view-hud__btn--accent"
              onClick={onToggleFlipHorizontal}
              title="Unflip canvas horizontally (H)"
              data-testid="lyrefly-view-hud-flip"
            >
              <FlipIcon sx={{ fontSize: 13 }} />
              <span>Flipped</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
