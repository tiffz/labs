import { test, expect } from '../../../../e2e/labsTest';

const open = (query: string) => `/cats/overhaul/?artlab&${query}`;

for (const kind of ['box', 'bowl'])
  for (const view of ['extremes', 'closest', 'pairs', 'random'])
    test(`${kind}, ${view}: draws a full sheet and none break a rule`, async ({ page }) => {
      await page.goto(open(`kind=${kind}&view=${view}`));
      await expect(page.getByTestId('artlab-summary')).toHaveText(/^\d{2,} shown, none break a rule$/);
      const drawn = await page.locator('.artlab-sheet svg').evaluateAll((all) =>
        all.map((svg) => {
          const { width, height } = svg.getBoundingClientRect();
          return Math.min(width, height, svg.querySelectorAll('path').length);
        })
      );
      expect(drawn.length).toBeGreaterThan(20);
      expect(Math.min(...drawn)).toBeGreaterThanOrEqual(1);
    });

test('builds one by hand, says what is wrong with it, and keeps it in the address', async ({ page }) => {
  await page.goto(open('kind=box&view=random&size=cube&lid=shut&contents=none&pattern=none&tape=strip&mark=none&side=left&colour=kraft'));
  const builder = page.getByRole('region', { name: 'Build a box' });
  const verdict = builder.getByRole('status');
  await expect(verdict).toContainText('Keeps every rule.');

  await builder.getByLabel('mark').selectOption('fish');
  await expect(builder).toContainText('kraft box with a fish', { ignoreCase: true });
  await expect(page).toHaveURL(/mark=fish/);

  // A colour lost against the floor.
  await builder.getByLabel('top').fill('#f2ddc2');
  await builder.getByLabel('bottom').fill('#e9cfae');
  await expect(verdict).toContainText('stands out from the floor');
  await builder.getByRole('button', { name: 'Undo' }).click();
  await expect(verdict).toContainText('Keeps every rule.');

  // Two options the game never puts together.
  await builder.getByLabel('tape').selectOption('cross');
  await expect(verdict).toContainText('Never made.');
});

test('a thing picked from the sheet or the room opens in the builder', async ({ page }) => {
  await page.goto(open('kind=box&view=room&count=16'));
  const thing = page.locator('.artlab-in-room').last();
  const name = (await thing.getAttribute('aria-label'))!;
  await thing.press('Enter');
  await expect(page.locator('.artlab-name')).toHaveText(name, { ignoreCase: true });
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(open('kind=box&view=extremes'));
  await expect(page.getByTestId('artlab-summary')).toBeVisible();
  expect(await page.locator('.artlab').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});
