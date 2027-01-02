import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LYREFLY_LAYOUT_CSS = path.join(__dirname, 'lyrefly-layout.css');

describe('lyrefly layout guardrails', () => {
  const layoutCss = fs.readFileSync(LYREFLY_LAYOUT_CSS, 'utf8');

  it('does not double-pad gallery shell column and header shell-bar', () => {
    const galleryColumnRule = layoutCss.match(
      /\.lyrefly-layout \.app-shell-column:not\(:has\(\.lyrefly-workbench\)\)\s*\{[^}]+\}/,
    )?.[0];
    expect(galleryColumnRule, 'gallery column rule should exist').toBeTruthy();
    expect(galleryColumnRule).not.toMatch(/padding-inline:\s*var\(--app-shell-gutter\)/);
    expect(layoutCss).toMatch(/\.lyrefly-shell-bar\s*\{[^}]*padding-inline:\s*var\(--app-shell-gutter\)/);
  });

  it('applies gallery floor on showcase scroll region', () => {
    expect(layoutCss).toMatch(
      /\.lyrefly-layout[\s\S]*\.app-shell-column:not\(:has\(\.lyrefly-workbench\)\)[\s\S]*\.app-shell-scroll\s*\{[\s\S]*?background:\s*var\(--lyrefly-gallery-floor\)/,
    );
  });

  it('keeps workbench stage body gutter token', () => {
    expect(layoutCss).toMatch(
      /\.lyrefly-stage-body\s*\{[^}]*padding-inline:\s*var\(--app-shell-gutter\)/,
    );
  });

  it('sets and mirrors --app-slider-track on documentElement so portaled popovers never leak purple', () => {
    const themeTs = fs.readFileSync(path.join(__dirname, 'design/risoCubeTheme.ts'), 'utf8');
    expect(themeTs).toMatch(/'--app-slider-track':/);
    expect(themeTs).toMatch(/documentElement/);
    expect(themeTs).toMatch(/root\.style\.setProperty/);
  });

  it('keeps Shelf gutters, horizontal layer rows, and calm secondary-tint active chips in studio CSS', () => {
    const studioCss = fs.readFileSync(path.join(__dirname, 'studio/ui/lyreflyStudio.css'), 'utf8');
    expect(studioCss).toMatch(
      /\.lyrefly-shelf-page\s*\{[^}]*padding-inline:\s*var\(--app-shell-gutter\)/,
    );
    expect(studioCss).toMatch(
      /\.lyrefly-layer-row__main\s*\{[^}]*flex-direction:\s*row/,
    );
    const activeChipRule = studioCss.match(/\.lyrefly-studio-chip--active\s*\{[^}]+\}/)?.[0] ?? '';
    expect(activeChipRule).toBeTruthy();
    expect(activeChipRule).not.toMatch(/background:\s*var\(--lyrefly-accent\)/);
  });

  it('avoids legacy MUI variant="standard" underline inputs in studio and credit pickers', () => {
    const files = [
      path.join(__dirname, 'components/LyreflyComicCreditPickers.tsx'),
      path.join(__dirname, 'studio/ui/BookAndExportSheet.tsx'),
      path.join(__dirname, 'studio/ui/BrandKitsSheet.tsx'),
    ];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${path.basename(file)} should use outlined inputs`).not.toMatch(
        /variant="standard"/,
      );
    }
  });
});
