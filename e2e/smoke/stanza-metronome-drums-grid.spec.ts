import { test, expect, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import {
  FAKE_YT_FIRST_READING_SEC,
  routeFakeYouTube,
} from '../helpers/fakeYouTubePlayer';
import {
  STANZA_E2E_SECTION_BEATS_SONG_TITLE,
  STANZA_E2E_SOAK_SONG_TITLE,
  STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';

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
  /** When the hit sounds, in seconds on the page clock (`performance.now()`). */
  soundsAt: number;
}

/** One animation frame's reading of the media clock while playing: [page clock s, media s]. */
type ClockReading = [number, number];

declare global {
  interface Window {
    __stanzaHits?: ScheduledHit[];
    __stanzaClock?: ClockReading[];
  }
}

interface ProbeOptions {
  /**
   * Block the main thread for `ms` once the song passes `fromSec`. Starts on a timer queued from an
   * animation frame, so both layers (driven by animation frames) have just scheduled ahead.
   */
  stall?: { fromSec: number; ms: number };
}

async function installAudioProbe(
  page: Page,
  { stall }: ProbeOptions = {}
): Promise<void> {
  await page.addInitScript((stallOpt) => {
    localStorage.setItem('STANZA_E2E_HOOKS', '1');
    window.__stanzaHits = [];
    window.__stanzaClock = [];
    const media = () =>
      window.__fakeYouTubeMedia ??
      document.querySelector<HTMLAudioElement>('audio.stanza-local-audio');
    // The media clock, every frame, to find when the music really restarts after a seek.
    const traceClock = () => {
      const m = media();
      if (m && !m.paused && !m.seeking) {
        window.__stanzaClock!.push([performance.now() / 1000, m.currentTime]);
      }
      requestAnimationFrame(traceClock);
    };
    requestAnimationFrame(traceClock);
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
      bytesSource.set(
        bytes,
        /^\/assets\/[^/]+$/.test(path)
          ? file.replace(/-[\w-]{8}(\.\w+)$/, '$1')
          : file
      );
      return bytes;
    };
    // Stanza makes its clicks rather than loading them. Nothing else it plays here is made.
    const originalCreate = BaseAudioContext.prototype.createBuffer;
    BaseAudioContext.prototype.createBuffer = function (
      this: BaseAudioContext,
      ...args: Parameters<typeof originalCreate>
    ) {
      const made = originalCreate.apply(this, args);
      bufferSource.set(made, 'made click');
      return made;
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
    const queued = new WeakMap<
      AudioBufferSourceNode,
      { hit: ScheduledHit; startAt: number }
    >();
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
          soundsAt: performance.now() / 1000 + (startAt - now),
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
    AudioBufferSourceNode.prototype.stop = function (
      this: AudioBufferSourceNode,
      when?: number
    ) {
      const entry = queued.get(this);
      if (entry && (when ?? this.context.currentTime) <= entry.startAt) {
        window.__stanzaHits = window.__stanzaHits!.filter(
          (h) => h !== entry.hit
        );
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
const toleranceFor = (beat: number) =>
  beat === 0 ? LATE_BUDGET_SEC : TOLERANCE_SEC;
/**
 * How late every drum sample arrives, as on a cold first load. Long enough that Play is
 * always pressed before they decode: Stanza must wait for them, or beat 1 is lost.
 */
const SAMPLE_DELAY_MS = 400;
/**
 * The drum samples, by name. A production build adds an 8-character hash
 * (`dum-ByyThUrk.wav`); without it here the prod lane never delayed them and so never tested this.
 */
/**
 * How far beat 1 of a loop pass may sound ahead of the music: read jitter only. It is held until the
 * media clock is really playing, so an early one was timed from the seek or the creep after it.
 */
const WRAP_EARLY_SEC = 0.03;
/**
 * How far behind it may sound. Late is the price of never guessing, and the choice over skipping it
 * on a slow page. Measured on a Mac, up to 3x CPU throttle: 60 to 79 ms late
 * over 76 wraps on the production build, 60 to 119 ms over 36 on the dev server.
 */
const WRAP_LATE_SEC = 0.2;
/**
 * How far beat 1 may land from the music when playback starts on it. Measured over
 * 48 starts on a Mac, both builds, 1x and 4x CPU throttle: 41 ms early to 4 ms late. Early because
 * the media clock creeps ahead of the music as it starts, and a plain start trusts its first motion.
 */
const START_TOLERANCE_SEC = 0.1;
const SAMPLE_URL = /\/(?:dum|tak|ka|slap2)(?:-[\w-]{8})?\.wav/;

type SeedHook =
  | 'seedSongWithSoakPlayback'
  | 'seedSongWithSectionBeats'
  | 'seedSongWithYoutubeBeats';

async function openSeededSong(
  page: Page,
  seed: SeedHook,
  title: string
): Promise<void> {
  await page.route(SAMPLE_URL, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SAMPLE_DELAY_MS));
    await route.fallback();
  });
  await page.goto('/stanza/');
  await page.waitForFunction(
    () => (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null
  );
  await page.evaluate(async (hook) => {
    const w = window as Window & {
      __stanzaE2e?: Record<SeedHook, () => Promise<string>>;
    };
    await w.__stanzaE2e![hook]();
  }, seed);
  await clickStanzaLibraryCard(page, title);
  await expect(page.locator('.stanza-playback-stack')).toBeVisible({
    timeout: 15_000,
  });
}

const openSoakSong = (page: Page) =>
  openSeededSong(page, 'seedSongWithSoakPlayback', STANZA_E2E_SOAK_SONG_TITLE);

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
  for (const sample of ['dum.wav', 'made click']) {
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
    await page
      .getByRole('button', { name: /Open menu to change speed/ })
      .click();
    await page
      .getByRole('group', { name: 'Common playback speed presets' })
      .getByRole('button', { name: '0.5×', exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
              ?.playbackRate
        )
      )
      .toBe(0.5);
    expectEveryBeat(await playAndCollect(page));
  });
});

/**
 * Sections that start on a beat (fixture: Verse is 2-4 s at 120 BPM). Measured on a real song
 * before the fix: looping a section played the NEXT section's beat 1 at the loop end and this
 * section's beat 1 after the wrap, both 30-110 ms before the music came back; playing from the
 * section start lost beat 1.
 *
 * "When the music restarts" is read off the media clock once it runs steadily, extrapolated back to
 * the section start. Right after a seek the clock reads the target while it is still seeking, then
 * runs a few ms ahead before it settles, so no single early reading can be trusted.
 */
const VERSE_START_SEC = 2;
const VERSE_END_SEC = 4;
const OUTRO_START_SEC = 6;
const SONG_END_SEC = 8;
const SAMPLES = ['dum.wav', 'made click'] as const;
/** Hits within this of a restart are that restart's downbeat, or a stray copy of it. */
const DOWNBEAT_WINDOW_SEC = 0.4;

/** Page-clock time the media clock passed `songSec`, by its steady readings just after it. */
function steadyCrossing(
  readings: ClockReading[],
  songSec: number
): number | null {
  const offsets = readings
    // Up to 1 s past the point, so a slow page with sparse readings still has a few.
    .filter(([, media]) => media > songSec + 0.15 && media < songSec + 1)
    .map(([at, media]) => at - media)
    .sort((a, b) => a - b);
  if (offsets.length < 2) return null;
  return songSec + offsets[Math.floor(offsets.length / 2)];
}

/** Split the clock trace into passes at every jump back (a loop wrap). */
function passes(readings: ClockReading[]): ClockReading[][] {
  const out: ClockReading[][] = [[]];
  for (const reading of readings) {
    const pass = out[out.length - 1];
    const last = pass[pass.length - 1];
    if (last && reading[1] < last[1] - 0.5) out.push([]);
    out[out.length - 1].push(reading);
  }
  return out.filter((pass) => pass.length > 0);
}

/** Each sample sounds exactly once near `restartAt`, at most `early` before it and `late` after. */
function expectOneDownbeat(
  hits: ScheduledHit[],
  restartAt: number,
  { early, late }: { early: number; late: number },
  label: string
): void {
  for (const sample of SAMPLES) {
    const near = hits
      .filter(
        (h) =>
          h.sample === sample &&
          Math.abs(h.soundsAt - restartAt) < DOWNBEAT_WINDOW_SEC
      )
      .map((h) => Math.round((h.soundsAt - restartAt) * 1000));
    const what = `${label}: ${sample} at ${near.join(', ')} ms from the music`;
    expect(near, what).toHaveLength(1);
    expect(near[0] / 1000, what).toBeGreaterThan(-early);
    expect(near[0] / 1000, what).toBeLessThan(late);
  }
}

async function openSection(
  page: Page,
  section = 'Verse',
  startSec = VERSE_START_SEC
): Promise<void> {
  await installAudioProbe(page);
  await openSeededSong(
    page,
    'seedSongWithSectionBeats',
    STANZA_E2E_SECTION_BEATS_SONG_TITLE
  );
  await page
    .locator(`button[aria-label^="Section ${section}"]`)
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector<HTMLAudioElement>('audio.stanza-local-audio')
            ?.currentTime
      )
    )
    .toBeCloseTo(startSec, 3);
}

