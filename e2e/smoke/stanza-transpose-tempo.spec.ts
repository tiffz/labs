import { expect, test, type Page } from '../labsTest';
import { heardAgainstElement, installSpeakerTap } from '../helpers/speakerTap';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import {
  STANZA_E2E_TRANSPOSED_BEAT_SEC,
  STANZA_E2E_TRANSPOSED_SONG_TITLE,
  type StanzaE2eTransposedSongOptions,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * A transposed song must keep its tempo and stay on the media element, the clock the metronome and
 * drums follow. This times the sound itself: it taps whatever reaches the speaker, finds the burst
 * on each beat, and asks where the element was when it sounded.
 *
 * Before the fix a transposed song played at 2^(semitones/12) whatever the speed: +2 semitones was
 * 2.15 s ahead of the click after 15 s.
 *
 * `LABS_TRANSPOSE_DRIFT_SEC=60` plays a minute at every setting (about 15 minutes in all) and logs
 * the drift, for measuring a change to the follower or the library.
 */
const LONG_RUN_SEC = Number(process.env.LABS_TRANSPOSE_DRIFT_SEC ?? 0);

const MAIN_AUDIO = 'audio.stanza-local-audio';

async function openSong(
  page: Page,
  options: StanzaE2eTransposedSongOptions,
  speed: string
): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await installSpeakerTap(page, MAIN_AUDIO);
  await page.goto('/stanza/');
  await page.waitForFunction(() => window.__stanzaE2e != null);
  await page.evaluate(
    (o) => window.__stanzaE2e!.seedTransposedSong(o),
    options
  );
  await clickStanzaLibraryCard(page, STANZA_E2E_TRANSPOSED_SONG_TITLE);
  if (speed !== '1×') await setSpeed(page, speed);
  // Muted once the transposed copy is ready to take over.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
            ?.volume
      )
    )
    .toBe(0);
}

async function setSpeed(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: /Open menu to change speed/ }).click();
  await page
    .getByRole('group', { name: 'Common playback speed presets' })
    .getByRole('button', { name: label, exact: true })
    .click();
}

const playUntil = async (page: Page, songSec: number, timeout: number) => {
  await page.locator('button.stanza-play-btn').click();
  await page.waitForFunction(
    (until) =>
      (document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
        ?.currentTime ?? 0) >= until,
    songSec,
    { timeout }
  );
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * A beat is 500 ms, so a song running off the element shows as spread. 40 ms covers a CI runner's
 * reading jitter; the old playback passed it within a second.
 */
const SPREAD_LIMIT_MS = 40;

test.describe('Stanza transpose keeps the tempo', () => {
  for (const { semitones, speed, rate, stems } of [
    { semitones: 5, speed: '0.5×', rate: 0.5, stems: 0 },
    { semitones: -2, speed: '1×', rate: 1, stems: 2 },
  ]) {
    test(`${semitones} st at ${speed} with ${stems} stems sounds on the element's beat`, async ({
      page,
    }) => {
      await openSong(page, { semitones, durationSec: 12, stems }, speed);
      await playUntil(page, rate * 7, 30_000);
      const heard = await heardAgainstElement(
        page,
        rate,
        STANZA_E2E_TRANSPOSED_BEAT_SEC
      );
      const ahead = heard.map((h) => h.aheadMs);
      const list = ahead.map((ms) => ms.toFixed(0)).join(', ');
      // One burst per beat: 7 s is 14 beats at 1x and 7 at 0.5x, less the first moments.
      expect(heard.length, list).toBeGreaterThanOrEqual(rate * 14 - 2);
      expect(heard.length, list).toBeLessThanOrEqual(rate * 14 + 1);
      for (const ms of ahead)
        expect(Math.abs(ms), list).toBeLessThan(SPREAD_LIMIT_MS);
    });
  }

  test('a looped song comes back on the beat after every wrap', async ({
    page,
  }) => {
    // While an element seeks, its clock reads the target, frozen, for 90-400 ms. Starting on that
    // reading would put the music ahead of the click for the whole pass.
    await openSong(page, { semitones: 3, durationSec: 4 }, '1×');
    await page.getByRole('button', { name: 'Loop whole song' }).click();
    await page.evaluate((selector) => {
      const media = document.querySelector<HTMLAudioElement>(selector)!;
      const w = window as Window & { __wraps?: number };
      w.__wraps = 0;
      media.addEventListener('seeked', () => {
        if (media.currentTime < 1) w.__wraps!++;
      });
    }, MAIN_AUDIO);
    await page.locator('button.stanza-play-btn').click();
    await page.waitForFunction(
      (selector) =>
        ((window as Window & { __wraps?: number }).__wraps ?? 0) >= 2 &&
        document.querySelector<HTMLAudioElement>(selector)!.currentTime > 3,
      MAIN_AUDIO,
      { timeout: 25_000 }
    );
    const heard = await heardAgainstElement(
      page,
      1,
      STANZA_E2E_TRANSPOSED_BEAT_SEC
    );
    const list = heard
      .map((h) => `${h.beat}:${h.aheadMs.toFixed(0)}`)
      .join(', ');
    // Two whole passes and most of a third, 8 beats each; a wrap may clip beat 1.
    expect(heard.length, list).toBeGreaterThanOrEqual(18);
    for (const { aheadMs } of heard)
      expect(Math.abs(aheadMs), list).toBeLessThan(SPREAD_LIMIT_MS);
  });

  for (const [speed, rate] of [
    ['1×', 1],
    ['0.75×', 0.75],
    ['0.5×', 0.5],
  ] as const) {
    for (const semitones of [2, -2, 5, -5]) {
      test(`drift over a long run: ${semitones} st at ${speed}`, async ({
        page,
      }) => {
        test.skip(!LONG_RUN_SEC, 'set LABS_TRANSPOSE_DRIFT_SEC=60 to measure');
        test.setTimeout((LONG_RUN_SEC + 60) * 1000);
        const songSec = LONG_RUN_SEC * rate;
        await openSong(page, { semitones, durationSec: songSec + 5 }, speed);
        await playUntil(page, songSec, (LONG_RUN_SEC + 30) * 1000);
        const heard = await heardAgainstElement(
          page,
          rate,
          STANZA_E2E_TRANSPOSED_BEAT_SEC
        );
        const settled = heard.filter((h) => h.at > heard[0]!.at + 2);
        const ms = settled.map((h) => h.aheadMs);
        const mt = mean(settled.map((h) => h.at));
        const m = mean(ms);
        const perSec =
          settled.reduce((a, h) => a + (h.at - mt) * (h.aheadMs - m), 0) /
          settled.reduce((a, h) => a + (h.at - mt) ** 2, 0);
        const drift = perSec * 60;
        console.log(
          `DRIFT ${speed} ${semitones} st: ${drift.toFixed(2)} ms/min; offset ${m.toFixed(1)} ms ` +
            `(${Math.min(...ms).toFixed(1)}..${Math.max(...ms).toFixed(1)}), ${ms.length} bursts; ` +
            `first ${heard.slice(0, 3).map((h) => h.aheadMs.toFixed(0))}`
        );
        expect(settled.length).toBeGreaterThan(
          ((LONG_RUN_SEC - 4) * rate) / STANZA_E2E_TRANSPOSED_BEAT_SEC
        );
        expect(Math.abs(drift)).toBeLessThan(10);
      });
    }
  }
});
