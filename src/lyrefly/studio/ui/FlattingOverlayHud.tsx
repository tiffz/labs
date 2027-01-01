import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CloseIcon from '@mui/icons-material/Close';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import type { ReactElement } from 'react';

import type { ToolId } from '../types';

export type FlattingOverlayHudProps = {
  activeTool: ToolId;
  scribbleCount: number;
  scribbleBgMode: boolean;
  onToggleScribbleBgMode: () => void;
  onClearScribbles: () => void;
  onSolveScribbles: () => void;
  missedPocketCount: number;
  onAutoFillMissedPockets: () => void;
  onDismissMissedPockets: () => void;
  colorDropState: { active: boolean; gapClosePx: number; color: string } | null;
};

export function FlattingOverlayHud({
  activeTool,
  scribbleCount,
  scribbleBgMode,
  onToggleScribbleBgMode,
  onClearScribbles,
  onSolveScribbles,
  missedPocketCount,
  onAutoFillMissedPockets,
  onDismissMissedPockets,
  colorDropState,
}: FlattingOverlayHudProps): ReactElement | null {
  if (colorDropState?.active) {
    return (
      <div className="lyrefly-flatting-hud" role="status" data-testid="lyrefly-colordrop-hud">
        <span className="lyrefly-flatting-hud__swatch" style={{ backgroundColor: colorDropState.color }} />
        <span className="lyrefly-flatting-hud__text">
          ColorDrop · Gap close {colorDropState.gapClosePx} px (slide left/right)
        </span>
      </div>
    );
  }

  if (missedPocketCount > 0) {
    return (
      <div className="lyrefly-flatting-hud" role="status" data-testid="lyrefly-gap-hunter-hud">
        <span className="lyrefly-flatting-hud__text">
          {missedPocketCount} missed {missedPocketCount === 1 ? 'spot' : 'spots'} found
        </span>
        <Button
          size="small"
          variant="contained"
          startIcon={<AutoFixHighIcon fontSize="small" />}
          onClick={onAutoFillMissedPockets}
          data-testid="lyrefly-gap-autofill-btn"
        >
          Fill all
        </Button>
        <IconButton size="small" aria-label="Dismiss missed spots" onClick={onDismissMissedPockets}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </div>
    );
  }

  if (activeTool === 'scribble-flat') {
    return (
      <div className="lyrefly-flatting-hud" role="region" aria-label="Quick-Flat scribble controls" data-testid="lyrefly-scribble-hud">
        <span className="lyrefly-flatting-hud__text">
          Quick-Flat ({scribbleCount} {scribbleCount === 1 ? 'dash' : 'dashes'})
        </span>
        <button
          type="button"
          aria-pressed={scribbleBgMode}
          className={`lyrefly-studio-chip ${scribbleBgMode ? 'lyrefly-studio-chip--active' : ''}`}
          onClick={onToggleScribbleBgMode}
          data-testid="lyrefly-scribble-bg-toggle"
        >
          Keep clear
        </button>
        <Button
          size="small"
          variant="contained"
          disabled={scribbleCount === 0}
          onClick={onSolveScribbles}
          data-testid="lyrefly-scribble-solve-btn"
        >
          Solve flats
        </Button>
        <IconButton
          size="small"
          aria-label="Clear scribbles"
          disabled={scribbleCount === 0}
          onClick={onClearScribbles}
        >
          <DeleteSweepIcon fontSize="small" />
        </IconButton>
      </div>
    );
  }

  return null;
}
