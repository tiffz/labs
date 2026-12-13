import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-001 (src/scales/CUJs.md): with a keyboard connected, start a session and have it respond to
 * what you play. The shell smoke proves the home screen loads; this plugs in a MIDI keyboard the
 * test controls and plays the first exercise, asserting the score grades each note as it lands.
 */
declare global {
  interface Window {
    __scalesKey?: (note: number, down: boolean) => void;
  }
}

/** A connected MIDI keyboard the test can press, installed before app code asks for MIDI access. */
async function installFakeMidiKeyboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const input = {
      id: 'e2e-keyboard',
      name: 'E2E Keyboard',
      manufacturer: 'Labs',
      state: 'connected',
      connection: 'open',
      type: 'input',
      onmidimessage: null as ((event: { data: Uint8Array; timeStamp: number }) => void) | null,
    };
    const access = {
      inputs: new Map([[input.id, input]]),
      outputs: new Map(),
      sysexEnabled: false,
      onstatechange: null,
    };
    Object.defineProperty(Navigator.prototype, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    });
    window.__scalesKey = (note, down) =>
      input.onmidimessage?.({
        data: Uint8Array.of(down ? 0x90 : 0x80, note, down ? 100 : 0),
        timeStamp: performance.now(),
      });
  });
}

/** Press (`down`) or release a key on the fake keyboard. */
async function key(page: Page, note: number, down: boolean): Promise<void> {
  await page.evaluate(([n, d]) => window.__scalesKey!(n, d), [note, down] as const);
}

/** C major pentascale, right hand, up and back: the first exercise on a fresh profile. */
const PENTASCALE = [60, 62, 64, 65, 67, 65, 64, 62, 60];
const C_SHARP = 61;

test.describe('Scales practice with a MIDI keyboard', () => {
  test('grades each note of the first exercise as it is played', async ({ page }) => {
    await installFakeMidiKeyboard(page);
    await page.goto('/scales/');
    // A connected keyboard skips the "Connect your piano" gateway and enables practice.
    await page.getByRole('button', { name: /Practice now/i }).click();
    await expect(page.getByText('C Major Pentascale').first()).toBeVisible();
    await page.getByRole('button', { name: /Got it/i }).click();
    await page.getByRole('button', { name: /Start Playing/i }).click();

    // Hold each note until the score reacts, then let go, as a player does. The grader waits for
    // a release before it takes the next note, and judges whatever is held when it runs, so a
    // press and release sent back to back can slip past it.
    const graded = page.locator('svg title', { hasText: 'Perfect' });
    const playRight = async (note: number, gradedSoFar: number, label: string) => {
      await key(page, note, true);
      await expect(graded, label).toHaveCount(gradedSoFar);
      await key(page, note, false);
    };

    await playRight(PENTASCALE[0], 1, 'note 1');

    // A wrong note grades nothing and does not move the exercise on (the grader ignores it by
    // design): the next right note is still note 2. Were it accepted, every count below would be
    // one too high.
    await key(page, C_SHARP, true);
    await page.waitForTimeout(150);
    await key(page, C_SHARP, false);
    await expect(graded).toHaveCount(1);

    // Up and most of the way back. The last note completes the run, after which the score showed
    // no grades, so stop one short while the count is still readable.
    for (const [i, note] of PENTASCALE.slice(1, -1).entries()) {
      await playRight(note, i + 2, `note ${i + 2} (MIDI ${note})`);
    }
  });
});
