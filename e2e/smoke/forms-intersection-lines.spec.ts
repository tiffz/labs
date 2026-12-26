import { test, expect, type Page } from '../labsTest';

// An intersection curve lies on the surface of two forms, so every pixel it paints sits over a
// form, never over the bare background. When three-bvh-csg 0.0.18 moved its output into brush
// A's local space (#67), the curves floated off into empty space and nothing failed. The unit
// test pins the geometry; this pins what reaches the screen.

const BACKGROUND = [250, 250, 250]; // #fafafa, the canvas background in FormsThreeScene

/** Seeded Math.random so the scene is the same on every run. */
function seedRandom(seed: number) {
  let s = seed >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Box = { x: number; y: number; width: number; height: number };

/** Where the canvas is now. Reads the same way each time, so two boxes compare exactly. */
function canvasBox(page: Page): Promise<Box> {
  return page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('canvas')!.getBoundingClientRect();
    return { x, y, width, height };
  });
}

/**
 * The canvas box once layout has held still for half a second. Under load the page can still
 * be settling when the scene first paints, and a canvas that moved between the two shots made
 * them different sizes: a flake in a full-smoke push at load 12-18.
 *
 * Watches from inside the page, by the clock. It used to ask for five unchanged looks from the test,
 * and on a slow CI runner one look took 2 s, so a canvas that never moved ran out of 15 s
 * (docs/ci-failures/forms-stillness-counted-looks.json).
 */
async function settledCanvasBox(page: Page): Promise<Box> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(
    (stillMs) => {
      const w = window as Window & { __canvasStill?: { box: string; since: number } };
      const { x, y, width, height } = document.querySelector('canvas')!.getBoundingClientRect();
      const box = [x, y, width, height].join();
      if (w.__canvasStill?.box !== box) w.__canvasStill = { box, since: performance.now() };
      return performance.now() - w.__canvasStill.since >= stillMs;
    },
    500,
    { polling: 50, timeout: 15_000 }
  );
  return canvasBox(page);
}

async function canvasPng(page: Page, box: Box): Promise<string> {
  // Two frames apart, so the toggle has painted.
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  );
  // The view toggle and help text sit over the canvas, and the toggle changes colour when
  // clicked. Mask both, identically in each shot, so only the 3D scene can differ.
  const overlays = [page.locator('.view-controls-overlay'), page.locator('.help-text')];
  return (await page.screenshot({ clip: box, mask: overlays })).toString('base64');
}

/** Counts, in the page, the pixels the lines change and how many of those sit over bare background. */
function countLinePixels(page: Page, withLines: string, without: string) {
  return page.evaluate(
    async ({ withLines, without, background }) => {
      const decode = async (data: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const a = await decode(withLines);
      const b = await decode(without);
      let linePixels = 0;
      let overBackground = 0;
      for (let i = 0; i < a.length; i += 4) {
        const delta =
          Math.abs(a[i] - b[i]) +
          Math.abs(a[i + 1] - b[i + 1]) +
          Math.abs(a[i + 2] - b[i + 2]);
        if (delta < 60) continue;
        linePixels++;
        const underneath =
          Math.abs(b[i] - background[0]) +
          Math.abs(b[i + 1] - background[1]) +
          Math.abs(b[i + 2] - background[2]);
        if (underneath < 6) overBackground++;
      }
      return { linePixels, overBackground, sameSize: a.length === b.length };
    },
    { withLines, without, background: BACKGROUND }
  );
}

test('a canvas that holds still is seen to, on a page too busy to answer quickly', async ({
  page,
}) => {
  await page.setContent('<canvas></canvas>');
  // CI draws the scene in software, so each frame holds the page up and every look waits its turn.
  await page.evaluate(() => {
    const drawSlowly = () => {
      const start = performance.now();
      while (performance.now() - start < 1_000);
      requestAnimationFrame(drawSlowly);
    };
    requestAnimationFrame(drawSlowly);
  });
  expect((await settledCanvasBox(page)).width).toBeGreaterThan(0);
});

// Measured over seeds 1-12 on CI's software renderer (LABS_E2E_SOFTWARE_GL=1): correct output
// puts at most 1 line pixel over background. The pre-#321 code puts 148-394 there (13-50%) on
// these four; in the others the misplaced lines happened to land on some form or off-screen.
// Keep seeds that make the bug visible.
for (const seed of [1, 2, 5, 8]) {
  test(`intersection lines sit on the forms (seed ${seed})`, async ({
    page,
  }) => {
    await page.addInitScript(seedRandom, seed);
    await page.goto('/forms/');
    await expect(page.locator('canvas')).toBeVisible({ timeout: 10_000 });
    const hide = page.getByTitle('Hide intersections');
    await expect(hide).toBeVisible();

    const box = await settledCanvasBox(page);
    const withLines = await canvasPng(page, box);
    await hide.click();
    await expect(page.getByTitle('Show intersections')).toBeVisible();
    // Same region, same scale: a resize here would make every pixel a "line" pixel.
    expect(await canvasBox(page), 'canvas moved between shots').toEqual(box);
    const { linePixels, overBackground, sameSize } = await countLinePixels(
      page,
      withLines,
      await canvasPng(page, box)
    );
    expect(sameSize).toBe(true);

    // Lines are drawn at all, and (antialiasing at a silhouette aside) only over forms.
    expect(linePixels).toBeGreaterThan(100);
    expect(overBackground / linePixels).toBeLessThan(0.01);
  });
}
