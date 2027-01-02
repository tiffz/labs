import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../../../e2e/labsTest';

const PURPLE_FALLBACK_RGB = 'rgb(124, 58, 237)';
const RISO_PINK_RGB = 'rgb(228, 0, 113)';

async function assertNoHorizontalOverflow(page: Page, context: string): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${context}: page should not overflow horizontally`).toBeLessThanOrEqual(
    innerWidth + 1,
  );
}

async function assertNoPurpleSliders(scope: Locator, context: string): Promise<void> {
  const { totalVisible, purples } = await scope.locator('.app-slider, .MuiSlider-track, .MuiSlider-thumb').evaluateAll(
    (els, purpleRgb) => {
      const visible = els.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const matches = visible
        .map((el) => {
          const cs = getComputedStyle(el);
          return {
            cls: el.className,
            color: cs.color,
            bg: cs.backgroundColor,
          };
        })
        .filter((s) => s.color === purpleRgb || s.bg === purpleRgb);
      return { totalVisible: visible.length, purples: matches };
    },
    PURPLE_FALLBACK_RGB,
  );
  expect(totalVisible, `${context}: expected at least one visible slider`).toBeGreaterThan(0);
  expect(purples, `${context}: sliders must inherit Lyrefly charcoal tokens, never #7c3aed`).toEqual([]);
}

async function countSolidPinkButtons(scope: Locator): Promise<number> {
  return scope.locator('button:visible').evaluateAll(
    (els, pinkRgb) =>
      els.filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return getComputedStyle(el).backgroundColor === pinkRgb;
      }).length,
    RISO_PINK_RGB,
  );
}

async function assertInsideViewport(locator: Locator, page: Page, label: string): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `${label}: bounding box missing`).not.toBeNull();
  const vp = page.viewportSize()!;
  expect(box!.x, `${label}: left edge clipped`).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width, `${label}: right edge overflows viewport`).toBeLessThanOrEqual(vp.width + 1);
  expect(box!.y + box!.height, `${label}: bottom edge overflows viewport`).toBeLessThanOrEqual(vp.height + 1);
}

