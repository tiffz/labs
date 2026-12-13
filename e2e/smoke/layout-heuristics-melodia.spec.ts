import { test, expect } from '../labsTest';

// VexFlow's resize() writes an inline `width: 480px` on the staff SVG. It beat the stylesheet's
// `width: 100%` and ran the lesson staff 90px off a 390px phone once a lesson opened.
test('390px phone: the lesson staff fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/melodia/');
  await page.getByText('Low voice').first().click();
  const staff = page.locator('svg.melodia-staff-svg').first();
  await expect(staff).toBeVisible({ timeout: 30_000 });
  const box = await staff.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
