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
    <aside className="lyrefly-studio-rail" aria-label="Brush controls and history">
      <div className="lyrefly-studio-rail__slider" title="Brush size">
        <span className="lyrefly-studio-rail__label">{Math.round(brushSize)}px</span>
        <AppSlider
          orientation="vertical"
          size="small"
          min={2}
          max={240}
          value={brushSize}
          aria-label="Brush size"
          onChange={(e) => onChangeSize(Number(e.target.value))}
        />
      </div>
      <div className="lyrefly-studio-rail__slider" title="Brush opacity">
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
      <span className="lyrefly-studio-rail__sep" aria-hidden="true" />
      <Tooltip title="Undo (Cmd/Ctrl+Z)" placement="right" enterDelay={450} disableFocusListener disableTouchListener>
        <span>
          <IconButton
            className="lyrefly-studio-rail__btn"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
            data-testid="lyrefly-studio-undo-btn"
          >
            <UndoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Redo (Cmd/Ctrl+Shift+Z)" placement="right" enterDelay={450} disableFocusListener disableTouchListener>
        <span>
          <IconButton
            className="lyrefly-studio-rail__btn"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={onRedo}
            data-testid="lyrefly-studio-redo-btn"
          >
            <RedoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <span className="lyrefly-studio-rail__sep" aria-hidden="true" />
      <Tooltip
        title={penOnlyMode ? 'Stylus only (finger ignored; tap to unlock)' : 'Ignore finger touch (stylus only)'}
        placement="right"
        enterDelay={450}
        disableFocusListener
        disableTouchListener
      >
        <IconButton
          className={`lyrefly-studio-rail__btn ${penOnlyMode ? 'lyrefly-studio-tool--active' : ''}`}
          aria-label="Toggle stylus-only palm lock"
          aria-pressed={penOnlyMode}
          onClick={onTogglePenOnly}
        >
          <TouchAppIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Fit page to screen (0)" placement="right" enterDelay={450} disableFocusListener disableTouchListener>
        <IconButton className="lyrefly-studio-rail__btn" aria-label="Fit page to screen" onClick={onFitToView}>
          <CenterFocusStrongIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </aside>
  );
}
