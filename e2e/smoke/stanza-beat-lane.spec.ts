import type { Page } from '@playwright/test';
import { test, expect } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_SOAK_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/** Wait until a song in the library has Beat 1 saved at `sec`. */
async function expectSavedBeatOne(page: Page, sec: number) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const req = indexedDB.open('stanza-practice');
        const db: IDBDatabase = await new Promise((r) => {
          req.onsuccess = () => r(req.result);
        });
        const rows: { metronomeSongCalibration?: { anchorMediaTime?: number } }[] = await new Promise((r) => {
          const g = db.transaction('songs').objectStore('songs').getAll();
          g.onsuccess = () => r(g.result);
        });
        db.close();
        return rows.map((x) => x.metronomeSongCalibration?.anchorMediaTime);
      }),
    )
    .toContain(sec);
}

/**
 * Beat lane (StanzaBeatLane): the zoomed grid under the transport where Beat 1 is lined up by
 * hand. The seed is a 120 BPM song with Beat 1 at 0 s and the metronome on, so one beat = 500 ms.
 *
 * Asserts what the user relies on: each gesture moves Beat 1 by the stated amount, the move is
 * saved (it survives a reload), and one undo puts it back.
 */
test.describe('Stanza beat lane', () => {
  test('nudges, drags and "Beat 1 here" move Beat 1 and save', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
    await page.goto('/stanza/');
    await page.waitForFunction(
      () => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null,
    );
    await page.evaluate(async () => {
      const w = window as Window & { __stanzaE2e?: { seedSongWithSoakPlayback: () => Promise<string> } };
      await w.__stanzaE2e!.seedSongWithSoakPlayback();
    });
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);

    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toBeVisible({ timeout: 15_000 });
    await expect(lane).toHaveAttribute('aria-valuenow', '0');

    await lane.focus();
    await page.keyboard.press('ArrowRight');
    await expect(lane).toHaveAttribute('aria-valuenow', '10');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(lane).toHaveAttribute('aria-valuenow', '510');

    // One undo reverts one gesture. The undo entry is pushed when the save commits, so wait for
    // the stored value before pressing undo.
    await expectSavedBeatOne(page, 0.51);
    // No pause after it: an undo right after a save once left the lane on the undone value while
    // the database held the right one (see `stanzaDbLiveQueryConsistency.test.ts`).
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect(lane).toHaveAttribute('aria-valuenow', '10');

    // Two nudges with no wait between them are still two undo steps.
    await lane.evaluate(async (el) => {
      for (const shiftKey of [false, true]) {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey, bubbles: true, cancelable: true }),
        );
        // Real key presses are separate tasks; this is the shortest gap between two.
        await new Promise((r) => setTimeout(r, 0));
      }
    });
    await expect(lane).toHaveAttribute('aria-valuenow', '520');
    await expectSavedBeatOne(page, 0.52);
    const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
    await page.keyboard.press(undoKey);
    await expect(lane).toHaveAttribute('aria-valuenow', '20');
    await page.keyboard.press(undoKey);
    await expect(lane).toHaveAttribute('aria-valuenow', '10');

    // Drag right by a tenth of the lane: the lane spans 16 beats (8 s), so +800 ms.
    const box = (await lane.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.4, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, y, { steps: 3 });
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 3 });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await lane.getAttribute('aria-valuenow')))
      .toBeGreaterThan(780);
    expect(Number(await lane.getAttribute('aria-valuenow'))).toBeLessThan(840);

    // "Beat 1 here" puts Beat 1 on the paused playhead.
    await page
      .locator('audio.stanza-local-audio')
      .evaluate((el) => {
        (el as HTMLAudioElement).currentTime = 1.25;
      });
    await page.getByRole('button', { name: 'Beat 1 here' }).click();
    await expect(lane).toHaveAttribute('aria-valuenow', '1250');

    // Saved, not just previewed. The write lands about 30-50 ms after the lane moves, so wait for
    // the stored value: this checks the save itself. The next test covers leaving before it lands.
    await expectSavedBeatOne(page, 1.25);
    await page.reload();
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(page.getByRole('slider', { name: 'Beat 1 position' })).toHaveAttribute(
      'aria-valuenow',
      '1250',
      { timeout: 15_000 },
    );
  });

  /**
   * Saving rewrites the song's whole recording, about 700 ms for a 500 MB video. A held write lock
   * stands in for that file, so the save is always still waiting when the page goes away.
   */
  test('Beat 1 survives a reload while the save is still running', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
    await page.goto('/stanza/');
    await page.waitForFunction(
      () => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null,
    );
    await page.evaluate(async () => {
      const w = window as Window & { __stanzaE2e?: { seedSongWithSoakPlayback: () => Promise<string> } };
      await w.__stanzaE2e!.seedSongWithSoakPlayback();
    });
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toHaveAttribute('aria-valuenow', '0', { timeout: 15_000 });

    // The lock is held until the page goes away, so a slow machine cannot let the save through.
    const shown = await page.evaluate(async () => {
      const req = indexedDB.open('stanza-practice');
      const db: IDBDatabase = await new Promise((r) => {
        req.onsuccess = () => r(req.result);
      });
      const store = db.transaction('songs', 'readwrite').objectStore('songs');
      await new Promise<void>((locked) => {
        const hold = () => {
          store.count().onsuccess = () => {
            locked();
            hold();
          };
        };
        hold();
      });
      const el = document.querySelector<HTMLElement>('[aria-label="Beat 1 position"]')!;
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }),
      );
      await new Promise((r) => setTimeout(r, 100));
      return el.getAttribute('aria-valuenow');
    });
    expect(shown).toBe('500');
    await page.reload();

    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(lane).toHaveAttribute('aria-valuenow', '500', { timeout: 15_000 });
    await expectSavedBeatOne(page, 0.5);
  });
});
