import { test, expect, type Page } from '../labsTest';
import {
  pngFromPixels,
  rgbDistance,
  type Rgb,
} from '../helpers/syntheticImages';

// Sampling a photo is the app's lead feature, and no spec uploaded one: the smokes checked that
// the stripes existed, and the share test only decoded a hand-written URL. Here the image is four
// flat bands, so the right palette is known exactly, and the share link must carry it to a fresh tab.

const BANDS: Rgb[] = [
  [200, 70, 60],
  [60, 150, 90],
  [70, 100, 190],
  [220, 180, 60],
];

/** Four vertical bands, one per colour. */
function bandsImage(): Buffer {
  return pngFromPixels(160, 120, (x) => BANDS[Math.floor(x / 40)]!);
}

/**
 * The colours of the stripes on screen, left to right. Finds and reads them in one step: a locator's
 * `evaluateAll` does it in two, and a stripe redrawn in between has no colour to read.
 */
function stripeColours(page: Page): Promise<Rgb[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.palettegen-bleed__stripe')].map((el) => {
      const m = getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number);
      return [m[0], m[1], m[2]] as [number, number, number];
    })
  );
}

/** The worst match either way: a band with no stripe near it, or a stripe near no band. */
function worstMiss(stripes: Rgb[]): number {
  const nearest = (colour: Rgb, among: Rgb[]) =>
    Math.min(...among.map((other) => rgbDistance(colour, other)));
  return Math.max(
    ...BANDS.map((band) => nearest(band, stripes)),
    ...stripes.map((stripe) => nearest(stripe, BANDS))
  );
}

test('an uploaded image becomes its palette, and the share link keeps it', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/palette/');
  await page.getByTestId('palettegen-mode-image').click();
  await page.getByTestId('palettegen-file-input').setInputFiles({
    name: 'bands.png',
    mimeType: 'image/png',
    buffer: bandsImage(),
  });
  await expect(page.getByTestId('palettegen-source-images')).toBeVisible();

  // Every band shows up as a stripe of its own colour, and no stripe is a colour the image lacks.
  // Measured: the four stripes come back exactly as the bands.
  await expect
    .poll(async () => worstMiss(await stripeColours(page)), { timeout: 10_000 })
    .toBeLessThan(30);
  const sampled = await stripeColours(page);

  await page.getByTestId('palettegen-share-link').click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(clipboard).toMatch(/\/palette\/\?colors=/);
  const url = await clipboard();

  const shared = await context.newPage();
  await shared.goto(url);
  await expect(shared.locator('.palettegen-bleed__stripe')).toHaveCount(
    sampled.length
  );
  expect(await stripeColours(shared)).toEqual(sampled);
});
