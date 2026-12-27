import { expect, type Page } from '@playwright/test';

/** Open Words and wait until the app itself is on screen. */
export async function enterWordsApp(page: Page): Promise<void> {
  await page.goto('/words/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Words in Rhythm');
}
