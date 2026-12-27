import { test, expect } from './labsTest';

test.describe('Labs home bootstrap', () => {
  test('loads home catalog and primary app links', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Tiff Zhang Labs/i);
    await expect(page.locator('h1')).toContainText('Tiff Zhang Labs');
    await expect(page.locator('a[href="/drums/"]')).toBeVisible();
    await expect(page.locator('a[href="/cats/"]')).toBeVisible();
  });

  // The page used to draw every app, then remove some once `shared.js` ran: a jump, and a flash
  // of private apps. With that script blocked, only the first paint decides.
  for (const signedIn of [false, true]) {
    test(`a public visitor ${signedIn ? 'signed in' : 'signed out'} never sees apps meant for others`, async ({ page, request }) => {
      const html = await (await request.get('/')).text();
      const files = new Map([['/', html]]);
      // Everything `<head>` loads before the first paint; `shared.js` and the rest never arrive.
      for (const [, path] of html.matchAll(/(?:href|src)="(\/(?:styles|scripts)\/[^"]+)"/g))
        if (path !== '/scripts/shared.js') files.set(path, await (await request.get(path)).text());
      await page.route('http://labs.example/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        const body = files.get(path);
        if (body === undefined) return route.abort();
        const contentType = path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html';
        return route.fulfill({ body, contentType });
      });
      if (signedIn) {
        await page.addInitScript(() =>
          localStorage.setItem('encore_google_identity_v1', JSON.stringify({ email: 'someone@example.com' })),
        );
      }
      await page.goto('http://labs.example/');
      await expect(page.locator('.app-card[data-stage="stable"]').first()).toBeVisible();
      const shown = (stage: string) => page.locator(`[data-stage="${stage}"]:visible, [data-filter-stage="${stage}"]:visible`);
      await expect(shown('in-development')).toHaveCount(0);
      if (signedIn) await expect(shown('private').first()).toBeVisible();
      else await expect(shown('private')).toHaveCount(0);
    });
  }
});
