import { expect, type Page } from '@playwright/test';

/**
 * Words renders nothing until its 3.6 MB dictionary and then its app chunk have loaded, both after
 * the page's `load` event. Playwright's default 5 s wait, started at `load`, ran out on a busy
 * machine. Stays inside the 30 s test budget.
 */
const WORDS_BOOT_TIMEOUT_MS = 15_000;

/** Open Words and wait until the app itself is on screen. */
export async function enterWordsApp(page: Page): Promise<void> {
  await page.goto('/words/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Words in Rhythm', {
    timeout: WORDS_BOOT_TIMEOUT_MS,
  });
}
