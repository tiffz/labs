import type { Page } from '@playwright/test';

/**
 * Apps load their code after the page's `load` event, so `page.goto` returns while `#root` is still
 * empty. Every assertion after it then raced the boot: Words needs a 3.6 MB dictionary first, and
 * its tests failed whenever a busy machine took over 5 s to load it.
 */
const APP_BOOT_TIMEOUT_MS = 15_000;

/** True once the app has drawn something, or when the page has no app to wait for. */
const appHasRendered = () => {
  const root = document.getElementById('root');
  return root === null || root.childElementCount > 0;
};

async function waitForApp(page: Page, what: string): Promise<void> {
  try {
    await page.waitForFunction(appHasRendered, undefined, { timeout: APP_BOOT_TIMEOUT_MS });
  } catch (cause) {
    throw new Error(`${what}: the app drew nothing in ${APP_BOOT_TIMEOUT_MS / 1000} s (#root is empty)`, { cause });
  }
}

/**
 * Make `goto` and `reload` return when the app is on screen. A spec that has to see the page before
 * that passes `waitUntil`, and then waits for what it needs itself.
 */
export function waitForAppOnLoad(page: Page): Page {
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (url, options) => {
    const response = await goto(url, options);
    if (!options?.waitUntil) await waitForApp(page, url);
    return response;
  };
  page.reload = async (options) => {
    const response = await reload(options);
    if (!options?.waitUntil) await waitForApp(page, `reload of ${page.url()}`);
    return response;
  };
  return page;
}
