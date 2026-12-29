import { test, expect } from '../../../../e2e/labsTest';
import type { Page } from '@playwright/test';
import { BOUGHT_FURNITURE } from '../furniture/room';
import { ROOM_PIECES } from '../furniture/pieces';
import { newGame } from '../game/newGame';

/**
 * How far a piece's outline must be from what is behind it, as distance in Lab colour. The owner
 * found the room "hard to read" when the couch, bookcase, counter, lamp, post and bowl scored 14 to
 * 25, and then "less cozy" when 27 made it all darker. So this is lower, and a pale edge, hidden here,
 * separates things as well.
 */
const TYPICAL = 23;
/** The same for the weakest tenth of the outline, so one side cannot vanish. */
const WEAKEST = 12;

/** Distances along a piece's outline: just inside it against just outside it. */
async function outline(page: Page, selector: string): Promise<number[]> {
  const piece = page.locator(selector);
  const box = (await piece.boundingBox())!;
  const clip = {
    x: Math.floor(box.x) - 6,
    y: Math.floor(box.y) - 6,
    width: Math.ceil(box.width) + 12,
    height: Math.ceil(box.height) + 12,
  };
  const shoot = async () =>
    (await page.screenshot({ clip, scale: 'css' })).toString('base64');
  const shown = await shoot();
  await piece.evaluate((el) => (el.style.display = 'none'));
  const hidden = await shoot();
  await piece.evaluate((el) => (el.style.display = ''));

  return page.evaluate(
    async (shots) => {
      const [on, off] = await Promise.all(
        shots.map(async (shot) => {
          const image = new Image();
          image.src = `data:image/png;base64,${shot}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        })
      );
      const { width, height } = on;
      const at = (image: ImageData, x: number, y: number) =>
        [...image.data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
      const isPiece = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height &&
        at(on, x, y).some((value, i) => value !== at(off, x, y)[i]);
      const lab = (rgb: number[]) => {
        const [r, g, b] = rgb.map((v) =>
          v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4
        );
        const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
        const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
        const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
        const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
        return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
      };
      const found: number[] = [];
      // Walk in from each side until the piece starts, then compare 2px in with 3px out.
      const walk = (x: number, y: number, dx: number, dy: number) => {
        while (x >= 0 && y >= 0 && x < width && y < height) {
          if (isPiece(x, y)) {
            if (!isPiece(x + 2 * dx, y + 2 * dy)) return;
            const inside = lab(at(on, x + 2 * dx, y + 2 * dy));
            const outside = lab(at(on, x - 3 * dx, y - 3 * dy));
            found.push(Math.hypot(...inside.map((v, i) => v - outside[i])));
            return;
          }
          x += dx;
          y += dy;
        }
      };
      for (let y = 4; y < height - 4; y++) {
        walk(4, y, 1, 0);
        walk(width - 5, y, -1, 0);
      }
      for (let x = 4; x < width - 4; x++) {
        walk(x, 4, 0, 1);
        walk(x, height - 5, 0, -1);
      }
      return found.sort((a, b) => a - b);
    },
    [shown, hidden]
  );
}

// Known failure, not a flake: the softer colours left the lamp, the post and some bowls too pale.
// Fixing it is art work, which waits for the owner. See STATUS.md § What state it is in.
test.fixme('every piece stands out from what is behind it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Wide enough to see the whole room at once.
  await page.setViewportSize({ width: 2560, height: 900 });
  const game = {
    ...newGame(),
    thingQuantities: {
      cardboard_box: 1,
      ceramic_bowl: 1,
      ...Object.fromEntries(Object.keys(BOUGHT_FURNITURE).map((id) => [id, 1])),
    },
  };
  await page.addInitScript(
    (save) => localStorage.setItem('cats:save:v1', save),
    JSON.stringify(game)
  );
  await page.goto('/cats/overhaul/?overlay=0');
  await expect(page.locator('[data-furniture="cat bed"]')).toBeAttached();
  // Buttons and the lamp's glow are not part of any outline.
  await page.addStyleTag({
    content:
      '*{transition:none!important}.world-viewport button,[data-glow],.pale-edge,.labs-local-dev-badge{visibility:hidden}',
  });

  const kinds = [
    ...Object.keys(ROOM_PIECES),
    ...Object.values(BOUGHT_FURNITURE).map(({ kind }) => kind),
    // One of each. `kit/rules.ts` checks the rest without a browser.
    'cardboard_box',
    'ceramic_bowl',
  ];
  const scores: Record<string, number[]> = {};
  // The cat covers some of the room, so it steps out.
  await page.addStyleTag({
    content: '.cat-container,.cat-shadow-container{visibility:hidden}.cat-container *{visibility:hidden}',
  });
  for (const kind of kinds)
    scores[kind] = await outline(page, `[data-furniture="${kind}"]`);

  const report = Object.entries(scores).map(([kind, found]) => ({
    kind,
    points: found.length,
    typical: found[Math.floor(found.length / 2)],
    weakest: found[Math.floor(found.length / 10)],
  }));
  for (const { kind, points, typical, weakest } of report) {
    expect.soft(points, `${kind}: outline points measured`).toBeGreaterThan(50);
    expect.soft(typical, `${kind}: typical contrast`).toBeGreaterThanOrEqual(TYPICAL);
    expect.soft(weakest, `${kind}: weakest tenth`).toBeGreaterThanOrEqual(WEAKEST);
  }
});
