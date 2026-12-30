/**
 * The listen beta on a YouTube song: "Does the click line up?", its fixes, and a refused share.
 * The listening itself takes 30 s of real music, so unit tests cover its judgment instead.
 */
import { expect, test, type Page } from '../labsTest';
import { routeFakeYouTube } from '../helpers/fakeYouTubePlayer';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

const FULL = 100;
const CHECKING = 30;

const volume = (page: Page) =>
  page.evaluate(() => window.__fakeYouTubeMedia!.volume);
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

/** Open the seeded song with this whole-song tempo, or none. */
async function openSong(page: Page, tempo: object | undefined): Promise<void> {
  await routeFakeYouTube(page, 120);
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.goto('/stanza/');
  await page.waitForFunction(() => window.__stanzaE2e != null);
  await page.evaluate(async (metronomeSongCalibration) => {
    const id = await window.__stanzaE2e!.seedSongWithYoutubeBeats();
    const db = await new Promise<IDBDatabase>((done) => {
      const open = indexedDB.open('stanza-practice');
      open.onsuccess = () => done(open.result);
    });
    const songs = db.transaction('songs', 'readwrite').objectStore('songs');
    await new Promise<void>((done) => {
      const got = songs.get(id);
      got.onsuccess = () => {
        songs.put({
          ...got.result,
          markers: [],
          // Drums keep the ordinary controls up, in place of the listen panel.
          drumsEnabled: false,
          metronomeBySegmentId: undefined,
          metronomeTimingScope: 'song',
          metronomeEnabled: metronomeSongCalibration != null,
          metronomeSongCalibration,
        }).onsuccess = () => done();
      };
    });
    db.close();
  }, tempo);
  await page.reload();
  await clickStanzaLibraryCard(page, STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE);
  await page.waitForFunction(() => window.__fakeYouTubeMedia != null);
}

const LISTENED = {
  bpm: 120,
  firstBeatOffsetSec: 0.25,
  anchorMediaTime: 0.25,
  source: 'analysis',
  beatOneUnset: true,
};

const paused = (page: Page) =>
  page.evaluate(() => window.__fakeYouTubeMedia!.paused);

/** Where the button is on the page, on every frame from now on. */
const watchCheckButton = (page: Page) =>
  page.evaluate(() => {
    const spots = new Set<number>();
    Object.assign(window, { checkButtonSpots: spots });
    const look = () => {
      const found = [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Check the click'
      );
      if (found)
        spots.add(Math.round(found.getBoundingClientRect().y + scrollY));
      requestAnimationFrame(look);
    };
    look();
  });
const checkButtonSpots = (page: Page) =>
  page.evaluate(() => [
    ...(window as unknown as { checkButtonSpots: Set<number> })
      .checkButtonSpots,
  ]);

test.describe('Stanza on a slow connection', () => {
  /** Opens the song and stops where YouTube is still loading its player. */
  async function openWhileLoading(page: Page): Promise<void> {
    await openSong(page, LISTENED);
    await page.addInitScript(() => {
      window.__fakeYouTubeHoldReady = true;
    });
    await page.reload();
    await page.waitForFunction(() => window.__fakeYouTubeBecomeReady != null);
  }
  const becomeReady = (page: Page) =>
    page.evaluate(() => window.__fakeYouTubeBecomeReady!());

  test('Check the click appears once, where it stays', async ({ page }) => {
    await openWhileLoading(page);
    await expect(page.locator('.stanza-rail-section--tempo')).toBeVisible();
    await watchCheckButton(page);
    await becomeReady(page);
    await button(page, 'Check the click').click();
    await expect.poll(() => volume(page)).toBe(CHECKING);
    // It used to show while loading, then drop 166px when the player gave the song's length: a
    // press already on its way hit something else.
    expect(await checkButtonSpots(page)).toHaveLength(1);
  });

  test('Space pressed while the video loads plays it once it can', async ({
    page,
  }) => {
    await openWhileLoading(page);
    await expect(page.locator('.stanza-rail-section--tempo')).toBeVisible();
    await page.keyboard.press('Space');
    expect(await paused(page)).toBe(true);
    await becomeReady(page);
    await expect.poll(() => paused(page)).toBe(false);
  });
});

