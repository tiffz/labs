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

/**
 * Check on a timer. By default Playwright checks when the browser draws a frame, and on CI the
 * browser can go 15 s without one: the app was on screen, and this wait said it was not.
 */
const POLL_MS = 100;

/** How long to give the page to say what it shows, once the wait has already failed. */
const LOOK_AGAIN_MS = 2_000;

/** What the page shows now. A page too busy to answer is not an empty page. */
async function describePage(page: Page): Promise<string> {
  const noAnswer = new Promise<'no answer'>((resolve) => setTimeout(() => resolve('no answer'), LOOK_AGAIN_MS));
  const drawn = await Promise.race([page.evaluate(appHasRendered).catch(() => 'no answer' as const), noAnswer]);
  if (drawn === 'no answer') return 'the page did not answer, so its main thread is blocked or the page is gone';
  return drawn ? 'it has drawn now, so it was slow' : '#root is empty';
}

async function waitForApp(page: Page, what: string): Promise<void> {
  try {
    await page.waitForFunction(appHasRendered, undefined, { timeout: APP_BOOT_TIMEOUT_MS, polling: POLL_MS });
  } catch (cause) {
    const seconds = APP_BOOT_TIMEOUT_MS / 1000;
    throw new Error(`${what}: the app was not on screen after ${seconds} s (${await describePage(page)})`, { cause });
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
