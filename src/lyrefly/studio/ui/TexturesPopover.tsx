import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import LayersIcon from '@mui/icons-material/Layers';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, type ChangeEvent, type ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import type { LiveTextureConfig, ProceduralTextureKind, StudioTextureAsset } from '../types';

const PROCEDURAL_PRESETS: Array<{ kind: ProceduralTextureKind; label: string }> = [
  { kind: 'halftone-dots', label: 'Halftone dots' },
  { kind: 'line-screen', label: 'Line screen' },
  { kind: 'crosshatch', label: 'Crosshatch' },
  { kind: 'riso-grain', label: 'Riso grain' },
  { kind: 'bristol-paper', label: 'Bristol paper' },
  { kind: 'linen-weave', label: 'Linen weave' },
];

export type TexturesPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  config: LiveTextureConfig;
  onChangeConfig: (patch: Partial<LiveTextureConfig>) => void;
  onApplyClippedTextureLayer: (config: LiveTextureConfig, mode?: 'clipped' | 'page') => void;
  customTextures: StudioTextureAsset[];
  onUploadTextureFile: (file: File) => Promise<void>;
  onDeleteTexture: (id: string) => void;
};

export function TexturesPopover({
  anchorEl,
  onClose,
  config,
  onChangeConfig,
  onApplyClippedTextureLayer,
  customTextures,
  onUploadTextureFile,
  onDeleteTexture,
}: TexturesPopoverProps): ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const textureUpload = useLabsStagedFileUploads({
    accepts: (file) => file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name),
    rejectMessage: 'Choose a PNG, JPG, or WebP texture image.',
    outcome: 'Adds to your texture library',
    onCommit: onUploadTextureFile,
    confirmLabel: (count) => (count === 1 ? 'Add texture' : `Add ${count} textures`),
    describeError: () => 'Could not save that texture locally.',
  });

  const handleUpload = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) textureUpload.stageFiles(files);
  };

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-textures-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2" component="h3">
            Textures
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            {!textureUpload.hasStaged ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<AddPhotoAlternateIcon fontSize="small" />}
                onClick={() => inputRef.current?.click()}
                data-testid="lyrefly-upload-texture-btn"
              >
                Add scan
              </Button>
            ) : null}
            <IconButton size="small" aria-label="Close textures popover" onClick={onClose}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={handleUpload}
        />

        {textureUpload.panel}

        <div className="lyrefly-chip-wrap" role="group" aria-label="Procedural textures">
          {PROCEDURAL_PRESETS.map((item) => {
            const active = config.kind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                aria-pressed={active}
                className={`lyrefly-studio-chip ${active ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => onChangeConfig({ kind: item.kind, textureAssetId: undefined })}
                data-testid={`lyrefly-texture-kind-${item.kind}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {customTextures.length > 0 ? (
          <div className="lyrefly-custom-textures">
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
              Your paper &amp; grain scans
            </Typography>
            <Stack spacing={0.5}>
              {customTextures.map((tex) => {
                const active = config.kind === 'image' && config.textureAssetId === tex.id;
                return (
                  <div key={tex.id} className={`lyrefly-brush-row ${active ? 'lyrefly-brush-row--active' : ''}`}>
                    <button
                      type="button"
                      aria-pressed={active}
                      className="lyrefly-brush-row__btn"
                      onClick={() => onChangeConfig({ kind: 'image', textureAssetId: tex.id })}
                    >
                      <span className="lyrefly-brush-row__name">{tex.name}</span>
                    </button>
                    <IconButton
                      size="small"
                      aria-label={`Delete texture ${tex.name}`}
                      onClick={() => onDeleteTexture(tex.id)}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </div>
                );
              })}
            </Stack>
          </div>
        ) : null}

        <Divider sx={{ my: 1.25 }} />

        <div className="lyrefly-studio-slider-row">
          <div className="lyrefly-studio-slider-row__head">
            <span>Scale</span>
            <span className="lyrefly-studio-slider-row__val">{Math.round(config.scale)} px</span>
          </div>
          <AppSlider
            size="small"
            min={6}
            max={64}
            step={1}
            value={config.scale}
            aria-label="Texture scale"
            onChange={(e) => onChangeConfig({ scale: Number(e.target.value) })}
          />
        </div>

        <div className="lyrefly-studio-slider-row">
          <div className="lyrefly-studio-slider-row__head">
            <span>Angle</span>
            <span className="lyrefly-studio-slider-row__val">{Math.round(config.angle)}°</span>
          </div>
          <AppSlider
            size="small"
            min={0}
            max={180}
            step={5}
            value={config.angle}
            aria-label="Texture angle"
            onChange={(e) => onChangeConfig({ angle: Number(e.target.value) })}
          />
        </div>

        <div className="lyrefly-studio-slider-row">
          <div className="lyrefly-studio-slider-row__head">
            <span>Density</span>
            <span className="lyrefly-studio-slider-row__val">{Math.round(config.density * 100)}%</span>
          </div>
          <AppSlider
            size="small"
            min={0.1}
            max={0.95}
            step={0.05}
            value={config.density}
            aria-label="Texture density"
            onChange={(e) => onChangeConfig({ density: Number(e.target.value) })}
          />
        </div>

        <Stack spacing={0.85} sx={{ mt: 1 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <label className="lyrefly-studio-color-chip">
              <span>Tint</span>
              <span className="lyrefly-color-well" style={{ backgroundColor: config.color }}>
                <input
                  type="color"
                  className="lyrefly-color-well__input"
                  value={config.color}
                  onChange={(e) => onChangeConfig({ color: e.target.value })}
                  aria-label="Texture tint color"
                />
              </span>
            </label>
            <input
              type="text"
              className="lyrefly-hex-mini-input"
              aria-label="Texture tint hex"
              defaultValue={config.color.toUpperCase()}
              key={config.color}
              maxLength={7}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                const clean = raw.startsWith('#') ? raw : `#${raw}`;
                if (/^#[0-9a-fA-F]{6}$/.test(clean)) onChangeConfig({ color: clean.toLowerCase() });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </Stack>
          <Stack direction="row" spacing={0.75}>
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                onApplyClippedTextureLayer(config, 'page');
                onClose();
              }}
              sx={{ flex: 1 }}
              data-testid="lyrefly-apply-page-texture-btn"
            >
              Add to page
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<LayersIcon fontSize="small" />}
              onClick={() => {
                onApplyClippedTextureLayer(config, 'clipped');
                onClose();
              }}
              sx={{ flex: 1 }}
              data-testid="lyrefly-apply-texture-layer-btn"
            >
              Clip to layer
            </Button>
          </Stack>
        </Stack>
      </div>
    </AnchoredPopover>
  );
}
