import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolderOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderOpenIcon from '@mui/icons-material/FolderOpenOutlined';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import LayersClearIcon from '@mui/icons-material/LayersClear';
import LockIcon from '@mui/icons-material/Lock';
import MergeTypeIcon from '@mui/icons-material/MergeType';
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
import { useEffect, useRef, useState, type ReactElement } from 'react';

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
  { id: 'color-burn', label: 'Color Burn' },
  { id: 'color-dodge', label: 'Color Dodge' },
  { id: 'hard-light', label: 'Hard Light' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'difference', label: 'Difference' },
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Color' },
  { id: 'luminosity', label: 'Luminosity' },
];

export type LayersPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  layers: CanvasLayerSpec[];
  activeLayerId: string;
  layerThumbnails: Record<string, string>;
  onRefreshThumbnails: () => void;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayer: (layerId: string, patch: Partial<CanvasLayerSpec>) => void;
  onAddRasterLayer: () => void;
  onAddGroupLayer: () => void;
  onMoveLayer: (layerId: string, direction: 'up' | 'down') => void;
  onReorderLayer: (sourceLayerId: string, targetLayerId: string) => void;
  onDuplicateLayer: (layerId: string) => void;
  onMergeLayerDown: (layerId: string) => void;
  onFlattenVisible: () => void;
  onSoloLayer: (layerId: string) => void;
  onClearLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
};

