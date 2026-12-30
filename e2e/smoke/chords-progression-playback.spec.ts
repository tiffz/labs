import { test, expect, type Page } from '../labsTest';
import { expectChordOnEachBar, heardSounds, installHeardSoundsProbe, slowDevice } from '../helpers/heardSounds';

/**
 * CUJ-001 (src/chords/CUJs.md): generate a progression and hear it. The load smoke proves the page
 * boots; this asserts the chords the staff names are the chords the speaker plays, in order, on the
 * bar line.
 *
 * The default sound is the piano synth, which starts one sine oscillator per harmonic (1x..6x) for
 * every note, fundamental first, plus a slow tremolo LFO on long notes. So the fundamentals are the
 * oscillators that are not an integer multiple of the one before them at the same instant.
 */

interface OscillatorStart {
  when: number;
  hz: number;
}

declare global {
  interface Window {
    __chordsOscillators?: OscillatorStart[];
  }
}

async function installOscillatorProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__chordsOscillators = [];
    const originalStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number) {
      window.__chordsOscillators!.push({
        when: Math.max(when ?? 0, this.context.currentTime),
        hz: this.frequency.value,
      });
      return originalStart.call(this, when);
    };
  });
}

const TEMPO = 120;
const BAR_SEC = (60 / TEMPO) * 4;
/** I–V–vi–IV in D. Pitch classes from C = 0; the root is the first. */
const EXPECTED = [
  { symbol: 'D', pitchClasses: [2, 6, 9] },
  { symbol: 'A', pitchClasses: [9, 1, 4] },
  { symbol: 'Bm', pitchClasses: [11, 2, 6] },
  { symbol: 'G', pitchClasses: [7, 11, 2] },
];
const PIANO_HARMONICS = 6;
const LFO_MAX_HZ = 20;

const midiOf = (hz: number): number => Math.round(69 + 12 * Math.log2(hz / 440));

/** One chord per attack time: the MIDI notes whose fundamental started then. */
function chordsFrom(starts: OscillatorStart[]): { when: number; notes: number[] }[] {
  const tones = starts.filter((s) => s.hz > LFO_MAX_HZ);
  const chords: { when: number; notes: number[] }[] = [];
  for (let i = 0; i < tones.length; i += PIANO_HARMONICS) {
    const fundamental = tones[i];
    const last = chords[chords.length - 1];
    if (last && Math.abs(last.when - fundamental.when) < 0.001) last.notes.push(midiOf(fundamental.hz));
    else chords.push({ when: fundamental.when, notes: [midiOf(fundamental.hz)] });
  }
  return chords;
}

