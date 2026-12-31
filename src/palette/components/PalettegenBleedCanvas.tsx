import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import type { ReactElement } from 'react';

import { contrastRatio } from '../../shared/color';
import { useIsTouchPointer } from '../../shared/layout/useViewportMatch';
import type { PalettegenGalleryEntry } from '../hooks/usePalettegenGallery';

export type PalettegenBleedCanvasProps = {
  entry: PalettegenGalleryEntry | null;
  onCopied: (message: string) => void;
  onUseAsSeed?: (hex: string) => void;
};

const DARK_INK = '#111827';
const LIGHT_INK = '#f8fafc';

/** Whichever ink stands out more. A fixed brightness limit put white on bright green, at 1.3 to 1. */
function textColorForHex(hex: string): string {
  return contrastRatio(DARK_INK, hex) >= contrastRatio(LIGHT_INK, hex) ? DARK_INK : LIGHT_INK;
}

export function PalettegenBleedCanvas({ entry, onCopied, onUseAsSeed }: PalettegenBleedCanvasProps): ReactElement {
  const touch = useIsTouchPointer();
  if (!entry) {
    return (
      <div className="palettegen-bleed palettegen-bleed--empty" data-testid="palettegen-bleed">
        <div className="palettegen-bleed__empty-art" aria-hidden />
        <div className="palettegen-bleed__empty-copy">
          <p className="palettegen-bleed__empty-title">Your palette fills the room</p>
          <p className="palettegen-bleed__empty-hint">
            Regenerate palettes{touch ? '' : ', drop photos anywhere,'} or open Style to tune the look.
          </p>
        </div>
      </div>
    );
  }

  const copyHex = async (hex: string): Promise<void> => {
    await navigator.clipboard.writeText(hex);
    onCopied(`Copied ${hex}`);
  };

  return (
    <section className="palettegen-bleed" data-testid="palettegen-bleed" aria-label={entry.label}>
      <div className="palettegen-bleed__stripes" data-testid="palettegen-swatches">
        {entry.palette.swatches.map((swatch) => {
          const ink = textColorForHex(swatch.hex);
          return (
            <div
              key={swatch.id}
              className="palettegen-bleed__stripe"
              style={{ background: swatch.hex, color: ink }}
              data-testid={`palettegen-stripe-${swatch.id}`}
            >
              {/* Click anywhere on the colour to copy it. Keyboards and screen readers have the Copy button. */}
              <button
                type="button"
                className="palettegen-bleed__copy-anywhere"
                tabIndex={-1}
                aria-hidden
                onClick={() => void copyHex(swatch.hex)}
              />
              <span className="palettegen-bleed__hex">{swatch.hex}</span>
              <div className="palettegen-bleed__stripe-actions">
                {onUseAsSeed ? (
                  <Tooltip title="Use as seed color">
                    <IconButton
                      size="small"
                      className="palettegen-bleed__seed"
                      aria-label={`Use ${swatch.hex} as seed color`}
                      onClick={() => onUseAsSeed(swatch.hex)}
                      data-testid={`palettegen-stripe-seed-${swatch.id}`}
                      sx={{ color: ink }}
                    >
                      <PaletteOutlinedIcon fontSize="inherit" />
                    </IconButton>
                  </Tooltip>
                ) : null}
                <Tooltip title="Copy hex">
                  <IconButton
                    size="small"
                    className="palettegen-bleed__copy"
                    aria-label={`Copy ${swatch.hex}`}
                    onClick={() => void copyHex(swatch.hex)}
                    data-testid={`palettegen-stripe-copy-${swatch.id}`}
                    sx={{ color: ink }}
                  >
                    <ContentCopyIcon fontSize="inherit" />
                  </IconButton>
                </Tooltip>
              </div>
            </div>
          );
        })}
      </div>
      <div className="palettegen-bleed__meta">
        <h2 className="palettegen-bleed__title">{entry.label}</h2>
      </div>
    </section>
  );
}
