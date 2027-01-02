import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import ColorizeIcon from '@mui/icons-material/Colorize';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { converter, formatHex } from 'culori';
import { useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';

import AnchoredPopover from '../../../shared/components/AnchoredPopover';
import type { ComicPalette, PaletteSwatch } from '../../../shared/palette';
import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import { downloadBlob } from '../../../shared/zine';
import {
  exportGplPalette,
  exportProcreateSwatches,
  parsePaletteFileBytes,
} from '../engine/paletteImporters';
import type { ComicCharacterPalette, LyreflyBrandKit } from '../types';
import { LyreflyTabStrip } from './LyreflyTabStrip';
import { lyreflyTabId, lyreflyTabPanelId } from './lyreflyTabUtils';
import { OklchColorDisc } from './OklchColorDisc';

const toOklch = converter('oklch');

function computeOklchRamp(hex: string): string[] {
  const parsed = toOklch(hex);
  if (!parsed) return [hex];
  const baseL = parsed.l ?? 0.5;
  const baseC = parsed.c ?? 0.08;
  const baseH = parsed.h ?? 0;
  // Keep all 7 swatches perceptually distinct even for near-black (#171717) or near-white.
  const centerL = Math.max(0.38, Math.min(0.66, baseL));
  const stops = [-0.29, -0.19, -0.095, 0, 0.095, 0.19, 0.28];
  const ramp = stops.map((dl) => {
    const l = Math.max(0.08, Math.min(0.95, centerL + dl));
    const h = (baseH + dl * 24 + 360) % 360;
    const c = Math.max(0, baseC * (1 - Math.abs(dl) * 0.4));
    return formatHex({ mode: 'oklch', l, c, h }) ?? hex;
  });
  let nearestIdx = 0;
  let nearestDist = Infinity;
  stops.forEach((dl, i) => {
    const dist = Math.abs(centerL + dl - baseL);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestIdx = i;
    }
  });
  ramp[nearestIdx] = hex.toLowerCase();
  return ramp;
}

export type ScopedPalettePopoverProps = {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  mode?: 'comic' | 'sketch';
  activeColor: string;
  previousColor: string;
  recentColors: string[];
  onPickColor: (hex: string) => void;
  onSwapColors: () => void;
  onActivateEyedropper: () => void;
  comicPalette?: ComicPalette;
  comicTitle?: string;
  onAddComicSwatch: (hex: string) => void;
  onSaveComicSwatches?: (nextSwatches: PaletteSwatch[]) => void;
  characterPalettes: ComicCharacterPalette[];
  onSaveCharacterPalettes: (next: ComicCharacterPalette[]) => void;
  brandKit?: LyreflyBrandKit | null;
  brandTitle?: string;
};

type PaletteTab = 'comic' | 'characters' | 'brand';

