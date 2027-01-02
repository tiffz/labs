/**
 * Lyrefly — Riso Cube (canonical). White Cube gallery bones + Riso Alley fluoro print.
 * See DESIGN.md.
 */

import { LYREFLY_BODY_FONT, LYREFLY_DISPLAY_FONT } from '../fonts/lyreflyFonts';

export const LYREFLY_RISO_CUBE_MUI = {
  mode: 'light' as const,
  primary: '#e40071',
  secondary: '#00d4aa',
  backgroundDefault: '#f7f6f3',
  backgroundPaper: '#ffffff',
  textPrimary: '#171717',
  textSecondary: '#595959',
  divider: 'rgba(23, 23, 23, 0.1)',
  shapeRadius: 2,
} as const;

export const LYREFLY_RISO_CUBE_CSS_VARS: Record<string, string> = {
  '--theme-primary': LYREFLY_RISO_CUBE_MUI.primary,
  '--accent-primary': LYREFLY_RISO_CUBE_MUI.primary,
  '--app-slider-track': LYREFLY_RISO_CUBE_MUI.textPrimary,
  '--labs-selection-secondary-bg': 'color-mix(in srgb, #e40071 10%, #ffffff)',
  '--labs-selection-secondary-border': 'color-mix(in srgb, #e40071 42%, transparent)',
  '--labs-selection-secondary-text': '#b8005b',
  '--lyrefly-script-font': "'IBM Plex Mono', ui-monospace, monospace",
  '--lyrefly-ink': LYREFLY_RISO_CUBE_MUI.textPrimary,
  '--lyrefly-paper': LYREFLY_RISO_CUBE_MUI.backgroundPaper,
  '--lyrefly-surface': '#f3f2ef',
  '--lyrefly-gallery-bg': '#eceae5',
  '--lyrefly-gallery-floor':
    'linear-gradient(180deg, color-mix(in srgb, var(--lyrefly-paper) 88%, var(--lyrefly-gallery-bg)) 0%, var(--lyrefly-gallery-bg) 100%)',
  '--lyrefly-gallery-spotlight': 'none',
  '--lyrefly-muted': LYREFLY_RISO_CUBE_MUI.textSecondary,
  '--lyrefly-muted-aa': LYREFLY_RISO_CUBE_MUI.textSecondary,
  '--lyrefly-accent': LYREFLY_RISO_CUBE_MUI.primary,
  '--lyrefly-accent-soft': LYREFLY_RISO_CUBE_MUI.secondary,
  '--lyrefly-accent-cool': '#dc2626',
  '--lyrefly-border': 'color-mix(in srgb, var(--lyrefly-ink) 12%, transparent)',
  '--lyrefly-border-strong': 'color-mix(in srgb, var(--lyrefly-ink) 20%, transparent)',
  '--lyrefly-border-control': 'rgba(23, 23, 23, 0.5)',
  '--lyrefly-frame': 'rgba(255, 45, 149, 0.22)',
  '--lyrefly-glow': 'rgba(0, 212, 170, 0.18)',
  '--lyrefly-radius': '4px',
  '--lyrefly-display-font': LYREFLY_DISPLAY_FONT,
  '--lyrefly-title-font': 'var(--lyrefly-display-font)',
  '--lyrefly-title-weight': '500',
  '--lyrefly-body-font': LYREFLY_BODY_FONT,
  '--lyrefly-app-bg': LYREFLY_RISO_CUBE_MUI.backgroundDefault,
  '--lyrefly-header-bg': 'rgba(255, 255, 255, 0.88)',
  '--lyrefly-shadow-cover':
    '3px 3px 0 rgba(228, 0, 113, 0.2), -2px -2px 0 rgba(0, 212, 170, 0.22), 0 8px 20px -14px rgba(23, 23, 23, 0.22)',
  '--lyrefly-shadow-cover-hover':
    '5px 5px 0 rgba(228, 0, 113, 0.28), -3px -3px 0 rgba(0, 212, 170, 0.28), 0 12px 26px -14px rgba(23, 23, 23, 0.26)',
  '--lyrefly-cover-wash':
    'linear-gradient(135deg, rgba(255,45,149,0.22), rgba(0,212,170,0.18) 52%, rgba(255,212,0,0.16))',
  '--lyrefly-cover-glow': 'none',
  '--lyrefly-workbench-wash': 'linear-gradient(135deg, rgba(255,45,149,0.05), transparent 42%)',
  '--lyrefly-shelf-min': '152px',
  '--lyrefly-shelf-gap': 'clamp(16px, 2.5vw, 28px)',
};

export function applyLyreflyRisoCubeCssVars(el: HTMLElement): void {
  el.dataset.lyreflyTheme = 'risocube';
  el.dataset.themeMode = LYREFLY_RISO_CUBE_MUI.mode;
  const root = el.ownerDocument?.documentElement;
  for (const [key, value] of Object.entries(LYREFLY_RISO_CUBE_CSS_VARS)) {
    el.style.setProperty(key, value);
    // Mirror onto :root so portaled MUI Popovers, Dialogs, and AppSliders inherit Lyrefly tokens.
    if (root && root !== el) root.style.setProperty(key, value);
  }
}
