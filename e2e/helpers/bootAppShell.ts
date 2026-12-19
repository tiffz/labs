import { expect, test, type Page } from '../labsTest';
import type { RouteSpec } from '../routeRegistry';

/** Open a registry route and assert its shell renders with no uncaught errors. */
export async function bootAppShell(
  page: Page,
  { route, title, visibleSelector, smokeVisibleTimeoutMs }: RouteSpec
): Promise<void> {
  if (smokeVisibleTimeoutMs) {
    test.setTimeout(smokeVisibleTimeoutMs + 20_000);
  }
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto(route);
  await expect(page).toHaveTitle(title);
  await expect(page.locator(visibleSelector)).toBeVisible(
    smokeVisibleTimeoutMs ? { timeout: smokeVisibleTimeoutMs } : undefined
  );

  expect(pageErrors, `uncaught page errors on ${route}`).toEqual([]);
}
