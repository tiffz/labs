import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import RedoIcon from '@mui/icons-material/Redo';
import TouchAppIcon from '@mui/icons-material/TouchApp';
import UndoIcon from '@mui/icons-material/Undo';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import type { ReactElement } from 'react';

import AppSlider from '../../../shared/components/AppSlider';

export type StudioLeftRailProps = {
  brushSize: number;
  brushOpacity: number;
  canUndo: boolean;
  canRedo: boolean;
  penOnlyMode: boolean;
  onChangeSize: (size: number) => void;
  onChangeOpacity: (opacity: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePenOnly: () => void;
  onFitToView: () => void;
};

export function StudioLeftRail({
  brushSize,
  brushOpacity,
  canUndo,
  canRedo,
  penOnlyMode,
  onChangeSize,
  onChangeOpacity,
  onUndo,
  onRedo,
  onTogglePenOnly,
  onFitToView,
}: StudioLeftRailProps): ReactElement {
  return (
    <aside className="lyrefly-studio-rail" aria-label="Brush size, opacity, and history">
      <div className="lyrefly-studio-rail__slider">
        <span className="lyrefly-studio-rail__label">{Math.round(brushSize)}</span>
        <AppSlider
          orientation="vertical"
          size="small"
          min={2}
          max={80}
          value={brushSize}
          aria-label="Brush size"
          onChange={(e) => onChangeSize(Number(e.target.value))}
        />
      </div>
      <div className="lyrefly-studio-rail__slider">
        <span className="lyrefly-studio-rail__label">{Math.round(brushOpacity * 100)}%</span>
        <AppSlider
          orientation="vertical"
          size="small"
          min={0.1}
          max={1}
          step={0.05}
          value={brushOpacity}
          aria-label="Brush opacity"
          onChange={(e) => onChangeOpacity(Number(e.target.value))}
        />
      </div>
      <Tooltip title="Undo (Cmd/Ctrl+Z · 2-finger tap)">
        <span>
          <IconButton
            size="small"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
            data-testid="lyrefly-studio-undo-btn"
          >
            <UndoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Redo (3-finger tap)">
        <span>
          <IconButton
            size="small"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={onRedo}
            data-testid="lyrefly-studio-redo-btn"
          >
            <RedoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={penOnlyMode ? 'Apple Pencil only (ON)' : 'Allow finger drawing'}>
        <IconButton
          size="small"
          className={penOnlyMode ? 'lyrefly-studio-tool--active' : ''}
          aria-label="Toggle Apple Pencil only palm lock"
          aria-pressed={penOnlyMode}
          onClick={onTogglePenOnly}
        >
          <TouchAppIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Fit page to screen (0)">
        <IconButton size="small" aria-label="Fit canvas to view" onClick={onFitToView}>
          <CenterFocusStrongIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </aside>
  );
}
