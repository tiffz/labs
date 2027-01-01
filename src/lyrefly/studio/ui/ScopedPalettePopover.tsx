import AddIcon from '@mui/icons-material/Add';
import ColorizeIcon from '@mui/icons-material/Colorize';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { converter, formatHex } from 'culori';
import { useMemo, useState, type ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import type { ComicPalette } from '../../../shared/palette';
import type { ComicCharacterPalette, LyreflyBrandKit } from '../types';

const toOklch = converter('oklch');

function computeOklchRamp(hex: string): string[] {
  const parsed = toOklch(hex);
  if (!parsed) return [hex];
  const baseL = parsed.l ?? 0.5;
  const baseC = parsed.c ?? 0.08;
  const baseH = parsed.h ?? 0;
  const steps = [-0.28, -0.16, -0.07, 0, 0.09, 0.19, 0.3];
  return steps.map((dl) => {
    const l = Math.max(0.06, Math.min(0.97, baseL + dl));
    // Subtle comic warm/cool shift across value ramp (shadows slightly cooler, highlights warmer).
    const h = (baseH + dl * 28 + 360) % 360;
    const c = Math.max(0, baseC * (1 - Math.abs(dl) * 0.45));
    return formatHex({ mode: 'oklch', l, c, h }) ?? hex;
  });
}

export type ScopedPalettePopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  activeColor: string;
  onPickColor: (hex: string) => void;
  onActivateEyedropper: () => void;
  comicPalette?: ComicPalette;
  onAddComicSwatch: (hex: string) => void;
  characterPalettes: ComicCharacterPalette[];
  onSaveCharacterPalettes: (next: ComicCharacterPalette[]) => void;
  brandKit?: LyreflyBrandKit | null;
  brandTitle?: string;
};

type PaletteTab = 'comic' | 'characters' | 'brand';

