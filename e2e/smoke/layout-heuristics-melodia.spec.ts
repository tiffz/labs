import { test, expect } from '../labsTest';
import { LESSONS } from '../../src/melodia/curriculum/lessons';

// Two faults this page has shipped: a staff 90px wider than the phone, and a tune moved to another
// key without its sharps, so the page showed C where the piano played C sharp.
test('390px phone: every bar fits, in the key that sounds', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('melodia:range:v2', '{"low":56,"high":67}');
    localStorage.setItem('melodia:tune:v2', 'steps-5-1');
  });
  await page.goto('/melodia/');
  const staff = page.locator('svg.melodia-staff-svg');
  await expect(staff).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Do is B flat')).toBeVisible();
  // 4 bars take 2 lines here, and each line opens with the clef and B flat's 2 flats.
  await expect(staff.locator('.vf-stave')).toHaveCount(4);
  await expect(staff.locator('.vf-keysignature text')).toHaveCount(4);
  await expect(staff.locator('.vf-stavenote')).toHaveCount(11);
  const box = (await staff.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const width of [320, 390]) {
  test(`${width}px: no 2 syllables touch, in any tune`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}'));
    for (const tune of LESSONS.flatMap((lesson) => lesson.tunes)) {
      await page.addInitScript((id) => localStorage.setItem('melodia:tune:v2', id), tune.id);
      await page.goto('/melodia/');
      await page.getByLabel('Show syllables').check();
      const words = page.locator('.melodia-syllable');
      await expect(words).toHaveCount(tune.notes.length, { timeout: 30_000 });
      const touching = await words.evaluateAll((all) => {
        const boxes = all.map((word) => word.getBoundingClientRect());
        return boxes.filter((a, i) => {
          const b = boxes[i + 1];
          return b && Math.abs(a.top - b.top) < 5 && a.right > b.left;
        }).length;
      });
      expect(touching, tune.id).toBe(0);
    }
  });
}

test('a phone held sideways shows the notes while the tune runs', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript(() => localStorage.setItem('melodia:range:v2', '{"low":55,"high":67}'));
  await page.goto('/melodia/');
  await page.getByRole('button', { name: 'Tap', exact: true }).click();
  await page.getByRole('button', { name: 'Start tapping' }).click();
  await page.locator('.melodia-now').waitFor();
  await expect(page.locator('svg.melodia-staff-svg')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.melodia-tap-pad')).toBeInViewport({ ratio: 0.9 });
});
