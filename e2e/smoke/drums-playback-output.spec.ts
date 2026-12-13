import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-001 step 3 (src/drums/CUJs.md): play a rhythm and hear it. The load smoke proves the Stop
 * button appears; this asserts what the speaker gets — which sample each written stroke triggers,
 * and when — plus the notes the staff draws for it.
 */

interface ScheduledStart {
  when: number;
  /** File the buffer was decoded from, e.g. `dum.wav`. */
  sample: string;
}

declare global {
  interface Window {
    __drumsStarts?: ScheduledStart[];
  }
}

/** Record every scheduled buffer start, labelled by the file it was decoded from. */
async function installAudioProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__drumsStarts = [];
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
      window.__drumsStarts!.push({
        when: Math.max(args[0] ?? 0, this.context.currentTime),
        sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
      });
      return originalStart.apply(this, args as Parameters<typeof originalStart>);
    };
  });
}

const BPM = 120;
const SIXTEENTH_SEC = 60 / BPM / 4;
/** One 4/4 bar using every stroke, a rest and a held note. */
const RHYTHM = 'D-T-__K-D---S---';
const BAR_SEC = RHYTHM.length * SIXTEENTH_SEC;
const STROKES: Record<string, { symbol: string; sample: string }> = {
  D: { symbol: 'dum', sample: 'dum.wav' },
  T: { symbol: 'tak', sample: 'tak.wav' },
  K: { symbol: 'ka', sample: 'ka.wav' },
  S: { symbol: 'slap', sample: 'slap2.wav' },
};
/** The strokes as written, read straight off the string: one sixteenth a character. */
const WRITTEN = [...RHYTHM].flatMap((ch, i) =>
  STROKES[ch] ? [{ ...STROKES[ch], at: i * SIXTEENTH_SEC }] : [],
);

test.describe('Darbuka playback output', () => {
  test('each written stroke plays its own sample on the sixteenth grid', async ({ page }) => {
    await installAudioProbe(page);
    await page.goto(`/drums/?rhythm=${encodeURIComponent(RHYTHM)}&bpm=${BPM}`);

    // The staff draws one drum symbol per stroke, in order.
    const symbols = page.locator('.vexflow-container svg').first().locator('.drum-symbol');
    await expect(symbols).toHaveCount(WRITTEN.length, { timeout: 15_000 });
    const drawn = await symbols.evaluateAll((nodes) =>
      nodes
        .map((n) => ({ x: n.getBoundingClientRect().x, cls: n.getAttribute('class') ?? '' }))
        .sort((a, b) => a.x - b.x)
        .map((n) => n.cls.replace(/^.*drum-symbol-/, '')),
    );
    expect(drawn).toEqual(WRITTEN.map((w) => w.symbol));

    // Deferred notation work runs on idle; let it finish so a busy main thread cannot make the
    // scheduler skip a late opening hit (a cold dev server did, once).
    await page.evaluate(
      () => new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 3_000 })),
    );

    await page.getByRole('button', { name: /Play rhythm/i }).click();
    await expect(page.getByRole('button', { name: /Stop playback/i })).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(() => page.evaluate(() => window.__drumsStarts!.length), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(WRITTEN.length * 2);
    await page.getByRole('button', { name: /Stop playback/i }).click();

    // Two passes of the loop: the right sample for each letter, on the grid, wrapping on time.
    const starts = await page.evaluate((n) => window.__drumsStarts!.slice(0, n), WRITTEN.length * 2);
    const expected = [0, 1].flatMap((bar) =>
      WRITTEN.map((w) => ({ sample: w.sample, at: bar * BAR_SEC + w.at })),
    );
    expect(starts.map((s) => s.sample)).toEqual(expected.map((e) => e.sample));
    const t0 = starts[0].when;
    starts.forEach((s, i) => {
      expect(s.when - t0, `${expected[i].sample} #${i}`).toBeCloseTo(expected[i].at, 3);
    });
  });
});