test.describe('Stanza listen beta', () => {
  test('checking the click lowers the video, fixes it, and gives the video back', async ({
    page,
  }) => {
    await openSong(page, LISTENED);
    await button(page, 'Check the click').click();
    await expect.poll(() => volume(page)).toBe(CHECKING);
    await button(page, 'Not quite').click();
    await button(page, 'Too few clicks').click();
    await expect(page.locator('.stanza-beat-check__note')).toContainText(
      '240.0 BPM. Twice as many clicks.'
    );
    await button(page, 'It lines up').click();
    await expect.poll(() => volume(page)).toBe(FULL);
    // Nobody has said which beat is 1 yet, so that comes next.
    await expect(button(page, 'Beat 1 here')).toBeFocused();
  });

  test('turning the metronome off mid-check gives the video back, and the check stays shut', async ({
    page,
  }) => {
    await openSong(page, LISTENED);
    await button(page, 'Check the click').click();
    await expect.poll(() => volume(page)).toBe(CHECKING);
    const metronome = page.getByRole('button', { name: /metronome/i }).first();
    await metronome.click();
    await expect.poll(() => volume(page)).toBe(FULL);
    await metronome.click();
    await expect(button(page, 'Check the click')).toBeVisible();
    await expect(page.locator('.stanza-beat-check')).toHaveCount(0);
  });

  test('refusing to share the tab explains why, and keeps tap tempo at hand', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = () =>
        Promise.reject(new DOMException('No', 'NotAllowedError'));
      // A phone profile has no tab sharing; this is about the computer flow.
      Object.defineProperty(navigator, 'userAgentData', {
        value: { mobile: false, brands: [{ brand: 'Chromium', version: '1' }] },
      });
    });
    await openSong(page, undefined);
    await button(page, 'Listen for tempo').click();
    await expect(page.getByRole('alert')).toContainText(
      'Stanza needs the tab shared to hear the song.'
    );
    await expect(button(page, 'Tap it')).toBeVisible();
  });

  test('tapping instead opens the tap dialog once, not again after a check', async ({
    page,
  }) => {
    await openSong(page, LISTENED);
    await button(page, 'Check the click').click();
    await button(page, 'Not quite').click();
    await button(page, 'None of these? Tap it').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await button(page, 'Check the click').click();
    await button(page, 'Close click check').click();
    await expect(button(page, 'Check the click')).toBeVisible();
    await expect.poll(() => volume(page)).toBe(FULL);
    await expect(dialog).toHaveCount(0);
  });

  test('a scroll that starts on "Beat 1 here" saves nothing', async ({
    page,
  }) => {
    await openSong(page, LISTENED);
    const here = button(page, 'Beat 1 here');
    await here.dispatchEvent('pointerdown', { button: 0 });
    await here.dispatchEvent('pointercancel');
    await page.waitForTimeout(400);
    await expect(page.locator('.stanza-beat-one-prompt')).toBeVisible();
    await here.click();
    await expect(page.locator('.stanza-beat-one-prompt')).toHaveCount(0);
  });

  test('quick fixes add up, and undo past them closes nothing it should not', async ({
    page,
  }) => {
    await openSong(page, LISTENED);
    await button(page, 'Check the click').click();
    await button(page, 'Not quite').click();
    await page.evaluate(() => {
      const early = [...document.querySelectorAll('button')].find(
        (b) => b.textContent === 'Click is early'
      )!;
      early.click();
      early.click();
    });
    await expect
      .poll(() =>
        page
          .getByRole('slider', { name: 'Click position' })
          .getAttribute('aria-valuenow')
      )
      .toBe('290');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.locator('.stanza-beat-check')).toBeVisible();
  });
});
