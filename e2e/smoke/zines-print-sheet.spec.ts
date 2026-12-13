import { test, expect, type Page } from '../labsTest';
import {
  pngFromPixels,
  rgbDistance,
  type Rgb,
} from '../helpers/syntheticImages';

// A minizine is one sheet folded into eight pages, so the job is imposition: each page in the
// right cell, the top row upside down. Nothing checked that until this spec; the old smoke only
// looked for the heading. Each page here is one colour with a black band across its top, so a
// cell's colour says which page landed there and the band says which way up it is.

const PAGE_COLORS = {
  front: [220, 40, 40],
  page1: [240, 140, 20],
  page2: [230, 210, 30],
  page3: [60, 170, 60],
  page4: [30, 160, 200],
  page5: [40, 60, 200],
  page6: [150, 50, 190],
  back: [200, 60, 140],
} satisfies Record<string, Rgb>;
type PageName = keyof typeof PAGE_COLORS;

// The standard one-sheet fold, left to right, written out from the folding guide rather than
// read from the app's slot table: pages 4 to 1 upside down along the top, then 5, 6, back cover
// and front cover the right way up along the bottom.
const SHEET: { page: PageName; upsideDown: boolean }[] = [
  { page: 'page4', upsideDown: true },
  { page: 'page3', upsideDown: true },
  { page: 'page2', upsideDown: true },
  { page: 'page1', upsideDown: true },
  { page: 'page5', upsideDown: false },
  { page: 'page6', upsideDown: false },
  { page: 'back', upsideDown: false },
  { page: 'front', upsideDown: false },
];

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** A 2.75 x 4.25 in page (one cell of an 11 x 8.5 in sheet): its colour, black across the top fifth. */
function pageImage(color: Rgb): Buffer {
  return pngFromPixels(275, 425, (_x, y) => (y < 85 ? BLACK : color));
}

type CellSample = { middle: Rgb; top: Rgb; bottom: Rgb };

/**
 * Reads the middle, top and bottom of each of the eight cells of a sheet drawn on a canvas.
 * `source` is the id of a canvas on the page, or an image to decode (a data URL).
 */
function sampleSheet(
  page: Page,
  source: { canvasId: string } | { dataUrl: string }
): Promise<CellSample[]> {
  return page.evaluate(async (src) => {
    let canvas: HTMLCanvasElement;
    if ('canvasId' in src) {
      canvas = document.getElementById(src.canvasId) as HTMLCanvasElement;
    } else {
      const image = new Image();
      image.src = src.dataUrl;
      await image.decode();
      canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
    }
    const context = canvas.getContext('2d')!;
    const cellW = canvas.width / 4;
    const cellH = canvas.height / 2;
    const at = (x: number, y: number) => {
      const d = context.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return [d[0], d[1], d[2]] as [number, number, number];
    };
    return Array.from({ length: 8 }, (_, i) => {
      const x = (i % 4) * cellW + cellW / 2;
      const y = Math.floor(i / 4) * cellH;
      return {
        middle: at(x, y + cellH * 0.5),
        top: at(x, y + cellH * 0.05),
        bottom: at(x, y + cellH * 0.95),
      };
    });
  }, source);
}

function expectImposed(cells: CellSample[], where: string): void {
  expect(cells).toHaveLength(8);
  SHEET.forEach(({ page, upsideDown }, i) => {
    const cell = cells[i]!;
    const color = PAGE_COLORS[page];
    const label = `${where} cell ${i + 1} (${page})`;
    expect(
      rgbDistance(cell.middle, color),
      `${label} middle ${cell.middle}`
    ).toBeLessThan(60);
    // The black band sits at the page's top, which is the cell's bottom when the page is upside down.
    const [bandEnd, otherEnd] = upsideDown
      ? [cell.bottom, cell.top]
      : [cell.top, cell.bottom];
    expect(
      rgbDistance(bandEnd, BLACK),
      `${label} band end ${bandEnd}`
    ).toBeLessThan(60);
    expect(
      rgbDistance(otherEnd, color),
      `${label} far end ${otherEnd}`
    ).toBeLessThan(60);
    expect(
      rgbDistance(cell.middle, WHITE),
      `${label} is filled`
    ).toBeGreaterThan(60);
  });
}

test('a minizine imposes its eight pages on the print sheet and the PNG', async ({
  page,
}) => {
  await page.goto('/zines/');
  await expect(
    page.getByText(/Click or drag images to upload/i).first()
  ).toBeVisible();

  // Picked in shuffled order: placement must come from the names, not the pick order.
  const names: PageName[] = [
    'page3',
    'back',
    'page1',
    'front',
    'page6',
    'page4',
    'page2',
    'page5',
  ];
  await page
    .locator('input[type="file"][multiple]')
    .first()
    .setInputFiles(
      names.map((name) => ({
        name: `${name}.png`,
        mimeType: 'image/png',
        buffer: pageImage(PAGE_COLORS[name]),
      }))
    );

  const download = page.getByRole('button', { name: /Download PNG/ });
  await expect(download).toBeEnabled({ timeout: 10_000 });

  // What the user checks before printing: the Print view.
  await page.getByRole('button', { name: /Print/ }).first().click();
  await expect(page.locator('#printSheetCanvas')).toBeVisible();
  await expect(page.getByText('Rendering preview…')).toBeHidden({
    timeout: 10_000,
  });
  expectImposed(
    await sampleSheet(page, { canvasId: 'printSheetCanvas' }),
    'preview'
  );

  // What they print: the downloaded file, rendered by separate code at export resolution.
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    download.click(),
  ]);
  const bytes = await file.createReadStream().then(async (stream) => {
    const parts: Buffer[] = [];
    for await (const part of stream) parts.push(part as Buffer);
    return Buffer.concat(parts);
  });
  const mime = file.suggestedFilename().endsWith('.png')
    ? 'image/png'
    : 'image/jpeg';
  expectImposed(
    await sampleSheet(page, {
      dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    }),
    'export'
  );
});
