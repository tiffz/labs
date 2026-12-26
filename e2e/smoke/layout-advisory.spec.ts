import { test, expect } from '../labsTest';
import { enterEncoreApp } from '../helpers/enterEncoreApp';
import { runAxeAudit } from '../helpers/axeAudit';
import { sampleLcpMs } from '../helpers/lcpSampling';
import { runTextTruncationHeuristicInBrowser } from '../helpers/textTruncationHeuristic';

/**
 * Tier-3 layout/a11y checks on scoped regions. `responsive-all-apps.spec.ts` audits whole pages.
 * Failures emit test failures locally; CI treats as merge-blocking smoke when in scoped map.
 */
test.describe('Layout advisory (Tier 3)', () => {
  test('encore library lede passes axe on scoped region', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await enterEncoreApp(page);
    await page.goto('/encore/#/library');
    await expect(page.getByRole('heading', { name: 'Your repertoire' })).toBeVisible({ timeout: 15_000 });

    expect(await runAxeAudit(page, { rootSelector: 'main#main h2' })).toEqual([]);
  });

  test('gesture practice lede passes axe on scoped region', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/gesture/#/practice');
    await expect(page.locator('.gesture-lede')).toBeVisible({ timeout: 15_000 });

    expect(await runAxeAudit(page, { rootSelector: '.gesture-lede' })).toEqual([]);
  });

  test('sight practice shell renders (LCP advisory)', async ({ page }) => {
    await page.goto('/sight/');
    await expect(page.locator('#root')).toBeVisible();
    await page.getByRole('button', { name: /^practice$/i }).click();
    // Blocking guard: the practice shell paints. LCP timing on a shared CI runner is
    // environment-dominated, so the numeric budget is advisory (warn only) — see
    // docs/TEST_STRATEGY.md § Low-ROI test removal (principle 5).
    await expect(page.locator('.sight-practice-shell')).toBeVisible({ timeout: 15_000 });
    const sample = await sampleLcpMs(page, 3500);
    if (!sample.ok) {
      console.warn(`[lcp] sight practice shell (advisory): ${sample.reason ?? 'over budget'}`);
    }
  });

  test('words practice has no clipped headings without ellipsis', async ({ page }) => {
    await page.goto('/words/');
    await expect(page.locator('#root')).toBeVisible({ timeout: 10_000 });
    const result = await page.evaluate(runTextTruncationHeuristicInBrowser, {
      rootSelector: 'main, [role="main"], #root',
      textSelectors: ['h1', 'h2'],
    });
    expect(result.ok, result.ok ? '' : JSON.stringify(result)).toBe(true);
  });
});
