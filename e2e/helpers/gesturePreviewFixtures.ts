import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** 1×1 PNG for Playwright image route stubs. */
export const GESTURE_E2E_TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64',
);

export { GESTURE_E2E_PACK_ID, GESTURE_E2E_COVER_IDS } from '../../src/gesture/e2e/gestureE2eSeed';

/** Clear persisted practice config so e2e seed packs are not hidden by tag filters. */
export async function prepareGestureE2ePage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.removeItem('gesture-practice-session-config');
  });
}
function e2eRequestHostname(raw: string): string | null {
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export async function stubGestureDriveThumbnailImages(page: Page): Promise<void> {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    const host = e2eRequestHostname(url);
    const isDriveThumb =
      (host === 'drive.google.com' || host?.endsWith('.drive.google.com')) &&
      url.includes('/thumbnail');
    const isGoogleUserContent =
      host === 'googleusercontent.com' || !!host?.endsWith('.googleusercontent.com');
    if (isDriveThumb || isGoogleUserContent) {
      await route.fulfill({ status: 200, contentType: 'image/png', body: GESTURE_E2E_TINY_PNG });
      return;
    }
    await route.fallback();
  });
}

/**
 * Collect the browser's failed loads of blob URLs for the rest of the test (attach before navigation).
 * The message holds no address: Chromium puts it in the location.
 */
export function collectFailedBlobLoads(page: Page): string[] {
  const failed: string[] = [];
  page.on('console', (msg) => {
    const { url } = msg.location();
    if (msg.type() === 'error' && url.startsWith('blob:')) failed.push(`${url}: ${msg.text()}`);
  });
  return failed;
}

/** Preview strips must use stable https URLs — never revocable blob object URLs. */
export async function assertGesturePreviewStripHttps(
  strip: Locator,
  expectedVisibleCount: number,
): Promise<void> {
  await expect.poll(async () => strip.locator('img.gesture-preview-image.is-visible').count(), {
    timeout: 15_000,
  }).toBe(expectedVisibleCount);

  const imgs = strip.locator('img.gesture-preview-image.is-visible');
  const count = await imgs.count();
  expect(count).toBe(expectedVisibleCount);

  for (let i = 0; i < count; i += 1) {
    const src = await imgs.nth(i).getAttribute('src');
    expect(src, `preview image ${i} src`).toMatch(/^https:/);
    expect(src, `preview image ${i} src`).not.toMatch(/^blob:/);
  }
}
