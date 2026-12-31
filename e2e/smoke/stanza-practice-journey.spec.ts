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

/** Park the paused playhead. Splits closer than 0.5 s are refused, so a test picks its spots. */
async function seekTo(page: Page, sec: number): Promise<void> {
  const media = page.locator('audio.stanza-local-audio');
  await media.evaluate((el, t) => {
    (el as HTMLMediaElement).currentTime = t;
  }, sec);
  await expect
    .poll(() => media.evaluate((el) => !(el as HTMLMediaElement).seeking && (el as HTMLMediaElement).currentTime))
    .toBeCloseTo(sec, 2);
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

    // The seed song is 2.5 s. Looping keeps it from ending mid-test on a slow machine.
    await page.getByRole('button', { name: 'Loop whole song' }).click();

    // Clicking gives the button focus — the state a drummer leaves the page in.
    await play.click();
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    await expect(pause).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Space');
    await expect(play).toBeVisible();

    const before = await markerCount(page);
    await seekTo(page, 0.8);
    await page.keyboard.press('m');
    await expect.poll(() => markerCount(page)).toBe(before + 1);
    await expect(page.getByRole('separator', { name: /at 0\.8 seconds/ })).toBeVisible();

    await page.keyboard.press('Space');
    await expect(pause).toBeVisible();
    await page.keyboard.press('Space');
    await expect(play).toBeVisible();

    // Space after clicking "Split at playhead" toggles play; it must not split a second time.
    await seekTo(page, 1.7);
    await page.getByRole('button', { name: 'Split at playhead' }).first().click();
    const afterSplit = before + 2;
    await expect.poll(() => markerCount(page)).toBe(afterSplit);
    await page.keyboard.press('Space');
    await expect(pause).toBeVisible();
    await page.waitForTimeout(300);
    expect(await markerCount(page)).toBe(afterSplit);
  });

  // The page can show a press half a second late. The next press went by what the page showed, so a
  // quick second Space played the song again instead of stopping it.
  for (const presses of [2, 3])
    test(`${presses} quick presses of Space count as ${presses}`, async ({ page }) => {
      await seedSoakSong(page);
      await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Loop whole song' }).click();
      await page.evaluate((times) => {
        for (let i = 0; i < times; i++)
          for (const type of ['keydown', 'keyup'])
            window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', cancelable: true }));
      }, presses);
      await page.waitForTimeout(1000);
      const plays = presses % 2 === 1;
      await expect(page.getByRole('button', { name: plays ? 'Pause' : 'Play', exact: true })).toBeVisible();
      expect(await page.locator('audio.stanza-local-audio').evaluate((el) => (el as HTMLMediaElement).paused)).toBe(!plays);
    });

  // A loop restarts the song a frame after it jumps back: up to 0.46 s on a slow page. Space in that
  // gap used to be undone. Pressing from inside the page hits the gap on any machine.
  for (const { moment, section } of [
    { moment: 'as the song ends', section: false },
    { moment: 'as a section starts over', section: true },
  ])
    test(`Space ${moment} stops a looping song`, async ({ page }) => {
      await seedSoakSong(page);
      await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await expect(play).toBeVisible({ timeout: 15_000 });
      if (section) {
        await seekTo(page, 1.2);
        await page.keyboard.press('m');
        await page.locator('button[aria-label^="Section "]').first().click();
        await page.getByRole('button', { name: 'Loop selection span' }).click();
      } else {
        await page.getByRole('button', { name: 'Loop whole song' }).click();
      }
      const media = page.locator('audio.stanza-local-audio');
      await media.evaluate((node, atEnd) => {
        const audio = node as HTMLMediaElement;
        const pressSpace = () => {
          audio.dataset.pressed = 'yes';
          for (const type of ['keydown', 'keyup'])
            window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', cancelable: true }));
        };
        if (atEnd) {
          audio.addEventListener('pause', () => audio.ended && pressSpace(), { capture: true, once: true });
          return;
        }
        const { get, set } = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
        Object.defineProperty(audio, 'currentTime', {
          get,
          set(to: number) {
            const jumpsBack = !audio.paused && to < audio.currentTime - 0.5;
            set!.call(audio, to);
            if (jumpsBack && !audio.dataset.pressed) queueMicrotask(pressSpace);
          },
          configurable: true,
        });
      }, !section);
      await play.click();
      await expect(media).toHaveAttribute('data-pressed', 'yes');
      await page.waitForTimeout(500);
      expect(await media.evaluate((node) => (node as HTMLMediaElement).paused)).toBe(true);
      await expect(play).toBeVisible();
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

test.describe('Stanza on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a finger can drag a section boundary', { tag: '@dev-server' }, async ({ page }) => {
    const reactErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('Cannot update a component')) reactErrors.push(msg.text());
    });
    await seedSoakSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 15_000 });
    const before = await markerCount(page);
    await seekTo(page, 0.8);
    await page.keyboard.press('m');
    await expect.poll(() => markerCount(page)).toBe(before + 1);

    const boundary = page.getByRole('separator', { name: /at 0\.8 seconds/ });
    await boundary.scrollIntoViewIfNeeded();
    const line = (await boundary.boundingBox())!;
    // Start beside the 2px line, where a finger really lands.
    const x = line.x + 9;
    const touch = await page.context().newCDPSession(page);
    const dragFinger = async (y: number) => {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 6; step += 1) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + step * 10, y }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    // The split left the playhead on the boundary. Its knob scrubs; the line below moves the boundary.
    const seconds = () => page.locator('audio.stanza-local-audio').evaluate((el) => (el as HTMLMediaElement).currentTime);
    await dragFinger(line.y - 3);
    await expect.poll(seconds).toBeGreaterThan(0.9);
    await expect(boundary).toHaveCount(1);

    await seekTo(page, 0.8);
    await dragFinger(line.y + line.height / 2);

    await expect(page.getByRole('separator', { name: /at 0\.8 seconds/ })).toHaveCount(0);
    expect(await markerCount(page)).toBe(before + 1);
    expect(reactErrors).toEqual([]);
  });
});
