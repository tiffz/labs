import { test, expect, type Page } from '../labsTest';
import {
  GESTURE_E2E_COVER_IDS,
  GESTURE_E2E_PACK_ID,
  prepareGestureE2ePage,
} from '../helpers/gesturePreviewFixtures';
import { solidPng } from '../helpers/syntheticImages';

// CUJ-001 ends in "the room shows the first photo" and CUJ-004 in a logged session. The only
// spec that entered the room was the heap soak, which PR CI skips and which only asked that an
// <img> be visible. Here every seeded photo is served at its own pixel size, so the decoded image
// proves which photo the user is looking at, and the drawn count proves the session was saved.

/** Seeded file id -> the size its stub image is served at. Seeded names are photo-1.jpg..photo-4.jpg. */
const PHOTO_SIZES = new Map<string, [number, number]>(
  GESTURE_E2E_COVER_IDS.map((id, i) => [id, [40 + i * 7, 30 + i * 5]])
);
const nameToId = new Map<string, string>(
  GESTURE_E2E_COVER_IDS.map((id, i) => [`photo-${i + 1}.jpg`, id])
);

async function servePhotos(page: Page): Promise<void> {
  await page.route('https://drive.google.com/thumbnail*', async (route) => {
    const id = new URL(route.request().url()).searchParams.get('id') ?? '';
    const [width, height] = PHOTO_SIZES.get(id) ?? [5, 5];
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: solidPng(width, height, [120, 110, 100]),
    });
  });
}

type ShownPhoto = { name: string; src: string; width: number; height: number };

/**
 * The photo on screen once it has decoded and replaced `previousSrc`. The name updates a render
 * before the image does (the hook swaps `src` in an effect), so read both only after the image moves.
 */
async function shownPhoto(
  page: Page,
  previousSrc: string | null
): Promise<ShownPhoto> {
  const image = page.locator('img.gesture-zen-image:not(.is-loading)');
  await expect(image).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() =>
      image.evaluate(
        (el: HTMLImageElement, previous) =>
          el.complete && el.naturalWidth > 0 && el.currentSrc !== previous,
        previousSrc
      )
    )
    .toBe(true);
  return image.evaluate((el: HTMLImageElement) => ({
    name: el.alt,
    src: el.currentSrc,
    width: el.naturalWidth,
    height: el.naturalHeight,
  }));
}

test('the room shows each photo once and saves the ones drawn', async ({
  page,
}) => {
  await prepareGestureE2ePage(page);
  await servePhotos(page);
  await page.goto('/gesture/?e2eSeed=1');

  const pack = page.locator(
    `[data-pack-id="${GESTURE_E2E_PACK_ID}"].gesture-collection-card--selectable`
  );
  await expect(
    pack.locator('.gesture-collection-card-preview-toggle')
  ).toHaveAttribute('aria-pressed', 'true', {
    timeout: 15_000,
  });
  await page.getByRole('radio', { name: 'Endless session' }).check();
  await page.getByRole('button', { name: 'Enter the room' }).click();

  // Skip two, draw two, ending on a drawing: the last photo's count used to miss the debrief.
  const seen: string[] = [];
  let previousSrc: string | null = null;
  for (const action of ['skip', 'done', 'skip', 'done'] as const) {
    const photo = await shownPhoto(page, previousSrc);
    previousSrc = photo.src;
    expect(seen, `${photo.name} shown twice`).not.toContain(photo.name);
    const id = nameToId.get(photo.name);
    expect(id, `${photo.name} is a seeded photo`).toBeDefined();
    expect(
      [photo.width, photo.height],
      `${photo.name} shows its own image`
    ).toEqual(PHOTO_SIZES.get(id!));
    seen.push(photo.name);
    await page
      .getByRole('button', {
        name:
          action === 'done'
            ? 'Mark drawing complete and go to next photo'
            : 'Skip to next photo',
      })
      .click();
  }

  await expect(
    page.getByRole('heading', { name: 'Session complete' })
  ).toBeVisible();
  const stat = (label: string) =>
    page
      .locator('.gesture-stat', { hasText: label })
      .locator('.gesture-stat-value');
  await expect(stat('Photos completed')).toHaveText('2');
  await expect(stat('Skipped')).toHaveText('2');

  // Drawn photos are logged on the device; skipped ones are not.
  await page.reload();
  await expect(pack.getByLabel('2 of 4 drawn')).toBeVisible({
    timeout: 15_000,
  });
});
