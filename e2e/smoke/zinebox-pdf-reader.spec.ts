import { test, expect, type Locator } from '../labsTest';
import { rgbDistance, type Rgb } from '../helpers/syntheticImages';

// The seeded library only holds sample comics that all open the same bundled PDF, so the other
// smokes reach `#/read/` without ever rendering a PDF the user added. This one imports a real PDF,
// reloads, and checks what pdf.js painted: the cover on the card, each page in the reader, and
// that the reader comes back to the page the user stopped on.

const PAGES: Rgb[] = [
  [220, 40, 40],
  [40, 170, 70],
  [40, 70, 210],
  [230, 200, 30],
];

/** A PDF whose pages are each filled with one colour. */
function colourPagesPdf(colours: Rgb[]): Buffer {
  const objects: string[] = [];
  const pageIds = colours.map((_, i) => 3 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${colours.length} >>`;
  colours.forEach(([r, g, b], i) => {
    const content = `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg 0 0 360 504 re f`;
    objects[pageIds[i]!] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 504] /Contents ${pageIds[i]! + 1} 0 R >>`;
    objects[pageIds[i]! + 1] =
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++)
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** The colour at the middle of a canvas, or of an image once decoded. */
function middleColour(target: Locator): Promise<Rgb | null> {
  return target.evaluate(async (el) => {
    let canvas: HTMLCanvasElement;
    if (el instanceof HTMLCanvasElement) {
      canvas = el;
    } else {
      const image = el as HTMLImageElement;
      await image.decode();
      canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
    }
    if (canvas.width === 0 || canvas.height === 0) return null;
    const d = canvas
      .getContext('2d')!
      .getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
    return [d[0], d[1], d[2]] as [number, number, number];
  });
}

async function expectColour(
  target: Locator,
  colour: Rgb,
  label: string
): Promise<void> {
  await expect
    .poll(
      async () => {
        const seen = await middleColour(target);
        return seen ? rgbDistance(seen, colour) : Infinity;
      },
      { message: label, timeout: 10_000 }
    )
    .toBeLessThan(40);
}

test('an imported PDF shows its pages and reopens where you stopped', async ({
  page,
}) => {
  await page.goto('/zinebox/');
  await page.getByRole('button', { name: /Upload zines/i }).click();
  const zone = page.getByTestId('zinebox-upload-zone');
  await expect(zone).toBeVisible({ timeout: 15_000 });
  await zone.locator('input[type="file"]').setInputFiles({
    name: 'Colour Test Zine.pdf',
    mimeType: 'application/pdf',
    buffer: colourPagesPdf(PAGES),
  });
  await page
    .getByRole('dialog', { name: /Review import/i })
    .getByRole('button', { name: /Import 1 PDF/ })
    .click();
  // Wait on the card, not the "Added" notice: the notice hides itself and a slow run can miss it.
  const card = page.getByRole('link', {
    name: /^Open Colour Test Zine, Local, unread$/,
  });
  await expect(card).toBeVisible({ timeout: 15_000 });

  // The library is stored on the device: it must survive a reload.
  await page.reload();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expectColour(
    card.locator('img'),
    PAGES[0]!,
    'cover thumbnail shows page 1'
  );

  await card.click();
  await expect(page).toHaveURL(/#\/read\//);
  await page.getByRole('button', { name: /Single/i }).click();
  const canvas = page.locator('.zinebox-reader__single canvas');
  await expectColour(canvas, PAGES[0]!, 'reader shows page 1');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expectColour(canvas, PAGES[1]!, 'reader shows page 2');

  // Progress is saved on a debounce; the card reports it once it lands.
  await page.getByRole('button', { name: 'Back to library' }).click();
  const inProgress = page.getByRole('link', {
    name: /^Open Colour Test Zine, Local, 50% read$/,
  });
  await expect(inProgress).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await inProgress.click();
  await expectColour(
    page.locator('.zinebox-reader__single canvas'),
    PAGES[1]!,
    'reader reopens on page 2'
  );
});

/**
 * pdf.js calls the Map method on every page and the Math one for embedded fonts. The first browsers
 * with both are Safari 26.2, Firefox 144 and Chrome 147; only pdf.js's legacy build brings its own.
 */
const REMOVE_NEWEST_METHODS =
  'delete Map.prototype.getOrInsertComputed; delete Math.sumPrecise;';

test('the bundled sample opens in a browser without the newest methods', async ({
  page,
}) => {
  await page.addInitScript(REMOVE_NEWEST_METHODS);
  // The PDF worker has built-ins of its own.
  let workerChanged = false;
  await page.route(/\/pdf\.worker[^/]*\.mjs/, async (route) => {
    const response = await route.fetch();
    const body = `${REMOVE_NEWEST_METHODS}\n${await response.text()}`;
    workerChanged = true;
    await route.fulfill({ response, body });
  });
  await page.goto('/zinebox/?e2eSeed=1');
  await page.getByRole('button', { name: /Open a random unread zine/i }).click();
  await page.getByRole('button', { name: /Single/i }).click();
  // The sample's pages are white in the middle; an unpainted canvas reads as black.
  await expectColour(
    page.locator('.zinebox-reader__single canvas'),
    [255, 255, 255],
    'reader shows page 1'
  );
  expect(workerChanged).toBe(true);
});
