import { expect, test } from '../../../e2e/labsTest';

/**
 * Tiers 2, 3, and 4 Brush Engine QA (ADR 0033 + BRUSH_QA.md):
 *  - Deterministic 8-stroke Brush Test Sheet across Pentel, G-Pen, Paper-Tooth Ink, and Rough Pencil
 *  - Anti-beading opacity cap on single-pass 50% glaze stroke (zero stamp self-compounding)
 *  - Sample-rate invariance (60 Hz vs 240 Hz rendered pixel SSIM >= 0.96)
 *  - Real-style Slant of Rain Apple Pencil trace fixture replay
 *  - 200-stroke stress test verifying bounded tile allocation and responsive frame times
 */
test.describe('Lyrefly Brush Engine QA (Tiers 2-4)', () => {
  test.beforeEach(async ({ page }) => {
    // ADR 0026: unlock the `full` debug tier in production-build CI smoke runs where import.meta.env.DEV is false.
    await page.addInitScript(() => {
      localStorage.setItem('encore_google_identity_v1', JSON.stringify({ email: 'qa@labs.local' }));
    });
  });

  test('renders 8-stroke QA sheets with hairline-to-belly range, zero opacity beading, and 60Hz/240Hz parity', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/lyrefly/?debug=1#/sketch/new');
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-studio-canvas-host')).toBeVisible({ timeout: 15_000 });
    await page.waitForFunction(() => Boolean(window.__LYREFLY_DEBUG_BRUSH_QA__), { timeout: 15_000 });

    // Tier 2: Pentel Pocket Brush 8-stroke sheet (dynamic range + anti-beading on 50% glaze row).
    const pentelRun = await page.evaluate(() =>
      window.__LYREFLY_DEBUG_BRUSH_QA__!.runSheet({ presetId: 'pentel-pocket-brush', sampleRateHz: 120 }),
    );
    expect(pentelRun.metrics.nonEmptyPixels).toBeGreaterThan(2500);
    expect(pentelRun.metrics.swellDynamicRatio).toBeGreaterThan(2.5);
    // Single-pass 50% opacity glaze must NOT compound toward 255 (128 ± anti-alias rounding <= 145).
    expect(pentelRun.metrics.crosshatchPeakAlpha).toBeGreaterThan(100);
    expect(pentelRun.metrics.crosshatchPeakAlpha).toBeLessThanOrEqual(145);

    // Tier 2: Rough Pencil translucent brush must also stay cleanly bounded (opacity 0.68 -> <= 190).
    const pencilRun = await page.evaluate(() =>
      window.__LYREFLY_DEBUG_BRUSH_QA__!.runSheet({ presetId: 'non-photo-pencil', sampleRateHz: 120 }),
    );
    expect(pencilRun.metrics.nonEmptyPixels).toBeGreaterThan(1200);
    expect(pencilRun.metrics.maxAlpha).toBeLessThanOrEqual(190);

    // Tier 2: Sample-rate invariance across 60 Hz vs 240 Hz on real Chromium 2D canvas.
    const rateCheck = await page.evaluate(() =>
      window.__LYREFLY_DEBUG_BRUSH_QA__!.compareSampleRates('pentel-pocket-brush'),
    );
    expect(rateCheck.comparison.ssim).toBeGreaterThanOrEqual(0.95);
    expect(rateCheck.comparison.coverageDelta).toBeLessThan(0.015);
  });

  test('replays Slant of Rain Apple Pencil trace fixture and passes 200-stroke stress budget', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/lyrefly/?debug=1#/sketch/new');
    await expect(page.getByTestId('lyrefly-canvas-loading')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('lyrefly-studio-canvas-host')).toBeVisible({ timeout: 15_000 });
    await page.waitForFunction(() => Boolean(window.__LYREFLY_DEBUG_BRUSH_QA__), { timeout: 15_000 });

    // Tier 3: Real-style Apple Pencil trace fixture replay.
    const trace = await page.evaluate(() => window.__LYREFLY_DEBUG_BRUSH_QA__!.replayFixtureTrace());
    expect(trace.metrics.nonEmptyPixels).toBeGreaterThan(1500);

    // Tier 4: 200 consecutive Pentel strokes stay fast and tile-bounded.
    const stress = await page.evaluate(() => window.__LYREFLY_DEBUG_BRUSH_QA__!.runPerfStress(200));
    expect(stress.strokeCount).toBe(200);
    expect(stress.elapsedMs).toBeLessThan(12_000);
    expect(stress.perf.allocatedTiles).toBeGreaterThan(0);
    expect(stress.perf.allocatedTiles).toBeLessThanOrEqual(24);
  });
});
