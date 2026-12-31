import { test, expect } from '../../../e2e/labsTest';

test.describe('Story Generator - Initialization', () => {
  test('should load the story generator app shell', async ({ page }) => {
    await page.goto('/story/');
    await expect(page.locator('h1')).toContainText('Save the Cat!');
    await expect(page.locator('#root')).toBeVisible();
  });

  test('should say how to start, beside the genres', async ({ page }) => {
    await page.goto('/story/');
    await expect(page.getByText('Welcome to Save the Cat!')).toBeVisible();
    await expect(page.getByText(/^Pick a genre, then click Generate Story/)).toBeVisible();
  });

  test('a phone can start without opening the menu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/story/');
    const welcome = page.getByText('Welcome to Save the Cat!').locator('..');
    await welcome.getByRole('button', { name: 'Generate Story' }).click();
    await expect(page.getByText('Core Story Elements')).toBeVisible();
  });

  test('should show generate story action', async ({ page }) => {
    await page.goto('/story/');
    await expect(page.getByRole('button', { name: /Generate Story/i })).toBeVisible();
  });
});

