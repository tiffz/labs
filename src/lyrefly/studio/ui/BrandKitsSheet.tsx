import CloseIcon from '@mui/icons-material/Close';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactElement } from 'react';

import { MIXAM_TRIM_PRESETS } from '../../../shared/zine/bleedConfig';
import {
  addLyreflyAccountFromUrl,
  createLyreflyPersona,
  createLyreflySeries,
  setLyreflyAccountRetired,
  setLyreflyPersonaRetired,
  setLyreflySeriesRetired,
  updateLyreflySeriesBrandKit,
} from '../../db/lyreflyIdentityMutations';
import { useLyreflyIdentities } from '../../hooks/useLyreflyIdentities';
import type { LyreflySeries } from '../../types';
import { DEFAULT_BRAND_KIT, type LyreflyBrandKit } from '../types';

const LETTERING_FONTS = [
  { label: 'Hand Lettered (Caveat)', value: "'Caveat', 'Comic Neue', 'Segoe Print', sans-serif" },
  { label: 'Comic Sans / Casual', value: "'Comic Neue', 'Chalkboard SE', 'Comic Sans MS', sans-serif" },
  { label: 'Clean Graphic (Space Grotesk)', value: "'Space Grotesk', system-ui, sans-serif" },
  { label: 'Editorial Serif (Newsreader)', value: "'Newsreader', Georgia, serif" },
  { label: 'Typewriter Mono (IBM Plex Mono)', value: "'IBM Plex Mono', ui-monospace, monospace" },
];

export type BrandKitsSheetProps = {
  open: boolean;
  onClose: () => void;
};

