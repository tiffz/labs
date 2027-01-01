import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import { PANEL_GRID_PRESETS } from '../engine/vectorComicLayer';
import type { ComicBubbleKind, ComicSpeechBubble, ToolId } from '../types';

const BUBBLE_KINDS: Array<{ kind: ComicBubbleKind; label: string }> = [
  { kind: 'speech', label: 'Speech' },
  { kind: 'thought', label: 'Thought' },
  { kind: 'whisper', label: 'Whisper' },
  { kind: 'caption', label: 'Caption' },
  { kind: 'sfx', label: 'SFX' },
];

export type ComicLettersPanelsPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  clipToPanels: boolean;
  onToggleClipToPanels: (enabled: boolean) => void;
  onApplyPanelPreset: (rows: readonly number[]) => void;
  onClearPanels: () => void;
  onAddBubble: (kind: ComicBubbleKind) => void;
  selectedBubble: ComicSpeechBubble | null;
  onUpdateSelectedBubble: (patch: Partial<ComicSpeechBubble>) => void;
  onDeleteSelectedBubble: () => void;
};

export function ComicLettersPanelsPopover({
  anchorEl,
  onClose,
  activeTool,
  onSelectTool,
  clipToPanels,
  onToggleClipToPanels,
  onApplyPanelPreset,
  onClearPanels,
  onAddBubble,
  selectedBubble,
  onUpdateSelectedBubble,
  onDeleteSelectedBubble,
}: ComicLettersPanelsPopoverProps): ReactElement {
  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-panels-letters-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Typography variant="subtitle2" component="h3" sx={{ mb: 0.75 }}>
          Panels
        </Typography>
        <div className="lyrefly-chip-wrap">
          {PANEL_GRID_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="lyrefly-studio-chip"
              onClick={() => onApplyPanelPreset(preset.rows)}
              data-testid={`lyrefly-panel-preset-${preset.id}`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
          <Button
            size="small"
            variant={activeTool === 'panel-cut' ? 'contained' : 'outlined'}
            startIcon={<ContentCutIcon fontSize="small" />}
            onClick={() => onSelectTool('panel-cut')}
            data-testid="lyrefly-tool-panel-cut"
          >
            Cut panel
          </Button>
          <Button size="small" color="inherit" onClick={onClearPanels}>
            Clear grid
          </Button>
        </Stack>

        <FormControlLabel
          sx={{ mt: 0.25 }}
          control={
            <Checkbox
              size="small"
              checked={clipToPanels}
              onChange={(_, checked) => onToggleClipToPanels(checked)}
            />
          }
          label={<Typography variant="body2">Clip art inside panel borders</Typography>}
        />

        <Divider sx={{ my: 1.25 }} />

        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}>
          <Typography variant="subtitle2" component="h3">
            Lettering &amp; Bubbles
          </Typography>
          <Button
            size="small"
            variant={activeTool === 'letter' ? 'contained' : 'text'}
            startIcon={<ChatBubbleOutlineIcon fontSize="small" />}
            onClick={() => onSelectTool('letter')}
          >
            Move / edit
          </Button>
        </Stack>

        <div className="lyrefly-chip-wrap">
          {BUBBLE_KINDS.map((item) => (
            <button
              key={item.kind}
              type="button"
              className="lyrefly-studio-chip"
              onClick={() => onAddBubble(item.kind)}
              data-testid={`lyrefly-add-bubble-${item.kind}`}
            >
              + {item.label}
            </button>
          ))}
        </div>

        {selectedBubble ? (
          <Stack spacing={1} sx={{ mt: 1.25 }} data-testid="lyrefly-selected-bubble-editor">
            <Divider />
            <TextField
              label="Bubble text"
              size="small"
              multiline
              minRows={2}
              value={selectedBubble.text}
              onChange={(e) => onUpdateSelectedBubble({ text: e.target.value })}
              fullWidth
            />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField
                select
                size="small"
                label="Style"
                value={selectedBubble.kind}
                onChange={(e) => onUpdateSelectedBubble({ kind: e.target.value as ComicBubbleKind })}
                sx={{ flex: 1 }}
              >
                {BUBBLE_KINDS.map((k) => (
                  <MenuItem key={k.kind} value={k.kind}>
                    {k.label}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlineIcon fontSize="small" />}
                onClick={onDeleteSelectedBubble}
              >
                Remove
              </Button>
            </Stack>
            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Font size</span>
                <span className="lyrefly-studio-slider-row__val">{Math.round(selectedBubble.fontSize)} px</span>
              </div>
              <AppSlider
                size="small"
                min={14}
                max={72}
                step={1}
                value={selectedBubble.fontSize}
                aria-label="Bubble font size"
                onChange={(e) => onUpdateSelectedBubble({ fontSize: Number(e.target.value) })}
              />
            </div>
          </Stack>
        ) : (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            Tip: Open the Script drawer to drop bubbles straight from dialogue lines.
          </Typography>
        )}
      </div>
    </AnchoredPopover>
  );
}
