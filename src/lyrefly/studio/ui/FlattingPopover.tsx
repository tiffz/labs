import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CleaningServicesIcon from '@mui/icons-material/CleaningServices';
import CloseIcon from '@mui/icons-material/Close';
import FormatColorFillIcon from '@mui/icons-material/FormatColorFill';
import GestureIcon from '@mui/icons-material/Gesture';
import GradientIcon from '@mui/icons-material/Gradient';
import PaletteIcon from '@mui/icons-material/Palette';
import SearchIcon from '@mui/icons-material/Search';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import type { FlattingOptions, ToolId } from '../types';

export type FlattingPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  flattingOptions: FlattingOptions;
  onChangeFlattingOptions: (patch: Partial<FlattingOptions>) => void;
  gradientColorEnd: string;
  onChangeGradientColorEnd: (hex: string) => void;
  onAddLiveGradientLayer: () => void;
  onHuntMissedPockets?: () => void;
  missedPocketCount?: number;
};

export function FlattingPopover({
  anchorEl,
  onClose,
  activeTool,
  onSelectTool,
  flattingOptions,
  onChangeFlattingOptions,
  gradientColorEnd,
  onChangeGradientColorEnd,
  onAddLiveGradientLayer,
  onHuntMissedPockets,
  missedPocketCount = 0,
}: FlattingPopoverProps): ReactElement {
  const showGapControls = activeTool !== 'lasso-fill' && activeTool !== 'gradient';
  const selectAndClose = (tool: ToolId): void => {
    onSelectTool(tool);
    onClose();
  };

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-flatting-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2" component="h3">
            Flatting &amp; gradients
          </Typography>
          <IconButton size="small" aria-label="Close flatting popover" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>

        <div className="lyrefly-tool-grid" role="group" aria-label="Flatting and gradient tools">
          <button
            type="button"
            aria-pressed={activeTool === 'lasso-fill'}
            className={`lyrefly-tool-tile ${activeTool === 'lasso-fill' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => selectAndClose('lasso-fill')}
            data-testid="lyrefly-tool-lasso-fill"
          >
            <GestureIcon fontSize="small" />
            <span>Lasso fill</span>
            <span className="lyrefly-tool-tile__hint">Draw a loop</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'bucket'}
            className={`lyrefly-tool-tile ${activeTool === 'bucket' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => selectAndClose('bucket')}
            data-testid="lyrefly-tool-bucket"
          >
            <FormatColorFillIcon fontSize="small" />
            <span>Smart bucket</span>
            <span className="lyrefly-tool-tile__hint">Tap to fill</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'close-fill'}
            className={`lyrefly-tool-tile ${activeTool === 'close-fill' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => selectAndClose('close-fill')}
            data-testid="lyrefly-tool-close-fill"
          >
            <AutoFixHighIcon fontSize="small" />
            <span>Close &amp; fill</span>
            <span className="lyrefly-tool-tile__hint">Circle open lines</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'scribble-flat'}
            className={`lyrefly-tool-tile ${activeTool === 'scribble-flat' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => selectAndClose('scribble-flat')}
            data-testid="lyrefly-tool-scribble-flat"
          >
            <PaletteIcon fontSize="small" />
            <span>Quick-flat</span>
            <span className="lyrefly-tool-tile__hint">Multi-color dashes</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'unfill-sweep'}
            className={`lyrefly-tool-tile ${activeTool === 'unfill-sweep' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => selectAndClose('unfill-sweep')}
            data-testid="lyrefly-tool-unfill-sweep"
          >
            <CleaningServicesIcon fontSize="small" />
            <span>Fix specks</span>
            <span className="lyrefly-tool-tile__hint">Brush missed spots</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'gradient'}
            className={`lyrefly-tool-tile ${activeTool === 'gradient' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => onSelectTool('gradient')}
            data-testid="lyrefly-tool-gradient"
          >
            <GradientIcon fontSize="small" />
            <span>Gradient</span>
            <span className="lyrefly-tool-tile__hint">Drag fade</span>
          </button>
        </div>

        <Divider sx={{ my: 1.25 }} />

        {activeTool === 'lasso-fill' ? (
          <Stack spacing={0.5}>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(flattingOptions.eraseMode)}
                  onChange={(_, checked) => onChangeFlattingOptions({ eraseMode: checked })}
                />
              }
              label={<Typography variant="body2">Carve / erase mode</Typography>}
            />
          </Stack>
        ) : null}

        {showGapControls ? (
          <Stack spacing={0.85}>
            {activeTool === 'scribble-flat' ? (
              <Typography variant="caption" color="text.secondary">
                Mark color dashes inside shapes, then tap Solve flats.
              </Typography>
            ) : null}
            {activeTool === 'unfill-sweep' ? (
              <Typography variant="caption" color="text.secondary">
                Brush over missed white crevices without painting over flats.
              </Typography>
            ) : null}
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={flattingOptions.useReferenceLayers}
                  onChange={(_, checked) => onChangeFlattingOptions({ useReferenceLayers: checked })}
                />
              }
              label={<Typography variant="body2">Use Reference ink layer</Typography>}
            />
            {activeTool === 'bucket' ? (
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={Boolean(flattingOptions.continuousDragFill)}
                    onChange={(_, checked) => onChangeFlattingOptions({ continuousDragFill: checked })}
                  />
                }
                label={<Typography variant="body2">Continuous drag-fill</Typography>}
              />
            ) : null}
            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Gap closing</span>
                <span className="lyrefly-studio-slider-row__val">{flattingOptions.gapClosePx} px</span>
              </div>
              <AppSlider
                size="small"
                min={0}
                max={28}
                step={1}
                value={flattingOptions.gapClosePx}
                aria-label="Gap closing pixels"
                onChange={(e) => onChangeFlattingOptions({ gapClosePx: Number(e.target.value) })}
              />
            </div>
            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Tuck under ink</span>
                <span className="lyrefly-studio-slider-row__val">{flattingOptions.expandPx} px</span>
              </div>
              <AppSlider
                size="small"
                min={0}
                max={4}
                step={1}
                value={flattingOptions.expandPx}
                aria-label="Expand under ink pixels"
                onChange={(e) => onChangeFlattingOptions({ expandPx: Number(e.target.value) })}
              />
            </div>
            {onHuntMissedPockets ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<SearchIcon fontSize="small" />}
                onClick={() => {
                  onHuntMissedPockets();
                  onClose();
                }}
                data-testid="lyrefly-hunt-gaps-btn"
              >
                {missedPocketCount > 0 ? `Find missed spots (${missedPocketCount})` : 'Find missed spots'}
              </Button>
            ) : null}
          </Stack>
        ) : null}

        {activeTool === 'gradient' ? (
          <Stack spacing={1}>
            <div className="lyrefly-chip-wrap" role="group" aria-label="Gradient style">
              <button
                type="button"
                aria-pressed={(flattingOptions.gradientKind ?? 'linear') === 'linear'}
                className={`lyrefly-studio-chip ${(flattingOptions.gradientKind ?? 'linear') === 'linear' ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => onChangeFlattingOptions({ gradientKind: 'linear' })}
                data-testid="lyrefly-gradient-kind-linear"
              >
                Linear
              </button>
              <button
                type="button"
                aria-pressed={flattingOptions.gradientKind === 'radial'}
                className={`lyrefly-studio-chip ${flattingOptions.gradientKind === 'radial' ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => onChangeFlattingOptions({ gradientKind: 'radial' })}
                data-testid="lyrefly-gradient-kind-radial"
              >
                Radial glow
              </button>
            </div>
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={Boolean(flattingOptions.gradientClipped)}
                  onChange={(_, checked) => onChangeFlattingOptions({ gradientClipped: checked })}
                />
              }
              label={<Typography variant="body2">Clip to layer below</Typography>}
            />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <label className="lyrefly-studio-color-chip">
                <span>End color</span>
                <span className="lyrefly-color-well" style={{ backgroundColor: gradientColorEnd }}>
                  <input
                    type="color"
                    className="lyrefly-color-well__input"
                    value={gradientColorEnd}
                    onChange={(e) => onChangeGradientColorEnd(e.target.value)}
                    aria-label="Gradient end color"
                  />
                </span>
              </label>
              <Button
                size="small"
                variant="outlined"
                onClick={() => {
                  onAddLiveGradientLayer();
                  onClose();
                }}
                data-testid="lyrefly-add-gradient-layer-btn"
              >
                Add gradient
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