function SeriesBrandKitCard({ series }: { series: LyreflySeries }): ReactElement {
  const kit: LyreflyBrandKit = { ...DEFAULT_BRAND_KIT, ...(series.brandKit ?? {}) };
  const [newHex, setNewHex] = useState('#e40071');

  const patchKit = (patch: Partial<LyreflyBrandKit>): void => {
    void updateLyreflySeriesBrandKit(series, { ...kit, ...patch });
  };

  return (
    <div className="lyrefly-brand-kit-card" data-testid={`lyrefly-brand-kit-${series.id}`}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="subtitle2" component="h4">
          {series.title}
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          onClick={() => void setLyreflySeriesRetired(series, Boolean(!series.retiredAt))}
        >
          {series.retiredAt ? 'Restore' : 'Archive'}
        </Button>
      </Stack>

      <Stack spacing={1.25}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <div className="lyrefly-field-col" style={{ flex: 2 }}>
            <label htmlFor={`lyrefly-font-${series.id}`} className="lyrefly-field-col__label">
              Comic lettering font
            </label>
            <TextField
              id={`lyrefly-font-${series.id}`}
              select
              size="small"
              value={kit.letteringFont}
              onChange={(e) => patchKit({ letteringFont: e.target.value })}
              slotProps={{ select: { 'aria-label': 'Comic lettering font' } }}
              fullWidth
            >
              {LETTERING_FONTS.map((f) => (
                <MenuItem key={f.value} value={f.value}>
                  {f.label}
                </MenuItem>
              ))}
            </TextField>
          </div>
          <div className="lyrefly-field-col" style={{ width: 100 }}>
            <label htmlFor={`lyrefly-fontsize-${series.id}`} className="lyrefly-field-col__label">
              Font px
            </label>
            <TextField
              id={`lyrefly-fontsize-${series.id}`}
              size="small"
              type="number"
              value={kit.letteringFontSize}
              onChange={(e) => patchKit({ letteringFontSize: Math.max(14, Number(e.target.value) || 28) })}
              slotProps={{ htmlInput: { 'aria-label': 'Font px' } }}
              fullWidth
            />
          </div>
        </Stack>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <div className="lyrefly-field-col" style={{ flex: 2 }}>
            <label htmlFor={`lyrefly-trim-${series.id}`} className="lyrefly-field-col__label">
              Default trim size
            </label>
            <TextField
              id={`lyrefly-trim-${series.id}`}
              select
              size="small"
              value={kit.defaultPrintPresetId ?? MIXAM_TRIM_PRESETS[0]!.id}
              onChange={(e) => patchKit({ defaultPrintPresetId: e.target.value })}
              slotProps={{ select: { 'aria-label': 'Default trim size' } }}
              fullWidth
            >
              {MIXAM_TRIM_PRESETS.map((preset) => (
                <MenuItem key={preset.id} value={preset.id}>
                  {preset.name}
                </MenuItem>
              ))}
            </TextField>
          </div>
          <div className="lyrefly-field-col" style={{ width: 96 }}>
            <label htmlFor={`lyrefly-gutter-${series.id}`} className="lyrefly-field-col__label">
              Gutter px
            </label>
            <TextField
              id={`lyrefly-gutter-${series.id}`}
              size="small"
              type="number"
              value={kit.panelGutterPx}
              onChange={(e) => patchKit({ panelGutterPx: Math.max(6, Number(e.target.value) || 28) })}
              slotProps={{ htmlInput: { 'aria-label': 'Gutter px' } }}
              fullWidth
            />
          </div>
          <div className="lyrefly-field-col" style={{ width: 96 }}>
            <label htmlFor={`lyrefly-border-${series.id}`} className="lyrefly-field-col__label">
              Border px
            </label>
            <TextField
              id={`lyrefly-border-${series.id}`}
              size="small"
              type="number"
              value={kit.panelBorderPx}
              onChange={(e) => patchKit({ panelBorderPx: Math.max(1, Number(e.target.value) || 5) })}
              slotProps={{ htmlInput: { 'aria-label': 'Border px' } }}
              fullWidth
            />
          </div>
        </Stack>

        <Stack direction="row" spacing={1.25} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="lyrefly-studio-color-chip">
            <span>Default ink</span>
            <span className="lyrefly-color-well" style={{ backgroundColor: kit.defaultInkColor || '#171717' }}>
              <input
                type="color"
                value={kit.defaultInkColor || '#171717'}
                onChange={(e) => patchKit({ defaultInkColor: e.target.value })}
                aria-label="Series default ink color"
                className="lyrefly-color-well__input"
              />
            </span>
          </label>
          <label className="lyrefly-studio-color-chip">
            <span>Default paper</span>
            <span className="lyrefly-color-well" style={{ backgroundColor: kit.defaultPaperColor || '#ffffff' }}>
              <input
                type="color"
                value={kit.defaultPaperColor || '#ffffff'}
                onChange={(e) => patchKit({ defaultPaperColor: e.target.value })}
                aria-label="Series default paper color"
                className="lyrefly-color-well__input"
              />
            </span>
          </label>
        </Stack>

        <div>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Series palette
          </Typography>
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {kit.paletteColors.map((hex) => (
              <div key={hex} className="lyrefly-char-swatch-pill">
                <span className="lyrefly-char-swatch-dot" style={{ backgroundColor: hex, marginLeft: 6 }} />
                <span style={{ padding: '0 4px', fontSize: '0.75rem' }}>{hex.toUpperCase()}</span>
                <button
                  type="button"
                  className="lyrefly-char-swatch-pill__del"
                  title={`Remove ${hex}`}
                  aria-label={`Remove series color ${hex}`}
                  onClick={() => patchKit({ paletteColors: kit.paletteColors.filter((c) => c !== hex) })}
                >
                  ×
                </button>
              </div>
            ))}
            <span className="lyrefly-color-well" style={{ backgroundColor: newHex }}>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(newHex) ? newHex : '#e40071'}
                onChange={(e) => setNewHex(e.target.value)}
                aria-label="New series color"
                className="lyrefly-color-well__input"
              />
            </span>
            <input
              type="text"
              className="lyrefly-hex-mini-input"
              aria-label="New series color hex"
              value={newHex.toUpperCase()}
              maxLength={7}
              onChange={(e) => setNewHex(e.target.value)}
            />
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                const raw = newHex.trim();
                const clean = (raw.startsWith('#') ? raw : `#${raw}`).toLowerCase();
                if (/^#[0-9a-fA-F]{6}$/.test(clean) && !kit.paletteColors.includes(clean)) {
                  patchKit({ paletteColors: [...kit.paletteColors, clean] });
                }
              }}
            >
              Add swatch
            </Button>
          </Stack>
        </div>
      </Stack>
    </div>
  );
}