export function ScopedPalettePopover({
  anchorEl,
  onClose,
  mode = 'comic',
  activeColor,
  previousColor,
  recentColors,
  onPickColor,
  onSwapColors,
  onActivateEyedropper,
  comicPalette,
  comicTitle,
  onAddComicSwatch,
  onSaveComicSwatches,
  characterPalettes,
  onSaveCharacterPalettes,
  brandKit,
  brandTitle,
}: ScopedPalettePopoverProps): ReactElement {
  const [tab, setTab] = useState<PaletteTab>('comic');
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [newCharName, setNewCharName] = useState('');
  const [swatchLabelByChar, setSwatchLabelByChar] = useState<Record<string, string>>({});
  const [selectedComicSwatchId, setSelectedComicSwatchId] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const pickColor = (hex: string): void => {
    setHexDraft(null);
    onPickColor(hex);
  };

  const ramp = useMemo(() => computeOklchRamp(activeColor), [activeColor]);
  const activeCharacters = useMemo(
    () => characterPalettes.filter((c) => !c.deletedAt),
    [characterPalettes],
  );
  const comicSwatches = comicPalette?.swatches ?? [];
  const selectedComicSwatch = comicSwatches.find((sw) => sw.id === selectedComicSwatchId) ?? null;
  const brandSwatches = brandKit?.paletteColors ?? [];

  const commitPaletteFile = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = await parsePaletteFileBytes(file.name, bytes);
    if (parsed.swatches.length === 0) {
      throw new Error('No swatches found in that file.');
    }
    if (onSaveComicSwatches) {
      const existingHexes = new Set(comicSwatches.map((s) => s.hex.toLowerCase()));
      const added: PaletteSwatch[] = parsed.swatches
        .filter((s) => !existingHexes.has(s.hex.toLowerCase()))
        .map((s) => ({ id: crypto.randomUUID(), hex: s.hex, label: s.label }));
      onSaveComicSwatches([...comicSwatches, ...added]);
      setImportStatus(`Imported ${added.length} swatch${added.length === 1 ? '' : 'es'} from ${parsed.name}.`);
    } else {
      for (const s of parsed.swatches) onAddComicSwatch(s.hex);
      setImportStatus(`Loaded ${parsed.swatches.length} swatches.`);
    }
  };

  const paletteUpload = useLabsStagedFileUploads({
    accepts: (file) => /\.(swatches|gpl|aco|ase|json)$/i.test(file.name),
    rejectMessage: 'Choose a .swatches, .gpl, .aco, or .ase palette file.',
    outcome: 'Adds swatches to this comic palette',
    onCommit: commitPaletteFile,
    describeError: (e) => (e instanceof Error ? e.message : 'Could not read that palette file.'),
    confirmLabel: (count) => (count === 1 ? 'Import palette' : `Import ${count} palettes`),
  });

  const handlePaletteFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) {
      setImportStatus(null);
      paletteUpload.stageFiles(files);
    }
  };

  const handleExportSwatches = async (format: 'swatches' | 'gpl'): Promise<void> => {
    const source = comicSwatches.length > 0
      ? comicSwatches.map((s) => ({ label: s.label || s.hex, hex: s.hex }))
      : recentColors.map((hex) => ({ label: hex.toUpperCase(), hex }));
    const baseName = (comicTitle || 'lyrefly-palette').replace(/[^\w\s-]+/g, '').trim() || 'palette';
    if (format === 'swatches') {
      const bytes = await exportProcreateSwatches(comicTitle || 'Lyrefly Comic', source);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      downloadBlob(new Blob([copy.buffer], { type: 'application/zip' }), `${baseName}.swatches`);
    } else {
      const gpl = exportGplPalette(comicTitle || 'Lyrefly Comic', source);
      downloadBlob(new Blob([gpl], { type: 'text/plain;charset=utf-8' }), `${baseName}.gpl`);
    }
  };

  const handleRenameComicSwatch = (swatchId: string, label: string): void => {
    if (!onSaveComicSwatches) return;
    onSaveComicSwatches(comicSwatches.map((s) => (s.id === swatchId ? { ...s, label } : s)));
  };

  const handleDeleteComicSwatch = (swatchId: string): void => {
    if (!onSaveComicSwatches) return;
    onSaveComicSwatches(comicSwatches.filter((s) => s.id !== swatchId));
    if (selectedComicSwatchId === swatchId) setSelectedComicSwatchId(null);
  };

  const handleMoveComicSwatch = (swatchId: string, delta: -1 | 1): void => {
    if (!onSaveComicSwatches) return;
    const idx = comicSwatches.findIndex((s) => s.id === swatchId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= comicSwatches.length) return;
    const next = [...comicSwatches];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item!);
    onSaveComicSwatches(next);
  };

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
        ? { ...c, swatches: [...c.swatches, { id: crypto.randomUUID(), label, hex: activeColor }], updatedAt: now }
        : c,
    );
    onSaveCharacterPalettes(next);
    setSwatchLabelByChar((prev) => ({ ...prev, [charId]: '' }));
  };

  const handleDeleteCharSwatch = (charId: string, swatchId: string): void => {
    const now = new Date().toISOString();
    onSaveCharacterPalettes(
      characterPalettes.map((c) =>
        c.id === charId ? { ...c, swatches: c.swatches.filter((s) => s.id !== swatchId), updatedAt: now } : c,
      ),
    );
  };

  const handleDeleteCharacter = (charId: string): void => {
    const now = new Date().toISOString();
    onSaveCharacterPalettes(
      characterPalettes.map((c) => (c.id === charId ? { ...c, deletedAt: now, updatedAt: now } : c)),
    );
  };

  const handleClose = (): void => { setHexDraft(null); onClose(); };
  return (
    <AnchoredPopover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={handleClose}
      placement="bottom-end"
      transitionDuration={0}
      paperClassName="lyrefly-studio-popover lyrefly-studio-popover--wide"
      slotProps={{ paper: { 'data-testid': 'lyrefly-palette-popover' } as Record<string, unknown> }}
    >
      <div className="lyrefly-studio-popover__inner">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
          <Typography variant="subtitle2" component="h3">
            Color
          </Typography>
          <IconButton size="small" aria-label="Close color popover" onClick={handleClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
        <OklchColorDisc color={activeColor} onChange={pickColor} />

        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 1, mb: 1 }}>
          <button
            type="button"
            className="lyrefly-color-split-pill"
            onClick={() => { setHexDraft(null); onSwapColors(); }}
            aria-label="Swap active and previous color"
            title="Swap active and previous color (X)"
            data-testid="lyrefly-color-swap-btn"
          >
            <span className="lyrefly-color-split-pill__half" style={{ backgroundColor: activeColor }} />
            <span className="lyrefly-color-split-pill__half" style={{ backgroundColor: previousColor }} />
            <SwapHorizIcon className="lyrefly-color-split-pill__icon" sx={{ fontSize: 13 }} />
          </button>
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
            sx={{
              width: 98,
              '& .MuiOutlinedInput-root': { height: 36 },
              '& .MuiOutlinedInput-notchedOutline': { top: 0 },
              '& .MuiOutlinedInput-notchedOutline legend': { display: 'none' },
            }}
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<ColorizeIcon fontSize="small" />}
            sx={{ height: 36 }}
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

        {recentColors.length > 0 ? (
          <>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.4, mb: 0.6 }}>
              Quick colors
            </Typography>
            <div className="lyrefly-recent-strip" data-testid="lyrefly-recent-colors-strip">
              {recentColors.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`lyrefly-swatch-btn ${hex.toLowerCase() === activeColor.toLowerCase() ? 'lyrefly-swatch-btn--active' : ''}`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Use quick color ${hex}`}
                  onClick={() => pickColor(hex)}
                />
              ))}
            </div>
          </>
        ) : null}

        <Divider sx={{ my: 1.25 }} />

        <LyreflyTabStrip
          idPrefix="lyrefly-palette"
          ariaLabel="Palette scope"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'comic', label: mode === 'sketch' ? 'This sketch' : 'This comic' },
            {
              value: 'characters',
              label: activeCharacters.length > 0 ? `Characters (${activeCharacters.length})` : 'Characters',
              testId: 'lyrefly-palette-tab-characters',
            },
            { value: 'brand', label: brandTitle || 'Series style' },
          ]}
        />

        {tab === 'comic' ? (
          <Stack
            spacing={1}
            sx={{ mt: 1 }}
            role="tabpanel"
            id={lyreflyTabPanelId('lyrefly-palette', 'comic')}
            aria-labelledby={lyreflyTabId('lyrefly-palette', 'comic')}
          >
            <div className="lyrefly-swatch-grid" data-testid="lyrefly-comic-swatch-grid">
              {comicSwatches.map((sw) => (
                <button
                  key={sw.id || sw.hex}
                  type="button"
                  className={`lyrefly-swatch-btn ${selectedComicSwatchId === sw.id ? 'lyrefly-swatch-btn--active' : ''}`}
                  style={{ backgroundColor: sw.hex }}
                  title={sw.label || sw.hex}
                  aria-label={`Use comic color ${sw.label || sw.hex}`}
                  onClick={() => {
                    pickColor(sw.hex);
                    setSelectedComicSwatchId(sw.id);
                  }}
                />
              ))}
              <button
                type="button"
                className={comicSwatches.length === 0 ? 'lyrefly-studio-chip lyrefly-studio-chip--with-icon' : 'lyrefly-swatch-add'}
                onClick={() => onAddComicSwatch(activeColor)}
                aria-label={mode === 'sketch' ? 'Save active color to this sketch' : 'Save active color to this comic'}
                data-testid="lyrefly-add-comic-swatch-btn"
              >
                <AddIcon fontSize="small" />
                {comicSwatches.length === 0 ? <span>Save color</span> : null}
              </button>
            </div>

            {selectedComicSwatch && onSaveComicSwatches ? (
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                <TextField
                  size="small"
                  value={selectedComicSwatch.label ?? ''}
                  placeholder="Swatch label"
                  onChange={(e) => handleRenameComicSwatch(selectedComicSwatch.id, e.target.value)}
                  slotProps={{ htmlInput: { 'aria-label': 'Comic swatch label' } }}
                  sx={{ flex: 1 }}
                />
                <Button size="small" onClick={() => handleMoveComicSwatch(selectedComicSwatch.id, -1)}>
                  Left
                </Button>
                <Button size="small" onClick={() => handleMoveComicSwatch(selectedComicSwatch.id, 1)}>
                  Right
                </Button>
                <IconButton
                  size="small"
                  aria-label="Delete selected swatch"
                  onClick={() => handleDeleteComicSwatch(selectedComicSwatch.id)}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Stack>
            ) : null}

            <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {!paletteUpload.hasStaged ? (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<UploadFileIcon fontSize="small" />}
                  onClick={() => importInputRef.current?.click()}
                  data-testid="lyrefly-import-palette-btn"
                >
                  Import
                </Button>
              ) : null}
              <Button
                size="small"
                variant="outlined"
                startIcon={<DownloadIcon fontSize="small" />}
                onClick={() => void handleExportSwatches('swatches')}
              >
                .swatches
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<DownloadIcon fontSize="small" />}
                onClick={() => void handleExportSwatches('gpl')}
              >
                .gpl
              </Button>
              <input
                ref={importInputRef}
                type="file"
                accept=".swatches,.gpl,.aco,.ase,.json"
                hidden
                onChange={handlePaletteFileChange}
                data-testid="lyrefly-import-palette-input"
              />
            </Stack>

            {paletteUpload.panel}

            {importStatus ? (
              <Typography variant="caption" color="text.secondary" data-testid="lyrefly-palette-import-status">
                {importStatus}
              </Typography>
            ) : null}
          </Stack>
        ) : null}

        {tab === 'characters' ? (
          <Stack
            spacing={1.25}
            sx={{ mt: 1 }}
            role="tabpanel"
            id={lyreflyTabPanelId('lyrefly-palette', 'characters')}
            aria-labelledby={lyreflyTabId('lyrefly-palette', 'characters')}
          >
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

            {activeCharacters.length === 0 ? (
              <Typography variant="caption" color="text.secondary">
                Type a character name above and choose Add to save their skin, hair, and outfit swatches.
              </Typography>
            ) : null}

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
          <Stack
            spacing={1}
            sx={{ mt: 1 }}
            role="tabpanel"
            id={lyreflyTabPanelId('lyrefly-palette', 'brand')}
            aria-labelledby={lyreflyTabId('lyrefly-palette', 'brand')}
          >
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
                {mode === 'sketch'
                  ? 'Sketches use their own palette. Copy to a comic to link a series style palette.'
                  : 'Link this comic to a series style in Book info to keep series colors one tap away.'}
              </Typography>
            )}
          </Stack>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
