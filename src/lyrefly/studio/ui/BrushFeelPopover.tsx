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

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="lyrefly-studio-popover"
      slotProps={{ paper: { 'data-testid': 'lyrefly-brush-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2" component="h3">
            Inking Pens
          </Typography>
          <Stack direction="row" spacing={0.5}>
            <Button
              size="small"
              variant={showLab ? 'contained' : 'outlined'}
              startIcon={<TuneIcon fontSize="small" />}
              aria-expanded={showLab}
              onClick={() => setShowLab((v) => !v)}
              data-testid="lyrefly-brush-feel-toggle"
            >
              Feel Lab
            </Button>
            {!brushUpload.hasStaged ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<UploadFileIcon fontSize="small" />}
                onClick={() => fileInputRef.current?.click()}
                data-testid="lyrefly-import-brush-btn"
              >
                Import
              </Button>
            ) : null}
          </Stack>
        </Stack>

        <input
          ref={fileInputRef}
          type="file"
          accept=".brush,.brushset,.abr"
          hidden
          onChange={handleFileChange}
        />

        {brushUpload.panel}

        <ul className="lyrefly-brush-list" aria-label="Inking brushes">
          {brushes.map((brush) => {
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
                  onClick={() => onSelectBrush(brush)}
                  data-testid={`lyrefly-brush-option-${brush.id}`}
                >
                  <span className="lyrefly-brush-row__name">{brush.name}</span>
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

        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
          Supports Procreate .brush, .brushset, and Photoshop .abr files.
        </Typography>

        {showLab ? (
          <Box className="lyrefly-feel-lab" data-testid="lyrefly-brush-feel-lab">
            <Divider sx={{ my: 1.25 }} />
            <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              {activeBrush.name} physics
            </Typography>
            <FeelSliderRow
              label="Max width"
              value={p.size}
              min={2}
              max={80}
              step={1}
              display={`${Math.round(p.size)} px`}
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
              label="Bristle spring"
              value={p.bristleSpring}
              min={0.18}
              max={1}
              step={0.02}
              display={`${Math.round(p.bristleSpring * 100)}%`}
              onChange={(bristleSpring) => onTuneParams({ bristleSpring })}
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
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
