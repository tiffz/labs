import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolderOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderOpenIcon from '@mui/icons-material/FolderOpenOutlined';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import LayersClearIcon from '@mui/icons-material/LayersClear';
import LockIcon from '@mui/icons-material/Lock';
import MergeTypeIcon from '@mui/icons-material/MergeType';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import VerticalAlignCenterIcon from '@mui/icons-material/VerticalAlignCenter';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import type { BlendModeId, CanvasLayerSpec } from '../types';

const BLEND_MODES: Array<{ id: BlendModeId; label: string }> = [
  { id: 'normal', label: 'Normal' }, { id: 'multiply', label: 'Multiply' }, { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' }, { id: 'darken', label: 'Darken' }, { id: 'lighten', label: 'Lighten' },
  { id: 'color-burn', label: 'Color burn' }, { id: 'color-dodge', label: 'Color dodge' },
  { id: 'hard-light', label: 'Hard light' }, { id: 'soft-light', label: 'Soft light' },
  { id: 'difference', label: 'Difference' }, { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' }, { id: 'color', label: 'Color' }, { id: 'luminosity', label: 'Luminosity' },
];

type PendingLayerConfirm = 'clear' | 'delete' | 'flatten' | null;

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
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingLayerConfirm>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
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
  const canFlatten = liveLayers.filter((l) => l.visible && !l.skipExport && l.kind !== 'group').length >= 2;

  const handleClosePopover = (): void => {
    setMoreAnchor(null);
    setPendingConfirm(null);
    onClose();
  };

  const confirmPendingAction = (): void => {
    if (!activeLayer || !pendingConfirm) return;
    if (pendingConfirm === 'clear') onClearLayer(activeLayer.id);
    else if (pendingConfirm === 'delete') onDeleteLayer(activeLayer.id);
    else if (pendingConfirm === 'flatten') onFlattenVisible();
    setPendingConfirm(null);
  };

  return (
    <AnchoredPopover
      open={open}
      anchorEl={anchorEl}
      onClose={handleClosePopover}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover lyrefly-studio-popover--wide"
      slotProps={{ paper: { 'data-testid': 'lyrefly-layers-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2" component="h3">
            Layers
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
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
            <IconButton size="small" aria-label="Close layers popover" onClick={handleClosePopover}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>

        <ul className="lyrefly-layer-list" aria-label="Canvas layers">
          {displayLayers.map((layer) => {
            const selected = layer.id === activeLayerId;
            const thumbUrl = layerThumbnails[layer.id];
            const isDropTarget = dropTargetId === layer.id && dragLayerId !== layer.id;
            const hasBadges =
              layer.clippedToBelow ||
              layer.locked ||
              layer.isReference ||
              layer.alphaLock ||
              layer.nonPhotoBlue ||
              layer.skipExport ||
              layer.blendMode !== 'normal';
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
                  onClick={() => {
                    setPendingConfirm(null);
                    onSelectLayer(layer.id);
                  }}
                  data-testid={`lyrefly-layer-row-${layer.id}`}
                >
                  {layer.kind === 'group' ? (
                    <FolderOpenIcon fontSize="small" className="lyrefly-layer-row__folder-icon" />
                  ) : (
                    <span className="lyrefly-layer-thumb" aria-hidden="true">
                      {thumbUrl ? <img src={thumbUrl} alt="" /> : null}
                    </span>
                  )}
                  <span className="lyrefly-layer-row__info">
                    <span className="lyrefly-layer-row__name">{layer.name}</span>
                    {hasBadges ? (
                      <span className="lyrefly-layer-row__badges">
                        {layer.clippedToBelow ? <span className="lyrefly-layer-badge">Clip ↓</span> : null}
                        {layer.locked ? (
                          <span className="lyrefly-layer-badge" title="Locked">
                            <LockIcon sx={{ fontSize: 11, verticalAlign: '-1px' }} />
                          </span>
                        ) : null}
                        {layer.isReference ? <span className="lyrefly-layer-badge">Ref</span> : null}
                        {layer.alphaLock ? <span className="lyrefly-layer-badge">Alpha</span> : null}
                        {layer.nonPhotoBlue ? <span className="lyrefly-layer-badge">Blue</span> : null}
                        {layer.skipExport ? <span className="lyrefly-layer-badge">No export</span> : null}
                        {layer.blendMode !== 'normal' ? (
                          <span className="lyrefly-layer-badge">{BLEND_MODES.find((m) => m.id === layer.blendMode)?.label ?? layer.blendMode}</span>
                        ) : null}
                      </span>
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
            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
              <div className="lyrefly-field-col" style={{ flex: 1 }}>
                <label className="lyrefly-field-col__label" htmlFor="lyrefly-layer-name-input">
                  Layer name
                </label>
                <TextField
                  id="lyrefly-layer-name-input"
                  size="small"
                  value={activeLayer.name}
                  onChange={(e) => onUpdateLayer(activeLayer.id, { name: e.target.value })}
                  fullWidth
                />
              </div>
              {activeLayer.kind !== 'group' ? (
                <div className="lyrefly-field-col" style={{ width: 124 }}>
                  <label className="lyrefly-field-col__label" htmlFor="lyrefly-layer-blend-select">
                    Blend
                  </label>
                  <TextField
                    id="lyrefly-layer-blend-select"
                    select
                    size="small"
                    value={activeLayer.blendMode}
                    onChange={(e) => onUpdateLayer(activeLayer.id, { blendMode: e.target.value as BlendModeId })}
                    slotProps={{ select: { 'aria-label': 'Blend' } }}
                    fullWidth
                  >
                    {BLEND_MODES.map((m) => (
                      <MenuItem key={m.id} value={m.id}>
                        {m.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </div>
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
                </>
              ) : null}
            </div>

            {pendingConfirm ? (
              <Stack
                direction="row"
                spacing={0.75}
                sx={{ alignItems: 'center', justifyContent: 'space-between', pt: 0.5 }}
                data-testid="lyrefly-layer-confirm-bar"
              >
                <Typography variant="caption" color="error">
                  {pendingConfirm === 'delete'
                    ? `Delete "${activeLayer.name}"?`
                    : pendingConfirm === 'clear'
                      ? `Clear "${activeLayer.name}"?`
                      : 'Flatten visible layers?'}
                </Typography>
                <Stack direction="row" spacing={0.5}>
                  <Button
                    size="small"
                    variant="text"
                    onClick={() => {
                      setPendingConfirm(null);
                      requestAnimationFrame(() => moreBtnRef.current?.focus());
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    color="error"
                    onClick={() => {
                      confirmPendingAction();
                      requestAnimationFrame(() => moreBtnRef.current?.focus());
                    }}
                  >
                    Confirm
                  </Button>
                </Stack>
              </Stack>
            ) : (
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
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
                <IconButton
                  ref={moreBtnRef}
                  size="small"
                  aria-label="More layer actions"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(moreAnchor)}
                  onClick={(e) => setMoreAnchor(e.currentTarget)}
                  data-testid="lyrefly-layer-more-btn"
                >
                  <MoreHorizIcon fontSize="small" />
                </IconButton>
              </Stack>
            )}

            <Menu
              anchorEl={moreAnchor}
              open={Boolean(moreAnchor)}
              onClose={() => setMoreAnchor(null)}
              transitionDuration={0}
            >
              {activeLayer.kind !== 'group' ? [
                <MenuItem
                  key="non-photo-blue"
                  role="menuitemcheckbox"
                  aria-checked={Boolean(activeLayer.nonPhotoBlue)}
                  onClick={() => {
                    onUpdateLayer(activeLayer.id, { nonPhotoBlue: !activeLayer.nonPhotoBlue });
                    setMoreAnchor(null);
                  }}
                >
                  <ListItemIcon>
                    {activeLayer.nonPhotoBlue ? (
                      <CheckBoxIcon fontSize="small" color="primary" />
                    ) : (
                      <CheckBoxOutlineBlankIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>Non-photo blue</ListItemText>
                </MenuItem>,
                <MenuItem
                  key="skip-export"
                  role="menuitemcheckbox"
                  aria-checked={Boolean(activeLayer.skipExport)}
                  onClick={() => {
                    onUpdateLayer(activeLayer.id, { skipExport: !activeLayer.skipExport });
                    setMoreAnchor(null);
                  }}
                >
                  <ListItemIcon>
                    {activeLayer.skipExport ? (
                      <CheckBoxIcon fontSize="small" color="primary" />
                    ) : (
                      <CheckBoxOutlineBlankIcon fontSize="small" />
                    )}
                  </ListItemIcon>
                  <ListItemText>Hide in export</ListItemText>
                </MenuItem>,
                <Divider key="div-flags" />,
              ] : null}
              {canFlatten ? (
                <MenuItem
                  onClick={() => {
                    setMoreAnchor(null);
                    setPendingConfirm('flatten');
                  }}
                  data-testid="lyrefly-flatten-layers-btn"
                >
                  <ListItemIcon><VerticalAlignCenterIcon fontSize="small" /></ListItemIcon>
                  <ListItemText>Flatten visible</ListItemText>
                </MenuItem>
              ) : null}
              {activeLayer.kind === 'raster' ? (
                <MenuItem
                  onClick={() => {
                    setMoreAnchor(null);
                    setPendingConfirm('clear');
                  }}
                >
                  <ListItemIcon><LayersClearIcon fontSize="small" /></ListItemIcon>
                  <ListItemText>Clear layer</ListItemText>
                </MenuItem>
              ) : null}
              {liveLayers.length > 1 ? (
                <MenuItem
                  sx={{ color: 'error.main' }}
                  onClick={() => {
                    setMoreAnchor(null);
                    setPendingConfirm('delete');
                  }}
                >
                  <ListItemIcon sx={{ color: 'error.main' }}><DeleteOutlineIcon fontSize="small" /></ListItemIcon>
                  <ListItemText>Delete layer</ListItemText>
                </MenuItem>
              ) : null}
            </Menu>
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
