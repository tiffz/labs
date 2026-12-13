import { test, expect, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_SOAK_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * CUJ-005 (src/stanza/CUJs.md): practise a song with the metronome and drums locked to the
 * recording. The existing smokes prove a drum highlight moves; this asserts what reaches the
 * speaker: every drum hit and click lands on the song's calibrated beat grid, from beat 1.
 *
 * Both layers schedule ahead on their own AudioContexts, slaved to the media element. A hit's place
 * in the song is therefore the media time when it was scheduled plus how far ahead it was scheduled.
 */

interface ScheduledHit {
  sample: string;
  /** Song time the hit sounds at, in seconds. */
  songTime: number;
}

declare global {
  interface Window {
    __stanzaHits?: ScheduledHit[];
  }
}

async function installAudioProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('STANZA_E2E_HOOKS', '1');
    window.__stanzaHits = [];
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
    BaseAudioContext.prototype.decodeAudioData = function (
      this: BaseAudioContext,
      bytes: ArrayBuffer,
      ...rest
    ) {
      const name = bytesSource.get(bytes) ?? '';
      const decoded = originalDecode.call(this, bytes, ...rest);
      void decoded
        .then((buffer) => bufferSource.set(buffer, name))
        .catch(() => undefined);
      return decoded;
    } as typeof originalDecode;
    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      this: AudioBufferSourceNode,
      ...args: number[]
    ) {
      const media = document.querySelector<HTMLAudioElement>(
        'audio.stanza-local-audio'
      );
      const now = this.context.currentTime;
      if (media && !media.paused) {
        window.__stanzaHits!.push({
          sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
          songTime: media.currentTime + (Math.max(args[0] ?? 0, now) - now),
        });
      }
      return originalStart.apply(
        this,
        args as Parameters<typeof originalStart>
      );
    };
  });
}

/** The soak fixture: 2.5 s of audio calibrated at 120 BPM from 0, drums `D---` on every beat. */
const BEAT_SEC = 60 / 120;
const BEATS = [0, 1, 2, 3];
/** The media clock and the audio clock are read a few ms apart; a missed beat is 500 ms out. */
const TOLERANCE_SEC = 0.03;
/** The metronome drops a click more than this late, and plays one less late at "now". */
const LATE_BUDGET_SEC = 0.05;
/**
 * Beat 1 alone gets the late budget. Playback starts on it, and the media clock is already 23-31 ms
 * past it by the time either layer first runs (measured), so both play it at "now". That is as
 * close as the media clock lets anything land; a missing beat 1 is still 500 ms out.
 */
const toleranceFor = (beat: number) => (beat === 0 ? LATE_BUDGET_SEC : TOLERANCE_SEC);
/**
 * How late every drum and click sample arrives, as on a cold first load. Long enough that Play is
 * always pressed before they decode: Stanza must wait for them, or beat 1 is lost.
 */
const SAMPLE_DELAY_MS = 400;
/**
 * The drum and click samples, by name. A production build adds an 8-character hash
 * (`dum-ByyThUrk.wav`); without it here the prod lane never delayed them and so never tested this.
 */
const SAMPLE_URL = /\/(?:dum|tak|ka|slap2)(?:-[\w-]{8})?\.wav|\/click(?:-[\w-]{8})?\.mp3/;

test.describe('Stanza metronome and drums', () => {
  test('drums and clicks land on the calibrated beat grid from beat 1', async ({
    page,
  }) => {
    await installAudioProbe(page);
    await page.route(SAMPLE_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, SAMPLE_DELAY_MS));
      await route.fallback();
    });
    await page.goto('/stanza/');
    await page.waitForFunction(
      () => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null
    );
    await page.evaluate(async () => {
      const w = window as Window & {
        __stanzaE2e?: { seedSongWithSoakPlayback: () => Promise<string> };
      };
      await w.__stanzaE2e!.seedSongWithSoakPlayback();
    });
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(page.locator('.stanza-playback-stack')).toBeVisible({
      timeout: 15_000,
    });

    await page.locator('button.stanza-play-btn').click();
    // Play past the last whole beat the grid needs.
    await page.waitForFunction(
      (until) => {
        const media = document.querySelector<HTMLAudioElement>(
          'audio.stanza-local-audio'
        );
        return media != null && media.currentTime >= until;
      },
      BEATS[BEATS.length - 1] * BEAT_SEC + 0.1,
      { timeout: 15_000 }
    );

    const hits = await page.evaluate(() => window.__stanzaHits!);
    const onGrid = (sample: string) =>
      hits
        .filter(
          (h) =>
            h.sample === sample &&
            h.songTime < BEATS.length * BEAT_SEC - LATE_BUDGET_SEC
        )
        .map((h) => h.songTime);
    const describe = (times: number[]) =>
      times.map((t) => t.toFixed(3)).join(', ');

    // Drums: every beat, from the first. Samples arrive after Play, so this needs Play to wait for
    // them, and the first tick to reach back for the beat the media clock has just passed.
    const drums = onGrid('dum.wav');
    expect(drums, `dum.wav at ${describe(drums)}`).toHaveLength(BEATS.length);
    drums.forEach((t, i) => {
      expect(
        Math.abs(t - BEATS[i] * BEAT_SEC),
        `dum.wav at ${describe(drums)}`
      ).toBeLessThan(toleranceFor(BEATS[i]));
    });

    // Clicks: every beat, from the first. Beat 1 used to lose a race with the click sample's
    // first load (99 ms late on a CI runner); the metronome now loads it before Play.
    const clicks = onGrid('click.mp3');
    expect(clicks, `click.mp3 at ${describe(clicks)}`).toHaveLength(
      BEATS.length
    );
    clicks.forEach((t, i) => {
      expect(
        Math.abs(t - BEATS[i] * BEAT_SEC),
        `click.mp3 at ${describe(clicks)}`
      ).toBeLessThan(toleranceFor(BEATS[i]));
    });
  });
});
