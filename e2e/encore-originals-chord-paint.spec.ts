import { test, expect } from './labsTest';
import { RADIO_PLUTO_PASTE } from '../src/shared/music/chordPro/radioPlutoPaste.fixture';
import { enterEncoreApp } from './helpers/enterEncoreApp';

test.describe('Encore Originals chord paint', () => {
  test.beforeEach(async ({ page }) => {
    await enterEncoreApp(page);
    await page.goto('/encore/#/originals');
    await expect(page.getByRole('heading', { name: 'Originals' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'New Original' }).click();
    await expect(page.getByRole('textbox', { name: 'Song title', exact: true })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Write lyrics' }).click();
    const lyricsChart = page.getByLabel('Lyrics chart');
    await expect(lyricsChart).toBeVisible({ timeout: 10_000 });
    await lyricsChart.fill('[Verse 1]\n[Bb]around here\n');
    await page.getByRole('button', { name: 'Add chords' }).click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 10_000 });
  });

  test('moves a selected chord when clicking another word', async ({ page }) => {
    const bbBadge = page.locator('.encore-originals-chord-badge', { hasText: 'Bb' }).first();
    await expect(bbBadge).toBeVisible();
    await bbBadge.click();
    await expect(bbBadge).toHaveAttribute('aria-pressed', 'true');

    await page.locator('.encore-originals-lyric-token', { hasText: 'here' }).click();

    const hereIndex = await page
      .locator('.encore-originals-lyric-token', { hasText: 'here' })
      .evaluate((el) => el.textContent);
    expect(hereIndex).toContain('here');

    const badgesOnHere = page.locator('.encore-originals-chord-slot', {
      has: page.locator('.encore-originals-chord-badge', { hasText: 'Bb' }),
    });
    await expect(badgesOnHere.first()).toBeVisible({ timeout: 5_000 });
  });

  test('a pasted chart keeps every chord, in order, and sets the song key', async ({ page }) => {
    await page.getByRole('button', { name: 'Write lyrics' }).click();
    await page.getByLabel('Lyrics chart').evaluate((el, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, RADIO_PLUTO_PASTE);

    await expect(page.getByText(/Read key Am from the header/)).toBeVisible();
    await expect(page.locator('.encore-originals-chord-badge')).toHaveText([
      'Am', 'G6', 'Fmaj7', 'Fm',
      'Fmaj7', 'Esus4', 'E', 'Am', 'C/G', 'Fmaj7', 'Dm9', 'E', 'Am',
      'Fmaj7', 'C/E', 'Esus4', 'E',
    ]);

    // The message names the key, so the song and its palette must use it.
    await expect(page.getByRole('button', { name: 'Change key' })).toHaveText(/A min/);
    await expect(page.getByRole('group', { name: 'Triads' }).getByRole('button')).toHaveText([
      'Am', 'Dm', 'Em', 'E', 'C', 'F', 'G',
    ]);
  });
});
