import { test, expect, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import { STANZA_E2E_SOAK_SONG_TITLE } from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * CUJ-005 (src/stanza/CUJs.md): practise a song with the metronome and drums locked to the
 * recording. The existing smokes prove a drum highlight moves; this asserts what reaches the
 * speaker: every drum hit and click lands on the song's calibrated beat grid, from beat 1.
 *
 * Both layers schedule ahead on their own AudioContexts, slaved to the media element. A hit's place
 * in the song is therefore the media time when it was scheduled plus how far ahead it was scheduled,
 * scaled by the playback speed: at 0.5x, one second of audio clock covers half a second of song.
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

interface ProbeOptions {
  /**
   * Block the main thread for `ms` once the song passes `fromSec`. Starts on a timer queued from an
   * animation frame, so both layers (driven by animation frames) have just scheduled ahead.
   */
  stall?: { fromSec: number; ms: number };
}

async function installAudioProbe(page: Page, { stall }: ProbeOptions = {}): Promise<void> {
  await page.addInitScript((stallOpt) => {
    localStorage.setItem('STANZA_E2E_HOOKS', '1');
    window.__stanzaHits = [];
    const media = () => document.querySelector<HTMLAudioElement>('audio.stanza-local-audio');
    if (stallOpt) {
      let stalled = false;
      const watch = () => {
        const m = media();
        if (!stalled && m && !m.paused && m.currentTime >= stallOpt.fromSec) {
          stalled = true;
          setTimeout(() => {
            const until = performance.now() + stallOpt.ms;
            while (performance.now() < until) {
              // A main-thread stall, as a heavy render on a busy CI runner produces.
            }
          }, 0);
          return;
        }
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    }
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
    // A hit stopped before its start time never sounds: a pause, seek or retune called it off.
    const queued = new WeakMap<AudioBufferSourceNode, { hit: ScheduledHit; startAt: number }>();
    const originalStart = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      this: AudioBufferSourceNode,
      ...args: number[]
    ) {
      const m = media();
      const now = this.context.currentTime;
      if (m && !m.paused) {
        const startAt = Math.max(args[0] ?? 0, now);
        const hit = {
          sample: (this.buffer && bufferSource.get(this.buffer)) ?? '',
          songTime: m.currentTime + (startAt - now) * m.playbackRate,
        };
        window.__stanzaHits!.push(hit);
        queued.set(this, { hit, startAt });
      }
      return originalStart.apply(
        this,
        args as Parameters<typeof originalStart>
      );
    };
    const originalStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function (this: AudioBufferSourceNode, when?: number) {
      const entry = queued.get(this);
      if (entry && (when ?? this.context.currentTime) <= entry.startAt) {
        window.__stanzaHits = window.__stanzaHits!.filter((h) => h !== entry.hit);
      }
      return originalStop.call(this, when);
    };
  }, stall ?? null);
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

async function openSoakSong(page: Page): Promise<void> {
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
}

/** Press Play, let the song run past the last whole beat the grid needs, and return every hit. */
async function playAndCollect(page: Page): Promise<ScheduledHit[]> {
  await page.locator('button.stanza-play-btn').click();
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
  return page.evaluate(() => window.__stanzaHits!);
}

function expectEveryBeat(hits: ScheduledHit[]): void {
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
  // Clicks: every beat, from the first. Beat 1 used to lose a race with the click sample's
  // first load (99 ms late on a CI runner); the metronome now loads it before Play.
  for (const sample of ['dum.wav', 'click.mp3']) {
    const times = onGrid(sample);
    expect(times, `${sample} at ${describe(times)}`).toHaveLength(BEATS.length);
    times.forEach((t, i) => {
      expect(
        Math.abs(t - BEATS[i] * BEAT_SEC),
        `${sample} at ${describe(times)}`
      ).toBeLessThan(toleranceFor(BEATS[i]));
    });
  }
}

test.describe('Stanza metronome and drums', () => {
  test('drums and clicks land on the calibrated beat grid from beat 1', async ({
    page,
  }) => {
    await installAudioProbe(page);
    await openSoakSong(page);
    expectEveryBeat(await playAndCollect(page));
  });

  test('a 350 ms main-thread stall early in the song does not drop a beat', async ({
    page,
  }) => {
    // A re-render of the workspace blocks the main thread for 260-350 ms at 4x CPU throttle
    // (measured), and both layers schedule from animation frames. With a 250 ms horizon, a stall
    // from 0.2 s left beat 2 unscheduled until it had passed: the drum was dropped and the click came
    // 29-40 ms late (main, runs 49086695927 and 49096133297).
    await installAudioProbe(page, { stall: { fromSec: 0.2, ms: 350 } });
    await openSoakSong(page);
    expectEveryBeat(await playAndCollect(page));
  });

  test('at half speed every drum and click still lands on its beat', async ({
    page,
  }) => {
    // Both layers turn a song-time offset into an audio-clock offset. At 0.5x one second of song
    // takes two seconds to play; mapped 1:1, every hit sounded early by a whole horizon.
    await installAudioProbe(page);
    await openSoakSong(page);
    await page.getByRole('button', { name: /Open menu to change speed/ }).click();
    await page
      .getByRole('list', { name: 'Common playback speed presets' })
      .getByRole('button', { name: '0.5×', exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')?.playbackRate
        )
      )
      .toBe(0.5);
    expectEveryBeat(await playAndCollect(page));
  });
});
