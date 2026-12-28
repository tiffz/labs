import { expect, test } from '../../../e2e/labsTest';

test.describe("Won't Fix prototype", () => {
  test('a swipe gives Kevin the first bug, and a played floor ends in a packet and a restart', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/corp/?prototype');
    const news = page.locator('.wf-news');
    await expect(news).toContainText('Welcome to PreachGive');

    // Swipe right, below the board: the whole floor takes swipes.
    const box = (await news.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 24);
    await page.mouse.up();
    await expect(news).toContainText('Kevin owns this now.');

    const packet = page.locator('.wf-packet');
    const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
    for (let i = 0; i < 200 && !(await packet.isVisible()); i++)
      await page.keyboard.press(keys[i % 4]);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Your promo packet'
    );

    // A double-click is one answer: the button that appears under it must not take the second click.
    await page.locator('.wf-claim button').first().dblclick();
    await expect(page.locator('.wf-review')).toHaveCount(1);
    for (let i = 0; i < 2; i++)
      await page.locator('.wf-claim button').first().click();
    await expect(page.locator('.wf-review')).toHaveCount(3);
    await page.getByRole('button', { name: 'Next quarter' }).click();
    await expect(page.getByTestId('wf-turns')).toHaveText('40 turns');
  });
});

test.describe("Won't Fix prototype on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the tap that ends the floor does not answer the packet', async ({
    page,
  }) => {
    await page.goto('/corp/?prototype');
    const packet = page.locator('.wf-packet');
    await expect(page.getByTestId('wf-turns')).toHaveText('40 turns');
    // Tap where the claim buttons will be, until the floor is over.
    for (let i = 0; i < 60 && !(await packet.isVisible()); i++)
      await page.touchscreen.tap(195, 560);
    await expect(packet).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('.wf-review')).toHaveCount(0);
  });
});
