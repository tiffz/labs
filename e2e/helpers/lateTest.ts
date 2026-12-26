import type { Locator, Page, TestInfo } from '@playwright/test';

/**
 * How far the test lags behind the page, in ms. 0 (the default) changes nothing.
 *
 * A test that races the app passes while the two run at their usual speeds, so it fails one run in
 * fifty, on someone else's change. Run late, the same race is lost every time: a request goes out
 * before the test listens, a short clip ends before the test looks, a note is redrawn between
 * finding it and measuring it. A test that waits for the right thing does not care.
 *
 * `scripts/run-repeat-e2e.mjs` runs every new or changed spec this way once. By hand:
 * `LABS_E2E_LATE_MS=1000 npx playwright test --project=e2e <spec>`. Guard:
 * `e2e/smoke/late-test.spec.ts`.
 *
 * A test of the time between two actions, such as a double tap, cannot pass late:
 * `test.skip(LATE_MS > 0, 'why')`.
 */
export const LATE_MS = Number(process.env.LABS_E2E_LATE_MS) || 0;

const LATE_TIMEOUT_FACTOR = 4;

/**
 * Give the whole test more time, whether its limit is the default or one it sets as it runs. The lag is
 * ours, so that limit must not be what fails. Each wait inside the test keeps its own.
 */
export function allowForLag(testInfo: TestInfo): void {
  const setLimit = testInfo.setTimeout.bind(testInfo);
  testInfo.setTimeout = (ms) => setLimit(ms * LATE_TIMEOUT_FACTOR);
  testInfo.setTimeout(testInfo.timeout);
}

/**
 * Lag between finding an element and using it. `locator.evaluate` and `locator.boundingBox` do these
 * in two trips to the page, and measure a detached element when a redraw falls in between. (The lag
 * after each click, key press and navigation is Playwright's own `slowMo`, set in
 * `playwright.config.ts`.)
 *
 * Changes every locator in this process, since Playwright has one Locator class. Returns the undo.
 */
export function lagBetweenFindAndUse(page: Page, ms: number): () => void {
  const proto = Object.getPrototypeOf(page.locator('html')) as Locator;
  const { evaluate, boundingBox } = proto;
  const findThenLag = async (locator: Locator, options?: { timeout?: number }) => {
    const found = await locator.elementHandle(options);
    await new Promise((resolve) => setTimeout(resolve, ms));
    return found!;
  };
  proto.evaluate = async function (this: Locator, fn: never, arg?: never, options?: { timeout?: number }) {
    return (await findThenLag(this, options)).evaluate(fn, arg);
  } as Locator['evaluate'];
  proto.boundingBox = async function (this: Locator, options) {
    return (await findThenLag(this, options)).boundingBox();
  };
  return () => Object.assign(proto, { evaluate, boundingBox });
}
