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

  test('rapid cheek pets do not error and can trigger jump', { tag: '@dev-server' }, async ({ page }) => {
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

  test('its cheeks reach below the nose, and the middle of the cat stays a plain pet', async ({ page }) => {
    await page.goto('/cats/overhaul/?overlay=0');
    await expect(page.getByTestId('cat')).toBeVisible();
    const isCheek = await page.evaluate(() => {
      const cheeks = document.querySelector<SVGGElement>('#cheeks')!;
      return [[63, 138], [137, 138], [100, 120]].map(([x, y]) => {
        const at = new DOMPoint(x, y).matrixTransform(cheeks.getScreenCTM()!);
        return cheeks.contains(document.elementFromPoint(at.x, at.y));
      });
    });
    expect(isCheek).toEqual([true, true, false]);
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
    // The page waves the feather beside the cat and taps: moves sent one by one from here arrive too
    // slowly on a busy machine, and the cat loses interest.
    await page.evaluate(
      ({ x, y, reach }) => {
        let side = reach;
        const wave = setInterval(() => {
          side = -side;
          const at = { clientX: x + side, clientY: y, bubbles: true };
          const under = document.elementFromPoint(at.clientX, at.clientY) ?? document.body;
          under.dispatchEvent(new MouseEvent('mousemove', at));
          // A tap that lands on the leaping cat would be a pet.
          if (under.matches('.wand-click-area')) under.dispatchEvent(new MouseEvent('click', at));
        }, 100);
        document.addEventListener('cat-pounce-complete', () => clearInterval(wave));
      },
      { x: x + width / 2, y: y + height / 2, reach: width / 2 + 40 }
    );
    await expect.poll(lift, { timeout: 20_000 }).toBeDefined();
    expect(Math.abs((await lift())!)).toBeLessThan(10);
    await expect(page.locator('.currency-chip').first()).not.toHaveText('0');
    const saved = () =>
      page.evaluate(() => {
        const { love, story } = JSON.parse(localStorage.getItem('cats:save:v1') ?? '{}');
        return love > 0 ? story.pets : 'the love is not saved yet';
      });
    await expect.poll(saved).toBe(0);
  });
});


