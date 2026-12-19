import { test, expect } from '../../../e2e/labsTest';
import { enterWordsApp } from '../../../e2e/helpers/enterWordsApp';

test.describe('Words in rhythm bootstrap', () => {
  test('loads app shell and rhythm input', async ({ page }) => {
    await enterWordsApp(page);
    await expect(page).toHaveTitle(/Words in Rhythm/i);
    await expect(page.locator('#root')).toBeVisible();
  });
});
