import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import FormatColorFillIcon from '@mui/icons-material/FormatColorFill';
import GestureIcon from '@mui/icons-material/Gesture';
import GradientIcon from '@mui/icons-material/Gradient';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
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
}: FlattingPopoverProps): ReactElement {
  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-flatting-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
          Comic Flatting &amp; Gradients
        </Typography>

        <div className="lyrefly-tool-grid" role="group" aria-label="Flatting and gradient tools">
          <button
            type="button"
            aria-pressed={activeTool === 'lasso-fill'}
            className={`lyrefly-tool-tile ${activeTool === 'lasso-fill' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => onSelectTool('lasso-fill')}
            data-testid="lyrefly-tool-lasso-fill"
          >
            <GestureIcon fontSize="small" />
            <span>Lasso Fill</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'bucket'}
            className={`lyrefly-tool-tile ${activeTool === 'bucket' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => onSelectTool('bucket')}
            data-testid="lyrefly-tool-bucket"
          >
            <FormatColorFillIcon fontSize="small" />
            <span>Smart Bucket</span>
          </button>
          <button
            type="button"
            aria-pressed={activeTool === 'close-fill'}
            className={`lyrefly-tool-tile ${activeTool === 'close-fill' ? 'lyrefly-tool-tile--active' : ''}`}
            onClick={() => onSelectTool('close-fill')}
            data-testid="lyrefly-tool-close-fill"
          >
            <AutoFixHighIcon fontSize="small" />
            <span>Close &amp; Fill</span>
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
          </button>
        </div>

        <Divider sx={{ my: 1.25 }} />

        {activeTool === 'lasso-fill' ? (
          <Stack spacing={0.5}>
            <Typography variant="caption" color="text.secondary">
              Draw a loop to fill a flat shape in one stroke.
            </Typography>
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

        {activeTool === 'bucket' || activeTool === 'close-fill' ? (
          <Stack spacing={1}>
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
            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Gap closing</span>
                <span className="lyrefly-studio-slider-row__val">{flattingOptions.gapClosePx} px</span>
              </div>
              <AppSlider
                size="small"
                min={0}
                max={6}
                step={1}
                value={flattingOptions.gapClosePx}
                aria-label="Gap closing pixels"
                onChange={(e) => onChangeFlattingOptions({ gapClosePx: Number(e.target.value) })}
              />
            </div>
            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Expand under ink</span>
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
          </Stack>
        ) : null}

        {activeTool === 'gradient' ? (
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">
              Drag across the canvas to place a live gradient from your active color to the end stop.
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <label className="lyrefly-studio-color-chip">
                <span>End color</span>
                <input
                  type="color"
                  value={gradientColorEnd}
                  onChange={(e) => onChangeGradientColorEnd(e.target.value)}
                  aria-label="Gradient end color"
                />
              </label>
              <Button
                size="small"
                variant="outlined"
                onClick={onAddLiveGradientLayer}
                data-testid="lyrefly-add-gradient-layer-btn"
              >
                Add clipped layer
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