test.describe('Lyrefly UX & Layout Invariants', () => {
  test('Shelf gutters, alignment, empty restraint, Riso fallback cover, and Brand Kits alignment across 390–1440px', async ({
    page,
  }) => {
    test.setTimeout(90_000);

    // 1. Empty Shelf restraint at 390px and 1440px.
    for (const width of [390, 1440] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/lyrefly/');
      await expect(page.getByTestId('lyrefly-showcase')).toBeVisible({ timeout: 15_000 });
      await assertNoHorizontalOverflow(page, `empty shelf ${width}px`);

      // Empty shelf should show no search field, no duplicate "+ New comic", and no signed-out Encore footer text.
      await expect(page.locator('input[type="search"], input[placeholder*="Search"]')).toHaveCount(0);
      await expect(page.getByTestId('lyrefly-new-comic-btn')).toHaveCount(1);
      await expect(page.getByText(/sign in with google to see encore/i)).toHaveCount(0);

      // Header left edge aligns flush with Shelf content left edge (<= 2px), with >= 16px outer gutter.
      const alignment = await page.evaluate(() => {
        const brand = document.querySelector('.lyrefly-header__brand')?.getBoundingClientRect();
        const section = document.querySelector('.lyrefly-shelf-section__title')?.getBoundingClientRect();
        const shelf = document.querySelector('.lyrefly-shelf-page');
        const padLeft = shelf ? parseFloat(getComputedStyle(shelf).paddingLeft) : 0;
        const padRight = shelf ? parseFloat(getComputedStyle(shelf).paddingRight) : 0;
        return {
          brandLeft: brand?.left ?? -1,
          sectionLeft: section?.left ?? -1,
          padLeft,
          padRight,
        };
      });
      expect(alignment.padLeft, `shelf ${width}px left gutter`).toBeGreaterThanOrEqual(16);
      expect(alignment.padRight, `shelf ${width}px right gutter`).toBeGreaterThanOrEqual(16);
      expect(
        Math.abs(alignment.brandLeft - alignment.sectionLeft),
        `shelf ${width}px header-to-content left alignment`,
      ).toBeLessThanOrEqual(2.5);

      // At most 1 solid Riso pink CTA on Shelf (0 at rest).
      expect(await countSolidPinkButtons(page.locator('body'))).toBeLessThanOrEqual(1);
    }

    // 2. Series styles sheet at 390px: aligned rows, neutral buttons, unclipped placeholders.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('lyrefly-brand-kits-btn').click();
    const brandDialog = page.getByRole('dialog', { name: /series setup/i });
    await expect(brandDialog).toBeVisible();
    const brandMetrics = await brandDialog.evaluate((dlg) => {
      const inputs = Array.from(dlg.querySelectorAll('input[type="text"], input:not([type])')) as HTMLInputElement[];
      return inputs.map((input) => {
        const row = input.closest('.MuiStack-root');
        const btn = row?.querySelector('button');
        const ir = input.closest('.MuiOutlinedInput-root')?.getBoundingClientRect();
        const br = btn?.getBoundingClientRect();
        return {
          placeholder: input.placeholder,
          inputCenterY: ir ? ir.top + ir.height / 2 : 0,
          btnCenterY: br ? br.top + br.height / 2 : 0,
          inputHeight: ir?.height ?? 0,
          btnHeight: br?.height ?? 0,
          clipped: input.scrollWidth > input.clientWidth + 2,
        };
      });
    });
    expect(brandMetrics.length).toBeGreaterThanOrEqual(3);
    for (const row of brandMetrics) {
      expect(Math.abs(row.inputCenterY - row.btnCenterY), `row "${row.placeholder}" vertical alignment`).toBeLessThanOrEqual(2);
      expect(Math.abs(row.inputHeight - row.btnHeight), `row "${row.placeholder}" height match`).toBeLessThanOrEqual(2);
      expect(row.clipped, `row "${row.placeholder}" placeholder clipped`).toBe(false);
    }
    await page.keyboard.press('Escape');

    // 3. Seeded Shelf renders Riso color wash fallback instead of blank 10x10 stub PNG, and overflow menu sits beside metadata on the right.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lyrefly/?e2eSeed=1');
    await expect(page.getByText('Midnight Courier')).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator('.lyrefly-shelf__cover[data-has-cover="false"] .lyrefly-shelf__cover-initial').first(),
    ).toBeVisible({ timeout: 10_000 });
    const cardMenuPos = await page.evaluate(() => {
      const cardEl = document.querySelector('.lyrefly-comic-card-item');
      const card = cardEl?.getBoundingClientRect();
      const btn = cardEl?.querySelector('.lyrefly-comic-card__menu-btn')?.getBoundingClientRect();
      const title = cardEl?.querySelector('.lyrefly-comic-card__title')?.getBoundingClientRect();
      return {
        cardRight: card?.right ?? 0,
        btnRight: btn?.right ?? 0,
        btnTop: btn?.top ?? 0,
        titleTop: title?.top ?? 0,
      };
    });
    expect(Math.abs(cardMenuPos.cardRight - cardMenuPos.btnRight), 'Shelf comic overflow button stays flush right').toBeLessThanOrEqual(8);
    expect(cardMenuPos.btnTop, 'Shelf comic overflow button aligns beside title/meta, not on a 3rd row').toBeLessThanOrEqual(cardMenuPos.titleTop + 20);
    await assertNoHorizontalOverflow(page, 'seeded shelf 1440px');

    // 4. Phone 390px seeded Shelf: 2-column comic grid aligns flush right with Loose sketches strip (no jagged 15px gap).
    await page.setViewportSize({ width: 390, height: 844 });
    const phoneEdges = await page.evaluate(() => {
      const strip = document.querySelector('.lyrefly-sketch-strip')?.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.lyrefly-comics-grid > li')).slice(0, 2);
      const secondCardRight = cards[1]?.getBoundingClientRect().right ?? 0;
      return { stripRight: strip?.right ?? 0, secondCardRight };
    });
    expect(
      Math.abs(phoneEdges.stripRight - phoneEdges.secondCardRight),
      '390px 2-column comic grid right edge aligns flush with Loose sketches strip',
    ).toBeLessThanOrEqual(4);
    await assertNoHorizontalOverflow(page, 'seeded shelf 390px');
  });

  test('Studio chrome calm hierarchy, zero purple sliders, horizontal layers, inline print spec, and safe delete across 390–1440px', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/lyrefly/?e2eSeed=1');
    await page.getByText('Midnight Courier').click();
    await expect(page.getByTestId('lyrefly-studio-canvas-host')).toBeVisible({ timeout: 15_000 });

    // 1. Desktop/tablet topbar stays single-row (<= 52px), comfortable hit targets (>= 36px), zero purple sliders, zero rail label overlap.
    for (const width of [768, 1024, 1440] as const) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page, `studio ${width}px`);
      const barMetrics = await page.evaluate(() => {
        const bar = document.querySelector('.lyrefly-studio-topbar')?.getBoundingClientRect();
        const btns = Array.from(
          document.querySelectorAll('.lyrefly-studio-icon-btn, .lyrefly-studio-color-dot'),
        ).map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height };
        });
        const railOverlaps = Array.from(document.querySelectorAll('.lyrefly-studio-rail__slider')).map((wrap) => {
          const lbl = wrap.querySelector('.lyrefly-studio-rail__label')?.getBoundingClientRect();
          const thumb = wrap.querySelector('.MuiSlider-thumb')?.getBoundingClientRect();
          return lbl && thumb ? lbl.bottom - thumb.top : -99;
        });
        return { barHeight: bar?.height ?? 0, btns, railOverlaps };
      });
      expect(barMetrics.barHeight, `studio ${width}px topbar must be single row`).toBeLessThanOrEqual(52);
      for (const b of barMetrics.btns) {
        expect(b.w, `studio ${width}px icon width`).toBeGreaterThanOrEqual(35);
        expect(b.h, `studio ${width}px icon height`).toBeGreaterThanOrEqual(35);
      }
      for (const overlap of barMetrics.railOverlaps) {
        expect(overlap, `studio ${width}px rail label must clear slider thumb`).toBeLessThanOrEqual(0.5);
      }
      await assertNoPurpleSliders(page.locator('.lyrefly-studio-rail'), `studio rail ${width}px`);
    }

    // 2. Fit-to-view feedback works (not a dead button).
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole('button', { name: 'Fit page to screen' }).click();
    await expect(page.getByTestId('lyrefly-engine-notice')).toContainText('Fit page to screen');

    // 3. Inking pens + Feel lab: zero purple sliders, stays anchored below topbar (never covers it), QuickShape reachable.
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    const brushPop = page.getByTestId('lyrefly-brush-popover');
    await expect(brushPop).toBeVisible();
    await page.getByTestId('lyrefly-brush-feel-toggle').click();
    await expect(page.getByTestId('lyrefly-brush-feel-lab')).toBeVisible();
    const feelPopBox = await brushPop.boundingBox();
    expect(feelPopBox!.y, 'Feel lab popover must stay anchored below Studio topbar buttons').toBeGreaterThanOrEqual(40);
    await expect(page.getByTestId('lyrefly-quickshape-settings')).toBeAttached();
    await assertNoPurpleSliders(brushPop, 'Brush Feel lab');
    expect(await countSolidPinkButtons(brushPop)).toBe(0);
    await assertInsideViewport(brushPop, page, 'Brush popover');
    await page.keyboard.press('Escape');

    // 4. Flatting popover: zero orphan bottom Divider, secondary tint active tile, inside viewport.
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    const flatPop = page.getByTestId('lyrefly-flatting-popover');
    await expect(flatPop).toBeVisible();
    const hasOrphanDivider = await flatPop.evaluate((el) => {
      const inner = el.querySelector('.lyrefly-studio-popover__inner');
      const last = inner?.lastElementChild;
      return Boolean(last && last.tagName === 'HR');
    });
    expect(hasOrphanDivider, 'Flatting popover must not end with an orphan <hr>').toBe(false);
    await assertInsideViewport(flatPop, page, 'Flatting popover');
    await page.keyboard.press('Escape');

    // 5. Textures popover: zero purple sliders, active chip uses secondary tint, zero solid pink primary CTA inside popover.
    await page.getByTestId('lyrefly-studio-tool-texture').click();
    const texPop = page.getByTestId('lyrefly-textures-popover');
    await expect(texPop).toBeVisible();
    await assertNoPurpleSliders(texPop, 'Textures popover');
    const activeChipBg = await texPop
      .locator('.lyrefly-studio-chip--active')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(activeChipBg).not.toBe(RISO_PINK_RGB);
    expect(await countSolidPinkButtons(texPop)).toBe(0);
    await page.keyboard.press('Escape');

    // 6. Layers popover: horizontal rows (name right of thumb), labels >= 12px, zero purple sliders, safe destructive menu.
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    const layersPop = page.getByTestId('lyrefly-layers-popover');
    await expect(layersPop).toBeVisible();
    await assertNoPurpleSliders(layersPop, 'Layers popover');
    const layerLabelSizes = await layersPop.locator('.lyrefly-field-col__label').evaluateAll((els) =>
      els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
    expect(layerLabelSizes.length, 'Layers popover must render field labels').toBeGreaterThan(0);
    expect(Math.min(...layerLabelSizes), 'Layers field labels must be >= 12px').toBeGreaterThanOrEqual(12);
    const layerAlignments = await layersPop.locator('.lyrefly-layer-row__main').evaluateAll((rows) =>
      rows.map((row) => {
        const thumb = row.querySelector('.lyrefly-layer-thumb')?.getBoundingClientRect();
        const name = row.querySelector('.lyrefly-layer-row__name')?.getBoundingClientRect();
        return { hasBoth: Boolean(thumb && name), horizontal: Boolean(thumb && name && name.left >= thumb.right - 1) };
      }),
    );
    expect(layerAlignments.length).toBeGreaterThanOrEqual(4);
    for (const row of layerAlignments) {
      expect(row.hasBoth && row.horizontal, 'Layer row must lay out thumb and name horizontally').toBe(true);
    }
    // Destructive actions live in More menu and require inline confirm.
    await page.getByTestId('lyrefly-layer-more-btn').click();
    await page.getByRole('menuitem', { name: 'Clear layer' }).click();
    await expect(page.getByTestId('lyrefly-layer-confirm-bar')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('lyrefly-layer-confirm-bar')).toBeHidden();
    await page.keyboard.press('Escape');

    // 7. Page filmstrip: one "..." menu per card + confirmation dialog before delete.
    await page.getByTestId('lyrefly-studio-page-pill').click();
    const filmstrip = page.getByTestId('lyrefly-page-filmstrip');
    await expect(filmstrip).toBeVisible();
    await filmstrip.locator('[data-testid^="lyrefly-filmstrip-page-menu-"]').first().click();
    await page.getByRole('menuitem', { name: 'Delete page' }).click();
    const delDialog = page.getByTestId('lyrefly-delete-page-confirm-dialog');
    await expect(delDialog).toBeVisible();
    await delDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(delDialog).toBeHidden();
    await page.getByRole('button', { name: 'Close pages strip' }).click();

    // 8. Book, print & export dialog: 3 clean tabs, Save PNG + Export .psd, 1 primary CTA, inline Print & bleed, outlined inputs in Book info.
    await page.getByTestId('lyrefly-studio-book-menu-btn').click();
    const bookDialog = page.getByRole('dialog', { name: /book, print & export/i });
    await expect(bookDialog).toBeVisible();
    await expect(bookDialog.getByTestId('lyrefly-export-png-btn')).toBeVisible();
    expect(await countSolidPinkButtons(bookDialog)).toBeLessThanOrEqual(1);

    await page.getByTestId('lyrefly-book-tab-export').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('lyrefly-book-tab-print')).toHaveAttribute('aria-selected', 'true');
    const printPanel = bookDialog.getByTestId('lyrefly-print-spec-edit-panel');
    await expect(printPanel).toBeVisible();
    const printHealth = await printPanel.evaluate((el) => {
      const chips = Array.from(el.querySelectorAll('.lyrefly-print-spec__mini-chip')).map((c) => {
        const r = c.getBoundingClientRect();
        return { h: r.height, fontSize: parseFloat(getComputedStyle(c).fontSize) };
      });
      const labels = Array.from(el.querySelectorAll('label')).map((l) => l.getBoundingClientRect());
      let overlappingLabels = 0;
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          const a = labels[i]!;
          const b = labels[j]!;
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
            overlappingLabels += 1;
          }
        }
      }
      return { chips, overlappingLabels };
    });
    expect(printHealth.overlappingLabels, 'Print & bleed labels must not intersect').toBe(0);
    for (const c of printHealth.chips) {
      expect(c.h, 'Print mini-chip height').toBeGreaterThanOrEqual(28);
      expect(c.fontSize, 'Print mini-chip font size').toBeGreaterThanOrEqual(12);
    }

    await page.getByTestId('lyrefly-book-tab-info').click();
    await expect(bookDialog.locator('.MuiInput-underline')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // 8b. Adding a speech bubble opens floating inline BubbleEditBar; clicking Done returns straight to Pen (no double-Done trap).
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByTestId('lyrefly-add-bubble-speech').click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeVisible();
    await page.getByTestId('lyrefly-bubble-inline-input').fill('Hello comic!');
    await page.getByRole('button', { name: 'Done editing bubble' }).click();
    await expect(page.getByTestId('lyrefly-bubble-edit-bar')).toBeHidden();
    await expect(page.getByTestId('lyrefly-letter-mode-hud')).toBeHidden();

    // Re-entering Move / edit shows floating mode pill and clicking Pen exits back to Pen cleanly.
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await page.getByRole('button', { name: 'Move / edit' }).click();
    await expect(page.getByTestId('lyrefly-letter-mode-hud')).toBeVisible();
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-letter-mode-hud')).toBeHidden();

    // 8b1. Pen/Eraser round-trip MUST restore the last ink brush (never leave Ink Eraser active under Pen) and Brushes title must clear Feel lab.
    await page.getByTestId('lyrefly-studio-tool-eraser').click();
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-brush-popover')).toBeHidden();
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    const brushPopover = page.getByTestId('lyrefly-brush-popover');
    await expect(brushPopover).toBeVisible();
    const brushHeadGap = await brushPopover.evaluate((el) => {
      const h3 = el.querySelector('h3')?.getBoundingClientRect();
      const feel = el.querySelector('[data-testid="lyrefly-brush-feel-toggle"]')?.getBoundingClientRect();
      return h3 && feel ? feel.left - h3.right : -99;
    });
    expect(brushHeadGap, 'Brushes title must clear Feel lab button').toBeGreaterThanOrEqual(8);
    await page.getByTestId('lyrefly-brush-feel-toggle').click();
    await expect(page.getByTestId('lyrefly-brush-feel-lab')).not.toContainText('Ink Eraser');
    await page.getByTestId('lyrefly-brush-feel-toggle').click();
    await page.keyboard.press('Escape');
    await expect(
      page.locator('.MuiPopover-root'),
      'Popover backdrop must unmount without exit delay (< 150ms)',
    ).toHaveCount(0, { timeout: 150 });

    // 8b2. Selecting Smart bucket auto-closes FlattingPopover, shows active mode pill, auto-targets Flats layer, and exiting back to Pen auto-restores Inks.
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await page.getByTestId('lyrefly-tool-bucket').click();
    await expect(page.getByTestId('lyrefly-flatting-popover')).toBeHidden();
    await expect(page.getByTestId('lyrefly-bucket-mode-hud')).toBeVisible();
    await expect(page.getByTestId('lyrefly-engine-notice')).toContainText('Flats');
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layer-row-layer-flats')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    // Find missed spots must never close silently (shows toast or gap-hunter HUD).
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await page.getByTestId('lyrefly-hunt-gaps-btn').click();
    await expect(
      page.getByTestId('lyrefly-engine-notice').or(page.getByTestId('lyrefly-gap-hunter-hud')),
    ).toBeVisible();
    await page.getByTestId('lyrefly-studio-tool-pen').click();
    await expect(page.getByTestId('lyrefly-bucket-mode-hud')).toBeHidden();
    await page.getByTestId('lyrefly-studio-tool-layers').click();
    await expect(page.getByTestId('lyrefly-layer-row-layer-inks')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    // 8b3. Checking "Clip strokes inside panel borders" persists across a full browser reload.
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    const clipCheckbox = page.getByRole('checkbox', { name: /clip strokes inside panel borders/i });
    await clipCheckbox.check();
    await expect(clipCheckbox).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lyrefly-studio-save-dot')).toBeHidden({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-studio-canvas-host')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('lyrefly-studio-tool-panels').click();
    await expect(page.getByRole('checkbox', { name: /clip strokes inside panel borders/i })).toBeChecked();
    await page.keyboard.press('Escape');

    // 8c. Script drawer -> Edit script stacks single-column (>= 220px wide) and Tab/Shift+Tab keep focus inside editor.
    await page.getByTestId('lyrefly-studio-drawer-script-btn').click();
    await page.getByTestId('lyrefly-script-drawer-edit-tab').click();
    const editorWidth = await page
      .locator('.lyrefly-drawer-script-editor .lyrefly-script-split__editor')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(editorWidth, 'Script editor inside drawer must stack full-width').toBeGreaterThanOrEqual(220);
    const prose = page.locator('.lyrefly-drawer-script-editor .ProseMirror');
    await prose.click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    const staysFocused = await prose.evaluate((el) => el === document.activeElement || el.contains(document.activeElement));
    expect(staysFocused, 'Tab / Shift+Tab inside Comic script must never eject focus to Back to gallery').toBe(true);
    await page.getByRole('button', { name: 'Close drawer' }).click();

    // 9. Phone 390px: single-row topbar (<= 52px), zero pill-to-tool overlap, Eraser & Fill promoted, BubbleEditBar fits without clipping.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('lyrefly-studio-phone-more-btn')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'studio 390px');
    const phoneBar = await page.evaluate(() => {
      const bar = document.querySelector('.lyrefly-studio-topbar')?.getBoundingClientRect();
      const pill = document.querySelector('[data-testid="lyrefly-studio-page-pill"]')?.getBoundingClientRect();
      const pen = document.querySelector('[data-testid="lyrefly-studio-tool-pen"]')?.getBoundingClientRect();
      return {
        height: bar?.height ?? 0,
        pillToPenGap: pill && pen ? pen.left - pill.right : -99,
      };
    });
    expect(phoneBar.height, '390px studio topbar must stay single-row').toBeLessThanOrEqual(52);
    expect(phoneBar.pillToPenGap, '390px page pill must clear pen button without overlap').toBeGreaterThanOrEqual(4);
    await expect(page.getByTestId('lyrefly-studio-tool-eraser')).toBeVisible();
    await expect(page.getByTestId('lyrefly-studio-tool-flat')).toBeVisible();

    // Selecting Smart bucket via promoted Fill button highlights it active and shows Smart bucket mode pill.
    await page.getByTestId('lyrefly-studio-tool-flat').click();
    await page.getByTestId('lyrefly-tool-bucket').click();
    await expect(page.getByTestId('lyrefly-studio-tool-flat')).toHaveClass(/lyrefly-studio-tool--active/);
    await expect(page.getByTestId('lyrefly-bucket-mode-hud')).toBeVisible();
    await page.getByTestId('lyrefly-bucket-mode-hud').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('lyrefly-bucket-mode-hud')).toBeHidden();

    // Adding a bubble on 390px phone wraps BubbleEditBar cleanly so Done button stays on-screen without horizontal scroll.
    await page.getByTestId('lyrefly-studio-phone-more-btn').click();
    await page.getByRole('menuitem', { name: 'Panels & speech bubbles' }).click();
    await page.getByTestId('lyrefly-add-bubble-speech').click();
    const bubbleBarFit = await page.getByTestId('lyrefly-bubble-edit-bar').evaluate((el) => {
      const done = el.querySelector('button[aria-label="Done editing bubble"]')?.getBoundingClientRect();
      return {
        scrollOverflow: el.scrollWidth - el.clientWidth,
        doneRight: done?.right ?? 9999,
      };
    });
    expect(bubbleBarFit.scrollOverflow, '390px BubbleEditBar must wrap without horizontal scroll').toBeLessThanOrEqual(2);
    expect(bubbleBarFit.doneRight, '390px BubbleEditBar Done button must fit inside viewport').toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Done editing bubble' }).click();

    await page.getByTestId('lyrefly-studio-phone-more-btn').click();
    await page.getByRole('menuitem', { name: 'Comic script' }).click();
    const drawer = page.getByTestId('lyrefly-studio-drawer-script');
    await expect(drawer).toBeVisible();
    const drawerCoverage = await drawer.evaluate((el) => {
      const dr = el.getBoundingClientRect();
      const rail = document.querySelector('.lyrefly-studio-rail');
      return {
        width: dr.width,
        drawerZ: Number(getComputedStyle(el).zIndex || 0),
        railZ: rail ? Number(getComputedStyle(rail).zIndex || 0) : 0,
      };
    });
    expect(drawerCoverage.width, '390px side drawer must cover full viewport width').toBeGreaterThanOrEqual(388);
    expect(drawerCoverage.drawerZ, '390px side drawer must layer above left rail').toBeGreaterThan(
      drawerCoverage.railZ,
    );
  });
});
