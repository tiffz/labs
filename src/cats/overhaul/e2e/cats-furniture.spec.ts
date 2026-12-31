import { test, expect } from '../../../../e2e/labsTest';

test.describe('Room furniture', () => {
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

  test('renders the starting room without console errors', { tag: '@dev-server' }, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', e => errors.push(String(e)));

    await page.goto('/cats/overhaul/?overlay=0');
    for (const kind of ['couch', 'scratching post', 'bookshelf', 'door']) {
      await expect(page.locator(`[data-furniture="${kind}"]`)).toBeAttached();
    }

    const severe = errors.filter(e => !/google-analytics|googletagmanager/.test(e));
    expect(severe, severe.join('\n')).toHaveLength(0);
  });

  // Wide, short, normal and phone windows. The wall was once a fixed 1600px while the furniture
  // scaled, so it stopped short of both the view and the kitchen counter.
  for (const [width, height] of [[2560, 1080], [1920, 600], [1440, 900], [390, 844]]) {
    test(`the wall and floor reach past the view and every piece at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/cats/overhaul/?overlay=0');
      await expect(page.locator('[data-furniture="couch"]')).toBeAttached();

      const box = await page.evaluate(() => {
        const rect = (el: Element) => {
          const { left, right, top, bottom, height: h } = el.getBoundingClientRect();
          return { left, right, top, bottom, height: h };
        };
        // Walks each shape's outline. getBoundingClientRect is no use here: it boxes a turned shape's
        // box, not the shape, so it reports leaves as wider than they are.
        const drawn = (art: Element) => {
          const points = [...art.querySelectorAll<SVGGeometryElement>('rect, ellipse, circle, line, path')]
            .filter(shape => !shape.closest('defs, [data-glow]'))
            .flatMap(shape => {
            const length = shape.getTotalLength();
            const toScreen = shape.getScreenCTM()!;
            return Array.from({ length: 401 }, (_, i) =>
              shape.getPointAtLength((length * i) / 400).matrixTransform(toScreen)
            );
          });
          const xs = points.map(({ x }) => x);
          const ys = points.map(({ y }) => y);
          return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
        };
        const one = (selector: string) => rect(document.querySelector(selector)!);
        return {
          view: one('.world-viewport'),
          wall: one('.back-wall'),
          floor: one('.floor'),
          room: one('.world-content'),
          // The frame's size is worked out in our code; the art's is measured by the browser.
          pieces: [...document.querySelectorAll('[data-furniture]')].map(el => ({
            kind: el.getAttribute('data-furniture'),
            frame: rect(el),
            art: drawn(el.querySelector('[data-art]')!),
          })),
        };
      });

      for (const surface of [box.wall, box.floor]) {
        expect(surface.left).toBeLessThanOrEqual(box.view.left);
        expect(surface.right).toBeGreaterThanOrEqual(box.view.right);
      }
      // The floor is 40% of what you can see, on a phone too.
      expect(box.floor.height / box.view.height).toBeCloseTo(0.4, 1);
      for (const { kind, frame, art } of box.pieces) {
        expect(frame.left, `${kind} left`).toBeGreaterThanOrEqual(box.room.left - 1);
        expect(frame.right, `${kind} right`).toBeLessThanOrEqual(box.room.right + 1);
        for (const side of ['left', 'right', 'top', 'bottom'] as const) {
          expect(Math.abs(art[side] - frame[side]), `${kind} art vs frame, ${side}`).toBeLessThan(2);
        }
      }
    });
  }
});
