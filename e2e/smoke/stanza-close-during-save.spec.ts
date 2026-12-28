import { expect, test, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import {
  STANZA_E2E_SOAK_SONG_TITLE,
  STANZA_E2E_STEM_SONG_TITLE,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * An edit survives a reload that comes before its save lands.
 *
 * Saving rewrites the song's whole recording, about 700 ms for a 500 MB video. A held write lock
 * stands in for that file, so the save is always still waiting when the page goes away.
 */

/** Block every write to the library until the page unloads. */
async function holdSaves(page: Page): Promise<void> {
  await page.evaluate(async () => {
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
  });
}

/** The stored layers: name, mute, and how much audio each still has. */
async function savedLayers(page: Page) {
  return page.evaluate(async () => {
    const req = indexedDB.open('stanza-practice');
    const db: IDBDatabase = await new Promise((r) => {
      req.onsuccess = () => r(req.result);
    });
    type Row = {
      stems?: { label: string; muted?: boolean; localBlob: Blob }[];
    };
    const rows: Row[] = await new Promise((r) => {
      const all = db.transaction('songs').objectStore('songs').getAll();
      all.onsuccess = () => r(all.result);
    });
    db.close();
    return rows
      .flatMap((row) => row.stems ?? [])
      .map((s) => ({
        label: s.label,
        muted: s.muted === true,
        hasAudio: s.localBlob.size > 1000,
      }));
  });
}

async function openSong(page: Page, seed: 'stems' | 'soak'): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.goto('/stanza/');
  await page.waitForFunction(() => window.__stanzaE2e != null);
  if (seed === 'stems') {
    await page.evaluate(() => window.__stanzaE2e!.seedSongWithStems());
    await clickStanzaLibraryCard(page, STANZA_E2E_STEM_SONG_TITLE);
  } else {
    await page.evaluate(() => window.__stanzaE2e!.seedSongWithSoakPlayback());
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
  }
}

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

test.describe('Stanza keeps an edit when the page closes during its save', () => {
  test('Beat 1', async ({ page }) => {
    await openSong(page, 'soak');
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toHaveAttribute('aria-valuenow', '0');
    await lane.focus();
    await holdSaves(page);
    await page.keyboard.press('Shift+ArrowRight');
    await page.reload();

    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(lane).toHaveAttribute('aria-valuenow', '500');
  });

  test('muting a layer, with its audio intact', async ({ page }) => {
    await openSong(page, 'stems');
    const mute = page.getByRole('button', { name: 'Mute E2E stem A' });
    await expect(mute).toBeVisible();
    await holdSaves(page);
    await mute.click();
    await page.reload();

    await expect
      .poll(() => savedLayers(page))
      .toEqual([
        { label: 'E2E stem A', muted: true, hasAudio: true },
        { label: 'E2E stem B', muted: false, hasAudio: true },
      ]);
  });

  test('an undo', async ({ page }) => {
    await openSong(page, 'stems');
    await page.getByRole('button', { name: 'Mute E2E stem A' }).click();
    await expect(
      page.getByRole('button', { name: 'Unmute E2E stem A' })
    ).toBeVisible();
    await holdSaves(page);
    await page.keyboard.press(undoKey);
    await page.reload();
    await expect
      .poll(() =>
        savedLayers(page).then((layers) => layers.map((l) => l.muted))
      )
      .toEqual([false, false]);
  });

  test('removing a layer', async ({ page }) => {
    await openSong(page, 'stems');
    const remove = page.getByRole('button', {
      name: 'Remove layer E2E stem A',
    });
    await expect(remove).toBeVisible();
    await holdSaves(page);
    await remove.click();
    await page.reload();
    await expect
      .poll(() => savedLayers(page))
      .toEqual([{ label: 'E2E stem B', muted: false, hasAudio: true }]);
  });

  // Pitch and drum patterns wait for a pause in typing before they start to save.
  test('pitch, before its save has started', async ({ page }) => {
    await openSong(page, 'stems');
    const pitch = page.getByLabel('Semitones relative to the recording');
    await pitch.press('ArrowUp');
    await expect(pitch).toHaveValue(/1$/);
    await page.reload();
    await clickStanzaLibraryCard(page, STANZA_E2E_STEM_SONG_TITLE);
    await expect(pitch).toHaveValue(/1$/);
  });

  test('pitch, when the song is closed right after', async ({ page }) => {
    await openSong(page, 'stems');
    const pitch = page.getByLabel('Semitones relative to the recording');
    await expect(pitch).toBeVisible();
    // In one task, so a slow machine cannot let the wait run out first.
    await pitch.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })
      );
      document.querySelector<HTMLElement>('.stanza-viewer-back-link')!.click();
    });
    await clickStanzaLibraryCard(page, STANZA_E2E_STEM_SONG_TITLE);
    await expect(pitch).toHaveValue(/1$/);
  });
});
