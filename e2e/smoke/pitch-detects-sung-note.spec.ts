import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-001 (src/pitch/CUJs.md): sing into the mic and read your pitch. The shell smoke proves the
 * page boots; this feeds the app a "voice" of known frequency and asserts the note, the frequency
 * and the in-tune verdict it shows.
 *
 * The microphone is replaced by an oscillator routed into a MediaStream, so the whole detection
 * chain (MediaStreamSource → analyser → pitch detection → display) runs on a signal we control.
 */

declare global {
  interface Window {
    __pitchVoiceHz?: (hz: number) => void;
  }
}

async function installFakeMicrophone(page: Page, initialHz: number): Promise<void> {
  await page.addInitScript((hz) => {
    let oscillator: OscillatorNode | null = null;
    window.__pitchVoiceHz = (next) => {
      if (oscillator) oscillator.frequency.value = next;
      hz = next;
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      await ctx.resume();
      oscillator = ctx.createOscillator();
      oscillator.frequency.value = hz;
      const gain = ctx.createGain();
      gain.gain.value = 0.5;
      const destination = ctx.createMediaStreamDestination();
      oscillator.connect(gain).connect(destination);
      oscillator.start();
      return destination.stream;
    };
  }, initialHz);
}

const hzOf = (midi: number, cents = 0): number => 440 * 2 ** ((midi - 69 + cents / 100) / 12);

const VOICES = [
  { note: 'A3', hz: hzOf(57), verdict: 'In tune' },
  { note: 'C5', hz: hzOf(72, 30), verdict: 'Sharp' },
  { note: 'G4', hz: hzOf(67, -30), verdict: 'Flat' },
];

test.describe('Pitch detection output', () => {
  test('shows the note, frequency and tuning of the voice it hears', async ({ page }) => {
    await installFakeMicrophone(page, VOICES[0].hz);
    await page.goto('/pitch/');
    await page.getByRole('button', { name: 'Start listening' }).click();
    await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible();

    const note = page.locator('.pitch-note');
    const frequency = page.locator('.pitch-frequency');
    const readout = page.locator('.pitch-meter-readout');

    for (const voice of VOICES) {
      await page.evaluate((hz) => window.__pitchVoiceHz!(hz), voice.hz);
      await expect(note, `note for ${voice.hz.toFixed(1)} Hz`).toHaveText(voice.note, { timeout: 5_000 });
      await expect
        .poll(async () => Number.parseFloat((await frequency.textContent()) ?? ''), {
          message: `frequency for ${voice.note}`,
          timeout: 5_000,
        })
        .toBeCloseTo(voice.hz, 0);
      await expect(readout).toContainText(voice.verdict, { timeout: 5_000 });
    }
  });
});
