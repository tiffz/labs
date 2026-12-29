import type { Locator } from '@playwright/test';
import { expect } from '@playwright/test';

/** The screens a phone's bar is checked at, with its budget from docs/RESPONSIVE_DESIGN.md. */
export const PHONE_BARS = [
  { width: 360, height: 640, rows: 2, tallest: 120 },
  { width: 390, height: 844, rows: 2, tallest: 120 },
  { width: 750, height: 342, rows: 1, tallest: 64 },
] as const;

const MOST_TAP_TARGETS = 9;

/** Fits from side to side. The page follows a playing song, so its card may be scrolled away. */
export async function expectFitsAcross(control: Locator) {
  await expect(control).toBeVisible();
  const [left, right, screen] = await control.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [box.left, box.right, document.documentElement.clientWidth];
  });
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(screen);
}

/**
 * The same, for a popover. It grows open from three quarters of its size, so measured on the way it
 * looks narrower than it is. Wait until it is drawn at the width it is laid out at. Not for a
 * message that fades: it can be gone before the wait ends.
 */
export async function expectPanelFitsAcross(panel: Locator) {
  await expect(panel).toBeVisible();
  await expect
    .poll(() =>
      panel.evaluate(
        (el: HTMLElement) =>
          el.getBoundingClientRect().width / el.offsetWidth
      )
    )
    .toBeCloseTo(1, 2);
  await expectFitsAcross(panel);
}

/** Every picker in a strip opens the same way: as wide as the strip, just under it. */
export async function expectUnderStrip(picker: Locator, strip: Locator) {
  await expect(picker).toBeVisible();
  await expect
    .poll(async () => {
      const [p, s] = [(await picker.boundingBox())!, (await strip.boundingBox())!];
      return [p.x - s.x, p.width - s.width, p.y - (s.y + s.height)].map(Math.round);
    })
    .toEqual([0, 0, 4]);
}

/** The bar that stays on screen: how tall, how many rows, and nothing on top of anything else. */
export async function expectBarInBudget(
  bar: Locator,
  { rows, tallest }: { rows: number; tallest: number }
) {
  const found = await bar.evaluate((el) => {
    const controls = [
      ...el.querySelectorAll('button, select, input, [role="button"]'),
    ]
      .filter((control) => control.checkVisibility())
      .map((control) => ({
        name: control.getAttribute('aria-label') || control.textContent || '',
        box: control.getBoundingClientRect(),
      }));
    const overlaps = controls.flatMap((a, i) =>
      controls
        .slice(i + 1)
        .filter(
          (b) =>
            Math.min(a.box.right, b.box.right) -
              Math.max(a.box.left, b.box.left) >
              1 &&
            Math.min(a.box.bottom, b.box.bottom) -
              Math.max(a.box.top, b.box.top) >
              1
        )
        .map((b) => `${a.name} / ${b.name}`)
    );
    const screen = document.documentElement.clientWidth;
    return {
      height: el.getBoundingClientRect().height,
      rows: new Set(
        controls.map(({ box }) => Math.round((box.top + box.height / 2) / 8))
      ).size,
      controls: controls.length,
      overlaps,
      cutOff: controls
        .filter(({ box }) => box.left < 0 || box.right > screen)
        .map(({ name }) => name),
      // Tempo, key and meter: a line between each pair, and no value cut short.
      undivided: [...el.querySelectorAll('.music-value-strip > * + *')].filter(
        (cell) => parseFloat(getComputedStyle(cell).borderLeftWidth) < 1
      ).length,
      cutValues: [...el.querySelectorAll('.music-value-cell__value')]
        .filter((value) => {
          const cell = value.closest('.music-value-cell')!;
          const arrow = cell.querySelector('.labs-disclosure-chevron');
          const text = document.createRange();
          text.selectNodeContents(value);
          const unit = value.querySelector('.music-value-cell__unit');
          return (
            (unit && unit.scrollWidth > unit.clientWidth) ||
            text.getBoundingClientRect().right >
            (arrow ?? cell).getBoundingClientRect().right -
              (arrow ? arrow.getBoundingClientRect().width : 0)
          );
        })
        .map((value) => value.textContent),
    };
  });
  expect(found).toMatchObject({
    rows,
    overlaps: [],
    cutOff: [],
    undivided: 0,
    cutValues: [],
  });
  expect(found.height).toBeLessThanOrEqual(tallest);
  expect(found.controls).toBeLessThanOrEqual(MOST_TAP_TARGETS);
}
