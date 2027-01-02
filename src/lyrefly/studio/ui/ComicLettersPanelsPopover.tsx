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
import AppSlider from '../../../shared/components/AppSlider';
import { PANEL_GRID_PRESETS } from '../engine/vectorComicLayer';
import type { ComicBubbleKind, ToolId } from '../types';

const BUBBLE_KINDS: Array<{ kind: ComicBubbleKind; label: string }> = [
  { kind: 'speech', label: 'Speech' },
  { kind: 'rect-speech', label: 'Rect speech' },
  { kind: 'thought', label: 'Thought' },
  { kind: 'whisper', label: 'Whisper' },
  { kind: 'caption', label: 'Caption' },
  { kind: 'floating', label: 'Floating' },
  { kind: 'sfx', label: 'SFX' },
];

export type ComicLettersPanelsPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  activeColor?: string;
  hasPanels: boolean;
  panelCount?: number;
  activePresetId?: string | null;
  panelGutterPx?: number;
  panelBorderPx?: number;
  panelBorderColor?: string;
  panelOrganic?: boolean;
  onChangePanelStyle?: (patch: { gutterPx?: number; borderWidth?: number; borderColor?: string; organic?: boolean }) => void;
  clipToPanels: boolean;
  onToggleClipToPanels: (enabled: boolean) => void;
  onApplyPanelPreset: (rows: readonly number[], presetId?: string) => void;
  onClearPanels: () => void;
  onAddBubble: (kind: ComicBubbleKind) => void;
};

export function ComicLettersPanelsPopover({
  anchorEl,
  onClose,
  activeTool,
  onSelectTool,
  activeColor = '#171717',
  hasPanels,
  panelCount = 0,
  activePresetId = null,
  panelGutterPx = 18,
  panelBorderPx = 5,
  panelBorderColor = '#171717',
  panelOrganic = false,
  onChangePanelStyle,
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
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline' }}>
            <Typography variant="subtitle2" component="h3">
              Panels
            </Typography>
            {hasPanels ? (
              <Typography variant="caption" color="text.secondary">
                {panelCount} on page
              </Typography>
            ) : null}
          </Stack>
          <IconButton size="small" aria-label="Close panels popover" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
        <div className="lyrefly-chip-wrap">
          {PANEL_GRID_PRESETS.map((preset) => {
            const selected = hasPanels && activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                className={`lyrefly-studio-chip ${selected ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => onApplyPanelPreset(preset.rows, preset.id)}
                data-testid={`lyrefly-panel-preset-${preset.id}`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {onChangePanelStyle ? (
          <>
            <Stack direction="row" spacing={1.25} sx={{ mt: 1 }}>
              <div className="lyrefly-studio-slider-row" style={{ flex: 1 }}>
                <div className="lyrefly-studio-slider-row__head">
                  <span>Gutter</span>
                  <span className="lyrefly-studio-slider-row__val">{Math.round(panelGutterPx)}px</span>
                </div>
                <AppSlider
                  size="small"
                  min={6}
                  max={40}
                  step={2}
                  value={panelGutterPx}
                  aria-label="Panel gutter width"
                  onChange={(e) => onChangePanelStyle({ gutterPx: Number(e.target.value) })}
                />
              </div>
              <div className="lyrefly-studio-slider-row" style={{ flex: 1 }}>
                <div className="lyrefly-studio-slider-row__head">
                  <span>Border</span>
                  <span className="lyrefly-studio-slider-row__val">
                    {panelBorderPx <= 0 ? 'Off' : `${Math.round(panelBorderPx)}px`}
                  </span>
                </div>
                <AppSlider
                  size="small"
                  min={0}
                  max={14}
                  step={1}
                  value={panelBorderPx}
                  aria-label="Panel border thickness"
                  onChange={(e) => onChangePanelStyle({ borderWidth: Number(e.target.value) })}
                />
              </div>
            </Stack>
            <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 0.75, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="lyrefly-studio-color-chip">
                <span>Border</span>
                <span className="lyrefly-color-well" style={{ backgroundColor: panelBorderColor }}>
                  <input
                    type="color"
                    className="lyrefly-color-well__input"
                    value={panelBorderColor}
                    aria-label="Panel border color"
                    onChange={(e) => onChangePanelStyle({ borderColor: e.target.value })}
                    data-testid="lyrefly-panel-border-color"
                  />
                </span>
              </label>
              <button
                type="button"
                className="lyrefly-studio-chip"
                onClick={() => onChangePanelStyle({ borderColor: activeColor })}
                data-testid="lyrefly-panel-match-ink-btn"
              >
                Match ink
              </button>
              <button
                type="button"
                aria-pressed={panelOrganic}
                className={`lyrefly-studio-chip ${panelOrganic ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => onChangePanelStyle({ organic: !panelOrganic })}
                data-testid="lyrefly-panel-organic-toggle"
              >
                Hand-drawn
              </button>
            </Stack>
          </>
        ) : null}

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
