import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactElement } from 'react';

const PAPER_PRESETS: Array<{ label: string; hex: string }> = [
  { label: 'White', hex: '#ffffff' },
  { label: 'Warm cream', hex: '#faf5ec' },
  { label: 'Blush', hex: '#fcecef' },
  { label: 'Night', hex: '#131d22' },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export type PaperColorRowProps = {
  paperColor: string;
  onChangePaperColor: (hex: string) => void;
};

/** Compact Procreate-style Paper background tone picker pinned to the foot of LayersPopover. */
export function PaperColorRow({ paperColor, onChangePaperColor }: PaperColorRowProps): ReactElement {
  const normalized = HEX_RE.test(paperColor) ? paperColor.toLowerCase() : '#ffffff';
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const displayHex = hexDraft ?? normalized.toUpperCase();

  const commitHex = (raw: string): void => {
    const clean = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    if (HEX_RE.test(clean)) {
      onChangePaperColor(clean.toLowerCase());
    }
    setHexDraft(null);
  };

  return (
    <div data-testid="lyrefly-paper-color-row">
      <Divider sx={{ my: 1 }} />
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
          Paper
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {PAPER_PRESETS.map((preset) => {
            const active = normalized === preset.hex;
            return (
              <button
                key={preset.hex}
                type="button"
                aria-label={`${preset.label} paper (${preset.hex})`}
                aria-pressed={active}
                title={preset.label}
                className={`lyrefly-paper-swatch ${active ? 'lyrefly-paper-swatch--active' : ''}`}
                style={{ backgroundColor: preset.hex }}
                onClick={() => {
                  setHexDraft(null);
                  onChangePaperColor(preset.hex);
                }}
                data-testid={`lyrefly-paper-preset-${preset.label.toLowerCase().replace(/\s+/g, '-')}`}
              />
            );
          })}
          <span className="lyrefly-color-well" style={{ backgroundColor: normalized }} title="Custom paper color">
            <input
              type="color"
              className="lyrefly-color-well__input"
              value={normalized}
              aria-label="Custom paper color"
              onChange={(e) => {
                setHexDraft(null);
                onChangePaperColor(e.target.value);
              }}
              data-testid="lyrefly-paper-color-input"
            />
          </span>
          <input
            type="text"
            className="lyrefly-hex-mini-input"
            aria-label="Paper color hex"
            value={displayHex}
            maxLength={7}
            onChange={(e) => setHexDraft(e.target.value)}
            onBlur={(e) => commitHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitHex(e.currentTarget.value);
            }}
            data-testid="lyrefly-paper-hex-input"
          />
        </Stack>
      </Stack>
    </div>
  );
}
