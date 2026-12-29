import { test, expect, type Page } from '../labsTest';
import { LESSONS } from '../../src/melodia/curriculum/lessons';
import { placeTune } from '../../src/melodia/placement';

// The journey ends in a verdict the singer acts on. A stand-in mic sings the first tune: in tune it
// must be all right, and with one flat note that note, and only that note, must be marked. A score
// stuck high or low cannot pass both.

const TUNE = LESSONS[0]!.tunes[0]!;
const LOW_VOICE = { low: 48, high: 60 };
const BEAT_MS = 60_000 / TUNE.bpm;
const { doMidi } = placeTune(TUNE, LOW_VOICE);

async function openLesson(page: Page): Promise<void> {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      await ctx.resume();
      const out = ctx.createMediaStreamDestination();
      Object.assign(window, { singer: { ctx, out } });
      return out.stream;
    };
  });
  await page.goto('/melodia/');
  await page.getByRole('button', { name: /^Low/ }).click();
  await expect(page.locator('.melodia-syllable')).toHaveCount(TUNE.notes.length, { timeout: 30_000 });
}

/** Sings from the moment the app says to. */
async function sing(page: Page, midis: number[]): Promise<void> {
  await page.getByRole('button', { name: 'Sing', exact: true }).click();
  await page.getByRole('button', { name: 'Start singing' }).click();
  await page.locator('.melodia-now').waitFor();
  await page.evaluate(
    ({ notes, beatSec }) => {
      const { ctx, out } = (window as unknown as { singer: { ctx: AudioContext; out: AudioNode } }).singer;
      const from = ctx.currentTime + 0.05;
      for (const { midi, startBeat, beats } of notes) {
        const voice = ctx.createOscillator();
        const level = ctx.createGain();
        voice.type = 'triangle';
        voice.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        level.gain.value = 0.3;
        voice.connect(level).connect(out);
        voice.start(from + startBeat * beatSec);
        voice.stop(from + (startBeat + beats * 0.9) * beatSec);
      }
    },
    { notes: TUNE.notes.map((n, i) => ({ ...n, midi: midis[i]! })), beatSec: BEAT_MS / 1000 }
  );
  await expect(page.getByRole('button', { name: 'Sing again' })).toBeVisible({ timeout: 20_000 });
}

const marks = (page: Page) =>
  page.locator('.melodia-mark').evaluateAll((all) => all.map((mark) => mark.getAttribute('data-mark')));

test('a tune sung in tune is all right, and one flat note is named', async ({ page }) => {
  await openLesson(page);
  const inTune = TUNE.notes.map((n) => doMidi + n.fromDo!);
  await sing(page, inTune);
  expect(await marks(page)).toEqual(TUNE.notes.map(() => 'right'));
  await expect(page.getByRole('heading', { name: 'Every note right' })).toBeVisible();

  await sing(page, inTune.map((midi, i) => (i === 2 ? midi - 1 : midi)));
  expect(await marks(page)).toEqual(TUNE.notes.map((_n, i) => (i === 2 ? 'low' : 'right')));
  await expect(page.getByText('Mi in bar 1 was too low.')).toBeVisible();
});

test('tapping the rhythm scores it, and tapping every beat does not pass', async ({ page }) => {
  await openLesson(page);
  await page.getByRole('button', { name: 'Tap', exact: true }).click();
  // The page taps for itself, from the moment it says to. Taps sent from here arrive as late as the
  // machine is slow, and this step is about time.
  await page.evaluate(
    ({ beats, beatMs }) => {
      const watch = new MutationObserver(() => {
        if (!document.querySelector('.melodia-now')) return;
        watch.disconnect();
        const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', cancelable: true }));
        for (let beat = 0; beat < beats; beat += 1) window.setTimeout(press, beat * beatMs);
      });
      watch.observe(document.body, { childList: true, subtree: true, attributes: true });
    },
    { beats: TUNE.totalBeats, beatMs: BEAT_MS }
  );
  await page.getByRole('button', { name: 'Start tapping' }).click();
  // The count-in and the tune take 11 seconds.
  await expect(page.getByText(/5 of 5 notes on time.*3 extra taps/)).toBeVisible({ timeout: 20_000 });
});

test('a double tap on Next never opens the mic', async ({ page }) => {
  await openLesson(page);
  await page.getByRole('button', { name: 'Imagine', exact: true }).click();
  await page.getByRole('button', { name: 'Start the click' }).click();
  await page.getByRole('button', { name: 'Next' }).dblclick({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Sing it' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Start singing' })).toBeVisible();
  expect(await page.evaluate(() => 'singer' in window)).toBe(false);
});

test('pressing the step you are on does not stop it, and a key on another control is not a tap', async ({ page }) => {
  await openLesson(page);
  await page.getByRole('button', { name: 'Tap', exact: true }).click();
  await page.getByRole('button', { name: 'Start tapping' }).click();
  await page.locator('.melodia-now').waitFor();
  await page.locator('.melodia-steps').getByRole('button', { name: 'Tap' }).click();
  await expect(page.locator('.melodia-now')).toBeVisible();
  await page.getByLabel('Show syllables').press('Space');
  await expect(page.locator('.melodia-syllable')).toHaveCount(0);
  await expect(page.getByText(/^0 of 5 notes on time$/)).toBeVisible({ timeout: 10_000 });
});

test('the old Vocal Agility address opens Melodia', async ({ page }) => {
  await page.goto('/agility/');
  await expect(page).toHaveURL(/\/melodia\/$/);
});
