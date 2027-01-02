import AutoStoriesOutlinedIcon from '@mui/icons-material/AutoStoriesOutlined';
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
          aria-label="Lyrefly"
        >
          <LyreflyLogomark size={28} />
          <span className="lyrefly-header__title">Lyrefly</span>
        </button>

        <div className="lyrefly-header__actions" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AutoStoriesOutlinedIcon fontSize="small" />}
            onClick={onOpenBrandKits}
            sx={{ minHeight: 44 }}
            data-testid="lyrefly-brand-kits-btn"
          >
            Series setup
          </Button>
          <LyreflyAccountMenu />
        </div>
      </div>
    </header>
  );
}
