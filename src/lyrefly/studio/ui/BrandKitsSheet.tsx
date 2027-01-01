import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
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
          color="inherit"
          onClick={() => void setLyreflySeriesRetired(series, Boolean(!series.retiredAt))}
        >
          {series.retiredAt ? 'Restore' : 'Archive'}
        </Button>
      </Stack>

      <Stack spacing={1.25}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            select
            size="small"
            label="Comic lettering font"
            value={kit.letteringFont}
            onChange={(e) => patchKit({ letteringFont: e.target.value })}
            sx={{ flex: 2 }}
          >
            {LETTERING_FONTS.map((f) => (
              <MenuItem key={f.value} value={f.value}>
                {f.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            type="number"
            label="Font px"
            value={kit.letteringFontSize}
            onChange={(e) => patchKit({ letteringFontSize: Math.max(14, Number(e.target.value) || 28) })}
            sx={{ width: { xs: '100%', sm: 96 } }}
          />
        </Stack>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            select
            size="small"
            label="Default trim size"
            value={kit.defaultPrintPresetId ?? MIXAM_TRIM_PRESETS[0]!.id}
            onChange={(e) => patchKit({ defaultPrintPresetId: e.target.value })}
            sx={{ flex: 2 }}
          >
            {MIXAM_TRIM_PRESETS.map((preset) => (
              <MenuItem key={preset.id} value={preset.id}>
                {preset.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            type="number"
            label="Gutter px"
            value={kit.panelGutterPx}
            onChange={(e) => patchKit({ panelGutterPx: Math.max(6, Number(e.target.value) || 28) })}
            sx={{ width: { xs: '100%', sm: 96 } }}
          />
          <TextField
            size="small"
            type="number"
            label="Border px"
            value={kit.panelBorderPx}
            onChange={(e) => patchKit({ panelBorderPx: Math.max(1, Number(e.target.value) || 5) })}
            sx={{ width: { xs: '100%', sm: 96 } }}
          />
        </Stack>

        <div>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Brand colors
          </Typography>
          <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {kit.paletteColors.map((hex) => (
              <button
                key={hex}
                type="button"
                className="lyrefly-swatch-btn"
                style={{ backgroundColor: hex }}
                title={`Remove ${hex}`}
                aria-label={`Remove brand color ${hex}`}
                onClick={() => patchKit({ paletteColors: kit.paletteColors.filter((c) => c !== hex) })}
              />
            ))}
            <input
              type="color"
              value={newHex}
              onChange={(e) => setNewHex(e.target.value)}
              aria-label="New brand color"
              className="lyrefly-palette-picker-well"
            />
            <Button
              size="small"
              variant="outlined"
              onClick={() => {
                if (!kit.paletteColors.includes(newHex)) {
                  patchKit({ paletteColors: [...kit.paletteColors, newHex] });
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
            Brand Kits &amp; Series
          </Typography>
          <IconButton aria-label="Close brand kits" onClick={onClose} edge="end">
            <CloseIcon />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Stack spacing={2.5}>
          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 0.5 }}>
              Series &amp; Brand Kits
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.25 }}>
              Set default comic fonts, panel gutters, trim size, and brand colors per series so new comics start ready to draw.
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'stretch' }}>
              <TextField
                size="small"
                placeholder="New series or brand (e.g. Slant of Rain)"
                value={newSeriesName}
                onChange={(e) => setNewSeriesName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateSeries();
                }}
                slotProps={{ htmlInput: { 'aria-label': 'New series or brand name' } }}
                sx={{ flex: 1 }}
                data-testid="lyrefly-new-brand-input"
              />
              <Button
                size="small"
                variant="contained"
                startIcon={<AddIcon fontSize="small" />}
                disabled={!newSeriesName.trim()}
                onClick={() => void handleCreateSeries()}
                data-testid="lyrefly-create-brand-btn"
              >
                Add brand
              </Button>
            </Stack>

            <Stack spacing={1.25}>
              {activeSeries.map((series) => (
                <SeriesBrandKitCard key={series.id} series={series} />
              ))}
              {activeSeries.length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  No series yet. Create one above to store your house lettering font and colors.
                </Typography>
              ) : null}
            </Stack>
          </section>

          <Divider />

          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Pen Names
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: 'stretch' }}>
              <TextField
                size="small"
                placeholder="Add pen name"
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
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Websites &amp; Accounts
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 0.75, alignItems: 'stretch' }}>
              <TextField
                size="small"
                placeholder="Paste profile or website link (e.g. https://slantofrain.com)"
                value={accountUrl}
                onChange={(e) => setAccountUrl(e.target.value)}
                slotProps={{ htmlInput: { 'aria-label': 'Profile or website URL' } }}
                sx={{ flex: 1 }}
              />
              <Button size="small" variant="outlined" disabled={!accountUrl.trim()} onClick={() => void handleAddAccount()}>
                Add link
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
    </Dialog>
  );
}
