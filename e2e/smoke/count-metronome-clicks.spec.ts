import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-001 step 2 (src/count/CUJs.md): start the metronome and the clicks land on tempo, with the
 * strong/weak pattern the subdivision asks for, and the beat display walks the same grid.
 *
 * The shell smoke only proves the page loads. This asserts what reaches the user: every click the
 * engine hands to Web Audio (`AudioBufferSourceNode.start(when)`), and the beat cell that lights.
 */

interface ScheduledStart {
  when: number;
  /** How long after `when` the sample is first heard: silence in the file that was not skipped. */
  delaySec: number;
  rate: number;
  /** File the buffer was decoded from, e.g. `click.mp3`. */
  sample: string;
}

interface ActiveCell {
  index: number;
  at: number;
}

declare global {
  interface Window {
    __countStarts?: ScheduledStart[];
    __countActiveCells?: ActiveCell[];
  }
}

/** Record every scheduled buffer start and every beat cell that lights, from before app code runs. */
async function installProbes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__countStarts = [];
    window.__countActiveCells = [];
    // Draw about ten frames a second, as a slow device does. The engine anchors beat 1 50 ms ahead;
    // when its first scheduling tick waited for a frame, a CI runner's 58 ms frame clamped beat 1
    // late. A fast laptop never showed it, so the slow frame is part of the fixture.
    const originalRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => window.setTimeout(() => originalRaf(cb), 100);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    // Label each decoded buffer with the file it came from: fetch → arrayBuffer → decodeAudioData.
    const bytesSource = new WeakMap<ArrayBuffer, string>();
    const bufferSource = new WeakMap<AudioBuffer, string>();
    const originalArrayBuffer = Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer = async function (this: Response) {
      const bytes = await originalArrayBuffer.call(this);
      // A production build serves /assets/<name>-<8-char hash>.<ext> (vite.config.ts
      // assetFileNames); name the sample by its source file in either build.
      const path = this.url.split('?')[0].replace(/^[a-z]+:\/\/[^/]+/, '');
      const file = path.split('/').pop() ?? '';
      bytesSource.set(bytes, /^\/assets\/[^/]+$/.test(path) ? file.replace(/-[\w-]{8}(\.\w+)$/, '$1') : file);
      return bytes;
    };
    const originalDecode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, bytes: ArrayBuffer, ...rest) {
      const name = bytesSource.get(bytes) ?? '';
      const decoded = originalDecode.call(this, bytes, ...rest);
      void decoded.then((buffer) => bufferSource.set(buffer, name)).catch(() => undefined);
      return decoded;
    } as typeof originalDecode;

    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: number[]) {
      const [when = 0, offset = 0] = args;
      const samples = this.buffer!.getChannelData(0);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s));
      const onset = samples.findIndex((s) => Math.abs(s) >= peak * 0.05) / this.buffer!.sampleRate;
      window.__countStarts!.push({
        when: Math.max(when, this.context.currentTime),
        delaySec: (onset - offset) / this.playbackRate.value,
        rate: this.playbackRate.value,
        sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
      });
      return originalStart.apply(this, args as Parameters<typeof originalStart>);
    };

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const el = record.target as HTMLElement;
        if (!el.classList.contains('pulse-beat-cell') || !el.classList.contains('is-active')) continue;
        if (record.oldValue?.split(' ').includes('is-active')) continue;
        const cells = [...document.querySelectorAll('.pulse-beat-cell')];
        window.__countActiveCells!.push({ index: cells.indexOf(el), at: performance.now() });
      }
    });
    document.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
        attributeOldValue: true,
      });
    });
  });
}

const BPM = 120;
/** 3/4 in eighths: six slots a bar, a strong click on each quarter and a weak one between. */
const SLOTS_PER_BAR = 6;
const SLOT_SEC = 60 / BPM / 2;
/** The engine plays the click sample at 1x on beats and pitches it up on subdivisions. */
const STRONG_RATE = 1;
const WEAK_RATE = 1.5;

test.describe('Count metronome output', () => {
  test('clicks land on the eighth-note grid with strong beats on the quarters', async ({ page }) => {
    await installProbes(page);
    // Voice and drum gains at 0 so every scheduled source is a click.
    await page.goto(`/count/?bpm=${BPM}&ts=3-4&sub=2#g0-100-0`);

    const cells = page.locator('.pulse-beat-cell');
    await expect(cells).toHaveCount(SLOTS_PER_BAR, { timeout: 10_000 });

    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();

    // Two full bars scheduled.
    await expect
      .poll(() => page.evaluate(() => window.__countStarts!.length), { timeout: 8_000 })
      .toBeGreaterThanOrEqual(SLOTS_PER_BAR * 2);
    // And the display has walked past one full bar.
    await expect
      .poll(() => page.evaluate(() => window.__countActiveCells!.length), { timeout: 8_000 })
      .toBeGreaterThanOrEqual(SLOTS_PER_BAR + 1);

    await page.getByRole('button', { name: 'Stop', exact: true }).click();

    const starts = await page.evaluate((n) => window.__countStarts!.slice(0, n), SLOTS_PER_BAR * 2);
    const lit = await page.evaluate(() => window.__countActiveCells!);

    // Audio: only clicks (voice and drum are off), one per eighth, strong on the quarters.
    expect(starts.map((s) => s.sample)).toEqual(Array(SLOTS_PER_BAR * 2).fill('click.mp3'));
    // Heard on the beat: `click.mp3` opens with 46 ms of silence, 31 ms on the weak clicks.
    for (const s of starts) expect(Math.abs(s.delaySec)).toBeLessThan(0.002);
    for (let i = 1; i < starts.length; i += 1) {
      expect(starts[i].when - starts[i - 1].when, `gap before click ${i}`).toBeCloseTo(SLOT_SEC, 3);
    }
    expect(starts.map((s) => s.rate)).toEqual(
      Array.from({ length: SLOTS_PER_BAR * 2 }, (_, i) => (i % 2 === 0 ? STRONG_RATE : WEAK_RATE)),
    );

    // Display: starts on the downbeat, walks forward through every cell, at the click's tempo.
    // A stalled frame may merge two steps, so allow a skip of one cell but never a step backwards.
    expect(lit[0].index).toBe(0);
    let steps = 0;
    for (let i = 1; i < lit.length; i += 1) {
      const delta = (lit[i].index - lit[i - 1].index + SLOTS_PER_BAR) % SLOTS_PER_BAR;
      expect(delta, `cell ${lit[i - 1].index} → ${lit[i].index}`).toBeGreaterThanOrEqual(1);
      expect(delta).toBeLessThanOrEqual(2);
      steps += delta;
    }
    expect(new Set(lit.map((c) => c.index)).size).toBe(SLOTS_PER_BAR);
    const msPerStep = (lit[lit.length - 1].at - lit[0].at) / steps;
    expect(msPerStep).toBeGreaterThan(SLOT_SEC * 1000 * 0.9);
    expect(msPerStep).toBeLessThan(SLOT_SEC * 1000 * 1.1);
  });
});