/** The Chorus, as seeded, and the click on it that moves a playing song there. */
const CHORUS_START_SEC = 4;
async function jumpAhead(page: Page): Promise<void> {
  await page.locator('button[aria-label^="Section Chorus"]').first().click();
  // The song must jump: playing on would reach the Chorus too, on the same beat grid.
  await page.waitForFunction(
    (target) =>
      window.__stanzaClock!.some(([at, song], i, all) => {
        if (i === 0) return false;
        const [beforeAt, beforeSong] = all[i - 1];
        return song >= target && song - beforeSong - (at - beforeAt) > 1;
      }),
    CHORUS_START_SEC,
    { timeout: 20_000 }
  );
  await page.waitForFunction(
    (until) => (window.__stanzaClock!.at(-1)?.[1] ?? 0) > until,
    CHORUS_START_SEC + 1.1,
    { timeout: 20_000 }
  );
}

test.describe('Stanza metronome and drums at section boundaries', () => {
  test('a looped section sounds one downbeat per pass, with the music', async ({
    page,
  }) => {
    await openSection(page);
    await page.getByRole('button', { name: 'Loop selection span' }).click();
    await page.locator('button.stanza-play-btn').click();
    const WRAPS = 3;
    await page.waitForFunction(
      (wraps) => {
        const clock = window.__stanzaClock!;
        let seen = 0;
        for (let i = 1; i < clock.length; i++)
          if (clock[i][1] < clock[i - 1][1] - 0.5) seen++;
        const last = clock[clock.length - 1];
        // Past the window `steadyCrossing` reads (up to 1 s after the 2 s restart): it has samples.
        return seen >= wraps && last != null && last[1] > 3.1;
      },
      WRAPS,
      { timeout: 30_000 }
    );
    const { hits, clock } = await page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));
    const wrapped = passes(clock).slice(1);
    expect(wrapped.length).toBeGreaterThanOrEqual(WRAPS);
    wrapped.forEach((pass, i) => {
      const restartAt = steadyCrossing(pass, VERSE_START_SEC);
      expect(restartAt, `pass ${i + 2} clock`).not.toBeNull();
      expectOneDownbeat(
        hits,
        restartAt!,
        { early: WRAP_EARLY_SEC, late: WRAP_LATE_SEC },
        `wrap ${i + 1}`
      );
    });
    // The loop end is the next section's beat 1: it belongs to a pass that never plays.
    for (const sample of SAMPLES) {
      expect(
        hits.filter(
          (h) => h.sample === sample && h.songTime > VERSE_END_SEC - 0.05
        ),
        `${sample} past the loop end`
      ).toHaveLength(0);
    }
  });

  test('looping the whole song sounds one beat 1 per pass, with the music', async ({
    page,
  }) => {
    await openSection(page, 'Outro', OUTRO_START_SEC);
    await page.getByRole('button', { name: 'Loop whole song' }).click();
    await page.locator('button.stanza-play-btn').click();
    await page.waitForFunction(
      () => {
        const clock = window.__stanzaClock!;
        const wrapped = clock.findIndex(
          (r, i) => i > 0 && r[1] < clock[i - 1][1] - 0.5
        );
        return wrapped > 0 && clock[clock.length - 1][1] > 1.2;
      },
      undefined,
      { timeout: 20_000 }
    );
    const { hits, clock } = await page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));
    const restartAt = steadyCrossing(passes(clock)[1], 0);
    expect(restartAt, 'clock after the wrap').not.toBeNull();
    expectOneDownbeat(
      hits,
      restartAt!,
      { early: WRAP_EARLY_SEC, late: WRAP_LATE_SEC },
      'song wrap'
    );
    for (const sample of SAMPLES) {
      expect(
        hits.filter(
          (h) => h.sample === sample && h.songTime > SONG_END_SEC - 0.05
        ),
        `${sample} at the song end`
      ).toHaveLength(0);
    }
  });

  /*
   * Play re-renders the workspace. While each layer waited for that render, beat 1 at the start
   * position was behind the playhead by the time either looked. Both are now cued by the media
   * `play` event and tick from there.
   */
  test('playing from a section that starts on a beat sounds that beat', async ({
    page,
  }) => {
    await openSection(page);
    await page.getByRole('button', { name: 'Play through (loop off)' }).click();
    await page.locator('button.stanza-play-btn').click();
    await page.waitForFunction(
      (until) => (window.__stanzaClock!.at(-1)?.[1] ?? 0) > until,
      VERSE_START_SEC + 1.1,
      { timeout: 20_000 }
    );
    const { hits, clock } = await page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));
    const restartAt = steadyCrossing(clock, VERSE_START_SEC);
    expect(restartAt, 'media clock').not.toBeNull();
    expectOneDownbeat(
      hits,
      restartAt!,
      { early: START_TOLERANCE_SEC, late: START_TOLERANCE_SEC },
      'start'
    );
  });
});