export function ScopedPalettePopover({
  anchorEl,
  onClose,
  activeColor,
  onPickColor,
  onActivateEyedropper,
  comicPalette,
  onAddComicSwatch,
  characterPalettes,
  onSaveCharacterPalettes,
  brandKit,
  brandTitle,
}: ScopedPalettePopoverProps): ReactElement {
  const [tab, setTab] = useState<PaletteTab>('comic');
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [newCharName, setNewCharName] = useState('');
  const [swatchLabelByChar, setSwatchLabelByChar] = useState<Record<string, string>>({});

  const pickColor = (hex: string): void => {
    setHexDraft(null);
    onPickColor(hex);
  };

  const ramp = useMemo(() => computeOklchRamp(activeColor), [activeColor]);
  const activeCharacters = useMemo(
    () => characterPalettes.filter((c) => !c.deletedAt),
    [characterPalettes],
  );

  const handleAddCharacter = (): void => {
    const name = newCharName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const next: ComicCharacterPalette = {
      id: crypto.randomUUID(),
      name,
      swatches: [{ id: crypto.randomUUID(), label: 'Main', hex: activeColor }],
      updatedAt: now,
    };
    onSaveCharacterPalettes([...characterPalettes, next]);
    setNewCharName('');
  };

  const handleAddCharSwatch = (charId: string): void => {
    const label = (swatchLabelByChar[charId] ?? '').trim() || 'Color';
    const now = new Date().toISOString();
    const next = characterPalettes.map((c) =>
      c.id === charId
        ? {
            ...c,
            swatches: [...c.swatches, { id: crypto.randomUUID(), label, hex: activeColor }],
            updatedAt: now,
          }
        : c,
    );
    onSaveCharacterPalettes(next);
    setSwatchLabelByChar((prev) => ({ ...prev, [charId]: '' }));
  };

  const handleDeleteCharSwatch = (charId: string, swatchId: string): void => {
    const now = new Date().toISOString();
    onSaveCharacterPalettes(
      characterPalettes.map((c) =>
        c.id === charId
          ? { ...c, swatches: c.swatches.filter((s) => s.id !== swatchId), updatedAt: now }
          : c,
      ),
    );
  };

  const handleDeleteCharacter = (charId: string): void => {
    const now = new Date().toISOString();
    onSaveCharacterPalettes(
      characterPalettes.map((c) => (c.id === charId ? { ...c, deletedAt: now, updatedAt: now } : c)),
    );
  };

  const comicSwatches = comicPalette?.swatches ?? [];
  const brandSwatches = brandKit?.paletteColors ?? [];

  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="lyrefly-studio-popover lyrefly-studio-popover--wide"
      slotProps={{ paper: { 'data-testid': 'lyrefly-palette-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
          <input
            type="color"
            value={activeColor}
            onChange={(e) => pickColor(e.target.value)}
            aria-label="Pick active color"
            className="lyrefly-palette-picker-well"
          />
          <TextField
            size="small"
            value={hexDraft ?? activeColor.toUpperCase()}
            onChange={(e) => {
              const raw = e.target.value;
              setHexDraft(raw);
              const v = raw.trim();
              if (/^#[0-9a-fA-F]{6}$/.test(v)) onPickColor(v);
            }}
            onBlur={() => setHexDraft(null)}
            slotProps={{ htmlInput: { 'aria-label': 'Hex color' } }}
            sx={{ width: 108 }}
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<ColorizeIcon fontSize="small" />}
            onClick={() => {
              onActivateEyedropper();
              onClose();
            }}
            data-testid="lyrefly-eyedropper-btn"
          >
            Sample
          </Button>
        </Stack>

        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
          Shades &amp; tints
        </Typography>
        <div className="lyrefly-oklch-ramp">
          {ramp.map((hex, i) => (
            <button
              key={`${hex}-${i}`}
              type="button"
              className={`lyrefly-swatch-btn ${hex.toLowerCase() === activeColor.toLowerCase() ? 'lyrefly-swatch-btn--active' : ''}`}
              style={{ backgroundColor: hex }}
              aria-label={`Use shade ${hex}`}
              onClick={() => pickColor(hex)}
            />
          ))}
        </div>

        <Divider sx={{ my: 1.25 }} />

        <div className="lyrefly-chip-wrap" role="group" aria-label="Palette scope">
          <button
            type="button"
            aria-pressed={tab === 'comic'}
            className={`lyrefly-studio-chip ${tab === 'comic' ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => setTab('comic')}
          >
            This comic
          </button>
          <button
            type="button"
            aria-pressed={tab === 'characters'}
            className={`lyrefly-studio-chip ${tab === 'characters' ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => setTab('characters')}
            data-testid="lyrefly-palette-tab-characters"
          >
            Characters ({activeCharacters.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === 'brand'}
            className={`lyrefly-studio-chip ${tab === 'brand' ? 'lyrefly-studio-chip--active' : ''}`}
            onClick={() => setTab('brand')}
          >
            {brandTitle || 'Brand kit'}
          </button>
        </div>

        {tab === 'comic' ? (
          <Stack spacing={1} sx={{ mt: 1 }}>
            <div className="lyrefly-swatch-grid">
              {comicSwatches.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  className="lyrefly-swatch-btn"
                  style={{ backgroundColor: sw.hex }}
                  title={sw.label || sw.hex}
                  aria-label={`Use comic color ${sw.label || sw.hex}`}
                  onClick={() => pickColor(sw.hex)}
                />
              ))}
              <button
                type="button"
                className="lyrefly-swatch-add"
                onClick={() => onAddComicSwatch(activeColor)}
                aria-label="Save active color to this comic"
                data-testid="lyrefly-add-comic-swatch-btn"
              >
                <AddIcon fontSize="small" />
              </button>
            </div>
            {comicSwatches.length === 0 ? (
              <Typography variant="caption" color="text.secondary">
                Tap + to pin your current ink or flat color to this comic.
              </Typography>
            ) : null}
          </Stack>
        ) : null}

        {tab === 'characters' ? (
          <Stack spacing={1.25} sx={{ mt: 1 }}>
            <Stack direction="row" spacing={0.75}>
              <TextField
                size="small"
                placeholder="Character name (e.g. Mina)"
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddCharacter();
                }}
                slotProps={{ htmlInput: { 'aria-label': 'Character name' } }}
                sx={{ flex: 1 }}
              />
              <Button
                size="small"
                variant="outlined"
                onClick={handleAddCharacter}
                disabled={!newCharName.trim()}
                data-testid="lyrefly-add-character-palette-btn"
              >
                Add
              </Button>
            </Stack>

            {activeCharacters.map((char) => (
              <div key={char.id} className="lyrefly-char-palette-card">
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>
                    {char.name}
                  </Typography>
                  <IconButton
                    size="small"
                    aria-label={`Delete ${char.name} palette`}
                    onClick={() => handleDeleteCharacter(char.id)}
                  >
                    <DeleteOutlineIcon fontSize="inherit" />
                  </IconButton>
                </Stack>
                <div className="lyrefly-char-swatches">
                  {char.swatches.map((sw) => (
                    <div key={sw.id} className="lyrefly-char-swatch-pill">
                      <button
                        type="button"
                        className="lyrefly-char-swatch-pill__btn"
                        onClick={() => pickColor(sw.hex)}
                      >
                        <span className="lyrefly-char-swatch-dot" style={{ backgroundColor: sw.hex }} />
                        <span>{sw.label}</span>
                      </button>
                      <button
                        type="button"
                        className="lyrefly-char-swatch-pill__del"
                        aria-label={`Remove ${sw.label}`}
                        onClick={() => handleDeleteCharSwatch(char.id, sw.id)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                <Stack direction="row" spacing={0.5} sx={{ mt: 0.75 }}>
                  <TextField
                    size="small"
                    placeholder="Part (skin, hair, coat)"
                    value={swatchLabelByChar[char.id] ?? ''}
                    onChange={(e) =>
                      setSwatchLabelByChar((prev) => ({ ...prev, [char.id]: e.target.value }))
                    }
                    slotProps={{ htmlInput: { 'aria-label': `Color label for ${char.name}` } }}
                    sx={{ flex: 1 }}
                  />
                  <Button size="small" onClick={() => handleAddCharSwatch(char.id)}>
                    Save active
                  </Button>
                </Stack>
              </div>
            ))}
          </Stack>
        ) : null}

        {tab === 'brand' ? (
          <Stack spacing={1} sx={{ mt: 1 }}>
            {brandSwatches.length > 0 ? (
              <div className="lyrefly-swatch-grid">
                {brandSwatches.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className="lyrefly-swatch-btn"
                    style={{ backgroundColor: hex }}
                    aria-label={`Use brand color ${hex}`}
                    onClick={() => pickColor(hex)}
                  />
                ))}
              </div>
            ) : (
              <Typography variant="caption" color="text.secondary">
                Assign this comic to a Brand Kit to keep series colors one tap away.
              </Typography>
            )}
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
