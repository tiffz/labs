import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import LayersClearIcon from '@mui/icons-material/LayersClear';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import type { BlendModeId, CanvasLayerSpec } from '../types';

const BLEND_MODES: Array<{ id: BlendModeId; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'darken', label: 'Darken' },
  { id: 'lighten', label: 'Lighten' },
];

export type LayersPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  layers: CanvasLayerSpec[];
  activeLayerId: string;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayer: (layerId: string, patch: Partial<CanvasLayerSpec>) => void;
  onAddRasterLayer: () => void;
  onMoveLayer: (layerId: string, direction: 'up' | 'down') => void;
  onClearLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
};

export function LayersPopover({
  anchorEl,
  onClose,
  layers,
  activeLayerId,
  onSelectLayer,
  onUpdateLayer,
  onAddRasterLayer,
  onMoveLayer,
  onClearLayer,
  onDeleteLayer,
}: LayersPopoverProps): ReactElement {
  const liveLayers = layers.filter((l) => !l.deletedAt);
  // Display top-to-bottom like Procreate (index 0 is bottommost in document).
  const displayLayers = [...liveLayers].reverse();
  const activeLayer = liveLayers.find((l) => l.id === activeLayerId) ?? liveLayers[0] ?? null;

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="lyrefly-studio-popover lyrefly-studio-popover--wide"
      slotProps={{ paper: { 'data-testid': 'lyrefly-layers-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2" component="h3">
            Layers
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon fontSize="small" />}
            onClick={onAddRasterLayer}
            data-testid="lyrefly-add-layer-btn"
          >
            New layer
          </Button>
        </Stack>

        <ul className="lyrefly-layer-list" aria-label="Canvas layers">
          {displayLayers.map((layer) => {
            const selected = layer.id === activeLayerId;
            return (
              <li
                key={layer.id}
                className={`lyrefly-layer-row ${selected ? 'lyrefly-layer-row--active' : ''} ${layer.clippedToBelow ? 'lyrefly-layer-row--clipped' : ''}`}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  className="lyrefly-layer-row__main"
                  onClick={() => onSelectLayer(layer.id)}
                  data-testid={`lyrefly-layer-row-${layer.id}`}
                >
                  <span className="lyrefly-layer-row__name">
                    {layer.clippedToBelow ? '↳ ' : ''}
                    {layer.name}
                  </span>
                  <span className="lyrefly-layer-row__badges">
                    {layer.isReference ? <span className="lyrefly-layer-badge">Ref</span> : null}
                    {layer.alphaLock ? <span className="lyrefly-layer-badge">Alpha</span> : null}
                    {layer.skipExport ? <span className="lyrefly-layer-badge">Draft</span> : null}
                    {layer.blendMode !== 'normal' ? (
                      <span className="lyrefly-layer-badge">{layer.blendMode}</span>
                    ) : null}
                  </span>
                </button>
                <IconButton
                  size="small"
                  aria-pressed={layer.visible}
                  aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                  onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                >
                  {layer.visible ? <VisibilityIcon fontSize="small" /> : <VisibilityOffIcon fontSize="small" />}
                </IconButton>
              </li>
            );
          })}
        </ul>

        {activeLayer ? (
          <Stack spacing={1} sx={{ mt: 1.25 }}>
            <Divider />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField
                size="small"
                label="Layer name"
                value={activeLayer.name}
                onChange={(e) => onUpdateLayer(activeLayer.id, { name: e.target.value })}
                sx={{ flex: 1 }}
              />
              <TextField
                select
                size="small"
                label="Blend"
                value={activeLayer.blendMode}
                onChange={(e) => onUpdateLayer(activeLayer.id, { blendMode: e.target.value as BlendModeId })}
                sx={{ width: 112 }}
              >
                {BLEND_MODES.map((m) => (
                  <MenuItem key={m.id} value={m.id}>
                    {m.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <div className="lyrefly-studio-slider-row">
              <div className="lyrefly-studio-slider-row__head">
                <span>Opacity</span>
                <span className="lyrefly-studio-slider-row__val">{Math.round(activeLayer.opacity * 100)}%</span>
              </div>
              <AppSlider
                size="small"
                min={0}
                max={1}
                step={0.05}
                value={activeLayer.opacity}
                aria-label="Layer opacity"
                onChange={(e) => onUpdateLayer(activeLayer.id, { opacity: Number(e.target.value) })}
              />
            </div>

            <div className="lyrefly-layer-toggles">
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={activeLayer.clippedToBelow}
                    onChange={(_, c) => onUpdateLayer(activeLayer.id, { clippedToBelow: c })}
                  />
                }
                label={<Typography variant="caption">Clip mask</Typography>}
              />
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={activeLayer.isReference}
                    onChange={(_, c) => onUpdateLayer(activeLayer.id, { isReference: c })}
                  />
                }
                label={<Typography variant="caption">Reference</Typography>}
              />
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={activeLayer.alphaLock}
                    onChange={(_, c) => onUpdateLayer(activeLayer.id, { alphaLock: c })}
                  />
                }
                label={<Typography variant="caption">Alpha lock</Typography>}
              />
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={Boolean(activeLayer.skipExport)}
                    onChange={(_, c) => onUpdateLayer(activeLayer.id, { skipExport: c })}
                  />
                }
                label={<Typography variant="caption">Hide in export</Typography>}
              />
            </div>

            <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'space-between' }}>
              <Stack direction="row" spacing={0.5}>
                <IconButton
                  size="small"
                  aria-label="Move layer up"
                  onClick={() => onMoveLayer(activeLayer.id, 'up')}
                >
                  <ArrowUpwardIcon fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label="Move layer down"
                  onClick={() => onMoveLayer(activeLayer.id, 'down')}
                >
                  <ArrowDownwardIcon fontSize="small" />
                </IconButton>
              </Stack>
              <Stack direction="row" spacing={0.5}>
                {activeLayer.kind === 'raster' ? (
                  <Button
                    size="small"
                    color="inherit"
                    startIcon={<LayersClearIcon fontSize="small" />}
                    onClick={() => onClearLayer(activeLayer.id)}
                  >
                    Clear
                  </Button>
                ) : null}
                {liveLayers.length > 1 ? (
                  <Button
                    size="small"
                    color="error"
                    startIcon={<DeleteOutlineIcon fontSize="small" />}
                    onClick={() => onDeleteLayer(activeLayer.id)}
                  >
                    Delete
                  </Button>
                ) : null}
              </Stack>
            </Stack>
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
