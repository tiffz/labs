import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CloseIcon from '@mui/icons-material/Close';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import type { ReactElement } from 'react';

import type { ToolId } from '../types';

export type FlattingOverlayHudProps = {
  activeTool: ToolId;
  hasSelectedBubble?: boolean;
  hideModeHud?: boolean;
  onBackToPen?: () => void;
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
  hasSelectedBubble = false,
  hideModeHud = false,
  onBackToPen,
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
          sx={{ whiteSpace: 'nowrap' }}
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
      <div className="lyrefly-flatting-hud" role="region" aria-label="Quick-flat scribble controls" data-testid="lyrefly-scribble-hud">
        <span className="lyrefly-flatting-hud__text">
          Quick-flat ({scribbleCount} {scribbleCount === 1 ? 'dash' : 'dashes'})
        </span>
        <button
          type="button"
          aria-pressed={scribbleBgMode}
          className={`lyrefly-studio-chip ${scribbleBgMode ? 'lyrefly-studio-chip--active' : ''}`}
          onClick={onToggleScribbleBgMode}
          data-testid="lyrefly-scribble-bg-toggle"
        >
          Leave white
        </button>
        <Button
          size="small"
          variant="contained"
          disabled={scribbleCount === 0}
          onClick={onSolveScribbles}
          sx={{ whiteSpace: 'nowrap' }}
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
        {onBackToPen ? (
          <Button size="small" variant="outlined" sx={{ whiteSpace: 'nowrap' }} onClick={onBackToPen}>
            Done
          </Button>
        ) : null}
      </div>
    );
  }

  if (hideModeHud) return null;

  const modeHint =
    activeTool === 'letter' && !hasSelectedBubble
      ? { id: 'lyrefly-letter-mode-hud', label: 'Move and edit lettering mode', text: 'Move & edit letters · Select a bubble' }
      : activeTool === 'panel-cut'
        ? { id: 'lyrefly-panel-cut-hud', label: 'Cut panel mode', text: 'Cut panel · Drag across a panel' }
        : activeTool === 'bucket'
          ? { id: 'lyrefly-bucket-mode-hud', label: 'Smart bucket mode', text: 'Smart bucket · Fill enclosed shapes' }
          : activeTool === 'lasso-fill'
            ? { id: 'lyrefly-lasso-mode-hud', label: 'Lasso fill mode', text: 'Lasso fill · Draw a loop' }
            : activeTool === 'close-fill'
              ? { id: 'lyrefly-close-fill-mode-hud', label: 'Close and fill mode', text: 'Close & fill · Circle open lines' }
              : activeTool === 'unfill-sweep'
                ? { id: 'lyrefly-unfill-mode-hud', label: 'Fix specks mode', text: 'Fix specks · Brush missed spots' }
                : activeTool === 'gradient'
                  ? { id: 'lyrefly-gradient-mode-hud', label: 'Gradient mode', text: 'Gradient · Drag across page' }
                  : activeTool === 'eyedropper'
                    ? { id: 'lyrefly-eyedropper-mode-hud', label: 'Color sampler mode', text: 'Sample color · Pick from canvas' }
                    : null;

  if (modeHint && onBackToPen) {
    return (
      <div className="lyrefly-flatting-hud" role="region" aria-label={modeHint.label} data-testid={modeHint.id}>
        <span className="lyrefly-flatting-hud__text">{modeHint.text}</span>
        <Button size="small" variant="outlined" sx={{ whiteSpace: 'nowrap' }} onClick={onBackToPen}>
          Done
        </Button>
      </div>
    );
  }

  return null;
}
