import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-001 (src/words/CUJs.md): type lyrics into a section and hear them as a rhythm. The existing
 * smoke times adding a section; this asserts the typed words reach the score, and the drums that
 * play are the strokes the score draws under them, in order, on the sixteenth grid.
 */

interface ScheduledStart {
  when: number;
  /** File the buffer was decoded from, e.g. `dum.wav`. */
  sample: string;
}

declare global {
  interface Window {
    __wordsStarts?: ScheduledStart[];
  }
}

/** Record every scheduled buffer start, labelled by the file it was decoded from. */
async function installAudioProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__wordsStarts = [];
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
      window.__wordsStarts!.push({
        when: Math.max(args[0] ?? 0, this.context.currentTime),
        sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
      });
      return originalStart.apply(this, args as Parameters<typeof originalStart>);
    };
  });
}

/** Words' default tempo. */
const BPM = 100;
const SIXTEENTH_SEC = 60 / BPM / 4;
const LYRICS = 'Happy river running home';
const SAMPLE_FOR_SYMBOL: Record<string, string> = {
  dum: 'dum.wav',
  tak: 'tak.wav',
  ka: 'ka.wav',
  slap: 'slap2.wav',
};
const SYMBOL_FOR_LETTER: Record<string, string> = { D: 'dum', T: 'tak', K: 'ka', S: 'slap' };

/** The rhythm the score is drawn from, which Words keeps in the URL as base64url `pat64`. */
function rhythmInUrl(url: string): string | null {
  const encoded = new URL(url).searchParams.get('pat64');
  if (!encoded) return null;
  return Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

test.describe('Words lyrics playback', () => {
  test('typed lyrics become the score, and the drums play the strokes it shows', async ({ page }) => {
    await installAudioProbe(page);
    // Metronome off so every scheduled buffer is a drum stroke. The default tempo is BPM.
    await page.goto('/words/?met=0');

    const verseScore = page.locator('.words-vex-score svg').first();
    await expect(verseScore).toBeVisible({ timeout: 15_000 });
    await page.locator('.words-section-textarea').first().fill(LYRICS);

    // The score sets the typed words, in order (one or more syllables each).
    const wordsInScore = () =>
      verseScore.evaluate((svg) => {
        const words = [...svg.querySelectorAll('text title')]
          .map((t) => /word: ([^|]+) \|/.exec(t.textContent ?? '')?.[1]?.trim())
          .filter((w): w is string => Boolean(w));
        return words.filter((w, i) => w !== words[i - 1]);
      });
    await expect.poll(wordsInScore, { timeout: 5_000 }).toEqual(LYRICS.split(' '));

    // One drum stroke under each sung syllable, read left to right.
    const strokes = await verseScore.evaluate((svg) =>
      [...svg.querySelectorAll('.drum-symbol')]
        .map((g) => ({ x: g.getBoundingClientRect().x, cls: g.getAttribute('class') ?? '' }))
        .sort((a, b) => a.x - b.x)
        .map((g) => g.cls.replace(/^.*drum-symbol-/, '')),
    );
    expect(strokes.length).toBeGreaterThan(0);

    // Where each stroke falls: its index in the rhythm string, one character per sixteenth. The
    // verse is the first section, so its strokes are the string's first ones, in the score's order.
    // The URL is written on a debounce, so for a moment it still holds the rhythm of the lyrics
    // before the edit: wait until its strokes are the ones the score shows.
    const ticksIn = (rhythm: string | null) =>
      [...(rhythm ?? '')]
        .flatMap((ch, tick) => (SYMBOL_FOR_LETTER[ch] ? [{ symbol: SYMBOL_FOR_LETTER[ch], tick }] : []))
        .slice(0, strokes.length);
    await expect
      .poll(() => ticksIn(rhythmInUrl(page.url())).map((t) => t.symbol), { timeout: 5_000 })
      .toEqual(strokes);
    const rhythm = rhythmInUrl(page.url())!;
    const ticks = ticksIn(rhythm);

    await page.evaluate(
      () => new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 3_000 })),
    );
    await page.getByRole('button', { name: /Play verse section loop/i }).click();
    await expect
      .poll(() => page.evaluate(() => window.__wordsStarts!.length), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(strokes.length);

    const starts = await page.evaluate((n) => window.__wordsStarts!.slice(0, n), strokes.length);
    expect(starts.map((s) => s.sample)).toEqual(strokes.map((s) => SAMPLE_FOR_SYMBOL[s]));
    // Each stroke at its own tick, measured from the first: separate syllables never collapse.
    const t0 = starts[0].when;
    for (const [i, s] of starts.entries()) {
      const want = (ticks[i].tick - ticks[0].tick) * SIXTEENTH_SEC;
      expect(s.when - t0, `stroke ${i} (${ticks[i].symbol}) in ${rhythm}`).toBeCloseTo(want, 3);
    }
  });
});
