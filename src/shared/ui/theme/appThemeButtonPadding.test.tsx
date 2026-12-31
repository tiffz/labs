// @vitest-environment jsdom
import Button from '@mui/material/Button';
import { ThemeProvider } from '@mui/material/styles';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getAppTheme, type AppThemeId } from './appTheme';

/** One theme per spacing unit: 4px (most apps), 5px readable (Encore, Melodia), 8px (Maqam). */
const THEMES: AppThemeId[] = ['gesture', 'stanza', 'encore', 'melodia', 'midi', 'maqam'];
const EDGE_PADDING = { small: 12, medium: 16, large: 20 } as const;

function sidePadding(app: AppThemeId, variant: 'contained' | 'outlined', size: keyof typeof EDGE_PADDING) {
  render(
    <ThemeProvider theme={getAppTheme(app)}>
      <Button variant={variant} size={size}>
        Add song
      </Button>
    </ThemeProvider>,
  );
  return getComputedStyle(screen.getByRole('button')).getPropertyValue('padding-inline');
}

describe('shared button padding', () => {
  afterEach(cleanup);

  it.each(THEMES)('%s: words keep clear of the edge of a filled or outlined button', (app) => {
    for (const variant of ['contained', 'outlined'] as const) {
      for (const size of ['small', 'medium', 'large'] as const) {
        expect(sidePadding(app, variant, size), `${variant} ${size}`).toBe(`${EDGE_PADDING[size]}px`);
        cleanup();
      }
    }
  });
});