test.describe('Chord progression playback', () => {
  test('plays the chords the staff names, one per bar, root in the bass', async ({ page }) => {
    await installOscillatorProbe(page);
    const params = new URLSearchParams({
      progression: 'I–V–vi–IV',
      key: 'D',
      tempo: String(TEMPO),
      time: '4/4',
      styling: 'simple',
      measuresPerChord: '1',
    });
    await page.goto(`/chords/?${params}`);

    // The staff names the progression, in order.
    const symbols = page.locator('.chord-score-container svg text[font-weight="bold"]');
    await expect(symbols).toHaveCount(EXPECTED.length, { timeout: 15_000 });
    await expect(symbols).toHaveText(EXPECTED.map((c) => c.symbol));

    await page.locator('.play-button').click();
    // Wait until the last chord has been scheduled, then stop.
    await expect
      .poll(() => page.evaluate(() => window.__chordsOscillators!.filter((o) => o.hz > 20).length), {
        timeout: 12_000,
      })
      .toBeGreaterThanOrEqual(EXPECTED.length * 4 * PIANO_HARMONICS);
    await page.locator('.play-button').click();

    const chords = chordsFrom(await page.evaluate(() => window.__chordsOscillators!)).slice(
      0,
      EXPECTED.length,
    );
    expect(chords).toHaveLength(EXPECTED.length);
    const t0 = chords[0].when;
    chords.forEach((chord, i) => {
      const want = EXPECTED[i];
      expect(chord.when - t0, `${want.symbol} starts on bar ${i + 1}`).toBeCloseTo(i * BAR_SEC, 3);
      const pitchClasses = [...new Set(chord.notes.map((n) => n % 12))].sort((a, b) => a - b);
      expect(pitchClasses, `${want.symbol} notes ${chord.notes.join(',')}`).toEqual(
        [...want.pitchClasses].sort((a, b) => a - b),
      );
      expect(Math.min(...chord.notes) % 12, `${want.symbol} bass`).toBe(want.pitchClasses[0]);
    });
  });

  // The page showed the first song while the second one played on.
  test('Back while playing changes the music, not only the page', async ({ page }) => {
    await installOscillatorProbe(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/chords/?progression=I%E2%80%93V%E2%80%93vi%E2%80%93IV&key=C&tempo=200&time=4/4&styling=simple');
    await page.getByRole('button', { name: 'Tempo, 200 bpm' }).click({ timeout: 15_000 });
    await page.getByRole('button', { name: '100', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/tempo=100/);

    const lastBar = async () => {
      const chords = chordsFrom(await page.evaluate(() => window.__chordsOscillators!));
      return chords.length < 2 ? null : chords.at(-1)!.when - chords.at(-2)!.when;
    };
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(lastBar, { timeout: 12_000 }).toBeCloseTo(2.4, 2);
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Tempo, 200 bpm' })).toBeVisible();
    await expect.poll(lastBar, { timeout: 12_000 }).toBeCloseTo(1.2, 2);
  });

  test('sounds the metronome with the chords, from beat 1 and across the loop', async ({ page }) => {
    await installHeardSoundsProbe(page);
    const tempo = 180;
    const params = new URLSearchParams({
      progression: 'I–V–vi–IV',
      key: 'D',
      tempo: String(tempo),
      time: '4/4',
      styling: 'simple',
      measuresPerChord: '1',
    });
    await page.goto(`/chords/?${params}`);
    await page.getByRole('button', { name: 'Metronome off' }).first().click();
    // Start as a slow device does: a CI runner took 90 ms to queue beat 1, a fast laptop never does.
    await slowDevice(page);
    await page.locator('.play-button').click();
    // One pass is 16 beats; go two bars into the next.
    const CLICKS = 24;
    await expect
      .poll(async () => (await heardSounds(page)).clicks.length, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(CLICKS);
    await page.locator('.play-button').click();

    const { clicks, notes } = await heardSounds(page);
    const beatOne = notes[0];
    clicks.slice(0, CLICKS).forEach((click, i) => {
      expect(click.clock, 'clicks share the chords’ clock').toBe(beatOne.clock);
      expect(click.heard - beatOne.heard, `click ${i + 1}`).toBeCloseTo((i * 60) / tempo, 2);
    });
    expectChordOnEachBar(clicks.slice(0, CLICKS), notes, 4);
  });

  test('leaves the score alone while the same notes sound', async ({ page }) => {
    // Redrawing the app every frame starved the clicks and notes on slow devices.
    await page.goto('/chords/?progression=I%E2%80%93V&key=D&tempo=60&time=4%2F4&styling=simple&measuresPerChord=1');
    await page.locator('.play-button').click();
    await page.waitForTimeout(500);
    const redraws = await page.evaluate(async () => {
      let batches = 0;
      const observer = new MutationObserver(() => { batches += 1; });
      observer.observe(document.body, { subtree: true, attributes: true, childList: true });
      await new Promise((resolve) => setTimeout(resolve, 2000));
      observer.disconnect();
      return batches;
    });
    // One chord holds for the whole two seconds, which is about 120 frames.
    expect(redraws).toBeLessThan(20);
  });
});
