import { test, expect, type Page } from '../labsTest';
import {
  PASS_THRESHOLD,
  SUBDIVISION_LADDER,
} from '../../src/agility/curriculum/levels';
import { transposePatternIntoRange } from '../../src/agility/music/transposePattern';
import {
  DEFAULT_COMFORT_HIGH,
  DEFAULT_COMFORT_LOW,
} from '../../src/agility/storage';

// The journey ends in a score the user reads, and until this spec only the shell was checked.
// A stand-in microphone sings level 1 into the app: in tune and on time it must pass and unlock
// level 2; a tritone sharp, at the same timing, it must fail. The pair makes the score answer to
// the voice, so a score stuck high (or low) cannot pass both.

const LEVEL = SUBDIVISION_LADDER[0]!;
const TARGETS = transposePatternIntoRange(
  LEVEL.baseMidis,
  DEFAULT_COMFORT_LOW,
  DEFAULT_COMFORT_HIGH
);

type Singer = { bpm: number; midis: number[]; detuneCents: number };

/** Replaces the microphone with oscillators that sing `midis`, one per beat, from the first downbeat. */
async function installSinger(page: Page, singer: Singer): Promise<void> {
  await page.addInitScript((s: Singer) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const askedAt = performance.now();
      const ctx = new AudioContext();
      await ctx.resume();
      const out = ctx.createMediaStreamDestination();
      const beatSec = 60 / s.bpm;
      // The app counts in for 2.4 s (PREP_SEC) from when it asks for the mic. It subtracts 180 ms
      // of speaker-to-mic delay when calibration is skipped, and its pitch tracker reports a note
      // about 170 ms after it starts (measured: a singer exactly 180 ms late scored rhythm 45-51,
      // a mean error of 170-180 ms). Net: sing 10 ms late, so the app hears each note on its beat.
      const first =
        ctx.currentTime + 2.4 + 0.01 - (performance.now() - askedAt) / 1000;
      s.midis.forEach((midi, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value =
          440 * 2 ** ((midi - 69 + s.detuneCents / 100) / 12);
        gain.gain.value = 0.3;
        osc.connect(gain).connect(out);
        osc.start(first + i * beatSec);
        osc.stop(first + (i + 0.6) * beatSec);
      });
      return out.stream;
    };
  }, singer);
}

type Score = { combined: number; rhythm: number; tuning: number };

/** Calibrates (headphones, defaults), runs level 1, and reads the summary. */
async function runLevelOne(page: Page): Promise<Score> {
  await page.goto('/agility/');
  await page.getByLabel('I use headphones').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Save and start' }).click();
  await expect(page.getByText(/Unlocked levels: 1 \//)).toBeVisible();
  await page.getByRole('button', { name: 'Begin level' }).click();

  const summary = page.getByText(/^Combined: \d+/);
  await expect(summary).toBeVisible({ timeout: 15_000 });
  const [combined, rhythm, tuning] = ((await summary.textContent()) ?? '')
    .match(/\d+/g)!
    .map(Number);
  return { combined: combined!, rhythm: rhythm!, tuning: tuning! };
}

test('singing level 1 in tune and on time passes and unlocks level 2', async ({
  page,
}) => {
  await installSinger(page, { bpm: LEVEL.bpm, midis: TARGETS, detuneCents: 0 });
  const score = await runLevelOne(page);

  expect(score.tuning, JSON.stringify(score)).toBeGreaterThanOrEqual(90);
  expect(score.rhythm, JSON.stringify(score)).toBeGreaterThanOrEqual(70);
  expect(score.combined, JSON.stringify(score)).toBeGreaterThanOrEqual(
    PASS_THRESHOLD
  );
  // One timing bar per note sung.
  await expect(
    page.getByRole('img', { name: /Rhythm deviation map/ }).locator('rect')
  ).toHaveCount(TARGETS.length);

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText(/Unlocked levels: 2 \//)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Unlocked levels: 2 \//)).toBeVisible();
});

test('singing level 1 a tritone sharp fails and keeps level 2 locked', async ({
  page,
}) => {
  await installSinger(page, {
    bpm: LEVEL.bpm,
    midis: TARGETS,
    detuneCents: 600,
  });
  const score = await runLevelOne(page);

  expect(score.tuning, JSON.stringify(score)).toBeLessThan(20);
  expect(score.combined, JSON.stringify(score)).toBeLessThan(PASS_THRESHOLD);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText(/Unlocked levels: 1 \//)).toBeVisible();
});
