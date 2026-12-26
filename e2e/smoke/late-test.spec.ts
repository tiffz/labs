import { chromium, type Browser, type Page } from '@playwright/test';
import { allowForLag, lagBetweenFindAndUse } from '../helpers/lateTest';
import { expect, test } from '../labsTest';

/**
 * Late mode has to lose every race, or the check that runs new specs late (run-repeat-e2e.mjs) finds
 * nothing and says nothing. Each test here is one recorded race in miniature
 * (docs/ci-failures/, class `test-races-app`): the racy way must fail late, and the way that waits for
 * the right thing must pass late.
 */
const LAG_MS = 400;

test.describe('a test that runs late', () => {
  let browser: Browser;
  let page: Page;
  let stopLag: () => void;

  test.beforeAll(async () => {
    // Its own browser: `slowMo` is set at launch, and this must hold whether or not the run is late.
    browser = await chromium.launch({ slowMo: LAG_MS });
  });
  test.afterAll(() => browser.close());
  test.beforeEach(async () => {
    page = await browser.newPage();
    stopLag = lagBetweenFindAndUse(page, LAG_MS);
  });
  test.afterEach(async () => {
    stopLag();
    await page.close();
  });

  test('gets more time, also when it sets its own limit', () => {
    const info = test.info();
    const usual = info.timeout;
    allowForLag(info);
    expect(info.timeout).toBe(usual * 4);
    test.setTimeout(10_000);
    expect(info.timeout).toBe(40_000);
  });

  test('misses a request a click sets off, unless it listened first', async ({ baseURL }) => {
    await page.goto(`${baseURL}/robots.txt`);
    await page.evaluate(() => {
      document.body.innerHTML = '<button>Accept</button>';
      // A moment after the click, so a test that keeps up still hears it and only a late one does not.
      document.querySelector('button')!.onclick = () => void setTimeout(() => fetch('/robots.txt?tag'), 75);
    });
    const sent = (options: { timeout: number }) =>
      page.waitForRequest((r) => r.url().endsWith('?tag'), options).then(
        () => 'seen',
        () => 'missed'
      );

    await page.getByRole('button').click();
    expect(await sent({ timeout: 500 })).toBe('missed');

    const listening = sent({ timeout: 5_000 });
    await page.getByRole('button').click();
    expect(await listening).toBe('seen');
  });

  test('misses a clip that ends by itself, unless the page kept a record', async () => {
    await page.setContent('<button>Play</button><output></output>');
    await page.evaluate(() => {
      const w = window as Window & { played?: boolean };
      const output = document.querySelector('output')!;
      document.querySelector('button')!.onclick = () => {
        w.played = true;
        output.textContent = 'playing';
        setTimeout(() => (output.textContent = ''), 75);
      };
    });

    await page.getByRole('button').click();
    expect(await page.locator('output').textContent()).toBe('');
    expect(await page.evaluate(() => (window as Window & { played?: boolean }).played)).toBe(true);
  });

  test('measures a note the page has replaced, unless it finds and measures in one call', async () => {
    await page.setContent('<div id="staff"><b>note</b></div>');
    await page.evaluate(() => {
      const staff = document.querySelector('#staff')!;
      setInterval(() => (staff.innerHTML = '<b>note</b>'), 50);
    });

    const inTwoTrips = await page.locator('#staff b').evaluate((el) => el.getBoundingClientRect().width);
    expect(inTwoTrips).toBe(0);
    expect(await page.locator('#staff b').boundingBox()).toBeNull();

    const inOneCall = await page
      .locator('#staff')
      .evaluate((staff) => staff.querySelector('b')!.getBoundingClientRect().width);
    expect(inOneCall).toBeGreaterThan(0);
  });
});
