import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import Button from '@mui/material/Button';
import FormControl from '@mui/material/FormControl';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactElement } from 'react';

import AnchoredPopover from '../../shared/components/AnchoredPopover';

import {
  downloadBleedTemplatePng,
  MIXAM_BINDING_LABELS,
  MIXAM_TRIM_PRESETS,
  trimPresetById,
  type MixamBindingType,
} from '../../shared/zine';
import type { ComicProject } from '../types';
import {
  DEFAULT_LYREFLY_PRINT_SPEC,
  LYREFLY_BLEED_PRESETS,
  LYREFLY_DPI_PRESETS,
  trimSizeFromPrintSpec,
  type LyreflyPrintSpec,
} from '../utils/lyreflyPrintSpec';
import { bleedConfigForPrintSpec } from '../utils/lyreflyPrintSpec';

export type LyreflyPrintSpecEditorBodyProps = {
  project: ComicProject;
  spec: LyreflyPrintSpec;
  onPersistSpec: (next: LyreflyPrintSpec) => void;
  showTitle?: boolean;
};

export function LyreflyPrintSpecEditorBody({
  project,
  spec,
  onPersistSpec,
  showTitle = true,
}: LyreflyPrintSpecEditorBodyProps): ReactElement {
  const [bleedDraft, setBleedDraft] = useState(String(spec.bleedInches ?? 0.125));
  const [dpiDraft, setDpiDraft] = useState(String(spec.dpi));
  const [downloading, setDownloading] = useState(false);

  const activePresetId = trimPresetById(spec.presetId)?.id ?? DEFAULT_LYREFLY_PRINT_SPEC.presetId;
  const activeBleedInches = spec.bleedInches ?? 0.125;

  const onPresetSelect = (presetId: string): void => {
    const preset = trimPresetById(presetId);
    if (!preset) return;
    onPersistSpec({
      ...spec,
      presetId: preset.id,
      trimWidth: preset.width,
      trimHeight: preset.height,
      unit: 'in',
    });
  };

  const onBindingChange = (binding: MixamBindingType): void => {
    onPersistSpec({ ...spec, binding });
  };

  const onBleedPreset = (inches: number): void => {
    setBleedDraft(String(inches));
    onPersistSpec({ ...spec, bleedInches: inches });
  };

  const commitBleedDraft = (): void => {
    const parsed = Number.parseFloat(bleedDraft);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const rounded = Math.round(parsed * 1000) / 1000;
    onPersistSpec({ ...spec, bleedInches: rounded });
    setBleedDraft(String(rounded));
  };

  const onDpiPreset = (dpi: number): void => {
    setDpiDraft(String(dpi));
    onPersistSpec({ ...spec, dpi });
  };

  const commitDpiDraft = (): void => {
    const parsed = Number.parseInt(dpiDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 72 || parsed > 1200) return;
    onPersistSpec({ ...spec, dpi: parsed });
    setDpiDraft(String(parsed));
  };

  const onDownloadTemplate = async (): Promise<void> => {
    setDownloading(true);
    try {
      const preset = trimPresetById(spec.presetId);
      const bleed = bleedConfigForPrintSpec(spec);
      await downloadBleedTemplatePng({
        trim: trimSizeFromPrintSpec(spec),
        binding: spec.binding,
        bleed,
        dpi: spec.dpi,
        projectTitle: project.title,
        presetName: preset?.name,
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div data-testid="lyrefly-print-spec-edit-panel" className="lyrefly-print-spec__popover-inner">
      {showTitle ? (
        <Typography component="h4" variant="subtitle2" className="lyrefly-print-spec__drawer-title">
          Print size
        </Typography>
      ) : null}

      <div className="lyrefly-print-spec__presets" role="group" aria-label="Common trim sizes">
        {MIXAM_TRIM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={[
              'lyrefly-print-spec__preset',
              activePresetId === preset.id ? 'lyrefly-print-spec__preset--active' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => onPresetSelect(preset.id)}
            data-testid={`lyrefly-print-preset-${preset.id}`}
          >
            {preset.name}
            <span className="lyrefly-print-spec__preset-size">
              {preset.width}×{preset.height}
            </span>
          </button>
        ))}
      </div>

      <div className="lyrefly-print-spec__edit-grid">
        <div className="lyrefly-field-col lyrefly-print-spec__binding">
          <label id="lyrefly-print-binding-label" className="lyrefly-field-col__label">
            Binding
          </label>
          <FormControl size="small" fullWidth>
            <Select
              labelId="lyrefly-print-binding-label"
              size="small"
              value={spec.binding}
              onChange={(event) => onBindingChange(event.target.value as MixamBindingType)}
              data-testid="lyrefly-print-binding-select"
            >
              {(Object.keys(MIXAM_BINDING_LABELS) as MixamBindingType[]).map((binding) => (
                <MenuItem key={binding} value={binding}>
                  {MIXAM_BINDING_LABELS[binding]}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </div>

        <div className="lyrefly-print-spec__field-group">
          <label htmlFor="lyrefly-print-bleed-field" className="lyrefly-field-col__label">
            Bleed (in)
          </label>
          <div className="lyrefly-print-spec__chip-row" role="group" aria-label="Bleed presets">
            {LYREFLY_BLEED_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={[
                  'lyrefly-print-spec__mini-chip',
                  activeBleedInches === preset.inches ? 'lyrefly-print-spec__mini-chip--active' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => onBleedPreset(preset.inches)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <TextField
            id="lyrefly-print-bleed-field"
            size="small"
            value={bleedDraft}
            onChange={(event) => setBleedDraft(event.target.value)}
            onBlur={() => commitBleedDraft()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitBleedDraft();
              }
            }}
            sx={{ maxWidth: '8.5rem' }}
            slotProps={{
              htmlInput: {
                'aria-label': 'Bleed (in)',
                'data-testid': 'lyrefly-print-bleed-input',
                step: 0.0625,
                min: 0,
              },
            }}
          />
        </div>

        <div className="lyrefly-print-spec__field-group">
          <label htmlFor="lyrefly-print-dpi-field" className="lyrefly-field-col__label">
            DPI
          </label>
          <div className="lyrefly-print-spec__chip-row" role="group" aria-label="DPI presets">
            {LYREFLY_DPI_PRESETS.map((dpi) => (
              <button
                key={dpi}
                type="button"
                className={[
                  'lyrefly-print-spec__mini-chip',
                  spec.dpi === dpi ? 'lyrefly-print-spec__mini-chip--active' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => onDpiPreset(dpi)}
              >
                {dpi}
              </button>
            ))}
          </div>
          <TextField
            id="lyrefly-print-dpi-field"
            size="small"
            value={dpiDraft}
            onChange={(event) => setDpiDraft(event.target.value)}
            onBlur={() => commitDpiDraft()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitDpiDraft();
              }
            }}
            sx={{ maxWidth: '7.5rem' }}
            slotProps={{
              htmlInput: {
                'aria-label': 'DPI',
                'data-testid': 'lyrefly-print-dpi-input',
                step: 1,
                min: 72,
                max: 1200,
              },
            }}
          />
        </div>

        <Button
          variant="outlined"
          size="small"
          startIcon={<DownloadOutlinedIcon fontSize="small" />}
          disabled={downloading}
          onClick={() => void onDownloadTemplate()}
          data-testid="lyrefly-download-bleed-template"
          className="lyrefly-print-spec__download"
        >
          Download template
        </Button>
      </div>

      <p className="lyrefly-print-spec__hint">
        <a
          href="https://mixam.com/support/bleed"
          target="_blank"
          rel="noopener noreferrer"
          className="lyrefly-print-spec__mixam-link"
        >
          Mixam bleed guide
          <OpenInNewOutlinedIcon fontSize="inherit" aria-hidden />
        </a>
      </p>
    </div>
  );
}

export type LyreflyPrintSpecEditPopoverProps = {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  project: ComicProject;
  spec: LyreflyPrintSpec;
  onPersistSpec: (next: LyreflyPrintSpec) => void;
};

export function LyreflyPrintSpecEditPopover({
  anchorEl,
  open,
  onClose,
  project,
  spec,
  onPersistSpec,
}: LyreflyPrintSpecEditPopoverProps): ReactElement {
  return (
    <AnchoredPopover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-start"
      paperClassName="lyrefly-print-spec__popover"
    >
      <LyreflyPrintSpecEditorBody project={project} spec={spec} onPersistSpec={onPersistSpec} />
    </AnchoredPopover>
  );
}