/**
 * YouTube songs, which are most of what gets practised. The player holds its clock still for about
 * 270 ms at every start and loop wrap, then reads 0.1-0.2 s further on. Stanza took that hold for a
 * stop, so it missed beat 1 of every play and every loop pass (measured on the real player, 6 of 6
 * plays and 4 of 4 passes).
 */
test.describe('Stanza metronome and drums on a YouTube song', () => {
  /** Beat 1 can sound no sooner than the first reading that shows the music has started. */
  const YT_LATE_SEC = FAKE_YT_FIRST_READING_SEC + 0.1;
  const playButton = (page: Page) => page.locator('button.stanza-play-btn');
  const songPast = (page: Page, sec: number) =>
    page.waitForFunction(
      (until) => {
        const m = window.__fakeYouTubeMedia;
        return m != null && !m.paused && m.currentTime > until;
      },
      sec,
      { timeout: 20_000 }
    );
  const collect = (page: Page) =>
    page.evaluate(() => ({
      hits: window.__stanzaHits!,
      clock: window.__stanzaClock!,
    }));

  async function openYoutubeSong(page: Page): Promise<void> {
    await installAudioProbe(page);
    await routeFakeYouTube(page, SONG_END_SEC);
    await openSeededSong(
      page,
      'seedSongWithYoutubeBeats',
      STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE
    );
    await page.waitForFunction(() => window.__fakeYouTubeMedia != null);
    await expect(playButton(page)).toBeEnabled();
  }

  /** Play and pause once: until then YouTube starts by itself on a seek. Then select the Verse. */
  async function openVersePaused(page: Page): Promise<void> {
    await openYoutubeSong(page);
    await playButton(page).click();
    await songPast(page, 0.4);
    await playButton(page).click();
    await page.waitForFunction(() => window.__fakeYouTubeMedia!.paused);
    await page.locator('button[aria-label^="Section Verse"]').first().click();
    await expect
      .poll(() => page.evaluate(() => window.__fakeYouTubeMedia!.currentTime))
      .toBeCloseTo(VERSE_START_SEC, 3);
    await page.evaluate(() => {
      window.__stanzaHits = [];
      window.__stanzaClock = [];
    });
  }

  function expectDownbeatAt(
    { hits, clock }: { hits: ScheduledHit[]; clock: ClockReading[] },
    songSec: number,
    label: string
  ): void {
    const startedAt = steadyCrossing(clock, songSec);
    expect(startedAt, `${label} clock`).not.toBeNull();
    expectOneDownbeat(
      hits,
      startedAt!,
      { early: TOLERANCE_SEC, late: YT_LATE_SEC },
      label
    );
    // The next beat is on time: a late beat 1 must not drag the rest with it.
    expectOneDownbeat(
      hits.filter((h) => h.soundsAt > startedAt! + YT_LATE_SEC),
      startedAt! + BEAT_SEC,
      { early: TOLERANCE_SEC, late: TOLERANCE_SEC },
      `${label}, beat 2`
    );
  }

  test('Play sounds beat 1', async ({ page }) => {
    await openYoutubeSong(page);
    await playButton(page).click();
    await songPast(page, 1.1);
    expectDownbeatAt(await collect(page), 0, 'start');
  });

  /*
   * Both layers used to look at the clock only when the page drew a frame. On a CI runner that came
   * 160 ms after the player said it was playing, and beat 1 was late by as much (run 52135544849).
   */
  test('beat 1 does not wait for a slow page to draw', async ({ page }) => {
    await openYoutubeSong(page);
    await page.evaluate(() => {
      window.__fakeYouTubeNoFramesMs = 200;
    });
    await playButton(page).click();
    await songPast(page, 1.1);
    expectDownbeatAt(await collect(page), 0, 'start on a slow page');
  });

  test('Play inside the video sounds beat 1', async ({ page }) => {
    await openYoutubeSong(page);
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await songPast(page, 1.1);
    expectDownbeatAt(await collect(page), 0, 'start in the video');
  });

  test('Play inside the video at a chosen section sounds only its beat 1', async ({
    page,
  }) => {
    await openYoutubeSong(page);
    await page.locator('button[aria-label^="Section Verse"]').first().click();
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await songPast(page, VERSE_START_SEC + 1.1);
    const { hits, clock } = await collect(page);
    expectDownbeatAt(
      { hits, clock: clock.filter(([, t]) => t >= VERSE_START_SEC) },
      VERSE_START_SEC,
      'section start in the video'
    );
    // The player says 0:00 for a moment first. The beat there must stay silent.
    expect(hits.filter((h) => h.songTime < VERSE_START_SEC - 0.05)).toEqual([]);
  });

  test('a looped section sounds beat 1 on every pass', async ({ page }) => {
    await openVersePaused(page);
    await page.getByRole('button', { name: 'Loop selection span' }).click();
    await playButton(page).click();
    await page.waitForFunction(
      () => {
        const clock = window.__stanzaClock!;
        const wraps = clock.filter(
          (r, i) => i > 0 && r[1] < clock[i - 1][1] - 0.5
        ).length;
        return wraps >= 2 && clock[clock.length - 1][1] > 3.1;
      },
      undefined,
      { timeout: 25_000 }
    );
    const { hits, clock } = await collect(page);
    const played = passes(clock);
    expect(played.length).toBeGreaterThanOrEqual(3);
    played.forEach((pass, i) =>
      expectDownbeatAt({ hits, clock: pass }, VERSE_START_SEC, `pass ${i + 1}`)
    );
  });

  test('jumping ahead while it plays holds the beat for the music', async ({
    page,
  }) => {
    await openYoutubeSong(page);
    await playButton(page).click();
    await songPast(page, 0.7);
    await jumpAhead(page);
    const { hits, clock } = await collect(page);
    expectDownbeatAt(
      {
        hits: hits.filter((h) => h.songTime > CHORUS_START_SEC - 0.1),
        clock: clock.filter(([, t]) => t >= CHORUS_START_SEC),
      },
      CHORUS_START_SEC,
      'jump ahead'
    );
  });

  test('a stall right after a beat does not sound that beat again', async ({
    page,
  }) => {
    await openYoutubeSong(page);
    await page.evaluate(() => {
      const watch = () => {
        const t = window.__fakeYouTubeMedia!.currentTime;
        if (t >= 1.01 && t < 1.4) window.__fakeYouTubeStall!();
        else requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await playButton(page).click();
    await songPast(page, 2.3);
    expect(await page.evaluate(() => window.__fakeYouTubeStalled)).toBe(true);
    const { hits } = await collect(page);
    for (const sample of SAMPLES) {
      // From beat 2, the one before the stall. The start's own beat may sound up to 0.3 s late, which
      // rounds to beat 1 and once read as beat 1 sounding twice (run 52137529555).
      const beats = hits
        .filter((h) => h.sample === sample)
        .map((h) => Math.round(h.songTime / BEAT_SEC))
        .filter((beat) => beat >= 2 && beat <= 4);
      expect(beats, sample).toEqual([2, 3, 4]);
    }
  });

  test('pausing while the video loads sounds nothing', async ({ page }) => {
    await openVersePaused(page);
    // Held, so the press lands while loading: a slow click once outlasted the real 270 ms.
    await page.evaluate(() => {
      window.__fakeYouTubeHoldLoading = true;
    });
    await playButton(page).click();
    await page.waitForFunction(() => window.__fakeYouTubeMedia!.seeking);
    await page.evaluate(() => window.__fakeYouTubePressInVideo!());
    await expect(playButton(page)).toHaveAccessibleName('Play');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__stanzaHits)).toEqual([]);
  });
});
