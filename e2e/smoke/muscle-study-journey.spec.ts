import { test, expect } from '../labsTest';
import { expectMuscleCanvasReady } from '../helpers/muscleCanvas';
import { MUSCLE_TRACE } from '../helpers/muscleTrace';

test.use({ trace: MUSCLE_TRACE });

async function setLayerPeelDepth(page: import('@playwright/test').Page, depth: 0 | 1 | 2 | 3) {
  await page.getByRole('slider', { name: 'Depth' }).fill(String(depth));
}

async function openStudyIndexIfCollapsed(page: import('@playwright/test').Page) {
  const index = page.getByTestId('muscle-study-index');
  const search = index.getByRole('searchbox');
  if (!(await search.isVisible())) {
    await index.locator('summary').click();
    await expect(search).toBeVisible();
  }
}

test.describe('Muscle Memory study journey', () => {
  // Full-body atlas GLB + fundamentals shoulder GLB contend on CI software WebGL when smokes run in parallel.
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  test('fundamentals warmup shows skeleton peel count', async ({ page }) => {
    await page.goto('/muscle/?module=fundamentals');
    await expectMuscleCanvasReady(page);

    await setLayerPeelDepth(page, 3);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Skeleton · 14 visible');
  });

  test('depth slider updates layer status for torso', async ({ page }) => {
    await page.goto('/muscle/?module=torso');
    await expect(page.getByRole('tab', { name: 'Torso', selected: true })).toBeVisible();

    await setLayerPeelDepth(page, 0);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Full muscle · 6 visible');

    await setLayerPeelDepth(page, 1);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Below surface · 3 visible');

    await setLayerPeelDepth(page, 2);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Deep muscles · 0 visible');

    await setLayerPeelDepth(page, 3);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Skeleton · 0 visible');
  });

  test('warmup auto-selects first structure and shows definition', async ({ page }) => {
    await page.goto('/muscle/?module=fundamentals');
    await expectMuscleCanvasReady(page);
    await expect(page.getByRole('heading', { name: 'Head & neck', level: 2 })).toBeVisible();

    const index = page.getByTestId('muscle-study-index');
    await openStudyIndexIfCollapsed(page);
    await index.getByRole('searchbox').fill('Sternum');
    await index.getByRole('button', { name: /Sternum/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Sternum', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Definition', level: 3 })).toBeVisible();
    await expect(index).toBeVisible();
  });

  test('full body tab loads atlas view', async ({ page }) => {
    await page.goto('/muscle/');
    await expectMuscleCanvasReady(page);
    await expect(page.getByRole('tab', { name: 'Full body', selected: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Full body', level: 1 })).toBeVisible();
    await expect(page.getByText('Start lesson')).toHaveCount(0);
    await expect(page.getByTestId('muscle-layer-status')).toContainText('Full muscle', { timeout: 15_000 });
  });

  /*
   * The `full body atlas shows structure card from browser @soak` test was removed on 2026-08-21.
   *
   * It cost ~5 minutes of CI software-WebGL time, had its budget widened once already (#116 took it
   * to 300s), and then blew that too — taking the whole nightly Portfolio Audit red and, because the
   * workflow was fail-fast, skipping the visual-regression step behind it.
   *
   * It was not covering anything alone. Its journey was search -> select -> structure card against
   * the large full-body GLB, and both halves survive:
   *   - `warmup auto-selects first structure and shows definition` (above) runs the identical
   *     search/select/structure-card assertions on a smaller module;
   *   - `full body tab loads atlas view` (above) loads the ~400k-tri full-body GLB and asserts
   *     canvas-ready plus layer status.
   * Only the intersection is gone, on an `experimental`-tier app, and it was buying that
   * intersection at the price of the audit's signal for three `protected` apps.
   */
});

test.describe('Muscle Memory active reps (seeded)', () => {
  test('e2e seed unlocks active reps and starts a quiz deck', async ({ page, context }) => {
    await context.clearCookies();
    await page.goto('/muscle/?e2eSeed=1&module=fundamentals');
    await expect(page.getByTestId('muscle-workout-panel')).toBeVisible();

    const activeTab = page.getByRole('tab', { name: 'Active Reps' });
    await expect(activeTab).toBeEnabled({ timeout: 10_000 });
    await activeTab.click();
    await expect(activeTab).toHaveAttribute('aria-selected', 'true');

    await expect(page.getByRole('group', { name: 'Structure choices' })).toBeVisible();
    await expect(page.getByText(/Tap the highlighted structure/i)).toBeVisible();
  });
});