export function LayersPopover({
  anchorEl,
  onClose,
  layers,
  activeLayerId,
  layerThumbnails,
  onRefreshThumbnails,
  onSelectLayer,
  onUpdateLayer,
  onAddRasterLayer,
  onAddGroupLayer,
  onMoveLayer,
  onReorderLayer,
  onDuplicateLayer,
  onMergeLayerDown,
  onFlattenVisible,
  onSoloLayer,
  onClearLayer,
  onDeleteLayer,
}: LayersPopoverProps): ReactElement {
  const open = Boolean(anchorEl);
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const soloPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const soloTriggeredRef = useRef(false);

  useEffect(() => {
    if (open) onRefreshThumbnails();
  }, [open, onRefreshThumbnails]);

  useEffect(
    () => () => {
      if (soloPressTimerRef.current) clearTimeout(soloPressTimerRef.current);
    },
    [],
  );

  const liveLayers = layers.filter((l) => !l.deletedAt);
  const collapsedGroups = new Set(
    liveLayers.filter((l) => l.kind === 'group' && l.collapsed).map((l) => l.id),
  );
  // Display top-to-bottom like Procreate (index 0 is bottommost in document).
  const displayLayers = [...liveLayers]
    .reverse()
    .filter((l) => !l.groupId || !collapsedGroups.has(l.groupId));
  const activeLayer = liveLayers.find((l) => l.id === activeLayerId) ?? liveLayers[0] ?? null;

  const activeIdxInDoc = activeLayer ? liveLayers.findIndex((l) => l.id === activeLayer.id) : -1;
  const canMergeDown =
    Boolean(activeLayer && activeLayer.kind !== 'group' && !activeLayer.locked) &&
    liveLayers.slice(0, Math.max(0, activeIdxInDoc)).some((l) => l.kind === 'raster' && !l.locked);

  return (
    <AnchoredPopover
      open={open}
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
          <Stack direction="row" spacing={0.5}>
            <IconButton
              size="small"
              aria-label="New layer group"
              title="New layer group"
              onClick={onAddGroupLayer}
              data-testid="lyrefly-add-group-btn"
            >
              <CreateNewFolderIcon fontSize="small" />
            </IconButton>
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
        </Stack>

        <ul className="lyrefly-layer-list" aria-label="Canvas layers">
          {displayLayers.map((layer) => {
            const selected = layer.id === activeLayerId;
            const thumbUrl = layerThumbnails[layer.id];
            const isDropTarget = dropTargetId === layer.id && dragLayerId !== layer.id;
            return (
              <li
                key={layer.id}
                className={[
                  'lyrefly-layer-row',
                  selected ? 'lyrefly-layer-row--active' : '',
                  layer.clippedToBelow ? 'lyrefly-layer-row--clipped' : '',
                  layer.groupId ? 'lyrefly-layer-row--grouped' : '',
                  isDropTarget ? 'lyrefly-layer-row--drop-target' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {layer.kind === 'group' ? (
                  <IconButton
                    size="small"
                    aria-label={layer.collapsed ? `Expand ${layer.name}` : `Collapse ${layer.name}`}
                    onClick={() => onUpdateLayer(layer.id, { collapsed: !layer.collapsed })}
                  >
                    {layer.collapsed ? (
                      <KeyboardArrowRightIcon fontSize="small" />
                    ) : (
                      <ExpandMoreIcon fontSize="small" />
                    )}
                  </IconButton>
                ) : null}
                <button
                  type="button"
                  draggable
                  onDragStart={() => setDragLayerId(layer.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragLayerId && dragLayerId !== layer.id) setDropTargetId(layer.id);
                  }}
                  onDragLeave={() => {
                    if (dropTargetId === layer.id) setDropTargetId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragLayerId && dragLayerId !== layer.id) {
                      onReorderLayer(dragLayerId, layer.id);
                    }
                    setDragLayerId(null);
                    setDropTargetId(null);
                  }}
                  onDragEnd={() => {
                    setDragLayerId(null);
                    setDropTargetId(null);
                  }}
                  aria-pressed={selected}
                  className="lyrefly-layer-row__main"
                  onClick={() => onSelectLayer(layer.id)}
                  data-testid={`lyrefly-layer-row-${layer.id}`}
                >
                  {layer.kind === 'group' ? (
                    <FolderOpenIcon fontSize="small" className="lyrefly-layer-row__folder-icon" />
                  ) : (
                    <span className="lyrefly-layer-thumb" aria-hidden="true">
                      {thumbUrl ? <img src={thumbUrl} alt="" /> : null}
                    </span>
                  )}
                  <span className="lyrefly-layer-row__name">
                    {layer.clippedToBelow ? '↳ ' : ''}
                    {layer.name}
                  </span>
                  <span className="lyrefly-layer-row__badges">
                    {layer.locked ? (
                      <span className="lyrefly-layer-badge" title="Locked">
                        <LockIcon sx={{ fontSize: 11, verticalAlign: '-1px' }} />
                      </span>
                    ) : null}
                    {layer.isReference ? <span className="lyrefly-layer-badge">Ref</span> : null}
                    {layer.alphaLock ? <span className="lyrefly-layer-badge">Alpha</span> : null}
                    {layer.nonPhotoBlue ? <span className="lyrefly-layer-badge">Blue</span> : null}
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
                  title="Tap to hide or show. Hold or Alt-click to solo."
                  onPointerDown={() => {
                    soloTriggeredRef.current = false;
                    if (soloPressTimerRef.current) clearTimeout(soloPressTimerRef.current);
                    soloPressTimerRef.current = setTimeout(() => {
                      soloTriggeredRef.current = true;
                      onSoloLayer(layer.id);
                    }, 480);
                  }}
                  onPointerUp={() => {
                    if (soloPressTimerRef.current) clearTimeout(soloPressTimerRef.current);
                  }}
                  onPointerLeave={() => {
                    if (soloPressTimerRef.current) clearTimeout(soloPressTimerRef.current);
                  }}
                  onClick={(e) => {
                    if (soloTriggeredRef.current) {
                      soloTriggeredRef.current = false;
                      return;
                    }
                    if (e.altKey) {
                      onSoloLayer(layer.id);
                      return;
                    }
                    onUpdateLayer(layer.id, { visible: !layer.visible });
                  }}
                  data-testid={`lyrefly-layer-eye-${layer.id}`}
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
              {activeLayer.kind !== 'group' ? (
                <TextField
                  select
                  size="small"
                  label="Blend"
                  value={activeLayer.blendMode}
                  onChange={(e) => onUpdateLayer(activeLayer.id, { blendMode: e.target.value as BlendModeId })}
                  sx={{ width: 124 }}
                >
                  {BLEND_MODES.map((m) => (
                    <MenuItem key={m.id} value={m.id}>
                      {m.label}
                    </MenuItem>
                  ))}
                </TextField>
              ) : null}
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
                    checked={Boolean(activeLayer.locked)}
                    onChange={(_, c) => onUpdateLayer(activeLayer.id, { locked: c })}
                    data-testid="lyrefly-layer-lock-checkbox"
                  />
                }
                label={<Typography variant="caption">Lock layer</Typography>}
              />
              {activeLayer.kind !== 'group' ? (
                <>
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
                        checked={Boolean(activeLayer.nonPhotoBlue)}
                        onChange={(_, c) => onUpdateLayer(activeLayer.id, { nonPhotoBlue: c })}
                      />
                    }
                    label={<Typography variant="caption">Non-photo blue</Typography>}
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
                </>
              ) : null}
            </div>

            <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 0.5 }}>
              <Stack direction="row" spacing={0.25}>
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
                {activeLayer.kind !== 'group' ? (
                  <IconButton
                    size="small"
                    aria-label="Duplicate layer"
                    title="Duplicate layer"
                    onClick={() => onDuplicateLayer(activeLayer.id)}
                    data-testid="lyrefly-duplicate-layer-btn"
                  >
                    <ContentCopyIcon fontSize="small" />
                  </IconButton>
                ) : null}
                {canMergeDown ? (
                  <IconButton
                    size="small"
                    aria-label="Merge layer down"
                    title="Merge layer down"
                    onClick={() => onMergeLayerDown(activeLayer.id)}
                    data-testid="lyrefly-merge-down-btn"
                  >
                    <MergeTypeIcon fontSize="small" />
                  </IconButton>
                ) : null}
              </Stack>
              <Stack direction="row" spacing={0.5}>
                {liveLayers.filter((l) => l.visible && !l.skipExport && l.kind !== 'group').length >= 2 ? (
                  <Button
                    size="small"
                    color="inherit"
                    onClick={onFlattenVisible}
                    data-testid="lyrefly-flatten-layers-btn"
                  >
                    Flatten
                  </Button>
                ) : null}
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
