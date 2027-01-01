import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import Button from '@mui/material/Button';
import type { ReactElement } from 'react';

import LyreflyAccountMenu from './LyreflyAccountMenu';
import { LyreflyLogomark } from './LyreflyLogomark';
import { lyreflyGalleryHref, navigateLyreflyHash } from '../routes/lyreflyHash';

export type LyreflyAppHeaderProps = {
  onOpenBrandKits: () => void;
};

export function LyreflyAppHeader({ onOpenBrandKits }: LyreflyAppHeaderProps): ReactElement {
  return (
    <header className="lyrefly-header lyrefly-shell-bar">
      <div className="lyrefly-content-rail lyrefly-header__inner">
        <button
          type="button"
          className="lyrefly-header__brand"
          onClick={() => navigateLyreflyHash(lyreflyGalleryHref())}
          aria-label="Lyrefly, back to your shelf"
        >
          <LyreflyLogomark size={28} />
          <span className="lyrefly-header__title">Lyrefly</span>
        </button>

        <div className="lyrefly-header__actions" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<PaletteOutlinedIcon fontSize="small" />}
            onClick={onOpenBrandKits}
            data-testid="lyrefly-brand-kits-btn"
          >
            Brand Kits
          </Button>
          <LyreflyAccountMenu />
        </div>
      </div>
    </header>
  );
}
