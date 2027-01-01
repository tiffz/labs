import { expect, test } from '../labsTest';

/** Lyrefly 2.0 (ADR 0030): picked reference images stage for review and save only on confirm. */
const PROJECT = 'e2e00000-0000-4000-8000-00000e2e0001';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test('picked reference sheet is saved only after confirming staged upload', async ({ page }) => {
  await page.goto(`/lyrefly/?e2eSeed=1#/draw/${PROJECT}`);
  await expect(page.getByTestId('lyrefly-drawing-studio')).toBeVisible({ timeout: 15_000 });

  await page.getByTestId('lyrefly-studio-drawer-ref-btn').click();
  const drawer = page.getByTestId('lyrefly-studio-drawer-reference');
  await expect(drawer).toBeVisible();

  const cards = drawer.locator('[data-testid^="lyrefly-ref-card-"]');
  const before = await cards.count();

  await page
    .getByTestId('lyrefly-reference-file-input')
    .setInputFiles({ name: 'character-turnaround.png', mimeType: 'image/png', buffer: PNG });

  await expect(drawer.getByText('character-turnaround.png')).toBeVisible();
  await expect(cards).toHaveCount(before);

  await drawer.getByRole('button', { name: /Save reference/i }).click();
  await expect(cards).toHaveCount(before + 1, { timeout: 15_000 });
});
