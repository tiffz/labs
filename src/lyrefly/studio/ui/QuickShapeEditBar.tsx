import CheckIcon from '@mui/icons-material/Check';
import EditIcon from '@mui/icons-material/Edit';
import UndoIcon from '@mui/icons-material/Undo';
import Button from '@mui/material/Button';
import type { ReactElement } from 'react';

import type {
  QuickShapeUiSnapshot,
  QuickShapeVariantId,
} from '../engine/canvasEnginePort';

export type QuickShapeEditBarProps = {
  quickShape: QuickShapeUiSnapshot | null;
  onEnterEdit: () => void;
  onSelectVariant: (variant: QuickShapeVariantId) => void;
  onRevertFreehand: () => void;
  onDone: () => void;
};

export function QuickShapeEditBar({
  quickShape,
  onEnterEdit,
  onSelectVariant,
  onRevertFreehand,
  onDone,
}: QuickShapeEditBarProps): ReactElement | null {
  if (!quickShape?.available) return null;

  if (quickShape.holdingLive) {
    return (
      <div className="lyrefly-flatting-hud" role="status" data-testid="lyrefly-quickshape-live-hud">
        <span className="lyrefly-flatting-hud__text">
          QuickShape: {quickShape.shapeLabel} (drag to resize, hold Shift or 2nd finger to snap)
        </span>
      </div>
    );
  }

  if (!quickShape.editing) {
    return (
      <div className="lyrefly-flatting-hud" role="region" aria-label="QuickShape actions" data-testid="lyrefly-quickshape-bar">
        <Button
          size="small"
          variant="contained"
          startIcon={<EditIcon fontSize="small" />}
          onClick={onEnterEdit}
          sx={{ whiteSpace: 'nowrap' }}
          data-testid="lyrefly-quickshape-edit-btn"
        >
          Edit {quickShape.shapeLabel}
        </Button>
        <Button
          size="small"
          variant="text"
          startIcon={<UndoIcon fontSize="small" />}
          onClick={onRevertFreehand}
          sx={{ whiteSpace: 'nowrap' }}
          data-testid="lyrefly-quickshape-freehand-btn"
        >
          Freehand
        </Button>
      </div>
    );
  }

  return (
    <div className="lyrefly-flatting-hud" role="region" aria-label="Edit QuickShape form" data-testid="lyrefly-quickshape-edit-bar">
      {quickShape.variants.map((v) => {
        const active = v.id === quickShape.activeVariant;
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={active}
            className={`lyrefly-studio-chip ${active ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => onSelectVariant(v.id)}
            data-testid={`lyrefly-quickshape-variant-${v.id}`}
          >
            {v.label}
          </button>
        );
      })}
      <Button
        size="small"
        variant="text"
        startIcon={<UndoIcon fontSize="small" />}
        onClick={onRevertFreehand}
        sx={{ whiteSpace: 'nowrap' }}
        data-testid="lyrefly-quickshape-freehand-btn"
      >
        Freehand
      </Button>
      <Button
        size="small"
        variant="contained"
        startIcon={<CheckIcon fontSize="small" />}
        onClick={onDone}
        sx={{ whiteSpace: 'nowrap' }}
        data-testid="lyrefly-quickshape-done-btn"
      >
        Done
      </Button>
    </div>
  );
}
