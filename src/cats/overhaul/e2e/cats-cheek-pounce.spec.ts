import { test, expect } from '../../../../e2e/labsTest';

test.describe('Cats cheek pet and pounce flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      type E2EWindow = Window & {
        __E2E__?: boolean;
        labsAnalyticsInitialized?: boolean;
        gtag?: (...args: unknown[]) => void;
      };
      (window as unknown as E2EWindow).__E2E__ = true;
      (window as unknown as E2EWindow).labsAnalyticsInitialized = true;
      (window as unknown as E2EWindow).gtag = () => {};
    });
    await page.route('**/*googletagmanager.com/**', r => r.fulfill({ status: 204 }));
    await page.route('**/*google-analytics.com/**', r => r.fulfill({ status: 204 }));
    await page.route('**/*fonts.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'text/css', body: '/* fonts disabled in e2e */' }));
    await page.route('**/*fonts.gstatic.com/**', r => r.fulfill({ status: 204, contentType: 'font/woff2', body: '' }));
    await page.route('**/scripts/analytics.js', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.__E2E__=true;window.labsAnalyticsInitialized=true;window.gtag=function(){};' }));
    await page.route('**/__debug_log', r => r.fulfill({ status: 204 }));
    await page.route('**/__debug_snapshot', r => r.fulfill({ status: 204 }));
  });

  test('the cat has the feather once it lands, and that is not petting', async ({ page }) => {
    await page.goto('/cats/overhaul/?overlay=0');
    const { x, y, width, height } = (await page.getByTestId('cat').boundingBox())!;
    await page.evaluate(() => {
      const bottom = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().bottom;
      const lift = () => bottom('.cat-shadow-simple') - bottom('[data-cat-ref]');
      const floor = lift();
      document.addEventListener('cat-pounce-complete', () => {
        (window as unknown as { liftWhenCaught?: number }).liftWhenCaught ??= lift() - floor;
      });
    });
    const lift = () => page.evaluate(() => (window as unknown as { liftWhenCaught?: number }).liftWhenCaught);
    await page.locator('.wand-button').click();
    await expect(async () => {
      for (const side of [-160, 160]) await page.mouse.move(x + width / 2 + side, y + height / 2, { steps: 2 });
      await page.mouse.down();
      await page.mouse.up();
      expect(await lift()).toBeDefined();
    }).toPass({ timeout: 20_000, intervals: [40] });
    expect(Math.abs((await lift())!)).toBeLessThan(10);
    // The first pet has a line, and nobody has petted the cat.
    await expect(page.getByText('soft.', { exact: true })).toHaveCount(0);
    await expect(page.locator('.currency-chip').first()).not.toHaveText('0');
  });

  test('rapid cheek pets do not error and can trigger jump', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', e => errors.push(String(e)));

    await page.goto('/cats/overhaul/?overlay=0');
    await expect(page.locator('#root')).toBeVisible();

    const vp = page.locator('.world-viewport-container');
    const box = await vp.boundingBox();
    if (box) {
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      // Burst of clicks to trigger happy jump
      for (let i = 0; i < 4; i++) {
        await page.mouse.click(cx, cy);
      }
    }

    const severe = errors.filter(e => !/google-analytics|googletagmanager|fonts\.googleapis|fonts\.gstatic/.test(e));
    expect(severe, severe.join('\n')).toHaveLength(0);
  });
});


