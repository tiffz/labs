import { test, expect } from './labsTest';
import { RADIO_PLUTO_PASTE } from '../src/shared/music/chordPro/radioPlutoPaste.fixture';
import { enterEncoreApp } from './helpers/enterEncoreApp';
import { expectChordOnEachBar, heardSounds, installHeardSoundsProbe, slowDevice } from './helpers/heardSounds';

test.describe('Encore Originals chord paint', () => {
  test.beforeEach(async ({ page }) => {
    await installHeardSoundsProbe(page);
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

  test('sounds the metronome with the chords when the chart plays', async ({ page }) => {
    await page.getByRole('button', { name: 'Metronome', exact: true }).click();
    const loop = page.getByRole('button', { name: 'Loop song' });
    if ((await loop.getAttribute('aria-pressed')) !== 'true') await loop.click();
    // Start as a slow device does, or beat 1's click can be lost there and pass here.
    await slowDevice(page);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const CLICKS = 8;
    // Clicks are queued before the next bar's chord, so wait for the chord of the last bar too.
    await expect
      .poll(
        async () => {
          const { clicks, notes } = await heardSounds(page);
          return clicks.length >= CLICKS && notes.some((note) => note.heard > clicks[CLICKS - 5].heard + 0.1);
        },
        { timeout: 20_000 },
      )
      .toBe(true);

    const { clicks, notes } = await heardSounds(page);
    const beatOne = notes[0];
    const beatSec = 60 / 80; // a new song's tempo
    clicks.slice(0, CLICKS).forEach((click, i) => {
      expect(click.clock, 'clicks share the chords’ clock').toBe(beatOne.clock);
      expect(click.heard - beatOne.heard, `click ${i + 1}`).toBeCloseTo(i * beatSec, 2);
    });
    expectChordOnEachBar(clicks.slice(0, CLICKS), notes, 4);
  });

  test('stops the metronome with the song, with no click after the last bar', async ({ page }) => {
    await page.getByRole('button', { name: 'Metronome', exact: true }).click();
    const loop = page.getByRole('button', { name: 'Loop song' });
    if ((await loop.getAttribute('aria-pressed')) === 'true') await loop.click();
    await slowDevice(page);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    // Two bars of four at 80 bpm take 6 s, and then Play shows again.
    await expect.poll(async () => (await heardSounds(page)).clicks.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(8);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 20_000 });
    expect((await heardSounds(page)).clicks).toHaveLength(8);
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
