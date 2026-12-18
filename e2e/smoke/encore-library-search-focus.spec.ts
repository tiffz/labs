import { test, expect } from '../labsTest';
import { enterEncoreApp } from '../helpers/enterEncoreApp';

/**
 * A search with no matches used to swap the toolbar and rebuild the search box, so focus was lost
 * and the next keys went nowhere. `encore-typing-latency` saw it only when typing outlasted the
 * debounce, and read as a load flake.
 */
test('the search box keeps focus when nothing matches', async ({ page }) => {
  await enterEncoreApp(page);
  await page.goto('/encore/#/library');
  await page.waitForFunction(() => typeof window.__labsSeedEncorePerfFixture === 'function', undefined, {
    timeout: 20_000,
  });
  await page.evaluate(async () => window.__labsSeedEncorePerfFixture?.());
  await page.reload();

  const search = page.getByRole('textbox', { name: 'Search repertoire' });
  await search.click();
  await page.keyboard.type('zqx');
  await expect(page.getByText('No matches. Clear filters or try a shorter search.')).toBeVisible();

  await expect(search).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(search).toHaveValue('zq');
});
