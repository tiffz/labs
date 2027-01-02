import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import TuneIcon from '@mui/icons-material/Tune';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import AppSlider from '../../../shared/components/AppSlider';
import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import type { QuickShapeSettings } from '../engine/canvasEnginePort';
import type { BrushPhysicsParams, BrushPreset } from '../types';
import type { BrushQaDebugState } from './useBrushQaDebug';

export type BrushFeelPopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  brushes: BrushPreset[];
  activeBrush: BrushPreset;
  onSelectBrush: (brush: BrushPreset) => void;
  onTuneParams: (patch: Partial<BrushPhysicsParams>) => void;
  onRetuneLayerInk: () => void;
  canRetuneLayerInk: boolean;
  onImportBrushFile: (file: File) => Promise<void>;
  onDeleteBrush: (brushId: string) => void;
  brushQa?: BrushQaDebugState;
  quickShapeSettings?: QuickShapeSettings;
  onChangeQuickShapeSettings?: (patch: Partial<QuickShapeSettings>) => void;
};

type SliderRowProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
};

function FeelSliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: SliderRowProps): ReactElement {
  return (
    <div className="lyrefly-studio-slider-row">
      <div className="lyrefly-studio-slider-row__head">
        <span>{label}</span>
        <span className="lyrefly-studio-slider-row__val">{display}</span>
      </div>
      <AppSlider
        size="small"
        value={value}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function BrushFeelPopover({
  anchorEl,
  onClose,
  brushes,
  activeBrush,
  onSelectBrush,
  onTuneParams,
  onRetuneLayerInk,
  canRetuneLayerInk,
  onImportBrushFile,
  onDeleteBrush,
  brushQa,
  quickShapeSettings,
  onChangeQuickShapeSettings,
}: BrushFeelPopoverProps): ReactElement {
  const [showLab, setShowLab] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const brushUpload = useLabsStagedFileUploads({
    accepts: (file) => /\.(brush|brushset|abr)$/i.test(file.name),
    rejectMessage: 'Choose a Procreate .brush, .brushset, or Photoshop .abr file.',
    outcome: 'Imports into your brush library on this device',
    onCommit: onImportBrushFile,
    describeError: (e) => (e instanceof Error ? e.message : 'Could not import that brush file.'),
    confirmLabel: (count) => (count === 1 ? 'Import brush' : `Import ${count} brushes`),
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) brushUpload.stageFiles(files);
  };

  const p = activeBrush.params;

  const builtInDefault = brushes.find((b) => b.id === activeBrush.id && b.builtIn)?.params ?? null;

  const renderBrushPreview = (brush: BrushPreset): ReactElement => {
    if (brush.kind === 'pentel-brush') {
      return (
        <svg className="lyrefly-brush-row__preview" viewBox="0 0 88 18" aria-hidden="true">
          <path
            d="M3 13 C14 7, 24 4, 34 9 C46 15, 58 3, 72 6 C78 7, 83 9, 85 9 C80 11, 74 11, 68 10 C56 8, 46 18, 32 13 C22 9, 13 13, 3 13 Z"
            fill="currentColor"
          />
        </svg>
      );
    }
    if (brush.kind === 'g-pen') {
      return (
        <svg className="lyrefly-brush-row__preview" viewBox="0 0 88 18" aria-hidden="true">
          <path
            d="M4 11 C22 4, 38 14, 58 6 C70 3, 78 9, 84 9 C77 10, 69 6, 58 9 C38 17, 22 7, 4 11 Z"
            fill="currentColor"
          />
        </svg>
      );
    }
    if (brush.kind === 'blue-pencil') {
      return (
        <svg className="lyrefly-brush-row__preview" viewBox="0 0 88 18" aria-hidden="true">
          <path
            d="M4 11 C20 6, 38 13, 58 7 C70 5, 78 10, 84 9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeDasharray="3.2 1.8 1.2 1.6"
            opacity="0.62"
          />
          <path
            d="M6 12.2 C22 7.5, 40 14, 60 8.2 C71 6.2, 78 10.6, 83 9.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeDasharray="1.4 2.4"
            opacity="0.45"
          />
        </svg>
      );
    }
    if (brush.kind === 'airbrush') {
      return (
        <svg className="lyrefly-brush-row__preview" viewBox="0 0 88 18" aria-hidden="true">
          <defs>
            <linearGradient id="lyrefly-airbrush-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.1" />
              <stop offset="50%" stopColor="currentColor" stopOpacity="0.65" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          <path d="M4 10 C24 6, 52 13, 84 9" fill="none" stroke="url(#lyrefly-airbrush-grad)" strokeWidth="9" strokeLinecap="round" opacity="0.45" />
          <path d="M6 10 C24 6, 52 13, 82 9" fill="none" stroke="url(#lyrefly-airbrush-grad)" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
        </svg>
      );
    }
    return (
      <svg className="lyrefly-brush-row__preview" viewBox="0 0 88 18" aria-hidden="true">
        <path
          d="M4 10 C22 6, 38 13, 58 8 C70 6, 78 10, 84 9"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
    );
  };

  const handleClose = (): void => {
    setShowLab(false);
    onClose();
  };

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={handleClose}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover lyrefly-studio-popover--sticky"
      slotProps={{ paper: { 'data-testid': 'lyrefly-brush-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__sticky-head">
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="subtitle2" component="h3" sx={{ whiteSpace: 'nowrap' }}>
            {showLab ? 'Brush settings' : 'Brushes'}
          </Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={showLab ? <ArrowBackIcon fontSize="small" /> : <TuneIcon fontSize="small" />}
              aria-expanded={showLab}
              onClick={() => setShowLab((v) => !v)}
              sx={{
                whiteSpace: 'nowrap',
                px: 1,
                overflow: 'hidden',
                ...(showLab
                  ? {
                      borderColor: 'var(--labs-selection-secondary-border)',
                      backgroundColor: 'var(--labs-selection-secondary-bg)',
                      color: 'var(--labs-selection-secondary-text)',
                    }
                  : {}),
              }}
              data-testid="lyrefly-brush-feel-toggle"
            >
              {showLab ? 'Brushes' : 'Settings'}
            </Button>
            {!showLab && !brushUpload.hasStaged ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<UploadFileIcon fontSize="small" />}
                onClick={() => fileInputRef.current?.click()}
                sx={{ whiteSpace: 'nowrap', px: 1 }}
                data-testid="lyrefly-import-brush-btn"
              >
                Import
              </Button>
            ) : null}
            <IconButton size="small" aria-label="Close brushes popover" onClick={handleClose}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Stack>
        </Stack>
      </div>

      <div className="lyrefly-studio-popover__scroll-body">
        <input
          ref={fileInputRef}
          type="file"
          accept=".brush,.brushset,.abr"
          hidden
          onChange={handleFileChange}
        />

        {brushUpload.panel}

        {!showLab ? (
          <>
            <ul className="lyrefly-brush-list" aria-label="Inking brushes">
              {brushes
                .filter((brush) => brush.kind !== 'eraser')
                .map((brush) => {
                  const selected = brush.id === activeBrush.id;
                  return (
                    <li
                      key={brush.id}
                      className={`lyrefly-brush-row ${selected ? 'lyrefly-brush-row--active' : ''}`}
                    >
                      <button
                        type="button"
                        aria-pressed={selected}
                        className="lyrefly-brush-row__btn"
                        onClick={() => {
                          onSelectBrush(brush);
                          handleClose();
                        }}
                        data-testid={`lyrefly-brush-option-${brush.id}`}
                      >
                        <span className="lyrefly-brush-row__head">
                          <span className="lyrefly-brush-row__name">{brush.name}</span>
                          {renderBrushPreview(brush)}
                        </span>
                        <span className="lyrefly-brush-row__sub">{brush.subtitle}</span>
                      </button>
                      {!brush.builtIn ? (
                        <IconButton
                          size="small"
                          aria-label={`Delete ${brush.name}`}
                          onClick={() => onDeleteBrush(brush.id)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      ) : null}
                    </li>
                  );
                })}
            </ul>
            <Stack direction="row" spacing={0.5} sx={{ mt: 1, alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography variant="caption" color="text.secondary">
                Quick size
              </Typography>
              <div className="lyrefly-chip-wrap" role="group" aria-label="Quick brush sizes">
                {[6, 14, 28, 64, 160].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    aria-pressed={Math.round(p.size) === sz}
                    className={`lyrefly-studio-chip ${Math.round(p.size) === sz ? 'lyrefly-studio-chip--active' : ''}`}
                    onClick={() => onTuneParams({ size: sz })}
                    data-testid={`lyrefly-brush-size-preset-${sz}`}
                  >
                    {sz}px
                  </button>
                ))}
              </div>
            </Stack>
          </>
        ) : (
          <Box className="lyrefly-feel-lab" data-testid="lyrefly-brush-feel-lab">
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
              <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.secondary' }}>
                {activeBrush.name} physics
              </Typography>
              {builtInDefault ? (
                <Button
                  size="small"
                  variant="text"
                  sx={{ minHeight: 26, py: 0, px: 0.75 }}
                  onClick={() => onTuneParams(builtInDefault)}
                  data-testid="lyrefly-brush-reset-btn"
                >
                  Reset
                </Button>
              ) : null}
            </Stack>
            <div className="lyrefly-brush-live-preview" aria-hidden="true">
              <svg viewBox="0 0 220 34" width="100%" height="34">
                <path
                  d={`M 10 22 Q 62 ${Math.round(8 + (1 - p.taperSnap) * 6)}, 112 17 T 210 15`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={Math.max(1.5, Math.min(14, p.size * 0.22))}
                  strokeLinecap="round"
                  strokeOpacity={Math.max(0.2, p.opacity)}
                  strokeDasharray={p.dryBrush > 0.35 ? `${Math.max(4, 18 - p.dryBrush * 10)} 1.5` : undefined}
                />
                <path
                  d="M 10 22 Q 62 11, 112 17 T 210 15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={Math.max(0.8, Math.min(8, p.size * p.minSizeRatio * 0.35))}
                  strokeLinecap="round"
                  strokeOpacity={Math.max(0.3, p.opacity * 0.7)}
                />
              </svg>
            </div>
            <FeelSliderRow
              label="Max width"
              value={p.size}
              min={2}
              max={240}
              step={1}
              display={`${Math.round(p.size)}px`}
              onChange={(size) => onTuneParams({ size })}
            />
            <FeelSliderRow
              label="Min hairline"
              value={p.minSizeRatio}
              min={0.02}
              max={0.8}
              step={0.01}
              display={`${Math.round(p.minSizeRatio * 100)}%`}
              onChange={(minSizeRatio) => onTuneParams({ minSizeRatio })}
            />
            <FeelSliderRow
              label="Pressure curve"
              value={p.pressureCurve}
              min={0.5}
              max={2.4}
              step={0.05}
              display={p.pressureCurve.toFixed(2)}
              onChange={(pressureCurve) => onTuneParams({ pressureCurve })}
            />
            <FeelSliderRow
              label="StreamLine"
              value={Math.max(0, Math.min(100, Math.round(((1 - p.bristleSpring) / 0.82) * 100)))}
              min={0}
              max={100}
              step={2}
              display={`${Math.max(0, Math.min(100, Math.round(((1 - p.bristleSpring) / 0.82) * 100)))}%`}
              onChange={(pct) =>
                onTuneParams({ bristleSpring: Math.max(0.18, Math.min(1, Number((1 - (pct / 100) * 0.82).toFixed(3)))) })
              }
            />
            <FeelSliderRow
              label="Taper snap"
              value={p.taperSnap}
              min={0}
              max={1}
              step={0.05}
              display={`${Math.round(p.taperSnap * 100)}%`}
              onChange={(taperSnap) => onTuneParams({ taperSnap })}
            />
            <FeelSliderRow
              label="Dry brush split"
              value={p.dryBrush}
              min={0}
              max={1}
              step={0.05}
              display={`${Math.round(p.dryBrush * 100)}%`}
              onChange={(dryBrush) => onTuneParams({ dryBrush })}
            />
            <FeelSliderRow
              label="Bristle filaments"
              value={p.bristleCount}
              min={1}
              max={11}
              step={1}
              display={String(Math.round(p.bristleCount))}
              onChange={(bristleCount) => onTuneParams({ bristleCount })}
            />
            <FeelSliderRow
              label="Paper tooth"
              value={p.paperTooth}
              min={0}
              max={1}
              step={0.05}
              display={`${Math.round(p.paperTooth * 100)}%`}
              onChange={(paperTooth) => onTuneParams({ paperTooth })}
            />
            <FeelSliderRow
              label="Ink pool"
              value={p.inkPool}
              min={0}
              max={0.5}
              step={0.02}
              display={`${Math.round(p.inkPool * 100)}%`}
              onChange={(inkPool) => onTuneParams({ inkPool })}
            />
            {canRetuneLayerInk ? (
              <Button
                size="small"
                variant="outlined"
                fullWidth
                sx={{ mt: 1 }}
                onClick={onRetuneLayerInk}
                data-testid="lyrefly-retune-layer-ink-btn"
              >
                Retune current layer ink
              </Button>
            ) : null}
            {quickShapeSettings && onChangeQuickShapeSettings ? (
              <Box sx={{ mt: 1.25 }} data-testid="lyrefly-quickshape-settings">
                <Divider sx={{ mb: 1 }} />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={quickShapeSettings.enabled}
                      onChange={(_, checked) => onChangeQuickShapeSettings({ enabled: checked })}
                    />
                  }
                  label={<Typography variant="body2">QuickShape (hold to snap)</Typography>}
                />
                {quickShapeSettings.enabled ? (
                  <FeelSliderRow
                    label="Hold delay"
                    value={quickShapeSettings.holdDelayMs}
                    min={200}
                    max={650}
                    step={20}
                    display={`${quickShapeSettings.holdDelayMs} ms`}
                    onChange={(holdDelayMs) => onChangeQuickShapeSettings({ holdDelayMs })}
                  />
                ) : null}
              </Box>
            ) : null}
            {brushQa?.debugVisible ? (
              <Box sx={{ mt: 1.25 }} data-testid="lyrefly-brush-qa-debug">
                <Divider sx={{ mb: 1 }} />
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', display: 'block', mb: 0.5 }}
                >
                  Brush QA (Debug)
                </Typography>
                {brushQa.perf ? (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
                    Avg frame {brushQa.perf.avgFrameMs.toFixed(1)} ms · {brushQa.perf.allocatedTiles} tiles
                  </Typography>
                ) : null}
                {brushQa.debugFull ? (
                  <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    <Button
                      size="small"
                      variant={brushQa.recording ? 'contained' : 'outlined'}
                      onClick={brushQa.toggleRecording}
                      data-testid="lyrefly-qa-record-trace-btn"
                    >
                      {brushQa.recording ? `Stop (${brushQa.recordedCount})` : 'Record trace'}
                    </Button>
                    {brushQa.recordedCount > 0 ? (
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={brushQa.exportRecordedTrace}
                        data-testid="lyrefly-qa-export-trace-btn"
                      >
                        Export JSON
                      </Button>
                    ) : null}
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => void brushQa.runQaSheet()}
                      data-testid="lyrefly-qa-run-sheet-btn"
                    >
                      Run 8-stroke sheet
                    </Button>
                  </Stack>
                ) : null}
              </Box>
            ) : null}
          </Box>
        )}
      </div>
    </AnchoredPopover>
  );
}
