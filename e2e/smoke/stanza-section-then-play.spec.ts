import { expect, test, type Page } from '../labsTest';
import { routeFakeYouTube } from '../helpers/fakeYouTubePlayer';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/** The Verse, as seeded. */
const VERSE_START_SEC = 2;
/** Long enough that the 2 s Verse sits under the transport buttons, short enough to click. */
const SONG_SEC = 30;

const verse = (page: Page) =>
  page.locator('button[aria-label^="Section Verse"]').first();
const playButton = (page: Page) => page.locator('button.stanza-play-btn');
const card = (page: Page) => page.locator('.stanza-section-hover-card');
const player = (page: Page) =>
  page.evaluate(() => {
    const m = window.__fakeYouTubeMedia!;
    return { time: m.currentTime, paused: m.paused };
  });

async function openSong(page: Page): Promise<void> {
  await routeFakeYouTube(page, SONG_SEC);
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.goto('/stanza/');
  await page.waitForFunction(() => '__stanzaE2e' in window);
  await page.evaluate(() =>
    (
      window as unknown as {
        __stanzaE2e: { seedSongWithYoutubeBeats: () => Promise<string> };
      }
    ).__stanzaE2e.seedSongWithYoutubeBeats()
  );
  await clickStanzaLibraryCard(page, STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE);
  await page.waitForFunction(() => window.__fakeYouTubeMedia != null);
  await expect(playButton(page)).toBeEnabled();
}

async function centerOf(_page: Page, target: ReturnType<typeof playButton>) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe('Choosing a Stanza section, then Play', () => {
  test('the section card covers no transport button', async ({ page }) => {
    await openSong(page);
    await verse(page).hover();
    await expect(card(page)).toBeVisible();
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll('.stanza-playback-toolbar button')]
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return document
            .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            ?.closest('.stanza-section-hover-card');
        })
        .map((b) => b.getAttribute('aria-label') ?? b.textContent)
    );
    expect(covered).toEqual([]);

    // Still reachable: the card stays while the mouse crosses the toolbar to it.
    const to = await centerOf(page, card(page));
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.waitForTimeout(800);
    await expect(card(page)).toBeVisible();
  });

  test('a press on Play after choosing a section plays it', async ({
    page,
  }) => {
    await openSong(page);
    await playButton(page).click();
    await page.waitForFunction(
      () => window.__fakeYouTubeMedia!.currentTime > 0.3
    );
    await playButton(page).click();
    await page.waitForFunction(() => window.__fakeYouTubeMedia!.paused);
    await verse(page).click();
    // By hand: a locator click would wait for the card to get out of the way.
    const at = await centerOf(page, playButton(page));
    await page.mouse.move(at.x, at.y, { steps: 10 });
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(
      (from) => {
        const m = window.__fakeYouTubeMedia!;
        return !m.paused && !m.seeking && m.currentTime >= from;
      },
      VERSE_START_SEC,
      // Shorter than the wait for the song to reach the Verse from where it was paused.
      { timeout: 1_200 }
    );
  });

  test('a section click on a song that has not played yet waits for Play', async ({
    page,
  }) => {
    await openSong(page);
    await verse(page).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(700);
    expect((await player(page)).paused, 'still waiting').toBe(true);
    await expect(playButton(page)).toHaveAccessibleName('Play');
    await expect(page.locator('.stanza-playback-time')).toContainText('0:02');

    await playButton(page).click();
    await page.waitForFunction(() => {
      const m = window.__fakeYouTubeMedia!;
      return !m.paused && !m.seeking;
    });
    const { time } = await player(page);
    expect(time).toBeGreaterThanOrEqual(VERSE_START_SEC);
  });

  test('Play inside the video starts at the chosen section', async ({
    page,
  }) => {
    await openSong(page);
    await verse(page).click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await page.waitForFunction(
      (from) => {
        const m = window.__fakeYouTubeMedia!;
        return !m.paused && !m.seeking && m.currentTime >= from;
      },
      VERSE_START_SEC,
      // Shorter than the wait for the song to reach the Verse from 0:00.
      { timeout: 1_500 }
    );
  });
});