export function BrandKitsSheet({ open, onClose }: BrandKitsSheetProps): ReactElement {
  const { identities } = useLyreflyIdentities();
  const [newSeriesName, setNewSeriesName] = useState('');
  const [newPersonaName, setNewPersonaName] = useState('');
  const [accountUrl, setAccountUrl] = useState('');
  const [accountError, setAccountError] = useState<string | null>(null);

  const activeSeries = identities.series.filter((s) => !s.retiredAt);
  const activePersonas = identities.personas.filter((p) => !p.retiredAt);
  const activeAccounts = identities.accounts.filter((a) => !a.retiredAt);

  const handleCreateSeries = async (): Promise<void> => {
    const title = newSeriesName.trim();
    if (!title) return;
    const created = await createLyreflySeries(title);
    await updateLyreflySeriesBrandKit(created, { ...DEFAULT_BRAND_KIT });
    setNewSeriesName('');
  };

  const handleCreatePersona = async (): Promise<void> => {
    const name = newPersonaName.trim();
    if (!name) return;
    await createLyreflyPersona(name);
    setNewPersonaName('');
  };

  const handleAddAccount = async (): Promise<void> => {
    const owner = activeSeries[0]
      ? { kind: 'series' as const, id: activeSeries[0].id }
      : activePersonas[0]
        ? { kind: 'persona' as const, id: activePersonas[0].id }
        : null;
    if (!owner) {
      setAccountError('Add a series or pen name first.');
      return;
    }
    const res = await addLyreflyAccountFromUrl(accountUrl, owner);
    if (!res.ok) {
      setAccountError(res.reason);
      return;
    }
    setAccountError(null);
    setAccountUrl('');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="lyrefly-brand-kits-title"
      data-testid="lyrefly-brand-kits-sheet"
    >
      <DialogTitle id="lyrefly-brand-kits-title" component="div">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="h2">
            Series setup
          </Typography>
          <IconButton aria-label="Close series setup" onClick={onClose} edge="end">
            <CloseIcon />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Stack spacing={2.5}>
          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Comic series
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center' }}>
              <TextField
                size="small"
                placeholder="Series name"
                value={newSeriesName}
                onChange={(e) => setNewSeriesName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateSeries();
                }}
                slotProps={{ htmlInput: { 'aria-label': 'New series name' } }}
                sx={{ flex: 1 }}
                data-testid="lyrefly-new-brand-input"
              />
              <Button
                size="small"
                variant="outlined"
                disabled={!newSeriesName.trim()}
                onClick={() => void handleCreateSeries()}
                data-testid="lyrefly-create-brand-btn"
              >
                Add
              </Button>
            </Stack>

            {activeSeries.length > 0 ? (
              <Stack spacing={1.25}>
                {activeSeries.map((series) => (
                  <SeriesBrandKitCard key={series.id} series={series} />
                ))}
              </Stack>
            ) : (
              <Typography variant="caption" color="text.secondary">
                Add a series above to set its lettering font, trim size, and palette colors.
              </Typography>
            )}
          </section>

          <Divider />

          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 0.25 }}>
              Pen names
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              Credit names attached to your comics and book exports.
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: 'center' }}>
              <TextField
                size="small"
                placeholder="Pen name"
                value={newPersonaName}
                onChange={(e) => setNewPersonaName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreatePersona();
                }}
                slotProps={{ htmlInput: { 'aria-label': 'New pen name' } }}
                sx={{ flex: 1 }}
              />
              <Button size="small" variant="outlined" disabled={!newPersonaName.trim()} onClick={() => void handleCreatePersona()}>
                Add
              </Button>
            </Stack>
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {activePersonas.map((p) => (
                <div key={p.id} className="lyrefly-char-swatch-pill">
                  <span style={{ padding: '0 6px' }}>{p.name}</span>
                  <button
                    type="button"
                    className="lyrefly-char-swatch-pill__del"
                    aria-label={`Archive ${p.name}`}
                    onClick={() => void setLyreflyPersonaRetired(p, true)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </Stack>
          </section>

          <Divider />

          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 0.25 }}>
              Websites &amp; accounts
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              Links where you post comics (used to prefill your publish log).
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 0.75, alignItems: 'center' }}>
              <TextField
                size="small"
                placeholder="Profile or site URL"
                value={accountUrl}
                onChange={(e) => setAccountUrl(e.target.value)}
                slotProps={{ htmlInput: { 'aria-label': 'Profile or website URL' } }}
                sx={{ flex: 1 }}
              />
              <Button size="small" variant="outlined" disabled={!accountUrl.trim()} onClick={() => void handleAddAccount()}>
                Add
              </Button>
            </Stack>
            {accountError ? (
              <Typography variant="caption" color="error" role="alert">
                {accountError}
              </Typography>
            ) : null}
            <Stack spacing={0.5} sx={{ mt: 0.75 }}>
              {activeAccounts.map((acc) => (
                <Stack key={acc.id} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <a href={acc.url} target="_blank" rel="noopener noreferrer" className="lyrefly-brand-account-link">
                    {acc.platform} · {acc.handle}
                  </a>
                  <Button size="small" color="inherit" onClick={() => void setLyreflyAccountRetired(acc, true)}>
                    Archive
                  </Button>
                </Stack>
              ))}
            </Stack>
          </section>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button size="small" variant="contained" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
