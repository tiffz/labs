import { test, expect, type Page } from '../labsTest';
import { clickStanzaLibraryCard, expectStanzaLibraryChrome } from '../helpers/stanzaLibrary';
import { STANZA_E2E_SOAK_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * The drum-practice journey the musician panel kept tripping over (2026-12-16): open a YouTube
 * link, click Play, then drive the page from the keyboard or a foot pedal.
 *
 * YouTube is blocked here so the spec runs offline. What it asserts does not need the video:
 * the viewer opens, and keys reach the transport.
 */

async function seedSoakSong(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.route(/youtube\.com|ytimg\.com|youtube-nocookie\.com/, (route) => route.abort());
  await page.goto('/stanza/');
  await page.waitForFunction(() => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null);
  await page.evaluate(async () => {
    const w = window as Window & { __stanzaE2e?: { seedSongWithSoakPlayback: () => Promise<string> } };
    await w.__stanzaE2e!.seedSongWithSoakPlayback();
  });
}

async function markerCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const req = indexedDB.open('stanza-practice');
    const db: IDBDatabase = await new Promise((r) => {
      req.onsuccess = () => r(req.result);
    });
    const rows: { markers?: unknown[] }[] = await new Promise((r) => {
      const g = db.transaction('songs').objectStore('songs').getAll();
      g.onsuccess = () => r(g.result);
    });
    db.close();
    return rows.reduce((n, x) => n + (x.markers?.length ?? 0), 0);
  });
}

test.describe('Stanza practice journey', () => {
  test('a new YouTube link opens the viewer when the library already has songs', async ({ page }) => {
    await seedSoakSong(page);
    await expectStanzaLibraryChrome(page);
    await expect(page.locator('a.stanza-library-card')).not.toHaveCount(0);

    const field = page.getByLabel('Paste a YouTube link or video ID');
    await field.fill('https://youtu.be/QNJL6nfu__Q');
    await field.press('Enter');

    // Before the fix the row was saved, the selection was cleared a frame later, and the page
    // stayed on the library with `?v=` stripped.
    await expect(page.getByRole('button', { name: 'Back to library' })).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/[?&]v=QNJL6nfu__Q/);
  });

  test('Space plays and pauses, and M splits, after clicking a button', async ({ page }) => {
    await seedSoakSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    const play = page.getByRole('button', { name: 'Play', exact: true });
    await expect(play).toBeVisible({ timeout: 15_000 });

    // Clicking gives the button focus — the state a drummer leaves the page in.
    await play.click();
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    await expect(pause).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(600);

    const before = await markerCount(page);
    await page.keyboard.press('m');
    await expect.poll(() => markerCount(page)).toBe(before + 1);

    await page.keyboard.press('Space');
    await expect(play).toBeVisible();
    await page.keyboard.press('Space');
    await expect(pause).toBeVisible();
    await page.keyboard.press('Space');
    await expect(play).toBeVisible();

    // Space after clicking "Split at playhead" toggles play; it must not split a second time.
    // The seed song is 2.5 s, so park the playhead well clear of the first split and the end.
    await page.evaluate(() => {
      const m = document.querySelector('audio, video') as HTMLMediaElement;
      m.currentTime = 1.7;
    });
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Split at playhead' }).first().click();
    const afterSplit = before + 2;
    await expect.poll(() => markerCount(page)).toBe(afterSplit);
    await page.keyboard.press('Space');
    await expect(pause).toBeVisible();
    await page.waitForTimeout(300);
    expect(await markerCount(page)).toBe(afterSplit);
  });

  test('rapid Beat 1 nudges all land', async ({ page }) => {
    await seedSoakSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toBeVisible({ timeout: 15_000 });
    await lane.focus();
    // Ten presses with no wait: each must build on the last, not on the value the save echoes back.
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowRight');
    await expect(lane).toHaveAttribute('aria-valuenow', '100');
  });
});
