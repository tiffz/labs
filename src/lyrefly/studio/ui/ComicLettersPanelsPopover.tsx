import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CloseIcon from '@mui/icons-material/Close';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import { PANEL_GRID_PRESETS } from '../engine/vectorComicLayer';
import type { ComicBubbleKind, ToolId } from '../types';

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
  hasPanels: boolean;
  clipToPanels: boolean;
  onToggleClipToPanels: (enabled: boolean) => void;
  onApplyPanelPreset: (rows: readonly number[]) => void;
  onClearPanels: () => void;
  onAddBubble: (kind: ComicBubbleKind) => void;
};

export function ComicLettersPanelsPopover({
  anchorEl,
  onClose,
  activeTool,
  onSelectTool,
  hasPanels,
  clipToPanels,
  onToggleClipToPanels,
  onApplyPanelPreset,
  onClearPanels,
  onAddBubble,
}: ComicLettersPanelsPopoverProps): ReactElement {
  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-panels-letters-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}>
          <Typography variant="subtitle2" component="h3">
            Panels
          </Typography>
          <IconButton size="small" aria-label="Close panels popover" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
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

        <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            type="button"
            aria-pressed={activeTool === 'panel-cut'}
            className={`lyrefly-studio-chip lyrefly-studio-chip--with-icon ${activeTool === 'panel-cut' ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => {
              onSelectTool('panel-cut');
              onClose();
            }}
            data-testid="lyrefly-tool-panel-cut"
          >
            <ContentCutIcon sx={{ fontSize: 15 }} />
            <span>Cut panel</span>
          </button>
          <button
            type="button"
            disabled={!hasPanels}
            className={`lyrefly-studio-chip ${hasPanels ? 'lyrefly-studio-chip--danger' : ''}`}
            onClick={onClearPanels}
          >
            Clear grid
          </button>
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
          label={<Typography variant="body2">Clip strokes inside panel borders</Typography>}
        />

        <Divider sx={{ my: 1.25 }} />

        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}>
          <Typography variant="subtitle2" component="h3">
            Lettering &amp; bubbles
          </Typography>
          <button
            type="button"
            aria-pressed={activeTool === 'letter'}
            className={`lyrefly-studio-chip lyrefly-studio-chip--with-icon ${activeTool === 'letter' ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => {
              onSelectTool('letter');
              onClose();
            }}
          >
            <ChatBubbleOutlineIcon sx={{ fontSize: 15 }} />
            <span>Move / edit</span>
          </button>
        </Stack>

        <div className="lyrefly-chip-wrap">
          {BUBBLE_KINDS.map((item) => (
            <button
              key={item.kind}
              type="button"
              className="lyrefly-studio-chip"
              onClick={() => {
                onAddBubble(item.kind);
                onClose();
              }}
              data-testid={`lyrefly-add-bubble-${item.kind}`}
            >
              + {item.label}
            </button>
          ))}
        </div>
      </div>
    </AnchoredPopover>
  );
}
