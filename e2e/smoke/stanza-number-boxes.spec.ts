import { test, expect, type Locator, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_SOAK_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/** The rail saves this long after the last key; the text used to change when it did. */
const AFTER_AUTOSAVE_MS = 700;

const setCaret = (box: Locator, at: number) =>
  box.evaluate((el, n) => (el as HTMLInputElement).setSelectionRange(n, n), at);
const caret = (box: Locator) => box.evaluate((el) => (el as HTMLInputElement).selectionStart);

async function openSeedSong(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.goto('/stanza/');
  await page.waitForFunction(() => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null);
  await page.evaluate(async () => {
    const w = window as Window & { __stanzaE2e?: { seedSongWithSoakPlayback: () => Promise<string> } };
    await w.__stanzaE2e!.seedSongWithSoakPlayback();
  });
  await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
}

test.describe('Stanza number boxes', () => {
  test('the BPM box keeps the cursor while you type, delete and step', async ({ page }) => {
    await openSeedSong(page);
    const bpm = page.getByRole('textbox', { name: 'Tempo in BPM' });
    await bpm.click();
    await setCaret(bpm, 1);
    await page.keyboard.press('Delete');
    await page.keyboard.type('3');
    await expect(bpm).toHaveValue('130');
    expect(await caret(bpm)).toBe(2);
    await page.keyboard.press('ArrowUp');
    await expect(bpm).toHaveValue('121'); // Steps from the saved 120, not the unsaved text.
    expect(await caret(bpm)).toBe(2);
  });

  test('the Beat 1 box keeps your text and stays inside the song', async ({ page }) => {
    await openSeedSong(page);
    const beatOne = page.getByRole('textbox', { name: 'Beat 1 offset in milliseconds' });
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await beatOne.fill('0504');
    await setCaret(beatOne, 2);
    await page.waitForTimeout(AFTER_AUTOSAVE_MS);
    await expect(beatOne).toHaveValue('0504');
    expect(await caret(beatOne)).toBe(2);
    await expect(lane).toHaveAttribute('aria-valuenow', '504');

    // The seed song is 2.5 s; at 120 BPM a bar is 2 s.
    await beatOne.fill('99999999');
    await page.waitForTimeout(AFTER_AUTOSAVE_MS);
    await expect(lane).toHaveAttribute('aria-valuenow', '2500');
    await beatOne.blur();
    await expect(beatOne).toHaveValue('2500');
    await beatOne.fill('-99999');
    await beatOne.blur();
    await expect(beatOne).toHaveValue('-2000');
    await beatOne.fill('');
    await page.waitForTimeout(AFTER_AUTOSAVE_MS);
    await expect(beatOne).toHaveValue('');
    await beatOne.blur();
    await expect(beatOne).toHaveValue('-2000');
  });
});
